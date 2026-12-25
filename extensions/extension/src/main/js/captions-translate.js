// Native Auto-Translate Captions Interceptor
// Intercepts /api/timedtext requests made by YouTube TV's own native Captions -> Auto-translate menu.
// Caches the video's base captions and, whenever YouTube's /api/timedtext?tlang=... returns 429/Sorry
// or fails, translates the base captions via NetBridge (translate.googleapis.com) and returns the
// exact timedtext format (json3/xml/vtt) seamlessly to YouTube's native subtitle renderer.
(function () {
    if (typeof window === "undefined" || !window.youtv) return;
    if (window._birdyCaptionsTranslateInstalled) return;
    window._birdyCaptionsTranslateInstalled = true;

    var MAX_BASE_CACHE = 8;
    var MAX_TRANS_CACHE = 16;
    var MAX_CONCURRENT_TX = 4;
    var NATIVE_BLOCK_TTL_MS = 10 * 60 * 1000;

    var nativeBlockedUntil = 0;

    var baseCache = Object.create(null);
    var baseOrder = [];
    var transCache = Object.create(null);
    var transOrder = [];

    function putBounded(map, order, max, key, val) {
        if (!Object.prototype.hasOwnProperty.call(map, key)) {
            order.push(key);
            while (order.length > max) {
                var oldest = order.shift();
                delete map[oldest];
            }
        }
        map[key] = val;
    }

    // Cache key of one caption track: the video alone is not enough. The same video has several tracks (languages,
    // manual vs auto-generated) and formats, and a translation made from one used to be served for another.
    function trackKeyOf(vid, lang, kind, fmt) { // fmt: already "json3" when the url has none
        return vid + "|" + lang + "|" + kind + "|" + fmt;
    }

    // Value of the first "?name=" or "&name=" in the url, up to "&" or "#", with "+" read as a space. Walks the
    // url with indexOf instead of building a RegExp for every parameter of every request.
    function getParam(url, name) {
        if (!url) return "";
        var key = name + "=";
        var at = url.indexOf(key);
        while (at !== -1) {
            var before = at > 0 ? url.charCodeAt(at - 1) : 0;
            if (before === 63 || before === 38) { // "?" or "&"
                var from = at + key.length, end = from, len = url.length;
                while (end < len) {
                    var c = url.charCodeAt(end);
                    if (c === 38 || c === 35) break; // "&" or "#"
                    end++;
                }
                var raw = url.slice(from, end);
                if (raw.indexOf("+") !== -1) raw = raw.replace(/\+/g, " ");
                if (raw.indexOf("%") === -1) return raw;
                try { return decodeURIComponent(raw); } catch (e) { return raw; }   // a broken escape must not stop the request
            }
            at = url.indexOf(key, at + 1);
        }
        return "";
    }

    var TLANG_RE = /([?&])tlang=[^&#]*(&?)/g;
    function stripParam(url, name) {
        if (!url) return "";
        var re = name === "tlang" ? TLANG_RE : new RegExp("([?&])" + name + "=[^&#]*(&?)", "g");
        return url.replace(re, function (_, sep, trailing) {
            if (sep === "?" && trailing === "&") return "?";
            if (sep === "&" && trailing === "&") return "&";
            return "";
        }).replace(/[?&]$/, "");
    }

    function isTimedtextUrl(url) {
        return typeof url === "string" && url.indexOf("/api/timedtext") !== -1;
    }

    function isValidTimedtext(body) {
        if (typeof body !== "string") return false;
        var s = body.trim();
        if (s.length < 10) return false;
        if (s.charAt(0) === "{") return s.indexOf("\"events\"") !== -1;
        if (s.indexOf("<transcript") === 0 || s.indexOf("<timedtext") === 0 || s.indexOf("<?xml") === 0) return true;
        if (s.indexOf("WEBVTT") === 0) return true;
        return false;
    }

    function detectContentType(body, fmt) {
        var s = (body || "").trim();
        if (s.charAt(0) === "{" || fmt === "json3") return "application/json; charset=UTF-8";
        if (s.indexOf("WEBVTT") === 0 || fmt === "vtt") return "text/vtt; charset=UTF-8";
        return "text/xml; charset=UTF-8";
    }

    function toGtxLang(code) {
        if (!code) return "auto";
        var c = String(code).trim();
        if (c === "zh-Hans") return "zh-CN";
        if (c === "zh-Hant") return "zh-TW";
        if (c === "fil") return "tl";
        if (c.indexOf("-") !== -1 && c !== "zh-CN" && c !== "zh-TW") {
            c = c.split("-")[0];
        }
        return c || "auto";
    }

    // One pass, so what an entity decodes to is never decoded again ("&amp;lt;" is the text "&lt;"). Named: the five of
    // XML; numeric: decimal and hexadecimal, also beyond the 16 bits (as a surrogate pair). A reference that names no
    // character (0, past U+10FFFF, a lone surrogate) stays as it was.
    var XML_ENTITY_RE = /&(?:(amp|lt|gt|quot|apos)|#(\d+)|#[xX]([0-9a-fA-F]+));/g;
    var XML_NAMED = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
    function decodeXmlEntities(s) {
        s = String(s || "");
        if (s.indexOf("&") === -1) return s; // every entity starts with "&"
        return s.replace(XML_ENTITY_RE, function (all, name, dec, hex) {
            if (name) return XML_NAMED[name];
            var cp = dec ? parseInt(dec, 10) : parseInt(hex, 16);
            if (!(cp > 0) || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) return all;
            if (cp < 0x10000) return String.fromCharCode(cp);
            cp -= 0x10000;
            return String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
        });
    }

    var XML_SPECIAL_RE = /[&<>"']/;
    function encodeXmlEntities(s) {
        s = String(s || "");
        if (!XML_SPECIAL_RE.test(s)) return s;
        return s
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function extractTranslatedText(body) {
        if (!body) return "";
        try {
            var parsed = youtv.rawParse ? youtv.rawParse(body) : JSON.parse(body);
            if (!Array.isArray(parsed) || !parsed.length) return "";
            // clients5.google.com/translate_a/t returns [["translated","srcLang"]] or ["translated"]
            if (typeof parsed[0] === "string") return parsed[0];
            if (Array.isArray(parsed[0]) && typeof parsed[0][0] === "string") return parsed[0][0];
            // translate.googleapis.com/translate_a/single returns [[["seg","orig",...], ...]]
            if (Array.isArray(parsed[0])) {
                var full = "";
                for (var k = 0; k < parsed[0].length; k++) {
                    if (parsed[0][k] && typeof parsed[0][k][0] === "string") {
                        full += parsed[0][k][0];
                    }
                }
                return full;
            }
        } catch (e) {}
        return "";
    }

    // Whitespace that the collapse below would change: any whitespace other than a single space, or two in a row.
    var NEEDS_COLLAPSE_RE = /[^\S ]| {2}/;

    // Text with its line breaks and runs of whitespace made single spaces, trimmed.
    function flatten(text) {
        text = String(text || "");
        if (NEEDS_COLLAPSE_RE.test(text)) text = text.replace(/\s+/g, " ");
        return text.trim();
    }

    function distributeProportionally(fullText, origLines) {
        var count = origLines.length;
        if (count <= 1) return [fullText.trim()];
        var flat = flatten(fullText);
        if (!flat) return origLines.slice();
        var totalOrig = 0;
        for (var i = 0; i < count; i++) totalOrig += Math.max(1, origLines[i].length);

        // The tokens are the words (or, without spaces, the characters); a piece of them joined back is the same
        // piece of the flat text, so pieces are cut out of it by position and no token array is built.
        var firstSpace = flat.indexOf(" ");
        var hasSpaces = firstSpace !== -1;
        var starts = null, totalTokens;
        if (hasSpaces) {
            starts = [0];
            for (var at = firstSpace; at !== -1; at = flat.indexOf(" ", at + 1)) starts.push(at + 1);
            totalTokens = starts.length;
        } else {
            totalTokens = flat.length;
        }
        var out = [];
        var cursor = 0;
        var accumOrig = 0;
        for (var j = 0; j < count; j++) {
            accumOrig += Math.max(1, origLines[j].length);
            var targetEnd = j === count - 1 ? totalTokens : Math.round((accumOrig / totalOrig) * totalTokens);
            if (targetEnd < cursor) targetEnd = cursor;
            if (targetEnd > totalTokens) targetEnd = totalTokens;
            var slice = "";
            if (targetEnd > cursor) {
                slice = hasSpaces
                    ? flat.slice(starts[cursor], targetEnd < totalTokens ? starts[targetEnd] - 1 : flat.length)
                    : flat.slice(cursor, targetEnd);
            }
            out.push(slice || (j > 0 ? out[j - 1] : flat));
            cursor = targetEnd;
        }
        return out;
    }

    // Does the line end in a sentence mark, with closing quotes or brackets allowed after it
    // (the old /[.!?؟。！？]["'”’)\]]*$/)?
    function endsSentence(line) {
        var i = line.length - 1;
        while (i >= 0) {
            var c = line.charAt(i);
            if (c === "\"" || c === "'" || c === "\u201d" || c === "\u2019" || c === ")" || c === "]") i--;
            else break;
        }
        if (i < 0) return false;
        var m = line.charAt(i);
        return m === "." || m === "!" || m === "?" || m === "\u061f" || m === "\u3002" || m === "\uff01" || m === "\uff1f";
    }

    function buildSentenceGroups(cues) {
        var groups = [];
        var cur = null;
        for (var i = 0; i < cues.length; i++) {
            var cue = cues[i];
            var txt = flatten(cue.text) || " ";
            var startMs = typeof cue.startMs === "number" ? cue.startMs : -1;
            var endMs = typeof cue.endMs === "number" ? cue.endMs : -1;

            var startNew = false;
            if (!cur) {
                startNew = true;
            } else if (cur.lines.length >= 6 || cur.charLen + txt.length > 180) {
                startNew = true;
            } else if (cur.ended) {
                startNew = true;
            } else if (startMs >= 0 && cur.lastEndMs >= 0 && (startMs - cur.lastEndMs) >= 900) {
                startNew = true;
            }

            if (startNew) {
                if (cur) {
                    cur.sentence = cur.lines.join(" ");
                    groups.push(cur);
                }
                cur = { indices: [i], lines: [txt], charLen: txt.length, lastEndMs: endMs, sentence: "", ended: endsSentence(txt) };
            } else {
                cur.indices.push(i);
                cur.lines.push(txt);
                cur.charLen += txt.length + 1;
                cur.ended = endsSentence(txt);
                if (endMs >= 0) cur.lastEndMs = endMs;
            }
        }
        if (cur) {
            cur.sentence = cur.lines.join(" ");
            groups.push(cur);
        }
        return groups;
    }

    function translateCues(cues, sourceLang, targetLang, callback) {
        if (!cues.length) {
            callback([], 0, 0);
            return;
        }
        var gtxSrc = toGtxLang(sourceLang || "auto");
        var gtxDst = toGtxLang(targetLang);
        var langSpec = gtxSrc + ":" + gtxDst;
        var groups = buildSentenceGroups(cues);

        var results = [];
        for (var i = 0; i < cues.length; i++) {
            var rawText = String(cues[i].text || "");
            results.push((rawText.indexOf("\n") === -1 ? rawText : rawText.replace(/\r?\n/g, " ")).trim() || " ");
        }

        // Partition sentence groups into POST chunks (<= 3000 raw chars, <= 35 sentences)
        var chunks = [];
        var curGroups = [];
        var curLen = 0;
        for (var g = 0; g < groups.length; g++) {
            var sent = groups[g].sentence;
            var addLen = sent.length + 2;
            if (curGroups.length > 0 && (curGroups.length >= 35 || curLen + addLen > 3000)) {
                chunks.push(curGroups);
                curGroups = [];
                curLen = 0;
            }
            curGroups.push(groups[g]);
            curLen += addLen;
        }
        if (curGroups.length > 0) chunks.push(curGroups);

        var nextChunk = 0;
        var inFlight = 0;
        var finished = 0;
        var failedChunks = 0;

        function applyGroupTranslation(group, translatedSentence) {
            if (group.indices.length === 1) {
                results[group.indices[0]] = translatedSentence.trim() || group.lines[0];
                return;
            }
            var parts = distributeProportionally(translatedSentence, group.lines);
            for (var k = 0; k < group.indices.length; k++) {
                results[group.indices[k]] = parts[k];
            }
        }

        function runChunk(chunkGroups, attempt) {
            var sentences = [];
            for (var s = 0; s < chunkGroups.length; s++) sentences.push(chunkGroups[s].sentence);
            var q = sentences.join("\n");

            var onResp = function (status, body) {
                var full = status === 200 ? extractTranslatedText(body) : "";
                if (full) {
                    var outSentences = [];
                    var outLines = full.split("\n");
                    for (var ol = 0; ol < outLines.length; ol++) {
                        var outLine = outLines[ol].trim();
                        if (outLine.length > 0) outSentences.push(outLine);
                    }
                    if (outSentences.length === chunkGroups.length) {
                        for (var m = 0; m < chunkGroups.length; m++) {
                            applyGroupTranslation(chunkGroups[m], outSentences[m]);
                        }
                    } else {
                        var distSentences = distributeProportionally(full, sentences);
                        for (var m2 = 0; m2 < chunkGroups.length; m2++) {
                            applyGroupTranslation(chunkGroups[m2], distSentences[m2]);
                        }
                    }
                    inFlight--;
                    finished++;
                    if (finished >= chunks.length) callback(results, chunks.length, failedChunks);
                    else pump();
                } else if (attempt < 1) {
                    setTimeout(function () { runChunk(chunkGroups, attempt + 1); }, 350);
                } else {
                    failedChunks++;
                    inFlight--;
                    finished++;
                    if (finished >= chunks.length) callback(results, chunks.length, failedChunks);
                    else pump();
                }
            };

            if (typeof youtv.translate === "function") {
                youtv.translate(langSpec, q, onResp);
            } else {
                var reqUrl = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=" +
                    encodeURIComponent(gtxSrc) + "&tl=" + encodeURIComponent(gtxDst) + "&dt=t&q=" + encodeURIComponent(q);
                youtv.request(reqUrl, onResp);
            }
        }

        function pump() {
            while (inFlight < MAX_CONCURRENT_TX && nextChunk < chunks.length) {
                inFlight++;
                runChunk(chunks[nextChunk++], 0);
            }
        }
        pump();
    }

    function translatePayload(baseRaw, sourceLang, targetLang, callback) {
        var trimmed = (baseRaw || "").trim();
        if (!trimmed) {
            callback(null, 0, 0);
            return;
        }

        // 1. JSON3 format
        if (trimmed.charAt(0) === "{") {
            try {
                var obj = youtv.rawParse ? youtv.rawParse(trimmed) : JSON.parse(trimmed);
                if (obj && Array.isArray(obj.events)) {
                    var targetEvents = [];
                    var cues = [];
                    for (var i = 0; i < obj.events.length; i++) {
                        var ev = obj.events[i];
                        if (!ev || !Array.isArray(ev.segs)) continue;
                        var joined = "";
                        for (var s = 0; s < ev.segs.length; s++) {
                            if (ev.segs[s] && typeof ev.segs[s].utf8 === "string") {
                                joined += ev.segs[s].utf8;
                            }
                        }
                        var norm = (joined.indexOf("\n") === -1 && joined.indexOf("\r") === -1 ? joined : joined.replace(/\r/g, "").replace(/\n+/g, " ")).trim();
                        if (!norm) continue;
                        var stMs = typeof ev.tStartMs === "number" ? ev.tStartMs : -1;
                        var drMs = typeof ev.dDurationMs === "number" ? ev.dDurationMs : 2500;
                        targetEvents.push(ev);
                        cues.push({ text: norm, startMs: stMs, endMs: stMs >= 0 ? stMs + drMs : -1 });
                    }
                    translateCues(cues, sourceLang, targetLang, function (translated, chunkCount, failedCount) {
                        for (var k = 0; k < targetEvents.length; k++) {
                            targetEvents[k].segs = [{ utf8: translated[k] }];
                        }
                        try {
                            callback(JSON.stringify(obj), chunkCount, failedCount);
                        } catch (e) {
                            callback(null, chunkCount, failedCount);
                        }
                    });
                    return;
                }
            } catch (e) {}
        }

        // 2. XML (<text ...>...</text> or srv3 <p ...>...</p>)
        if (trimmed.charAt(0) === "<") {
            var reText = /(<(?:text|p)\b[^>]*>)([\s\S]*?)(<\/(?:text|p)>)/g;
            var parts = [];
            var xmlCues = [];
            var lastIdx = 0;
            var m;
            while ((m = reText.exec(trimmed)) !== null) {
                parts.push(trimmed.slice(lastIdx, m.index));
                var openTag = m[1];
                var inner = decodeXmlEntities(m[2].indexOf("<") === -1 ? m[2] : m[2].replace(/<[^>]+>/g, "")).trim();
                var closeTag = m[3];
                if (inner) {
                    parts.push({ open: openTag, close: closeTag, textIdx: xmlCues.length });
                    xmlCues.push({ text: inner, startMs: -1, endMs: -1 });
                } else {
                    parts.push(m[0]);
                }
                lastIdx = m.index + m[0].length;
            }
            parts.push(trimmed.slice(lastIdx));
            if (xmlCues.length > 0) {
                translateCues(xmlCues, sourceLang, targetLang, function (translated, chunkCount, failedCount) {
                    var out = "";
                    for (var p = 0; p < parts.length; p++) {
                        var item = parts[p];
                        if (typeof item === "string") {
                            out += item;
                        } else {
                            out += item.open + encodeXmlEntities(translated[item.textIdx]) + item.close;
                        }
                    }
                    callback(out, chunkCount, failedCount);
                });
                return;
            }
        }

        callback(null, 0, 0);
    }

    var OrigXHR = typeof XMLHttpRequest === "function" ? XMLHttpRequest : null;
    var origOpen = OrigXHR && OrigXHR.prototype ? OrigXHR.prototype.open : null;
    var origSend = OrigXHR && OrigXHR.prototype ? OrigXHR.prototype.send : null;
    var origAbort = OrigXHR && OrigXHR.prototype ? OrigXHR.prototype.abort : null;
    var origFetch = typeof window.fetch === "function" ? window.fetch : null;

    function fetchRawInternal(url, done) {
        if (OrigXHR && origOpen && origSend) {
            var xhr = new OrigXHR();
            xhr._birdyBypass = true;
            origOpen.call(xhr, "GET", url, true);
            xhr.withCredentials = true;
            xhr.onload = function () { done(xhr.status, xhr.responseText || ""); };
            xhr.onerror = function () { done(0, ""); };
            xhr.ontimeout = function () { done(0, ""); };
            origSend.call(xhr);
        } else if (origFetch) {
            origFetch.call(window, url, { credentials: "include" })
                .then(function (res) {
                    return res.text().then(function (txt) { done(res.status, txt); });
                })
                .catch(function () { done(0, ""); });
        } else {
            done(0, "");
        }
    }

    function resolveTranslatedTimedtext(url, done) {
        var vid = getParam(url, "v");
        var rawLang = getParam(url, "lang");
        var srcLang = rawLang || "auto";
        var tlang = getParam(url, "tlang");
        var fmt = getParam(url, "fmt") || "json3";
        var track = trackKeyOf(vid, rawLang, getParam(url, "kind"), fmt);
        var cacheKey = track + "|" + tlang;

        if (vid && tlang && Object.prototype.hasOwnProperty.call(transCache, cacheKey)) {
            var cachedBody = transCache[cacheKey];
            var cachedType = detectContentType(cachedBody, fmt);
            youtv.report("captions-tx: cache hit " + tlang + " vid=" + vid);
            setTimeout(function () {
                done(200, cachedBody, cachedType);
            }, 0);
            return;
        }

        function runFallbackTranslate(origStatus, origBody) {
            function runTranslate(baseRaw) {
                if (!baseRaw) {
                    youtv.report("captions-tx: no base track available for vid=" + vid);
                    done(origStatus || 500, origBody || "", "text/plain");
                    return;
                }
                var started = Date.now();
                translatePayload(baseRaw, srcLang, tlang, function (translated, chunkCount, failedCount) {
                    if (translated && isValidTimedtext(translated)) {
                        if (vid && tlang) putBounded(transCache, transOrder, MAX_TRANS_CACHE, cacheKey, translated);
                        youtv.report("captions-tx: translated " + tlang + " vid=" + vid + " in " + (Date.now() - started) + "ms chunks=" + (chunkCount || 0) + " failed=" + (failedCount || 0) + " len=" + translated.length);
                        done(200, translated, detectContentType(translated, fmt));
                    } else {
                        youtv.report("captions-tx: translation rebuild failed for " + tlang);
                        done(origStatus || 500, origBody || "", "text/plain");
                    }
                });
            }

            var cachedBase = vid && baseCache[track];
            if (cachedBase && cachedBase.raw) {
                runTranslate(cachedBase.raw);
            } else {
                var baseUrl = stripParam(url, "tlang");
                fetchRawInternal(baseUrl, function (bStatus, bBody) {
                    if (bStatus === 200 && isValidTimedtext(bBody)) {
                        if (vid) putBounded(baseCache, baseOrder, MAX_BASE_CACHE, track, { raw: bBody, fmt: fmt });
                        youtv.report("captions-tx: fetched base on-demand vid=" + vid + " len=" + bBody.length);
                        runTranslate(bBody);
                    } else {
                        runTranslate(null);
                    }
                });
            }
        }

        // If YouTube recently rate-limited timedtext with 429, skip the wasted round-trip
        if (Date.now() < nativeBlockedUntil) {
            youtv.report("captions-tx: skipping blocked native for " + tlang + " vid=" + vid);
            runFallbackTranslate(429, "");
            return;
        }

        // Try YouTube's own timedtext first; if blocked/429/Sorry, fall back to NetBridge translation
        fetchRawInternal(url, function (status, body) {
            if (status === 200 && isValidTimedtext(body)) {
                if (vid && tlang) putBounded(transCache, transOrder, MAX_TRANS_CACHE, cacheKey, body);
                youtv.report("captions-tx: native ok " + tlang + " vid=" + vid + " len=" + body.length);
                done(200, body, detectContentType(body, fmt));
                return;
            }
            if (status === 429 || (body && body.indexOf("<title>Sorry") !== -1)) {
                nativeBlockedUntil = Date.now() + NATIVE_BLOCK_TTL_MS;
            }
            youtv.report("captions-tx: native failed (status=" + status + ") for " + tlang + " vid=" + vid + ", translating via NetBridge");
            runFallbackTranslate(status, body);
        });
    }

    function fulfillXhr(xhr, status, body, contentType) {
        if (xhr._birdyAborted) return;
        try {
            Object.defineProperty(xhr, "status", { value: status, configurable: true });
            Object.defineProperty(xhr, "statusText", { value: status === 200 ? "OK" : "Error", configurable: true });
            Object.defineProperty(xhr, "readyState", { value: 4, configurable: true });
            Object.defineProperty(xhr, "responseText", { value: body, configurable: true });
            var respVal = body;
            var xmlDoc = null;
            if (xhr.responseType === "json") {
                try { respVal = JSON.parse(body); } catch (e) { respVal = null; }
            } else if (xhr.responseType === "arraybuffer") {
                try {
                    if (typeof TextEncoder === "function") {
                        respVal = new TextEncoder().encode(body).buffer;
                    }
                } catch (e) {}
            } else if (xhr.responseType === "document" || (contentType && contentType.indexOf("xml") !== -1)) {
                try {
                    if (typeof DOMParser === "function") {
                        xmlDoc = new DOMParser().parseFromString(body, "text/xml");
                        if (xhr.responseType === "document") respVal = xmlDoc;
                    }
                } catch (e) {}
            }
            Object.defineProperty(xhr, "response", { value: respVal, configurable: true });
            if (xmlDoc) {
                try { Object.defineProperty(xhr, "responseXML", { value: xmlDoc, configurable: true }); } catch (e) {}
            }
            xhr.getResponseHeader = function (name) {
                if (name && name.toLowerCase() === "content-type") return contentType;
                return null;
            };
            xhr.getAllResponseHeaders = function () {
                return "content-type: " + contentType + "\r\n";
            };
        } catch (e) {}

        var fire = function (type) {
            try {
                if (typeof Event === "function" && typeof xhr.dispatchEvent === "function") {
                    xhr.dispatchEvent(new Event(type));
                    return;
                }
            } catch (e) {}
            try {
                if (typeof xhr["on" + type] === "function") {
                    xhr["on" + type]({ type: type, target: xhr, currentTarget: xhr });
                }
            } catch (e) {}
        };
        fire("readystatechange");
        if (status >= 200 && status < 300) {
            fire("load");
        } else {
            fire("error");
        }
        fire("loadend");
    }

    var CHUNK_CAPTIONS_KEY = "yt.leanback.default::YOUTV_CAPTIONS_GROUP_CHUNKS";

    function isChunkCaptionsEnabled() {
        try {
            var raw = localStorage.getItem(CHUNK_CAPTIONS_KEY);
            if (!raw) return false;
            var p = youtv.rawParse ? youtv.rawParse(raw) : JSON.parse(raw);
            return p === true || (p && p.data === true);
        } catch (e) {}
        return false;
    }

    // Requests whose answer is grouped into phrases (no format named means json3).
    var CHUNKABLE_FMT_RE = /^(json3|srv1|srv2|srv3|vtt)$/i;
    function isChunkableRequest(url) {
        if (!isChunkCaptionsEnabled()) return false;
        var fmt = getParam(url, "fmt");
        return !fmt || CHUNKABLE_FMT_RE.test(fmt);
    }

    // The untouched base track of a request, under the key the translation looks it up by (video, language, kind,
    // format); false when the url names no video.
    function cacheBaseTrack(url, raw, fmt) {
        var vid = getParam(url, "v");
        if (!vid) return false;
        putBounded(baseCache, baseOrder, MAX_BASE_CACHE, trackKeyOf(vid, getParam(url, "lang"), getParam(url, "kind"), fmt), { raw: raw, fmt: fmt });
        return true;
    }

    function groupAutoCaptionsBody(body) {
        if (!isChunkCaptionsEnabled() || typeof body !== "string" || body.length < 10) return body;
        var trimmed = body.trim();
        // JSON3 timedtext: strip word-by-word tOffsetMs / aAppend and group into clean phrase chunks
        if (trimmed.charAt(0) === "{") {
            try {
                var data = youtv.rawParse ? youtv.rawParse(body) : JSON.parse(body);
                if (!data || !Array.isArray(data.events) || !data.events.length) return body;
                var hasAsrTiming = false;
                for (var i = 0; i < data.events.length && !hasAsrTiming; i++) {
                    var ev = data.events[i];
                    if (!ev) continue;
                    if (ev.aAppend) { hasAsrTiming = true; break; }
                    if (Array.isArray(ev.segs)) {
                        for (var j = 0; j < ev.segs.length; j++) {
                            if (ev.segs[j] && typeof ev.segs[j].tOffsetMs === "number" && ev.segs[j].tOffsetMs > 0) {
                                hasAsrTiming = true;
                                break;
                            }
                        }
                    }
                }
                if (!hasAsrTiming) return body;

                var setupEvents = [];
                var chunks = [];
                for (var eIdx = 0; eIdx < data.events.length; eIdx++) {
                    var e = data.events[eIdx];
                    if (!e) continue;
                    // Preserve window-definition / style-only events (no segs) so wWinId references stay valid!
                    if (!Array.isArray(e.segs)) {
                        setupEvents.push(e);
                        continue;
                    }
                    if (typeof e.tStartMs !== "number") continue;
                    var text = "";
                    for (var sIdx = 0; sIdx < e.segs.length; sIdx++) {
                        if (e.segs[sIdx] && typeof e.segs[sIdx].utf8 === "string") {
                            text += e.segs[sIdx].utf8;
                        }
                    }
                    text = text.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
                    if (!text) continue;
                    var startMs = e.tStartMs;
                    var durMs = typeof e.dDurationMs === "number" && e.dDurationMs > 0 ? e.dDurationMs : 2500;
                    var prev = chunks.length ? chunks[chunks.length - 1] : null;
                    if (prev && prev.wWinId === e.wWinId && prev.text.length < 38 && (prev.text.length + 1 + text.length) <= 80 &&
                        (startMs - prev.tStartMs) < 3800 && (startMs - (prev.tStartMs + prev.dDurationMs)) < 800) {
                        prev.text = prev.text + " " + text;
                        prev.dDurationMs = Math.max(prev.dDurationMs, (startMs + durMs) - prev.tStartMs);
                    } else {
                        chunks.push({
                            tStartMs: startMs,
                            dDurationMs: durMs,
                            wWinId: e.wWinId,
                            wpWinPosId: e.wpWinPosId,
                            wsWinStyleId: e.wsWinStyleId,
                            text: text
                        });
                    }
                }
                if (!chunks.length) return body;
                var newEvents = setupEvents.slice();
                for (var cIdx = 0; cIdx < chunks.length; cIdx++) {
                    var c = chunks[cIdx];
                    var next = chunks[cIdx + 1];
                    var d = c.dDurationMs;
                    if (next && c.tStartMs + d > next.tStartMs) {
                        d = Math.max(200, next.tStartMs - c.tStartMs);
                    }
                    var outEv = {
                        tStartMs: c.tStartMs,
                        dDurationMs: d,
                        segs: [{ utf8: c.text }]
                    };
                    if (typeof c.wWinId === "number") outEv.wWinId = c.wWinId;
                    if (typeof c.wpWinPosId === "number") outEv.wpWinPosId = c.wpWinPosId;
                    if (typeof c.wsWinStyleId === "number") outEv.wsWinStyleId = c.wsWinStyleId;
                    newEvents.push(outEv);
                }
                data.events = newEvents;
                return JSON.stringify(data);
            } catch (err) {
                return body;
            }
        }
        // SRV3 / XML timedtext: remove word-by-word <s t="..."> timing wrappers inside <p>
        if ((trimmed.indexOf("<timedtext") === 0 || trimmed.indexOf("<?xml") === 0) && body.indexOf("<s") !== -1) {
            return body.replace(/<s\b[^>]*>/g, "").replace(/<\/s>/g, "");
        }
        return body;
    }

    // Hook XMLHttpRequest
    if (OrigXHR && origOpen && origSend) {
        OrigXHR.prototype.open = function (method, url) {
            if (!this._birdyBypass) {
                try {
                    this._birdyUrl = typeof url === "string" ? url : String(url || "");
                    this._birdyAborted = false;
                } catch (e) {}
            }
            return origOpen.apply(this, arguments);
        };

        if (origAbort) {
            OrigXHR.prototype.abort = function () {
                this._birdyAborted = true;
                return origAbort.apply(this, arguments);
            };
        }

        OrigXHR.prototype.send = function () {
            if (this._birdyBypass) {
                return origSend.apply(this, arguments);
            }
            var self = this;
            var url = self._birdyUrl || "";
            if (isTimedtextUrl(url)) {
                var tlang = getParam(url, "tlang");
                if (tlang) {
                    resolveTranslatedTimedtext(url, function (status, body, contentType) {
                        var out = status === 200 ? groupAutoCaptionsBody(body) : body;
                        fulfillXhr(self, status, out, contentType);
                    });
                    return;
                } else if (isChunkableRequest(url)) {
                    fetchRawInternal(url, function (status, body) {
                        var fmt = getParam(url, "fmt") || "json3";
                        if (status === 200 && isValidTimedtext(body)) {
                            cacheBaseTrack(url, body, fmt);
                            body = groupAutoCaptionsBody(body);
                        }
                        fulfillXhr(self, status, body, detectContentType(body, fmt));
                    });
                    return;
                } else {
                    self.addEventListener("load", function () {
                        try {
                            if (self.status === 200 && isValidTimedtext(self.responseText)) {
                                var vid = getParam(url, "v");
                                var fmt = getParam(url, "fmt") || "json3";
                                if (cacheBaseTrack(url, self.responseText, fmt)) {
                                    youtv.report("captions-tx: cached base vid=" + vid + " fmt=" + fmt + " len=" + self.responseText.length);
                                }
                            }
                        } catch (e) {}
                    });
                }
            }
            return origSend.apply(this, arguments);
        };
    }

    // Hook window.fetch
    if (origFetch) {
        window.fetch = function (input, init) {
            var url = typeof input === "string" ? input : (input && input.url ? input.url : "");
            if (isTimedtextUrl(url)) {
                var tlang = getParam(url, "tlang");
                if (tlang) {
                    return new Promise(function (resolve) {
                        resolveTranslatedTimedtext(url, function (status, body, contentType) {
                            var out = status === 200 ? groupAutoCaptionsBody(body) : body;
                            resolve(new Response(out, {
                                status: status,
                                statusText: status === 200 ? "OK" : "Error",
                                headers: { "Content-Type": contentType }
                            }));
                        });
                    });
                } else if (isChunkableRequest(url)) {
                    return origFetch.apply(this, arguments).then(function (res) {
                        if (!res || !res.ok) return res;
                        var fmt = getParam(url, "fmt") || "json3";
                        return res.text().then(function (txt) {
                            if (isValidTimedtext(txt)) {
                                cacheBaseTrack(url, txt, fmt);
                                txt = groupAutoCaptionsBody(txt);
                            }
                            return new Response(txt, {
                                status: res.status,
                                statusText: res.statusText,
                                headers: { "Content-Type": detectContentType(txt, fmt) }
                            });
                        });
                    });
                } else {
                    return origFetch.apply(this, arguments).then(function (res) {
                        try {
                            if (res && res.ok && typeof res.clone === "function") {
                                res.clone().text().then(function (txt) {
                                    if (isValidTimedtext(txt)) {
                                        var vid = getParam(url, "v");
                                        var fmt = getParam(url, "fmt") || "json3";
                                        if (cacheBaseTrack(url, txt, fmt)) {
                                            youtv.report("captions-tx: cached base (fetch) vid=" + vid + " fmt=" + fmt + " len=" + txt.length);
                                        }
                                    }
                                }).catch(function () {});
                            }
                        } catch (e) {}
                        return res;
                    });
                }
            }
            return origFetch.apply(this, arguments);
        };
    }
})();
