// DeArrow: replaces clickbait YouTube titles and thumbnails with community-submitted
// alternatives from https://sponsor.ajay.app/api/branding and https://dearrow-thumb.ajay.app.
// Supports optional title/thumbnail DeArrow icons and automatic title cleanup.
(function () {
    if (!window.youtv || !youtv.request) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;
    var VID_RE = /^[A-Za-z0-9_-]{11}$/;
    var VI_PATH_RE = /\/vi\/([A-Za-z0-9_-]{11})\//;
    var VIDEO_RENDERER_KEYS = ["gridVideoRenderer", "videoRenderer", "compactVideoRenderer", "playlistVideoRenderer"];
    var DEARROW_MARKERS = ["tileRenderer", "gridVideoRenderer", "videoRenderer", "compactVideoRenderer", "playlistVideoRenderer", "videoDetails"];

    var feature = youtv.feature({
        id: "dearrow",
        nameKey: "feature.dearrow.name",
        summaryKey: "feature.dearrow.summary",
        defaultEnabled: false,
        settings: [
            { key: "titles", titleKey: "dearrow.titles.title", summaryKey: "dearrow.titles.summary", default: true },
            { key: "thumbnails", titleKey: "dearrow.thumbnails.title", summaryKey: "dearrow.thumbnails.summary", default: true },
            { key: "show_title_icon", titleKey: "dearrow.show_title_icon.title", summaryKey: "dearrow.show_title_icon.summary", default: true },
            { key: "show_thumb_icon", titleKey: "dearrow.show_thumb_icon.title", summaryKey: "dearrow.show_thumb_icon.summary", default: true },
            { key: "cleanup_titles", titleKey: "dearrow.cleanup_titles.title", summaryKey: "dearrow.cleanup_titles.summary", default: false }
        ],
        onResponse: onApiResponse
    });
    if (!feature) return;

    // ---- Styles for DeArrow thumbnail badge ---------------------------------------------------
    try {
        if (typeof CSSStyleSheet !== "undefined" && document && document.adoptedStyleSheets) {
            var sheet = new CSSStyleSheet();
            sheet.replaceSync(
                ".birdy-da-thumb-badge {" +
                " position: absolute; top: 8px; left: 8px; z-index: 5; pointer-events: none;" +
                " display: flex; align-items: center; justify-content: center;" +
                " width: 22px; height: 22px; border-radius: 6px;" +
                " background: rgba(0, 0, 0, 0.78); border: 1px solid rgba(255, 255, 255, 0.25);" +
                " box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5); }" +
                ".birdy-da-thumb-badge svg { width: 14px; height: 14px; }"
            );
            document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
        }
    } catch (e) {}

    // ---- Title Cleanup ------------------------------------------------------------------------
    var ACRONYMS = {
        TV: 1, HD: 1, FHD: 1, UHD: 1, "4K": 1, "8K": 1, PC: 1, PS4: 1, PS5: 1,
        AI: 1, VR: 1, AR: 1, USA: 1, UK: 1, EU: 1, FPS: 1, DLC: 1, RPG: 1,
        GTA: 1, NBA: 1, NFL: 1, UFC: 1, F1: 1, RTX: 1, CPU: 1, GPU: 1, RAM: 1,
        SSD: 1, USB: 1, DIY: 1, ASMR: 1, POV: 1, OST: 1, MV: 1, IOS: 1, OS: 1,
        LED: 1, OLED: 1, AMOLED: 1, HDR: 1, HDMI: 1, NASA: 1, FBI: 1, CIA: 1
    };

    var SMALL_WORDS = {
        a: 1, an: 1, and: 1, as: 1, at: 1, but: 1, by: 1, for: 1, from: 1,
        in: 1, into: 1, nor: 1, of: 1, on: 1, or: 1, over: 1, the: 1, to: 1,
        vs: 1, with: 1
    };

    var WS_RE = /\s+/g;
    var BANG_RE = /!{2,}/g;
    var QMARK_RE = /\?{2,}/g;
    var PUNCT_REPEAT_RE = /([!?])\1+/g;
    var TRIM_NON_WORD_RE = /^[^A-Za-z0-9\u0400-\u04FF]+|[^A-Za-z0-9\u0400-\u04FF]+$/g;

    function cleanUpTitle(raw) {
        if (!raw || typeof raw !== "string") return raw;
        var s = raw.replace(WS_RE, " ").trim();
        s = s.replace(BANG_RE, "!").replace(QMARK_RE, "?").replace(PUNCT_REPEAT_RE, "$1");
        var totalLetters = 0;
        var upper = 0;
        for (var i = 0; i < s.length; i++) {
            var ch = s.charAt(i);
            var lo = ch.toLowerCase();
            var up = ch.toUpperCase();
            if (lo !== up) {
                totalLetters++;
                if (ch === up) upper++;
            }
        }
        if (totalLetters < 4) return s;
        var mostlyUpper = (upper / totalLetters) > 0.55;
        var words = s.split(" ");
        var changed = false;
        for (var w = 0; w < words.length; w++) {
            var word = words[w];
            var bare = word.replace(TRIM_NON_WORD_RE, "");
            if (!bare) continue;
            var bareUpper = bare.toUpperCase();
            if (ACRONYMS[bareUpper]) continue;
            var bareLower = bare.toLowerCase();
            var isAllUpper = bare.length >= 2 && bare === bareUpper && bare !== bareLower;
            if (mostlyUpper || (isAllUpper && bare.length >= 4)) {
                changed = true;
                var lower = word.toLowerCase();
                if (w > 0 && w < words.length - 1 && SMALL_WORDS[bareLower]) {
                    words[w] = lower;
                } else {
                    words[w] = lower.replace(/[^\s\W\d_]/, function (c) { return c.toUpperCase(); });
                }
            }
        }
        return changed ? words.join(" ") : s;
    }

    // ---- Branding Cache & Queue ---------------------------------------------------------------
    var CACHE_TTL = 10 * 60 * 1000;
    var MAX_CACHE = 200;
    var MAX_CONCURRENT = 5;

    var brandingCache = new Map(); // videoId -> { time, title, thumbUrl }
    var inFlight = new Map();      // videoId -> [callbacks]
    var thumbDataCache = new Map(); // thumbUrl -> { time, dataUrl }
    var thumbInFlight = new Map();  // thumbUrl -> [callbacks]
    var MAX_THUMB_CACHE = 80;
    var queue = [];
    var activeRequests = 0;

    var appliedThumbs = new Map();
    var MAX_APPLIED_THUMBS = 120;

    function parseBranding(videoId, body) {
        var data;
        try { data = youtv.rawParse(body); } catch (e) { return null; }
        if (!data || typeof data !== "object") return null;

        var title = null;
        if (isArray(data.titles) && data.titles.length > 0) {
            for (var i = 0; i < data.titles.length; i++) {
                var t = data.titles[i];
                if (!t || (typeof t.votes === "number" && t.votes < 0 && !t.locked)) continue;
                if (t.original) break;
                if (typeof t.title === "string" && t.title.trim()) {
                    title = t.title.trim();
                    break;
                }
            }
        }

        var thumbUrl = null;
        if (isArray(data.thumbnails) && data.thumbnails.length > 0) {
            for (var j = 0; j < data.thumbnails.length; j++) {
                var th = data.thumbnails[j];
                if (!th || (typeof th.votes === "number" && th.votes < 0 && !th.locked)) continue;
                if (th.original) break;
                if (typeof th.timestamp === "number" && isFinite(th.timestamp)) {
                    thumbUrl = "https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=" +
                        videoId + "&time=" + th.timestamp;
                    break;
                }
            }
        }

        return { time: Date.now(), title: title, thumbUrl: thumbUrl };
    }

    function pumpQueue() {
        while (activeRequests < MAX_CONCURRENT && queue.length > 0) {
            var videoId = queue.shift();
            startFetch(videoId);
        }
    }

    function startFetch(videoId) {
        activeRequests++;
        var url = "https://sponsor.ajay.app/api/branding?videoID=" + videoId;
        youtv.request(url, function (status, body) {
            activeRequests = Math.max(0, activeRequests - 1);
            var entry = null;
            if (status === 200) {
                entry = parseBranding(videoId, body);
            } else if (status === 404) {
                entry = { time: Date.now(), title: null, thumbUrl: null };
            }
            if (entry) {
                if (!brandingCache.has(videoId) && brandingCache.size >= MAX_CACHE) {
                    brandingCache.delete(brandingCache.keys().next().value);
                }
                brandingCache.set(videoId, entry);
            }
            var cbs = inFlight.get(videoId) || [];
            inFlight.delete(videoId);
            for (var i = 0; i < cbs.length; i++) {
                try { cbs[i](entry); } catch (e) {}
            }
            pumpQueue();
        });
    }

    function fetchBranding(videoId, callback) {
        var cached = brandingCache.get(videoId);
        if (cached && (Date.now() - cached.time) < CACHE_TTL) {
            callback(cached);
            return;
        }
        if (cached) brandingCache.delete(videoId);

        if (inFlight.has(videoId)) {
            inFlight.get(videoId).push(callback);
            return;
        }
        inFlight.set(videoId, [callback]);
        queue.push(videoId);
        pumpQueue();
    }

    // ---- Applying Title / Thumbnail to JSON Renderers -----------------------------------------
    function setTitleText(titleObj, newText) {
        if (!titleObj || typeof titleObj !== "object" || !newText) return;
        if (typeof titleObj.simpleText === "string") {
            titleObj.simpleText = newText;
        }
        if (isArray(titleObj.runs) && titleObj.runs.length > 0) {
            titleObj.runs[0].text = newText;
            if (titleObj.runs.length > 1) titleObj.runs.length = 1;
        }
    }

    function getTitleText(titleObj) {
        if (!titleObj || typeof titleObj !== "object") return "";
        if (typeof titleObj.simpleText === "string") return titleObj.simpleText;
        if (isArray(titleObj.runs)) {
            var out = "";
            for (var i = 0; i < titleObj.runs.length; i++) {
                if (titleObj.runs[i] && typeof titleObj.runs[i].text === "string") {
                    out += titleObj.runs[i].text;
                }
            }
            return out;
        }
        return "";
    }

    function applyToTarget(target, entry, opts) {
        var useTitles = opts.useTitles;
        var useThumbs = opts.useThumbs;
        var showTitleIcon = opts.showTitleIcon;
        var doCleanup = opts.doCleanup;

        if (useTitles && entry && entry.title) {
            var finalTitle = doCleanup ? cleanUpTitle(entry.title) : entry.title;
            var displayTitle = showTitleIcon ? ("\u25B8 " + finalTitle) : finalTitle;
            if (target.titleObj) setTitleText(target.titleObj, displayTitle);
            if (target.videoDetails && typeof target.videoDetails.title === "string") {
                target.videoDetails.title = displayTitle;
            }
        } else if (doCleanup) {
            if (target.titleObj) {
                var orig = getTitleText(target.titleObj);
                var cleaned = cleanUpTitle(orig);
                if (cleaned && cleaned !== orig) setTitleText(target.titleObj, cleaned);
            }
            if (target.videoDetails && typeof target.videoDetails.title === "string") {
                target.videoDetails.title = cleanUpTitle(target.videoDetails.title);
            }
        }

        if (useThumbs && entry && entry.thumbUrl) {
            fetchThumbDataUrl(entry.thumbUrl, function (dataUrl) {
                if (!dataUrl) return;
                if (target.thumbObj && isArray(target.thumbObj.thumbnails)) {
                    target.thumbObj.thumbnails = [
                        { url: dataUrl, width: 1280, height: 720 }
                    ];
                }
                appliedThumbs.delete(target.videoId);
                appliedThumbs.set(target.videoId, dataUrl);
                if (appliedThumbs.size > MAX_APPLIED_THUMBS) appliedThumbs.delete(appliedThumbs.keys().next().value);
                scheduleDomThumbSync();
            });
        }
    }

    function fetchThumbDataUrl(thumbUrl, callback) {
        var cached = thumbDataCache.get(thumbUrl);
        if (cached && (Date.now() - cached.time) < CACHE_TTL) {
            callback(cached.dataUrl);
            return;
        }
        if (cached) thumbDataCache.delete(thumbUrl);

        if (thumbInFlight.has(thumbUrl)) {
            thumbInFlight.get(thumbUrl).push(callback);
            return;
        }
        thumbInFlight.set(thumbUrl, [callback]);
        youtv.request(thumbUrl, function (status, body) {
            var dataUrl = (status === 200 && typeof body === "string" && body.indexOf("data:image/") === 0) ? body : null;
            if (dataUrl) {
                if (!thumbDataCache.has(thumbUrl) && thumbDataCache.size >= MAX_THUMB_CACHE) {
                    thumbDataCache.delete(thumbDataCache.keys().next().value);
                }
                thumbDataCache.set(thumbUrl, { time: Date.now(), dataUrl: dataUrl });
            }
            var cbs = thumbInFlight.get(thumbUrl) || [];
            thumbInFlight.delete(thumbUrl);
            for (var i = 0; i < cbs.length; i++) {
                try { cbs[i](dataUrl); } catch (e) {}
            }
        });
    }

    function collectTargets(node, depth, out) {
        if (!node || typeof node !== "object" || depth > 25) return out;
        if (isArray(node)) {
            for (var i = 0; i < node.length; i++) collectTargets(node[i], depth + 1, out);
            return out;
        }

        if (node.tileRenderer && typeof node.tileRenderer.contentId === "string") {
            var tr = node.tileRenderer;
            if (VID_RE.test(tr.contentId)) {
                var meta = tr.metadata && tr.metadata.tileMetadataRenderer;
                var hdr = tr.header && tr.header.tileHeaderRenderer;
                out.push({
                    videoId: tr.contentId,
                    titleObj: meta && meta.title,
                    thumbObj: hdr && hdr.thumbnail
                });
            }
        }

        for (var k = 0; k < VIDEO_RENDERER_KEYS.length; k++) {
            var vr = node[VIDEO_RENDERER_KEYS[k]];
            if (vr && typeof vr.videoId === "string" && VID_RE.test(vr.videoId)) {
                out.push({
                    videoId: vr.videoId,
                    titleObj: vr.title,
                    thumbObj: vr.thumbnail
                });
            }
        }

        if (node.videoDetails && typeof node.videoDetails.videoId === "string" && VID_RE.test(node.videoDetails.videoId)) {
            out.push({
                videoId: node.videoDetails.videoId,
                videoDetails: node.videoDetails,
                thumbObj: node.videoDetails.thumbnail
            });
        }

        for (var prop in node) {
            if (hasOwn.call(node, prop)) {
                var val = node[prop];
                if (val && typeof val === "object") collectTargets(val, depth + 1, out);
            }
        }
        return out;
    }

    function onApiResponse(response, settings, text) {
        if (!youtv.mentions(text, DEARROW_MARKERS)) return;

        var targets = collectTargets(response, 0, []);
        if (!targets.length) return;

        var opts = {
            useTitles: settings.get("titles") !== false,
            useThumbs: settings.get("thumbnails") !== false,
            showTitleIcon: settings.get("show_title_icon") !== false,
            doCleanup: settings.get("cleanup_titles") === true
        };
        var needBranding = opts.useTitles || opts.useThumbs;

        for (var i = 0; i < targets.length; i++) {
            var target = targets[i];
            if (opts.doCleanup) applyToTarget(target, null, opts);
            if (!needBranding) continue;
            (function (t) {
                fetchBranding(t.videoId, function (entry) {
                    if (entry && (entry.title || entry.thumbUrl)) {
                        applyToTarget(t, entry, opts);
                    }
                });
            })(target);
        }
    }

    // ---- DOM Sync for Thumbnail Replacement & DeArrow Thumbnail Badge -------------------------
    var badgeTemplate = null;
    function createDeArrowBadge() {
        if (!badgeTemplate) {
            var badge = document.createElement("div");
            badge.className = "birdy-da-thumb-badge";
            if (typeof document.createElementNS === "function") {
                var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                svg.setAttribute("viewBox", "0 0 24 24");
                svg.setAttribute("fill", "none");
                svg.setAttribute("stroke", "#3ea6ff");
                svg.setAttribute("stroke-width", "2.4");
                svg.setAttribute("stroke-linecap", "round");
                svg.setAttribute("stroke-linejoin", "round");
                var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
                p.setAttribute("d", "M5 12h14m-6-6 6 6-6 6");
                svg.appendChild(p);
                badge.appendChild(svg);
            }
            badgeTemplate = badge;
        }
        return badgeTemplate.cloneNode(true);
    }

    function attachThumbBadge(container) {
        if (!container || container._birdyDaBadged) return;
        if (container.querySelector && container.querySelector(".birdy-da-thumb-badge")) {
            container._birdyDaBadged = true;
            return;
        }
        try {
            if (container.style && (!container.style.position || container.style.position === "static")) {
                container.style.position = "relative";
            }
            container.appendChild(createDeArrowBadge());
            container._birdyDaBadged = true;
        } catch (e) {}
    }

    var scheduledSync = 0;
    function scheduleDomThumbSync() {
        if (scheduledSync) return;
        scheduledSync = setTimeout(function () {
            scheduledSync = 0;
            syncDomThumbnails();
        }, 80);
    }

    function syncDomThumbnails() {
        if (!appliedThumbs.size || typeof document === "undefined" || document.hidden) return;
        if (!feature.enabled()) return;
        var useThumbs = feature.settings.get("thumbnails") !== false;
        var showThumbIcon = feature.settings.get("show_thumb_icon") !== false;
        if (!useThumbs) return;

        var imgs = document.getElementsByTagName ? document.getElementsByTagName("img") : [];
        for (var i = 0; i < imgs.length; i++) {
            var img = imgs[i];
            var src = img.getAttribute("src") || "";
            if (!src) continue;
            var vid = img._birdyDaVid || "";
            var isData = src.lastIndexOf("data:", 0) === 0;
            if (!isData && src.indexOf("/vi/") !== -1) {
                var m = VI_PATH_RE.exec(src);
                if (m) vid = m[1];
            }
            if (!vid) continue;
            var dataUrl = appliedThumbs.get(vid);
            if (!dataUrl) continue;

            if (!isData || img._birdyDaVid !== vid) {
                img.setAttribute("src", dataUrl);
                img._birdyDaVid = vid;
            }
            if (showThumbIcon && img.parentElement) attachThumbBadge(img.parentElement);
        }

        if (document.getElementsByTagName) {
            var bgEls = document.getElementsByTagName("ytlr-thumbnail-details");
            for (var j = 0; j < bgEls.length; j++) {
                var el = bgEls[j];
                var bg = (el.style && el.style.backgroundImage) || "";
                if (!bg) continue;
                var bgVid = el._birdyDaBgVid || "";
                var bgIsOurs = bg.indexOf("data:") !== -1 && bg.indexOf("data:") < 10;
                var bgFromApp = false;
                if (!bgIsOurs && bg.indexOf("/vi/") !== -1) {
                    var bm = VI_PATH_RE.exec(bg);
                    if (bm) { bgVid = bm[1]; bgFromApp = true; }
                }
                if (!bgVid) continue;
                var bgDataUrl = appliedThumbs.get(bgVid);
                if (!bgDataUrl) continue;

                if (bgFromApp || el._birdyDaBgVid !== bgVid) {
                    el.style.backgroundImage = 'url("' + bgDataUrl + '")';
                    el._birdyDaBgVid = bgVid;
                }
                if (showThumbIcon) attachThumbBadge(el);
            }
        }
    }

    if (typeof setInterval === "function") {
        setInterval(syncDomThumbnails, 2500);
    }
})();
