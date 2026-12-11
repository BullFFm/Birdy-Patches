// Hide Shorts: the Shorts entry in the main menu and the Shorts shelves in feeds.
// Based on utv-runtime's "shorts" patch (MIT License, Copyright (c) 2026 Dylan Duff).
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;

    var SKIP_WALK_KEYS = {
        trackingParams: true,
        loggingDirectives: true,
        thumbnails: true,
        accessibility: true,
        menu: true
    };

    function isShorts(item) {
        if (!item || typeof item !== "object") return false;
        var entry = item.guideEntryRenderer;
        if (entry) return !!(entry.navigationEndpoint && entry.navigationEndpoint.reelWatchEndpoint);
        var shelf = item.shelfRenderer;
        return !!shelf && shelf.tvhtml5ShelfRendererType === "TVHTML5_SHELF_RENDERER_TYPE_SHORTS";
    }

    function isShortItemAnywhere(item) {
        if (!item || typeof item !== "object") return false;
        if (isShorts(item)) return true;
        if (item.reelShelfRenderer || item.reelItemRenderer || item.shortsLockupViewModel) return true;

        var target = (item.richItemRenderer && item.richItemRenderer.content) || item;
        var r = target.tileRenderer || target.gridVideoRenderer || target.videoRenderer ||
            target.compactVideoRenderer || target.lockupViewModel;
        if (!r || typeof r !== "object") return false;

        if (r.style === "TILE_STYLE_YTLR_SHORTS" || r.contentType === "TILE_CONTENT_TYPE_SHORTS") return true;
        var nav = r.navigationEndpoint || r.onSelectCommand;
        if (nav && nav.reelWatchEndpoint) return true;

        var cmd = r.rendererContext && r.rendererContext.commandContext &&
            r.rendererContext.commandContext.onTap && r.rendererContext.commandContext.onTap.innertubeCommand;
        if (cmd && cmd.reelWatchEndpoint) return true;

        var overlays = r.thumbnailOverlays;
        if (isArray(overlays)) {
            for (var i = 0; i < overlays.length; i++) {
                var ts = overlays[i] && overlays[i].thumbnailOverlayTimeStatusRenderer;
                if (ts && ts.style === "SHORTS") return true;
            }
        }
        var th = r.header && r.header.tileHeaderRenderer;
        var thOverlays = th && th.thumbnailOverlays;
        if (isArray(thOverlays)) {
            for (var j = 0; j < thOverlays.length; j++) {
                var tts = thOverlays[j] && thOverlays[j].thumbnailOverlayTimeStatusRenderer;
                if (tts && tts.style === "SHORTS") return true;
            }
        }
        return false;
    }

    function isEmptyShortsShelf(entry) {
        if (!entry || typeof entry !== "object") return false;
        var isr = entry.itemSectionRenderer;
        var shelf = entry.shelfRenderer || (isr && isArray(isr.contents) &&
            isr.contents.length === 1 && isr.contents[0] && isr.contents[0].shelfRenderer);

        if (shelf && shelf.content && typeof shelf.content === "object") {
            var list = shelf.content.horizontalListRenderer || shelf.content.gridRenderer || shelf.content.expandedShelfContentsRenderer;
            if (list && isArray(list.items) && list.items.length === 0) return true;
        }
        if (isr && isArray(isr.contents) && isr.contents.length === 0) return true;

        var rsr = entry.richSectionRenderer;
        if (rsr && rsr.content && rsr.content.richShelfRenderer) {
            var c = rsr.content.richShelfRenderer.contents;
            if (isArray(c) && c.length === 0) return true;
        }
        return false;
    }

    function pruneEmptyShortsShelves(node, depth) {
        if (!node || typeof node !== "object" || depth > 12) return;
        if (isArray(node)) {
            var w = 0;
            for (var r = 0, len = node.length; r < len; r++) {
                var el = node[r];
                if (el && typeof el === "object") pruneEmptyShortsShelves(el, depth + 1);
                if (isEmptyShortsShelf(el)) continue;
                if (w !== r) node[w] = el;
                w++;
            }
            if (w !== len) node.splice(w, len - w);
            return;
        }
        for (var k in node) {
            if (SKIP_WALK_KEYS[k] || !hasOwn.call(node, k)) continue;
            var child = node[k];
            if (child && typeof child === "object") {
                pruneEmptyShortsShelves(child, depth + 1);
            }
        }
    }

    youtv.feature({
        id: "shorts",
        nameKey: "feature.shorts.name",
        summaryKey: "feature.shorts.summary",
        defaultEnabled: false,
        restart: true,
        treeFilter: {
            markers: ["reelWatchEndpoint", "TVHTML5_SHELF_RENDERER_TYPE_SHORTS"],
            item: isShorts,
            report: function (removed) { youtv.report("shorts: removed " + removed + " item(s)"); }
        }
    });

    youtv.feature({
        id: "shorts-everywhere",
        nameKey: "shorts.everywhere.title",
        summaryKey: "shorts.everywhere.summary",
        defaultEnabled: false,
        afterTree: function (response, removed) {
            if (removed > 0) pruneEmptyShortsShelves(response, 0);
        },
        treeFilter: {
            markers: ["reelWatchEndpoint", "SHORTS", "reelItemRenderer", "reelShelfRenderer", "shortsLockupViewModel"],
            item: isShortItemAnywhere,
            report: function (removed) { youtv.report("shorts-everywhere: removed " + removed + " item(s)"); }
        }
    });

    // ---- Shorts Auto-Scroll -------------------------------------------------------------------
    var cachedAutoScroll = false;
    var autoScrollCheckedAt = 0;
    function isAutoScrollEnabled(forceRefresh) {
        var now = Date.now();
        if (!forceRefresh && autoScrollCheckedAt && (now - autoScrollCheckedAt) < 2000) {
            return cachedAutoScroll;
        }
        autoScrollCheckedAt = now;
        try {
            var raw = localStorage.getItem("yt.leanback.default::YOUTV_SHORTS_AUTOSCROLL");
            if (!raw) {
                cachedAutoScroll = false;
                return false;
            }
            var p = youtv.rawParse ? youtv.rawParse(raw) : JSON.parse(raw);
            cachedAutoScroll = p === true || (p && p.data === true);
            return cachedAutoScroll;
        } catch (e) {
            cachedAutoScroll = false;
            return false;
        }
    }

    if (typeof document !== "undefined" && typeof window !== "undefined") {
        var SHORTS_URL_RE = /\/shorts(?:\/|\b|\?|#)|reelWatchEndpoint|isShorts|\breel\b/i;
        var WATCH_URL_RE = /\/watch(?:\/|\b|\?|#)|[?&#]v=/i;
        var VIDEO_ID_RE = /(?:\/shorts\/|[?&#]v=)([A-Za-z0-9_-]{11})/;

        var lastUserKeyAt = 0;
        var lastAdvanceAt = 0;
        var lastShortVid = "";
        var prevShortTime = 0;
        var boundShortVideo = null;
        var onVideoEndedRef = null;
        var onVideoTimeUpdateRef = null;

        var cachedIsShort = false;
        var cachedIsShortAt = 0;
        var cachedIsShortVideo = null;

        var cachedKeyDown = null;
        var cachedKeyUp = null;
        var inSyntheticDown = false;

        if (typeof window.addEventListener === "function") {
            window.addEventListener("keydown", function (e) {
                if (inSyntheticDown || (e && e.isTrusted === false)) return;
                lastUserKeyAt = Date.now();
            }, true);
        }

        function isAnyBirdyOverlayOpen() {
            try {
                if (typeof document.getElementById !== "function") return false;
                var ids = ["birdy-yt-settings-screen", "birdy-speed-drawer", "birdy-browse-overlay"];
                for (var i = 0; i < ids.length; i++) {
                    var el = document.getElementById(ids[i]);
                    if (el && el.classList && el.classList.contains("show")) return true;
                }
            } catch (e) {}
            return false;
        }

        function isElementVisible(el) {
            if (!el || typeof el.getBoundingClientRect !== "function") return false;
            try {
                var r = el.getBoundingClientRect();
                return r.width > 10 && r.height > 10;
            } catch (e) {
                return false;
            }
        }

        function findShortPlayer() {
            try {
                if (typeof document.getElementById === "function") {
                    var p = document.getElementById("movie_player");
                    if (p) return p;
                }
                if (typeof document.querySelector === "function") {
                    return document.querySelector(".html5-video-player");
                }
            } catch (e) {}
            return null;
        }

        function hasShortsAncestor(el) {
            var node = el;
            var depth = 0;
            while (node && node !== document.documentElement && depth < 18) {
                var tag = node.tagName ? String(node.tagName).toLowerCase() : "";
                var cls = typeof node.className === "string" ? node.className.toLowerCase() : "";
                if (tag.indexOf("short") !== -1 || tag.indexOf("reel") !== -1 ||
                    cls.indexOf("short") !== -1 || cls.indexOf("reel") !== -1) {
                    return true;
                }
                node = node.parentElement;
                depth++;
            }
            return false;
        }

        function computeIsShortsPlayerActive(video) {
            try {
                if (typeof window.birdyIsCurrentShort === "function" && window.birdyIsCurrentShort()) {
                    return true;
                }
                var href = (typeof location !== "undefined" ? ((location.href || "") + " " + (location.hash || "")) : "");
                if (SHORTS_URL_RE.test(href)) return true;

                var isWatchUrl = WATCH_URL_RE.test(href);
                if (video && hasShortsAncestor(video)) return true;
                if (isWatchUrl) return false;

                var player = findShortPlayer();
                if (player && typeof player.getPlayerResponse === "function") {
                    var pr = player.getPlayerResponse();
                    if (pr && pr.videoDetails && pr.videoDetails.isShortsEligible) return true;
                }
                if (typeof document.querySelector === "function") {
                    var shortsEl = document.querySelector(
                        "ytlr-shorts-page, ytlr-reel-player-overlay-renderer, ytlr-shorts-player-overlay-renderer, ytlr-reel-video-renderer, ytlr-shorts-player, [class*='reel-player-overlay'], [class*='shorts-player']"
                    );
                    if (shortsEl && isElementVisible(shortsEl)) return true;
                }
            } catch (e) {}
            return false;
        }

        function isShortsPlayerActive(video, force) {
            var now = Date.now();
            if (!force && video === cachedIsShortVideo && (now - cachedIsShortAt) < 400) {
                return cachedIsShort;
            }
            cachedIsShortVideo = video;
            cachedIsShortAt = now;
            cachedIsShort = computeIsShortsPlayerActive(video);
            return cachedIsShort;
        }

        function getCurrentShortId() {
            try {
                var player = findShortPlayer();
                if (player && typeof player.getVideoData === "function") {
                    var d = player.getVideoData();
                    if (d && d.video_id) return String(d.video_id);
                }
            } catch (e) {}
            var href = typeof location !== "undefined" ? ((location.hash || "") + " " + (location.href || "")) : "";
            var m = VIDEO_ID_RE.exec(href);
            return m ? m[1] : "";
        }

        function getPlaybackTimes(video) {
            var dur = video ? video.duration : NaN;
            var cur = video ? video.currentTime : NaN;
            if (!isFinite(dur) || dur <= 0 || !isFinite(cur)) {
                try {
                    var player = findShortPlayer();
                    if (player) {
                        if ((!isFinite(dur) || dur <= 0) && typeof player.getDuration === "function") {
                            dur = player.getDuration();
                        }
                        if (!isFinite(cur) && typeof player.getCurrentTime === "function") {
                            cur = player.getCurrentTime();
                        }
                    }
                } catch (e) {}
            }
            return { cur: cur, dur: dur };
        }

        function findActiveVideo() {
            if (typeof document.querySelectorAll !== "function") {
                return typeof document.querySelector === "function" ? document.querySelector("video") : null;
            }
            var vids = document.querySelectorAll("video");
            if (!vids || !vids.length) return null;
            var best = null;
            for (var i = 0; i < vids.length; i++) {
                var v = vids[i];
                if (!v) continue;
                if (!v.paused && v.readyState >= 2 && isFinite(v.duration) && v.duration > 0) {
                    return v;
                }
                if (!best && (v.readyState >= 1 || (isFinite(v.duration) && v.duration > 0))) {
                    best = v;
                }
            }
            return best || vids[0];
        }

        function createArrowDownEvent(type) {
            try {
                var ev = new KeyboardEvent(type, { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true });
                try { Object.defineProperty(ev, "keyCode", { get: function () { return 40; } }); } catch (e) {}
                try { Object.defineProperty(ev, "which", { get: function () { return 40; } }); } catch (e) {}
                return ev;
            } catch (e) {
                return null;
            }
        }

        function fireDownKey() {
            inSyntheticDown = true;
            try {
                if (!cachedKeyDown) cachedKeyDown = createArrowDownEvent("keydown");
                if (!cachedKeyUp) cachedKeyUp = createArrowDownEvent("keyup");
                var target = document.activeElement || document.body || window;
                if (cachedKeyDown) target.dispatchEvent(cachedKeyDown);
                if (cachedKeyUp) target.dispatchEvent(cachedKeyUp);
            } catch (e) {
            } finally {
                inSyntheticDown = false;
            }
        }

        function triggerNextShort(reason, video) {
            var now = Date.now();
            if (now - lastAdvanceAt < 2000) return;
            if (isAnyBirdyOverlayOpen()) return;
            if (!isAutoScrollEnabled(false) || !isShortsPlayerActive(video, true)) return;
            lastAdvanceAt = now;
            prevShortTime = 0;
            cachedIsShortAt = 0;
            youtv.report("shorts-autoscroll: advancing (" + reason + ")");
            fireDownKey();
        }

        function checkShortProgress(video) {
            if (!video || !isAutoScrollEnabled(false)) return;
            if (isAnyBirdyOverlayOpen() || video.paused || video.seeking) return;

            var times = getPlaybackTimes(video);
            var dur = times.dur;
            var cur = times.cur;
            var vid = getCurrentShortId();
            var isShort = isShortsPlayerActive(video, false);
            var now = Date.now();

            if (!isShort) {
                prevShortTime = 0;
                return;
            }

            if (!isFinite(cur)) return;

            if (vid && vid !== lastShortVid) {
                lastShortVid = vid;
                prevShortTime = cur;
                return;
            }

            var userRecentlyPressed = (now - lastUserKeyAt) < 1200;

            if (!userRecentlyPressed && prevShortTime > 2.5 && cur < 1.5 && (prevShortTime - cur) > 2.0) {
                triggerNextShort("loop", video);
                return;
            }

            if (isFinite(dur) && dur >= 1.2 && dur <= 190) {
                if (!userRecentlyPressed && prevShortTime > 0.25 && cur >= dur - 0.35) {
                    triggerNextShort("end", video);
                    return;
                }
            }

            prevShortTime = cur;
        }

        function unbindShortVideo() {
            if (boundShortVideo && typeof boundShortVideo.removeEventListener === "function") {
                try {
                    if (onVideoEndedRef) boundShortVideo.removeEventListener("ended", onVideoEndedRef);
                    if (onVideoTimeUpdateRef) boundShortVideo.removeEventListener("timeupdate", onVideoTimeUpdateRef);
                } catch (e) {}
            }
            boundShortVideo = null;
            onVideoEndedRef = null;
            onVideoTimeUpdateRef = null;
            prevShortTime = 0;
            cachedIsShortVideo = null;
            cachedIsShortAt = 0;
        }

        function bindShortVideo() {
            if (document.hidden) return;
            if (!isAutoScrollEnabled(false)) {
                if (boundShortVideo) unbindShortVideo();
                return;
            }
            var video = findActiveVideo();
            if (!video) return;

            if (video !== boundShortVideo) {
                unbindShortVideo();
                boundShortVideo = video;

                onVideoEndedRef = function () {
                    if (isAutoScrollEnabled(false) && isShortsPlayerActive(video, true)) {
                        triggerNextShort("ended", video);
                    }
                };
                onVideoTimeUpdateRef = function () {
                    checkShortProgress(video);
                };

                if (typeof video.addEventListener === "function") {
                    video.addEventListener("ended", onVideoEndedRef);
                    video.addEventListener("timeupdate", onVideoTimeUpdateRef);
                }
            }
            checkShortProgress(video);
        }

        window.birdyIsShortsPlayerActive = function () {
            return isShortsPlayerActive(findActiveVideo(), true);
        };
        window.birdySyncShortsAutoScroll = function () {
            if (!isAutoScrollEnabled(true) && boundShortVideo) {
                unbindShortVideo();
            }
        };

        setInterval(bindShortVideo, 500);
    }
})();
