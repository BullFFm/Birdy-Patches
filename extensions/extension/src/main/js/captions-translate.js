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
    var MAX_BASE_CACHE = 8;
    var MAX_TRANS_CACHE = 16;
    var MAX_CONCURRENT_TX = 4;
    var MAX_SENTENCES_PER_CHUNK = 35;
    var MAX_CHARS_PER_CHUNK = 3000;
    var NATIVE_BLOCK_TTL_MS = 10 * 60 * 1000;

    var END_PUNCT_RE = /[.!?؟。！？]["'”’)\]]*$/;
    var XML_CUE_RE = /(<(?:text|p)\b[^>]*>)([\s\S]*?)(<\/(?:text|p)>)/g;
    var HTML_TAG_RE = /<[^>]+>/g;
    var NUM_ENTITY_RE = /&#(\d+);/g;

    var paramGetCache = Object.create(null);
    var paramStripCache = Object.create(null);

    var nativeBlockedUntil = 0;

    var baseCache = Object.create(null);
    var baseOrder = [];
    var transCache = Object.create(null);
    var transOrder = [];

    function putBounded(map, order, max, key, val) {
        if (hasOwn.call(map, key)) {
            var idx = order.indexOf(key);
            if (idx !== -1) order.splice(idx, 1);
        }
        order.push(key);
        while (order.length > max) {
            var oldest = order.shift();
            if (oldest !== undefined) delete map[oldest];
        }
        map[key] = val;
    }

    function getParam(url, name) {
        if (!url) return "";
        var re = paramGetCache[name];
        if (!re) {
            re = new RegExp("[?&]" + name + "=([^&#]*)");
            paramGetCache[name] = re;
        }
        var m = re.exec(url);
        return m ? decodeURIComponent(m[1].replace(/\+/g, " ")) : "";
    }

    function stripParam(url, name) {
        if (!url) return "";
        var re = paramStripCache[name];
        if (!re) {
            re = new RegExp("([?&])" + name + "=[^&#]*(&?)", "g");
            paramStripCache[name] = re;
        }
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

    function replaceNumEntity(_, n) {
        return String.fromCharCode(parseInt(n, 10));
    }

    function decodeXmlEntities(s) {
        return String(s || "")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, "\"")
            .replace(/&#39;/g, "'")
            .replace(NUM_ENTITY_RE, replaceNumEntity);
    }

    function encodeXmlEntities(s) {
        return String(s || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function parseJsonSafe(raw) {
        if (typeof youtv.rawParse === "function") return youtv.rawParse(raw);
        return JSON.parse(raw);
    }

    function extractTranslatedText(body) {
        if (!body) return "";
        try {
            var parsed = parseJsonSafe(body);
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

    function distributeProportionally(fullText, origLines) {
        var count = origLines.length;
        if (count <= 1) return [fullText.trim()];
        var flat = fullText.replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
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
        var out = [];
        var cursor = 0;
        var accumOrig = 0;

        for (var j = 0; j < count; j++) {
            var origLen = origLines[j].length;
            accumOrig += origLen > 1 ? origLen : 1;
            var targetEnd = j === count - 1 ? totalTokens : Math.round((accumOrig / totalOrig) * totalTokens);
            if (targetEnd < cursor) targetEnd = cursor;
            if (targetEnd > totalTokens) targetEnd = totalTokens;
            var slice = tokens.slice(cursor, targetEnd).join(sep).trim();
            out.push(slice || (j > 0 ? out[j - 1] : flat));
            cursor = targetEnd;
        }
        return out;
    }

    function buildSentenceGroups(cues) {
        var groups = [];
        var cur = null;
        for (var i = 0; i < cues.length; i++) {
            var cue = cues[i];
            var txt = String(cue.text || "").replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim() || " ";
            var startMs = typeof cue.startMs === "number" ? cue.startMs : -1;
            var endMs = typeof cue.endMs === "number" ? cue.endMs : -1;

            var startNew = false;
            if (!cur) {
                startNew = true;
            } else if (cur.lines.length >= 6 || cur.charLen + txt.length > 180) {
                startNew = true;
            } else if (END_PUNCT_RE.test(cur.lines[cur.lines.length - 1])) {
                startNew = true;
            } else if (startMs >= 0 && cur.lastEndMs >= 0 && (startMs - cur.lastEndMs) >= 900) {
                startNew = true;
            }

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

    function splitNonEmptyLines(text) {
        var rawLines = text.split("\n");
        var out = [];
        for (var i = 0; i < rawLines.length; i++) {
            var line = rawLines[i].trim();
            if (line.length > 0) out.push(line);
        }
        return out;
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

        var results = new Array(cues.length);
        for (var i = 0; i < cues.length; i++) {
            results[i] = String(cues[i].text || "").replace(/\r?\n/g, " ").trim() || " ";
        }

        // Partition sentence groups into POST chunks
        var chunks = [];
        var curGroups = [];
        var curLen = 0;
        for (var g = 0; g < groups.length; g++) {
            var sent = groups[g].sentence;
            var addLen = sent.length + 2;
            if (curGroups.length > 0 && (curGroups.length >= MAX_SENTENCES_PER_CHUNK || curLen + addLen > MAX_CHARS_PER_CHUNK)) {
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

        function finishChunk() {
            inFlight--;
            finished++;
            if (finished >= chunks.length) callback(results, chunks.length, failedChunks);
            else pump();
        }

        function runChunk(chunkGroups, attempt) {
            var sentences = new Array(chunkGroups.length);
            for (var s = 0; s < chunkGroups.length; s++) sentences[s] = chunkGroups[s].sentence;
            var q = sentences.join("\n");

            var onResp = function (status, body) {
                var full = status === 200 ? extractTranslatedText(body) : "";
                if (full) {
                    var outSentences = splitNonEmptyLines(full);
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
                    finishChunk();
                } else if (attempt < 1) {
                    setTimeout(function () { runChunk(chunkGroups, attempt + 1); }, 350);
                } else {
                    failedChunks++;
                    finishChunk();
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
                var obj = parseJsonSafe(trimmed);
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
                        var norm = joined.replace(/\r/g, "").replace(/\n+/g, " ").trim();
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
            XML_CUE_RE.lastIndex = 0;
            var parts = [];
            var xmlCues = [];
            var lastIdx = 0;
            var m;
            while ((m = XML_CUE_RE.exec(trimmed)) !== null) {
                parts.push(trimmed.slice(lastIdx, m.index));
                var openTag = m[1];
                var inner = decodeXmlEntities(m[2].replace(HTML_TAG_RE, "")).trim();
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
        var srcLang = getParam(url, "lang") || "auto";
        var tlang = getParam(url, "tlang");
        var fmt = getParam(url, "fmt") || "json3";
        var cacheKey = vid + ":" + tlang + ":" + fmt;

        if (vid && tlang && hasOwn.call(transCache, cacheKey)) {
            var cachedBody = transCache[cacheKey];
            putBounded(transCache, transOrder, MAX_TRANS_CACHE, cacheKey, cachedBody);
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

            var cachedBase = vid && baseCache[vid];
            if (cachedBase && cachedBase.raw) {
                putBounded(baseCache, baseOrder, MAX_BASE_CACHE, vid, cachedBase);
                runTranslate(cachedBase.raw);
            } else {
                var baseUrl = stripParam(url, "tlang");
                fetchRawInternal(baseUrl, function (bStatus, bBody) {
                    if (bStatus === 200 && isValidTimedtext(bBody)) {
                        if (vid) putBounded(baseCache, baseOrder, MAX_BASE_CACHE, vid, { raw: bBody, fmt: fmt });
                        youtv.report("captions-tx: fetched base on-demand vid=" + vid + " len=" + bBody.length);
                        runTranslate(bBody);
                    } else {
                        runTranslate(null);
                    }
                });
            }
        }

        // If YouTube recently rate-limited timedtext with 429, skip the wasted round-trip
