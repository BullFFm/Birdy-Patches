// DeArrow: replaces clickbait YouTube titles and thumbnails with community-submitted
// alternatives from https://sponsor.ajay.app/api/branding and https://dearrow-thumb.ajay.app.
// Supports optional title/thumbnail DeArrow icons and automatic title cleanup.
(function () {
    if (!window.youtv || !youtv.request) return;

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

    var VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
    // i.ytimg.com/vi/<id>/... and the WebP form i.ytimg.com/vi_webp/<id>/...
    var THUMB_VIDEO_RE = /\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\//;
    function mentionsThumb(url) { return url.indexOf("/vi/") !== -1 || url.indexOf("/vi_webp/") !== -1; }
    var VIDEO_KEYS = ["gridVideoRenderer", "videoRenderer", "compactVideoRenderer", "playlistVideoRenderer"];
    // One scan of the response text: tile cards, the four video renderers above (the name of each ends in
    // "ideoRenderer"; playlistVideoRenderer was missing from the old list, so a playlist-only response was
    // skipped) and the player's videoDetails.
    var MARKERS = /tileRenderer|[Vv]ideoRenderer|videoDetails/;
    var hasOwn = Object.prototype.hasOwnProperty;
    // Branches response-tree.js does not walk (thumbnails, tracking, ...) hold no video cards either.
    var SKIP = youtv.treeSkipBranches || {};

    // ---- Title Cleanup ------------------------------------------------------------------------
    var ACRONYMS = {
        TV: 1, HD: 1, FHD: 1, UHD: 1, "4K": 1, "8K": 1, PC: 1, PS4: 1, PS5: 1,
        AI: 1, VR: 1, AR: 1, USA: 1, UK: 1, EU: 1, FPS: 1, DLC: 1, RPG: 1,
        GTA: 1, NBA: 1, NFL: 1, UFC: 1, F1: 1, RTX: 1, CPU: 1, GPU: 1, RAM: 1,
        SSD: 1, USB: 1, DIY: 1, ASMR: 1, POV: 1, OST: 1, MV: 1, IOS: 1, OS: 1,
        LED: 1, OLED: 1, AMOLED: 1, HDR: 1, HDMI: 1, NASA: 1, FBI: 1, CIA: 1
    };

    // Cyrillic acronyms that must stay in capitals when a CAPS title is cleaned up.
    var RU_ACRONYMS = ["США", "СССР", "РФ", "ЕС", "ТВ", "ПК", "ИИ", "ФСБ", "МВД", "НАТО", "ООН", "ВДВ", "УЕФА", "ФИФА", "НБА", "ЮАР", "ОАЭ", "ЖКХ", "ДТП"];
    for (var ra = 0; ra < RU_ACRONYMS.length; ra++) ACRONYMS[RU_ACRONYMS[ra]] = 1;

    var SMALL_WORDS = {
        a: 1, an: 1, and: 1, as: 1, at: 1, but: 1, by: 1, for: 1, from: 1,
        in: 1, into: 1, nor: 1, of: 1, on: 1, or: 1, over: 1, the: 1, to: 1,
        vs: 1, with: 1
    };
    // Russian / Ukrainian prepositions and particles: not capitalised inside a title.
    ["и", "в", "во", "на", "с", "со", "к", "ко", "по", "о", "об", "от", "до", "за", "из", "у", "а", "но", "да", "не", "ни",
        "же", "ли", "бы", "для", "при", "про", "над", "под", "без", "або", "що", "та", "із", "від"]
        .forEach(function (word) { SMALL_WORDS[word] = 1; });

    // Letters of any script that has capitals (Latin, Cyrillic, Greek, accented letters): the case changes.
    function isCased(c) { return c.toLowerCase() !== c.toUpperCase(); }
    function isUpperCased(c) { return c !== c.toLowerCase(); }
    function isWordChar(c) { return (c >= "0" && c <= "9") || isCased(c); }
    // The word without the punctuation around it.
    function bareWord(word) {
        var start = 0, end = word.length;
        while (start < end && !isWordChar(word.charAt(start))) start++;
        while (end > start && !isWordChar(word.charAt(end - 1))) end--;
        return word.slice(start, end);
    }
    function hasCased(text) {
        for (var i = 0; i < text.length; i++) if (isCased(text.charAt(i))) return true;
        return false;
    }
    function capitalizeFirst(lower) {
        for (var i = 0; i < lower.length; i++) {
            var c = lower.charAt(i);
            if (isCased(c)) return lower.slice(0, i) + c.toUpperCase() + lower.slice(i + 1);
        }
        return lower;
    }

    function cleanUpTitle(raw) {
        if (!raw || typeof raw !== "string") return raw;
        var s = raw.replace(/\s+/g, " ").trim();
        // Collapse repeated ! or ? spam (e.g. "!!!" -> "!", "?!?" -> "?")
        s = s.replace(/!{2,}/g, "!").replace(/\?{2,}/g, "?").replace(/([!?])\1+/g, "$1");
        // Count uppercase vs lowercase letters
        var letterCount = 0, upper = 0;
        for (var i = 0; i < s.length; i++) {
            var ch = s.charAt(i);
            if (!isCased(ch)) continue;
            letterCount++;
            if (isUpperCased(ch)) upper++;
        }
        if (letterCount < 4) return s;
        var mostlyUpper = (upper / letterCount) > 0.55;
        var words = s.split(" ");
        var changed = false;
        for (var w = 0; w < words.length; w++) {
            var word = words[w];
            var bare = bareWord(word);
            if (!bare) continue;
            if (ACRONYMS[bare.toUpperCase()]) continue;
            var isAllUpper = bare.length >= 2 && bare === bare.toUpperCase() && hasCased(bare);
            if (mostlyUpper || (isAllUpper && bare.length >= 4)) {
                changed = true;
                var lower = word.toLowerCase();
                if (w > 0 && w < words.length - 1 && hasOwn.call(SMALL_WORDS, bare.toLowerCase())) {
                    words[w] = lower;
                } else {
                    words[w] = capitalizeFirst(lower);
                }
            }
        }
        return changed ? words.join(" ") : s;
    }

    // ---- Branding Cache & Queue ---------------------------------------------------------------
    var CACHE_TTL = 10 * 60 * 1000;
    // A failed lookup (timeout, rate limit 429, server error, unreadable answer) is remembered this long, so a
    // broken connection or a rate limit is not hammered with the same requests for every response.
    var FAILURE_TTL = 60 * 1000;
    var MAX_CACHE = 200;
    var MAX_CONCURRENT = 5;

    var brandingCache = new Map(); // videoId -> { time, title, thumbUrl }
    var inFlight = new Map();      // videoId -> [callbacks]
    var thumbDataCache = new Map(); // thumbUrl -> { time, dataUrl }
    var thumbInFlight = new Map();  // thumbUrl -> [callbacks]
    var MAX_THUMB_CACHE = 80; // also holds the remembered failures (dataUrl null)
    var queue = [];
    var activeRequests = 0;

    // videoId -> data URL of the replacement thumbnail (50-150 KB each). Bounded like thumbDataCache: it
    // used to grow for as long as the app ran, which adds up on a TV with 1 GB of RAM.
    var appliedThumbs = new Map();
    var MAX_APPLIED_THUMBS = 120;

    function parseBranding(videoId, body) {
        var data;
        try { data = youtv.rawParse(body); } catch (e) { return null; }
        if (!data || typeof data !== "object") return null;

        var title = null;
        if (Array.isArray(data.titles) && data.titles.length > 0) {
            for (var i = 0; i < data.titles.length; i++) {
                var t = data.titles[i];
                if (!t || (typeof t.votes === "number" && t.votes < 0 && !t.locked)) continue;
                // The list is ordered best first. If the community's pick is the original title, keep the
                // original; skipping it used to apply a lower-ranked replacement the community had passed over.
                if (t.original) break;
                if (typeof t.title === "string" && t.title.trim()) {
                    title = t.title.trim();
                    break;
                }
            }
        }

        var thumbUrl = null;
        if (Array.isArray(data.thumbnails) && data.thumbnails.length > 0) {
            for (var j = 0; j < data.thumbnails.length; j++) {
                var th = data.thumbnails[j];
                if (!th || (typeof th.votes === "number" && th.votes < 0 && !th.locked)) continue;
                if (th.original) break; // the community's pick is the original thumbnail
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
            var remembered = entry || { time: Date.now() - (CACHE_TTL - FAILURE_TTL), title: null, thumbUrl: null };
            if (!brandingCache.has(videoId) && brandingCache.size >= MAX_CACHE) {
                brandingCache.delete(brandingCache.keys().next().value);
            }
            brandingCache.set(videoId, remembered);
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
        if (Array.isArray(titleObj.runs) && titleObj.runs.length > 0) {
            titleObj.runs[0].text = newText;
            if (titleObj.runs.length > 1) titleObj.runs.length = 1;
        }
    }

    function getTitleText(titleObj) {
        if (!titleObj || typeof titleObj !== "object") return "";
        if (typeof titleObj.simpleText === "string") return titleObj.simpleText;
        if (Array.isArray(titleObj.runs)) {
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

    // `alreadyCleaned`: the original title of this target was already cleaned up when the response was rewritten, so
    // an answer that brings no title (only a thumbnail) has nothing left to clean.
    function applyToTarget(target, entry, alreadyCleaned) {
        var doCleanup = alreadyCleaned === true || feature.settings.get("cleanup_titles") === true;

        if (entry && entry.title && feature.settings.get("titles") !== false) {
            var finalTitle = doCleanup ? cleanUpTitle(entry.title) : entry.title;
            var displayTitle = feature.settings.get("show_title_icon") !== false ? ("\u25B8 " + finalTitle) : finalTitle;
            if (target.titleObj) setTitleText(target.titleObj, displayTitle);
            if (target.videoDetails && typeof target.videoDetails.title === "string") {
                target.videoDetails.title = displayTitle;
            }
        } else if (doCleanup && alreadyCleaned !== true) {
            if (target.titleObj) {
                var orig = getTitleText(target.titleObj);
                var cleaned = cleanUpTitle(orig);
                if (cleaned && cleaned !== orig) setTitleText(target.titleObj, cleaned);
            }
            if (target.videoDetails && typeof target.videoDetails.title === "string") {
                target.videoDetails.title = cleanUpTitle(target.videoDetails.title);
            }
        }

        if (entry && entry.thumbUrl && feature.settings.get("thumbnails") !== false) {
            fetchThumbDataUrl(entry.thumbUrl, function (dataUrl) {
                if (!dataUrl) return;
                if (target.thumbObj && Array.isArray(target.thumbObj.thumbnails)) {
                    target.thumbObj.thumbnails = [
                        { url: dataUrl, width: 1280, height: 720 }
                    ];
                }
                appliedThumbs.delete(target.videoId); // re-insert: Map order = recency
                appliedThumbs.set(target.videoId, dataUrl);
                if (appliedThumbs.size > MAX_APPLIED_THUMBS) appliedThumbs.delete(appliedThumbs.keys().next().value);
                scheduleDomSync();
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
            if (!thumbDataCache.has(thumbUrl) && thumbDataCache.size >= MAX_THUMB_CACHE) {
                thumbDataCache.delete(thumbDataCache.keys().next().value);
            }
            // A failed download is remembered for FAILURE_TTL, like a failed branding lookup: a thumbnail server
            // that is down or rate limiting is not asked again for every response that lists the video.
            thumbDataCache.set(thumbUrl, { time: dataUrl ? Date.now() : Date.now() - (CACHE_TTL - FAILURE_TTL), dataUrl: dataUrl });
            var cbs = thumbInFlight.get(thumbUrl) || [];
            thumbInFlight.delete(thumbUrl);
            for (var i = 0; i < cbs.length; i++) {
                try { cbs[i](dataUrl); } catch (e) {}
            }
        });
    }

    function collectTargets(node, depth, out) {
        if (!node || typeof node !== "object" || depth > 25) return out;
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) collectTargets(node[i], depth + 1, out);
            return out;
        }

        var tr = node.tileRenderer;
        if (tr && typeof tr.contentId === "string" && VIDEO_ID_RE.test(tr.contentId)) {
            var meta = tr.metadata && tr.metadata.tileMetadataRenderer;
            var hdr = tr.header && tr.header.tileHeaderRenderer;
            out.push({
                videoId: tr.contentId,
                titleObj: meta && meta.title,
                thumbObj: hdr && hdr.thumbnail
            });
        }

        for (var k = 0; k < VIDEO_KEYS.length; k++) {
            var vr = node[VIDEO_KEYS[k]];
            if (vr && typeof vr.videoId === "string" && VIDEO_ID_RE.test(vr.videoId)) {
                out.push({
                    videoId: vr.videoId,
                    titleObj: vr.title,
                    thumbObj: vr.thumbnail
                });
            }
        }

        var details = node.videoDetails;
        if (details && typeof details.videoId === "string" && VIDEO_ID_RE.test(details.videoId)) {
            out.push({
                videoId: details.videoId,
                videoDetails: details,
                thumbObj: details.thumbnail
            });
        }

        for (var prop in node) {
            if (hasOwn.call(node, prop) && SKIP[prop] !== true) {
                var val = node[prop];
                if (val && typeof val === "object") collectTargets(val, depth + 1, out);
            }
        }
        return out;
    }

    function onApiResponse(response, settings, text) {
        if (!feature.enabled()) return;
        if (!youtv.mentions(text, MARKERS)) return;

        var targets = collectTargets(response, 0, []);
        if (!targets.length) return;

        var doCleanup = feature.settings.get("cleanup_titles") === true;
        var needBranding = feature.settings.get("titles") !== false || feature.settings.get("thumbnails") !== false;

        for (var i = 0; i < targets.length; i++) {
            (function (target) {
                if (doCleanup) applyToTarget(target, null);
                if (!needBranding) return;
                fetchBranding(target.videoId, function (entry) {
                    if (entry && (entry.title || entry.thumbUrl)) {
                        applyToTarget(target, entry, doCleanup);
                    }
                });
            })(targets[i]);
        }
    }

    // ---- DOM Sync for Thumbnail Replacement & DeArrow Thumbnail Badge -------------------------
    function createDeArrowBadge() {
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
        return badge;
    }

    function attachThumbBadge(container) {
        if (!container) return;
        // Every sync pass asks this for every replaced thumbnail: the badge we added last time is checked first.
        var known = container._birdyDaBadge;
        if (known && known.parentNode === container) return;
        if (container.querySelector(".birdy-da-thumb-badge")) return;
        try {
            if (container.style && (!container.style.position || container.style.position === "static")) {
                // A container positioned by a CSS class (absolute, relative, ...) has an empty inline position:
                // overriding that with "relative" moved it out of place. Only a static one needs it.
                var position = typeof getComputedStyle === "function" ? getComputedStyle(container).position : "";
                if (!position || position === "static") container.style.position = "relative";
            }
            var badge = createDeArrowBadge();
            container.appendChild(badge);
            container._birdyDaBadge = badge;
        } catch (e) {}
    }

    function detachThumbBadge(container) {
        var badge = container && container._birdyDaBadge;
        if (!badge) return;
        container._birdyDaBadge = null;
        try { if (badge.parentNode === container) container.removeChild(badge); } catch (e) {}
    }

    function syncDomThumbnails() {
        if (!feature.enabled() || typeof document === "undefined" || document.hidden) return;
        var useThumbs = feature.settings.get("thumbnails") !== false;
        var showThumbIcon = feature.settings.get("show_thumb_icon") !== false;
        if (!useThumbs || !appliedThumbs.size) return;

        var imgs = document.getElementsByTagName ? document.getElementsByTagName("img") : [];
        for (var i = 0; i < imgs.length; i++) {
            var img = imgs[i];
            var src = img.getAttribute("src") || "";
            var vid = null;
            // A src that still points at YouTube (not at our data URL) wins over the tag from an earlier
            // pass: the app recycles <img> nodes, and trusting the old tag put video A's thumbnail on a
            // tile that now shows video B. (Our own data URLs are long, so they are not scanned.)
            if (src.lastIndexOf("data:", 0) !== 0 && mentionsThumb(src)) {
                var m = THUMB_VIDEO_RE.exec(src);
                if (m) vid = m[1];
            }
            var fromApp = vid !== null;
            if (!vid) vid = img.getAttribute("data-birdy-da-vid");
            if (!vid) continue;
            var dataUrl = appliedThumbs.get(vid);
            if (!dataUrl) {
                // The app gave a thumbnail we replaced earlier (tagged) a video with nothing to replace: drop the
                // tag and the badge of the old video, or the new video's tile keeps wearing them.
                if (fromApp && img.getAttribute("data-birdy-da-vid") !== null) {
                    img.removeAttribute("data-birdy-da-vid");
                    detachThumbBadge(img.parentElement);
                }
                continue;
            }

            if (src !== dataUrl) {
                img.setAttribute("src", dataUrl);
                img.setAttribute("data-birdy-da-vid", vid);
            }
            if (showThumbIcon && img.parentElement) attachThumbBadge(img.parentElement);
        }

        if (document.getElementsByTagName) {
            var bgEls = document.getElementsByTagName("ytlr-thumbnail-details");
            for (var j = 0; j < bgEls.length; j++) {
                var el = bgEls[j];
                var bgVid = el.getAttribute("data-birdy-da-bg-vid");
                var bg = (el.style && el.style.backgroundImage) || "";
                // Same as for <img>: a background that points at YouTube again (the app re-rendered or
                // recycled the node) is re-resolved instead of trusting the old tag.
                var bgIsOurs = bg.indexOf("data:") !== -1 && bg.indexOf("data:") < 10;
                var bgFromApp = false;
                if (!bgIsOurs && mentionsThumb(bg)) {
                    var bm = THUMB_VIDEO_RE.exec(bg);
                    if (bm) { bgVid = bm[1]; bgFromApp = true; }
                }
                if (!bgVid) continue;
                var bgDataUrl = appliedThumbs.get(bgVid);
                if (!bgDataUrl) continue;

                if (bgFromApp) {
                    el.style.backgroundImage = 'url("' + bgDataUrl + '")';
                    el.setAttribute("data-birdy-da-bg-vid", bgVid);
                }
                if (showThumbIcon) attachThumbBadge(el);
            }
        }
    }

    // Replaced thumbnails arrive in bursts (a whole shelf of tiles answers within a few ms): one scan of the
    // page's images after the burst instead of one per thumbnail.
    var domSyncTimer = null;
    function scheduleDomSync() {
        if (domSyncTimer !== null || typeof setTimeout !== "function") return;
        domSyncTimer = setTimeout(function () {
            domSyncTimer = null;
            syncDomThumbnails();
        }, 40);
    }

    if (typeof setInterval === "function") {
        setInterval(syncDomThumbnails, 1500);
    }

    // The app draws tiles again as the list moves (new tiles, recycled nodes) and draws the original thumbnail of a
    // video whose replacement we already hold. That waited for the next 1.5 s pass; now a key press or a move of the
    // focus asks for a pass at once (one scan shortly after, one more when the tiles have settled). Nothing to do
    // while no thumbnail has been replaced.
    var lateSyncTimer = null;
    function syncAfterMove() {
        if (!appliedThumbs.size || typeof setTimeout !== "function") return;
        scheduleDomSync();
        if (lateSyncTimer !== null) return;
        lateSyncTimer = setTimeout(function () {
            lateSyncTimer = null;
            scheduleDomSync();
        }, 300);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("keydown", syncAfterMove, true);
        document.addEventListener("focusin", syncAfterMove, true);
    }
})();
