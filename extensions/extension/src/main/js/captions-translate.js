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
    var MAX_CONCURRENT_TX = 6;
    var FIRST_CHUNK_SENTENCES = 10;
    var MAX_SENTENCES_PER_CHUNK = 40;
    var MAX_CHARS_PER_CHUNK = 3600;
    var NATIVE_BLOCK_TTL_MS = 10 * 60 * 1000;

    var END_PUNCT_RE = /[.!?؟。！？]["'”’)\]]*$/;
    var XML_CUE_RE = /(<(?:text|p)\b[^>]*>)([\s\S]*?)(<\/(?:text|p)>)/g;
    var HTML_TAG_RE = /<[^>]+>/g;
    var NUM_ENTITY_RE = /&#(\d+);/g;
    var MULTI_SPACE_RE = /[\r\n\s]+/g;
    var STRIP_CR_RE = /\r/g;
    var MULTI_NL_RE = /\n+/g;

    var paramGetCache = Object.create(null);
    var paramStripCache = Object.create(null);

    var nativeBlockedUntil = 0;

    var baseCache = Object.create(null);
    var baseOrder = [];
    var transCache = Object.create(null);
    var transOrder = [];
    var inflightTrans = Object.create(null);
    var inflightBase = Object.create(null);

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
        if (url.indexOf("?") === -1) return "";
        var re = paramGetCache[name];
        if (!re) {
            re = new RegExp("[?&]" + name + "=([^&#]*)");
            paramGetCache[name] = re;
        }
        var m = re.exec(url);
        if (!m) return "";
        var raw = m[1];
        return raw.indexOf("%") !== -1 || raw.indexOf("+") !== -1
            ? decodeURIComponent(raw.replace(/\+/g, " "))
            : raw;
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
        if (typeof body !== "string" || body.length < 10) return false;
        var i = 0;
        var len = body.length;
        while (i < len && body.charCodeAt(i) <= 32) i++;
        if (len - i < 10) return false;
        var first = body.charCodeAt(i);
        if (first === 123) return body.indexOf("\"events\"", i) !== -1;
        if (first === 60) {
            return body.startsWith("<transcript", i) ||
                body.startsWith("<timedtext", i) ||
                body.startsWith("<?xml", i);
        }
        if (first === 87) return body.startsWith("WEBVTT", i);
        return false;
    }

    function detectContentType(body, fmt) {
        if (fmt === "json3") return "application/json; charset=UTF-8";
        if (fmt === "vtt") return "text/vtt; charset=UTF-8";
        if (body) {
            var i = 0;
            var len = body.length;
            while (i < len && body.charCodeAt(i) <= 32) i++;
            var first = body.charCodeAt(i);
            if (first === 123) return "application/json; charset=UTF-8";
            if (first === 87 && body.startsWith("WEBVTT", i)) return "text/vtt; charset=UTF-8";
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

    function replaceNumEntity(_, n) {
        return String.fromCharCode(parseInt(n, 10));
    }

    function decodeXmlEntities(s) {
        if (!s || s.indexOf("&") === -1) return s || "";
        return s
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, "\"")
            .replace(/&#39;/g, "'")
            .replace(NUM_ENTITY_RE, replaceNumEntity);
    }

    function encodeXmlEntities(s) {
        if (!s) return "";
        return String(s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function parseJsonSafe(raw) {
        return typeof youtv.rawParse === "function" ? youtv.rawParse(raw) : JSON.parse(raw);
    }

    function extractTranslatedText(body) {
        if (!body) return "";
        try {
            var parsed = parseJsonSafe(body);
            if (!Array.isArray(parsed) || !parsed.length) return "";
            var p0 = parsed[0];
            if (typeof p0 === "string") return p0;
            if (Array.isArray(p0)) {
                if (typeof p0[0] === "string") return p0[0];
                var parts = [];
                for (var k = 0, n = p0.length; k < n; k++) {
                    var seg = p0[k];
                    if (seg && typeof seg[0] === "string") parts.push(seg[0]);
                }
                return parts.join("");
            }
        } catch (e) {}
        return "";
    }

    function distributeProportionally(fullText, origLines) {
        var count = origLines.length;
        if (count <= 1) return [fullText.trim()];
        var flat = fullText.replace(MULTI_SPACE_RE, " ").trim();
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
            var origLen = origLines[j].length;
            accumOrig += origLen > 1 ? origLen : 1;
            var targetEnd = j === count - 1 ? totalTokens : Math.round((accumOrig / totalOrig) * totalTokens);
            if (targetEnd < cursor) targetEnd = cursor;
            else if (targetEnd > totalTokens) targetEnd = totalTokens;
            var slice = tokens.slice(cursor, targetEnd).join(sep).trim();
            out[j] = slice || (j > 0 ? out[j - 1] : flat);
            cursor = targetEnd;
        }
        return out;
    }

    function buildSentenceGroups(cues) {
        var groups = [];
        var cur = null;
        for (var i = 0, n = cues.length; i < n; i++) {
            var cue = cues[i];
            var txt = String(cue.text || "").replace(MULTI_SPACE_RE, " ").trim() || " ";
            var startMs = typeof cue.startMs === "number" ? cue.startMs : -1;
            var endMs = typeof cue.endMs === "number" ? cue.endMs : -1;

            var startNew = !cur ||
                cur.lines.length >= 6 ||
                cur.charLen + txt.length > 180 ||
                END_PUNCT_RE.test(cur.lines[cur.lines.length - 1]) ||
                (startMs >= 0 && cur.lastEndMs >= 0 && (startMs - cur.lastEndMs) >= 900);

            if (startNew) {
                if (cur) {
                    cur.sentence = cur.lines.length === 1 ? cur.lines[0] : cur.lines.join(" ");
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
            cur.sentence = cur.lines.length === 1 ? cur.lines[0] : cur.lines.join(" ");
            groups.push(cur);
        }
        return groups;
    }

    function splitNonEmptyLines(text) {
        var out = [];
        var start = 0;
        var len = text.length;
        while (start <= len) {
            var nl = text.indexOf("\n", start);
            var end = nl === -1 ? len : nl;
            var s = start;
            var e = end;
            while (s < e && text.charCodeAt(s) <= 32) s++;
            while (e > s && text.charCodeAt(e - 1) <= 32) e--;
            if (e > s) out.push(text.slice(s, e));
            if (nl === -1) break;
            start = nl + 1;
        }
        return out;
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
            results[i] = String(cues[i].text || "").replace(MULTI_SPACE_RE, " ").trim() || " ";
        }

        var chunks = [];
        var curGroups = [];
        var curLen = 0;
        for (var g = 0, gn = groups.length; g < gn; g++) {
            var sent = groups[g].sentence;
            var addLen = sent.length + 2;
            var maxSent = chunks.length === 0 ? FIRST_CHUNK_SENTENCES : MAX_SENTENCES_PER_CHUNK;
            if (curGroups.length > 0 && (curGroups.length >= maxSent || curLen + addLen > MAX_CHARS_PER_CHUNK)) {
                chunks.push(curGroups);
                curGroups = [];
                curLen = 0;
            }
            curGroups.push(groups[g]);
            curLen += addLen;
        }
        if (curGroups.length > 0) chunks.push(curGroups);

        var totalChunks = chunks.length;
        var nextChunk = 0;
        var inFlight = 0;
        var finished = 0;
        var failedChunks = 0;
        var useNativeTx = typeof youtv.translate === "function";
        var baseGtxUrl = useNativeTx
            ? ""
            : "https://translate.googleapis.com/translate_a/single?client=gtx&sl=" +
              encodeURIComponent(gtxSrc) + "&tl=" + encodeURIComponent(gtxDst) + "&dt=t&q=";

        function applyGroupTranslation(group, translatedSentence) {
            var idxs = group.indices;
            if (idxs.length === 1) {
                results[idxs[0]] = translatedSentence.trim() || group.lines[0];
                return;
            }
            var parts = distributeProportionally(translatedSentence, group.lines);
            for (var k = 0, kn = idxs.length; k < kn; k++) {
                results[idxs[k]] = parts[k];
            }
        }

        function finishChunk() {
            inFlight--;
            finished++;
            if (finished >= totalChunks) callback(results, totalChunks, failedChunks);
            else pump();
        }

        function runChunk(chunkGroups, attempt) {
            var cLen = chunkGroups.length;
            var sentences = new Array(cLen);
            for (var s = 0; s < cLen; s++) sentences[s] = chunkGroups[s].sentence;
            var q = sentences.join("\n");

            var onResp = function (status, body) {
                var full = status === 200 ? extractTranslatedText(body) : "";
                if (full) {
                    var outSentences = splitNonEmptyLines(full);
                    if (outSentences.length === cLen) {
                        for (var m = 0; m < cLen; m++) {
                            applyGroupTranslation(chunkGroups[m], outSentences[m]);
                        }
                    } else {
                        var distSentences = distributeProportionally(full, sentences);
                        for (var m2 = 0; m2 < cLen; m2++) {
                            applyGroupTranslation(chunkGroups[m2], distSentences[m2]);
                        }
                    }
                    finishChunk();
                } else if (attempt < 1) {
                    setTimeout(function () { runChunk(chunkGroups, attempt + 1); }, 250);
                } else {
                    failedChunks++;
                    finishChunk();
                }
            };

            if (useNativeTx) {
                youtv.translate(langSpec, q, onResp);
            } else {
                youtv.request(baseGtxUrl + encodeURIComponent(q), onResp);
            }
        }

        function pump() {
            while (inFlight < MAX_CONCURRENT_TX && nextChunk < totalChunks) {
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

        var firstChar = trimmed.charCodeAt(0);

        if (firstChar === 123) {
            try {
                var obj = parseJsonSafe(trimmed);
                if (obj && Array.isArray(obj.events)) {
                    var events = obj.events;
                    var targetEvents = [];
                    var cues = [];
                    for (var i = 0, en = events.length; i < en; i++) {
                        var ev = events[i];
                        if (!ev || !Array.isArray(ev.segs)) continue;
                        var segs = ev.segs;
                        var joined = "";
                        if (segs.length === 1) {
                            if (segs[0] && typeof segs[0].utf8 === "string") joined = segs[0].utf8;
                        } else {
                            for (var s = 0, sn = segs.length; s < sn; s++) {
                                if (segs[s] && typeof segs[s].utf8 === "string") {
                                    joined += segs[s].utf8;
                                }
                            }
                        }
                        var norm = joined.replace(STRIP_CR_RE, "").replace(MULTI_NL_RE, " ").trim();
                        if (!norm) continue;
                        var stMs = typeof ev.tStartMs === "number" ? ev.tStartMs : -1;
                        var drMs = typeof ev.dDurationMs === "number" ? ev.dDurationMs : 2500;
                        targetEvents.push(ev);
                        cues.push({ text: norm, startMs: stMs, endMs: stMs >= 0 ? stMs + drMs : -1 });
                    }
                    translateCues(cues, sourceLang, targetLang, function (translated, chunkCount, failedCount) {
                        for (var k = 0, kn = targetEvents.length; k < kn; k++) {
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

        if (firstChar === 60) {
            XML_CUE_RE.lastIndex = 0;
            var parts = [];
            var xmlCues = [];
            var lastIdx = 0;
            var m;
            while ((m = XML_CUE_RE.exec(trimmed)) !== null) {
                parts.push(trimmed.slice(lastIdx, m.index));
                var openTag = m[1];
                var rawInner = m[2];
                var strippedInner = rawInner.indexOf("<") !== -1 ? rawInner.replace(HTML_TAG_RE, "") : rawInner;
                var inner = decodeXmlEntities(strippedInner).trim();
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
                    var out = new Array(parts.length);
                    for (var p = 0, pn = parts.length; p < pn; p++) {
                        var item = parts[p];
                        out[p] = typeof item === "string"
                            ? item
                            : item.open + encodeXmlEntities(translated[item.textIdx]) + item.close;
                    }
                    callback(out.join(""), chunkCount, failedCount);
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

    function getBaseTrack(vid, url, fmt, cb) {
        var cachedBase = vid && baseCache[vid];
        if (cachedBase && cachedBase.raw) {
            putBounded(baseCache, baseOrder, MAX_BASE_CACHE, vid, cachedBase);
            cb(cachedBase.raw);
            return;
        }
        var baseUrl = stripParam(url, "tlang");
        var inflightKey = vid || baseUrl;
        if (hasOwn.call(inflightBase, inflightKey)) {
            inflightBase[inflightKey].push(cb);
            return;
        }
        inflightBase[inflightKey] = [cb];
        fetchRawInternal(baseUrl, function (bStatus, bBody) {
            var waiters = inflightBase[inflightKey] || [];
            delete inflightBase[inflightKey];
            var validBody = (bStatus === 200 && isValidTimedtext(bBody)) ? bBody : null;
            if (validBody) {
                if (vid) putBounded(baseCache, baseOrder, MAX_BASE_CACHE, vid, { raw: validBody, fmt: fmt });
                youtv.report("captions-tx: fetched base on-demand vid=" + vid + " len=" + validBody.length);
            }
            for (var i = 0; i < waiters.length; i++) waiters[i](validBody);
        });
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

        var inflightKey = vid && tlang ? cacheKey : url;
        if (hasOwn.call(inflightTrans, inflightKey)) {
            inflightTrans[inflightKey].push(done);
            return;
        }
        inflightTrans[inflightKey] = [done];

        function finishAll(status, body, contentType) {
            var waiters = inflightTrans[inflightKey] || [];
            delete inflightTrans[inflightKey];
            for (var i = 0; i < waiters.length; i++) {
                waiters[i](status, body, contentType);
            }
        }

        function runFallbackTranslate(origStatus, origBody) {
            getBaseTrack(vid, url, fmt, function (baseRaw) {
                if (!baseRaw) {
                    youtv.report("captions-tx: no base track available for vid=" + vid);
                    finishAll(origStatus || 500, origBody || "", "text/plain");
                    return;
                }
                var started = Date.now();
                translatePayload(baseRaw, srcLang, tlang, function (translated, chunkCount, failedCount) {
                    if (translated && isValidTimedtext(translated)) {
                        if (vid && tlang) putBounded(transCache, transOrder, MAX_TRANS_CACHE, cacheKey, translated);
                        youtv.report("captions-tx: translated " + tlang + " vid=" + vid + " in " + (Date.now() - started) + "ms chunks=" + (chunkCount || 0) + " failed=" + (failedCount || 0) + " len=" + translated.length);
                        finishAll(200, translated, detectContentType(translated, fmt));
                    } else {
                        youtv.report("captions-tx: translation rebuild failed for " + tlang);
                        finishAll(origStatus || 500, origBody || "", "text/plain");
                    }
                });
            });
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
                finishAll(200, body, detectContentType(body, fmt));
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
                try { respVal = parseJsonSafe(body); } catch (e) { respVal = null; }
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
                                    putBounded(baseCache, baseOrder, MAX_BASE_CACHE, vid, { raw: self.responseText, fmt: fmt });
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
                                            putBounded(baseCache, baseOrder, MAX_BASE_CACHE, vid, { raw: txt, fmt: fmt });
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
