// Native Auto-Translate Captions Interceptor
// Intercepts /api/timedtext requests made by YouTube TV's own native Captions -> Auto-translate menu.
// Caches the video's base captions and, whenever YouTube's /api/timedtext?tlang=... returns 429/Sorry
// or fails, translates the base captions via NetBridge (translate.googleapis.com) and returns the
// exact timedtext format (json3/xml/vtt) seamlessly to YouTube's native subtitle renderer.
(function () {
    if (typeof window === "undefined" || !window.youtv) return;
    if (window._birdyCaptionsTranslateInstalled) return;
    window._birdyCaptionsTranslateInstalled = true;

    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;

    var MAX_BASE_CACHE = 8;
    var MAX_TRANS_CACHE = 16;
    var MAX_CONCURRENT_TX = 6;
    var NATIVE_BLOCK_TTL_MS = 10 * 60 * 1000;

    var nativeBlockedUntil = 0;

    var baseCache = Object.create(null);
    var baseOrder = [];
    var transCache = Object.create(null);
    var transOrder = [];
    var transInFlight = Object.create(null);

    function putBounded(map, order, max, key, val) {
        if (!hasOwn.call(map, key)) {
            order.push(key);
            while (order.length > max) {
                var oldest = order.shift();
                delete map[oldest];
            }
        }
        map[key] = val;
    }

    function getParam(url, name) {
        if (!url) return "";
        var qPos = url.indexOf("?");
        if (qPos === -1) return "";
        var needle = name + "=";
        var nLen = needle.length;
        var pos = qPos + 1;
        var len = url.length;
        while (pos < len) {
            if (url.indexOf(needle, pos) === pos) {
                var end = url.indexOf("&", pos + nLen);
                var hash = url.indexOf("#", pos + nLen);
                if (hash !== -1 && (end === -1 || hash < end)) end = hash;
                var raw = end === -1 ? url.slice(pos + nLen) : url.slice(pos + nLen, end);
                if (!raw) return "";
                try {
                    return raw.indexOf("%") !== -1 || raw.indexOf("+") !== -1
                        ? decodeURIComponent(raw.replace(/\+/g, " "))
                        : raw;
                } catch (e) {
                    return raw;
                }
            }
            var nextAmp = url.indexOf("&", pos);
            if (nextAmp === -1) break;
            pos = nextAmp + 1;
        }
        return "";
    }

    function trackKey(url) {
        return getParam(url, "v") + "|" + getParam(url, "lang") + "|" + getParam(url, "kind") + "|" + (getParam(url, "fmt") || "json3");
    }

    function stripParam(url, name) {
        if (!url) return "";
        var re = new RegExp("([?&])" + name + "=[^&#]*(&?)", "g");
        return url.replace(re, function (_, sep, trailing) {
            if (sep === "?" && trailing === "&") return "?";
            if (sep === "&" && trailing === "&") return "&";
            return "";
        }).replace(/[?&]$/, "");
    }

    function isTimedtextUrl(url) {
        return typeof url === "string" && url.indexOf("/api/timedtext") !== -1;
    }

    function firstNonSpaceIndex(s) {
        var len = s.length;
        for (var i = 0; i < len; i++) {
            var c = s.charCodeAt(i);
            if (c > 32) return i;
        }
        return -1;
    }

    function isValidTimedtext(body) {
        if (typeof body !== "string" || body.length < 10) return false;
        var idx = firstNonSpaceIndex(body);
        if (idx === -1 || body.length - idx < 10) return false;
        var ch = body.charCodeAt(idx);
        if (ch === 123) return body.indexOf('"events"') !== -1;
        if (ch === 60) {
            return body.indexOf("<transcript", idx) === idx ||
                body.indexOf("<timedtext", idx) === idx ||
                body.indexOf("<?xml", idx) === idx;
        }
        return body.indexOf("WEBVTT", idx) === idx;
    }

    function detectContentType(body, fmt) {
        if (fmt === "json3") return "application/json; charset=UTF-8";
        if (fmt === "vtt") return "text/vtt; charset=UTF-8";
        var idx = body ? firstNonSpaceIndex(body) : -1;
        if (idx !== -1) {
            if (body.charCodeAt(idx) === 123) return "application/json; charset=UTF-8";
            if (body.indexOf("WEBVTT", idx) === idx) return "text/vtt; charset=UTF-8";
        }
        return "text/xml; charset=UTF-8";
    }

    function toGtxLang(code) {
        if (!code) return "auto";
        var c = String(code).trim();
        if (c === "zh-Hans") return "zh-CN";
        if (c === "zh-Hant") return "zh-TW";
        if (c === "fil") return "tl";
        var dash = c.indexOf("-");
        if (dash !== -1 && c !== "zh-CN" && c !== "zh-TW") {
            c = c.slice(0, dash);
        }
        return c || "auto";
    }

    var ENTITY_DEC_RE = /&(?:amp|lt|gt|quot|#39|#(\d+));/g;
    var ENTITY_DEC_MAP = {
        "&amp;": "&",
        "&lt;": "<",
        "&gt;": ">",
        "&quot;": '"',
        "&#39;": "'"
    };

    function decodeXmlEntities(s) {
        if (!s || s.indexOf("&") === -1) return String(s || "");
        return String(s).replace(ENTITY_DEC_RE, function (m, num) {
            return num ? String.fromCharCode(parseInt(num, 10)) : (ENTITY_DEC_MAP[m] || m);
        });
    }

    var ENTITY_ENC_RE = /[&<>"']/g;
    var ENTITY_ENC_MAP = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    };

    function encodeXmlEntities(s) {
        if (!s) return "";
        return String(s).replace(ENTITY_ENC_RE, function (ch) {
            return ENTITY_ENC_MAP[ch];
        });
    }

    function extractTranslatedText(body) {
        if (!body) return "";
        try {
            var parsed = youtv.rawParse ? youtv.rawParse(body) : JSON.parse(body);
            if (!isArray(parsed) || !parsed.length) return "";
            var first = parsed[0];
            if (typeof first === "string") return first;
            if (isArray(first)) {
                if (typeof first[0] === "string") return first[0];
                var full = "";
                for (var k = 0; k < first.length; k++) {
                    var seg = first[k];
                    if (seg && typeof seg[0] === "string") full += seg[0];
                }
                return full;
            }
        } catch (e) {}
        return "";
    }

    var CRLF_RE = /\r?\n/g;
    var MULTI_WS_RE = /\s+/g;

    function distributeProportionally(fullText, origLines) {
        var count = origLines.length;
        if (count <= 1) return [fullText.trim()];
        var flat = fullText.replace(CRLF_RE, " ").replace(MULTI_WS_RE, " ").trim();
        if (!flat) return origLines.slice();
        var totalOrig = 0;
        for (var i = 0; i < count; i++) {
            var len = origLines[i].length;
            totalOrig += len > 1 ? len : 1;
        }

        var hasSpaces = flat.indexOf(" ") !== -1;
        var tokens = hasSpaces ? flat.split(" ") : flat.split("");
        var sep = hasSpaces ? " " : "";
        var totalTokens = tokens.length;
        var out = new Array(count);
        var cursor = 0;
        var accumOrig = 0;
        for (var j = 0; j < count; j++) {
            var l = origLines[j].length;
            accumOrig += l > 1 ? l : 1;
            var targetEnd = j === count - 1 ? totalTokens : Math.round((accumOrig / totalOrig) * totalTokens);
            if (targetEnd < cursor) targetEnd = cursor;
            if (targetEnd > totalTokens) targetEnd = totalTokens;
            var slice = tokens.slice(cursor, targetEnd).join(sep).trim();
            out[j] = slice || (j > 0 ? out[j - 1] : flat);
            cursor = targetEnd;
        }
        return out;
    }

    var END_PUNCT_RE = /[.!?؟。！？]["'”’)\]]*$/;

    function buildSentenceGroups(cues) {
        var groups = [];
        var cur = null;
        for (var i = 0; i < cues.length; i++) {
            var cue = cues[i];
            var txt = String(cue.text || "").replace(CRLF_RE, " ").replace(MULTI_WS_RE, " ").trim() || " ";
            var startMs = typeof cue.startMs === "number" ? cue.startMs : -1;
            var endMs = typeof cue.endMs === "number" ? cue.endMs : -1;

            var startNew = !cur ||
                cur.lines.length >= 6 ||
                (cur.charLen + txt.length > 180) ||
                END_PUNCT_RE.test(cur.lines[cur.lines.length - 1]) ||
                (startMs >= 0 && cur.lastEndMs >= 0 && (startMs - cur.lastEndMs) >= 900);

            if (startNew) {
                if (cur) {
                    cur.sentence = cur.lines.join(" ");
                    groups.push(cur);
                }
                cur = { indices: [i], lines: [txt], charLen: txt.length, lastEndMs: endMs, sentence: "" };
            } else {
                cur.indices.push(i);
                cur.lines.push(txt);
                cur.charLen += txt.length + 1;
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
        var cueCount = cues.length;
        if (!cueCount) {
            callback([], 0, 0);
            return;
        }
        var gtxSrc = toGtxLang(sourceLang || "auto");
        var gtxDst = toGtxLang(targetLang);
        var langSpec = gtxSrc + ":" + gtxDst;
        var groups = buildSentenceGroups(cues);

        var results = new Array(cueCount);
        for (var i = 0; i < cueCount; i++) {
            results[i] = String(cues[i].text || "").replace(CRLF_RE, " ").trim() || " ";
        }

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

        // Deduplicate identical sentences (e.g. "[Music]", applause, repeated lines) before batching
        var uniqueSentences = [];
        var groupsBySentence = Object.create(null);
        for (var g = 0; g < groups.length; g++) {
            var sent = groups[g].sentence;
            if (!hasOwn.call(groupsBySentence, sent)) {
                groupsBySentence[sent] = [groups[g]];
                uniqueSentences.push(sent);
            } else {
                groupsBySentence[sent].push(groups[g]);
            }
        }

        var chunks = [];
        var curSents = [];
        var curLen = 0;
        for (var u = 0; u < uniqueSentences.length; u++) {
            var sText = uniqueSentences[u];
            var addLen = sText.length + 2;
            if (curSents.length > 0 && (curSents.length >= 35 || curLen + addLen > 3000)) {
                chunks.push(curSents);
                curSents = [];
                curLen = 0;
            }
            curSents.push(sText);
            curLen += addLen;
        }
        if (curSents.length > 0) chunks.push(curSents);

        var nextChunk = 0;
        var inFlight = 0;
        var finished = 0;
        var failedChunks = 0;

        function applySentenceToAllGroups(srcSentence, translatedSentence) {
            var list = groupsBySentence[srcSentence];
            if (!list) return;
            for (var idx = 0; idx < list.length; idx++) {
                applyGroupTranslation(list[idx], translatedSentence);
            }
        }

        function runChunk(sentences, attempt) {
            var q = sentences.join("\n");

            var onResp = function (status, body) {
                var full = status === 200 ? extractTranslatedText(body) : "";
                if (full) {
                    var rawLines = full.split("\n");
                    var outSentences = [];
                    for (var r = 0; r < rawLines.length; r++) {
                        var tr = rawLines[r].trim();
                        if (tr.length > 0) outSentences.push(tr);
                    }
                    if (outSentences.length === sentences.length) {
                        for (var m = 0; m < sentences.length; m++) {
                            applySentenceToAllGroups(sentences[m], outSentences[m]);
                        }
                    } else {
                        var distSentences = distributeProportionally(full, sentences);
                        for (var m2 = 0; m2 < sentences.length; m2++) {
                            applySentenceToAllGroups(sentences[m2], distSentences[m2]);
                        }
                    }
                    inFlight--;
                    finished++;
                    if (finished >= chunks.length) callback(results, chunks.length, failedChunks);
                    else pump();
                } else if (attempt < 1) {
                    setTimeout(function () { runChunk(sentences, attempt + 1); }, 200);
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

    var CR_RE = /\r/g;
    var NL_MULTI_RE = /\n+/g;
    var TAG_STRIP_RE = /<[^>]+>/g;
    var XML_CUE_RE = /(<(?:text|p)\b[^>]*>)([\s\S]*?)(<\/(?:text|p)>)/g;

    function translatePayload(baseRaw, sourceLang, targetLang, callback) {
        if (!baseRaw) {
            callback(null, 0, 0);
            return;
        }
        var firstIdx = firstNonSpaceIndex(baseRaw);
        if (firstIdx === -1) {
            callback(null, 0, 0);
            return;
        }
        var firstChar = baseRaw.charCodeAt(firstIdx);

        // 1. JSON3 format
        if (firstChar === 123) {
            try {
                var obj = youtv.rawParse ? youtv.rawParse(baseRaw) : JSON.parse(baseRaw);
                if (obj && isArray(obj.events)) {
                    var targetEvents = [];
                    var cues = [];
                    for (var i = 0; i < obj.events.length; i++) {
                        var ev = obj.events[i];
                        if (!ev || !isArray(ev.segs)) continue;
                        var joined = "";
                        for (var s = 0; s < ev.segs.length; s++) {
                            if (ev.segs[s] && typeof ev.segs[s].utf8 === "string") {
                                joined += ev.segs[s].utf8;
                            }
                        }
                        var norm = joined.replace(CR_RE, "").replace(NL_MULTI_RE, " ").trim();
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
        if (firstChar === 60) {
            XML_CUE_RE.lastIndex = 0;
            var parts = [];
            var xmlCues = [];
            var lastIdx = 0;
            var m;
            while ((m = XML_CUE_RE.exec(baseRaw)) !== null) {
                parts.push(baseRaw.slice(lastIdx, m.index));
                var openTag = m[1];
                var inner = decodeXmlEntities(m[2].replace(TAG_STRIP_RE, "")).trim();
                var closeTag = m[3];
                if (inner) {
                    parts.push({ open: openTag, close: closeTag, textIdx: xmlCues.length });
                    xmlCues.push({ text: inner, startMs: -1, endMs: -1 });
                } else {
                    parts.push(m[0]);
                }
                lastIdx = m.index + m[0].length;
            }
            parts.push(baseRaw.slice(lastIdx));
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
        var srcLang = getParam(url, "lang") || "auto";
        var tlang = getParam(url, "tlang");
        var fmt = getParam(url, "fmt") || "json3";
        var tKey = trackKey(url);
        var cacheKey = tKey + "|" + tlang;

        if (vid && tlang && hasOwn.call(transCache, cacheKey)) {
            var cachedBody = transCache[cacheKey];
            var cachedType = detectContentType(cachedBody, fmt);
            youtv.report("captions-tx: cache hit " + tlang + " vid=" + vid);
            setTimeout(function () {
                done(200, cachedBody, cachedType);
            }, 0);
            return;
        }

        if (vid && tlang && hasOwn.call(transInFlight, cacheKey)) {
            transInFlight[cacheKey].push(done);
            return;
        }

        var finish;
        if (vid && tlang) {
            transInFlight[cacheKey] = [done];
            finish = function (status, body, contentType) {
                var waiters = transInFlight[cacheKey] || [];
                delete transInFlight[cacheKey];
                for (var i = 0; i < waiters.length; i++) {
                    try { waiters[i](status, body, contentType); } catch (e) {}
                }
            };
        } else {
            finish = done;
        }

        function runFallbackTranslate(origStatus, origBody) {
            function runTranslate(baseRaw) {
                if (!baseRaw) {
                    youtv.report("captions-tx: no base track available for vid=" + vid);
                    finish(origStatus || 500, origBody || "", "text/plain");
                    return;
                }
                var started = Date.now();
                translatePayload(baseRaw, srcLang, tlang, function (translated, chunkCount, failedCount) {
                    if (translated && isValidTimedtext(translated)) {
                        if (vid && tlang) putBounded(transCache, transOrder, MAX_TRANS_CACHE, cacheKey, translated);
                        youtv.report("captions-tx: translated " + tlang + " vid=" + vid + " in " + (Date.now() - started) + "ms chunks=" + (chunkCount || 0) + " failed=" + (failedCount || 0) + " len=" + translated.length);
                        finish(200, translated, detectContentType(translated, fmt));
                    } else {
                        youtv.report("captions-tx: translation rebuild failed for " + tlang);
                        finish(origStatus || 500, origBody || "", "text/plain");
                    }
                });
            }

            var cachedBase = vid && baseCache[tKey];
            if (cachedBase && cachedBase.raw) {
                runTranslate(cachedBase.raw);
            } else {
                var baseUrl = stripParam(url, "tlang");
                fetchRawInternal(baseUrl, function (bStatus, bBody) {
                    if (bStatus === 200 && isValidTimedtext(bBody)) {
                        if (vid) putBounded(baseCache, baseOrder, MAX_BASE_CACHE, tKey, { raw: bBody, fmt: fmt });
                        youtv.report("captions-tx: fetched base on-demand vid=" + vid + " len=" + bBody.length);
                        runTranslate(bBody);
                    } else {
                        runTranslate(null);
                    }
                });
            }
        }

        if (Date.now() < nativeBlockedUntil) {
            youtv.report("captions-tx: skipping blocked native for " + tlang + " vid=" + vid);
            runFallbackTranslate(429, "");
            return;
        }

        fetchRawInternal(url, function (status, body) {
            if (status === 200 && isValidTimedtext(body)) {
                if (vid && tlang) putBounded(transCache, transOrder, MAX_TRANS_CACHE, cacheKey, body);
                youtv.report("captions-tx: native ok " + tlang + " vid=" + vid + " len=" + body.length);
                finish(200, body, detectContentType(body, fmt));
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
            if (xhr.responseType === "json") {
                try { respVal = youtv.rawParse ? youtv.rawParse(body) : JSON.parse(body); } catch (e) { respVal = null; }
            }
            Object.defineProperty(xhr, "response", { value: respVal, configurable: true });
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
                        fulfillXhr(self, status, body, contentType);
                    });
                    return;
                } else {
                    self.addEventListener("load", function () {
                        try {
                            if (self.status === 200 && isValidTimedtext(self.responseText)) {
                                var vid = getParam(url, "v");
                                var fmt = getParam(url, "fmt") || "json3";
                                if (vid) {
                                    putBounded(baseCache, baseOrder, MAX_BASE_CACHE, trackKey(url), { raw: self.responseText, fmt: fmt });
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
                            resolve(new Response(body, {
                                status: status,
                                statusText: status === 200 ? "OK" : "Error",
                                headers: { "Content-Type": contentType }
                            }));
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
                                        if (vid) {
                                            putBounded(baseCache, baseOrder, MAX_BASE_CACHE, trackKey(url), { raw: txt, fmt: fmt });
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
