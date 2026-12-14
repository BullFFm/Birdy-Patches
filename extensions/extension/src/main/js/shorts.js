// Hide Shorts: the Shorts entry in the main menu and the Shorts shelves in feeds.
// Based on utv-runtime's "shorts" patch (MIT License, Copyright (c) 2026 Dylan Duff).
// Markers (language independent):
// - menu entry: guideEntryRenderer whose navigationEndpoint is a reelWatchEndpoint (after restart)
// - shelf: shelfRenderer.tvhtml5ShelfRendererType "TVHTML5_SHELF_RENDERER_TYPE_SHORTS"
(function () {
    if (!window.youtv) return;

    function isShorts(item) {
        if (!item || typeof item !== "object") return false;
        var entry = item.guideEntryRenderer;
        if (entry) return !!(entry.navigationEndpoint && entry.navigationEndpoint.reelWatchEndpoint);
        var shelf = item.shelfRenderer;
        return !!shelf && shelf.tvhtml5ShelfRendererType === "TVHTML5_SHELF_RENDERER_TYPE_SHORTS";
    }

    function hasShortsTimeOverlay(overlays) {
        if (!Array.isArray(overlays)) return false;
        for (var i = 0; i < overlays.length; i++) {
            var ov = overlays[i];
            var ts = ov && ov.thumbnailOverlayTimeStatusRenderer;
            if (ts && ts.style === "SHORTS") return true;
        }
        return false;
    }

    function isShortItemAnywhere(item) {
        if (!item || typeof item !== "object") return false;

        var entry = item.guideEntryRenderer;
        if (entry && entry.navigationEndpoint && entry.navigationEndpoint.reelWatchEndpoint) return true;
        var shelf = item.shelfRenderer;
        if (shelf && shelf.tvhtml5ShelfRendererType === "TVHTML5_SHELF_RENDERER_TYPE_SHORTS") return true;

        if (item.reelShelfRenderer || item.reelItemRenderer || item.shortsLockupViewModel) return true;

        var r = item.tileRenderer || item.gridVideoRenderer || item.videoRenderer ||
            item.compactVideoRenderer || item.lockupViewModel;
        if (!r || typeof r !== "object") return false;

        if (r.style === "TILE_STYLE_YTLR_SHORTS" || r.contentType === "TILE_CONTENT_TYPE_SHORTS") return true;

        var nav = r.navigationEndpoint || r.onSelectCommand;
        if (nav && nav.reelWatchEndpoint) return true;

        var rCtx = r.rendererContext;
        if (rCtx) {
            var cCtx = rCtx.commandContext;
            var onTap = cCtx && cCtx.onTap;
            var cmd = onTap && onTap.innertubeCommand;
            if (cmd && cmd.reelWatchEndpoint) return true;
        }

        if (hasShortsTimeOverlay(r.thumbnailOverlays)) return true;

        var hdr = r.header;
        var th = hdr && hdr.tileHeaderRenderer;
        return !!th && hasShortsTimeOverlay(th.thumbnailOverlays);
    }

    var cachedHideEverywhere = false;
    var hideEverywhereCheckedAt = 0;
    function isHideEverywhereEnabled() {
        var now = Date.now();
        if (hideEverywhereCheckedAt && (now - hideEverywhereCheckedAt) < 1000) {
            return cachedHideEverywhere;
        }
        hideEverywhereCheckedAt = now;
        try {
            var raw = localStorage.getItem("yt.leanback.default::YOUTV_SHORTS_EVERYWHERE");
            if (!raw) {
                cachedHideEverywhere = false;
                return false;
            }
            var p = youtv.rawParse ? youtv.rawParse(raw) : JSON.parse(raw);
            cachedHideEverywhere = p === true || (p && p.data === true);
            return cachedHideEverywhere;
        } catch (e) {
            cachedHideEverywhere = false;
            return false;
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

    // Shorts anywhere in a response (tiles, shelves, overlays). Joins the shared tree pass
    // (response-tree.js) instead of walking the response a second time.
    youtv.feature({
        id: "shorts-everywhere",
        nameKey: "shorts.everywhere.title",
        summaryKey: "shorts.everywhere.summary",
        defaultEnabled: false,
        treeFilter: {
            markers: ["reelWatchEndpoint", "SHORTS", "reelItemRenderer", "reelShelfRenderer", "shortsLockupViewModel"],
            eligible: function (response) {
                return !!response && typeof response === "object" && isHideEverywhereEnabled();
            },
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

    // Only the first copy of this script may run the auto-scroll block: when the bundle is injected
    // twice into one page, a second copy would poll again and bind its own listeners to the same
    // video, so a Short could be advanced twice.
    if (typeof document !== "undefined" && typeof window !== "undefined" && !window.__birdyShortsAutoScroll) {
        window.__birdyShortsAutoScroll = true;
        var lastUserKeyAt = 0;
        var lastAdvanceAt = 0;
        var lastShortVid = "";
        var prevShortTime = 0;
        var boundShortVideo = null;
        var inSyntheticDown = false;

        var OVERLAY_IDS = ["birdy-yt-settings-screen", "birdy-speed-drawer", "birdy-browse-overlay"];
        var SHORTS_URL_RE = /\/shorts\b|reelWatchEndpoint|isShorts|\breel\b/i;
        var SHORT_ID_RE = /(?:\/shorts\/|[?&#]v=)([A-Za-z0-9_-]{11})/;
        var SHORTS_SELECTORS = "ytlr-shorts-page, ytlr-reel-player-overlay-renderer, ytlr-shorts-player-overlay-renderer, ytlr-reel-video-renderer, ytlr-shorts-player, [class*='reel-player-overlay'], [class*='shorts-player']";

        if (typeof window.addEventListener === "function") {
            window.addEventListener("keydown", function (e) {
                if (inSyntheticDown || (e && e.isTrusted === false)) return;
                lastUserKeyAt = Date.now();
            }, true);
        }

        function isAnyBirdyOverlayOpen() {
            try {
                if (typeof document.getElementById !== "function") return false;
                for (var i = 0; i < OVERLAY_IDS.length; i++) {
                    var el = document.getElementById(OVERLAY_IDS[i]);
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
            while (node && node !== document.documentElement && depth < 20) {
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

        function isShortsPlayerActive(video) {
            try {
                if (typeof window.birdyIsCurrentShort === "function" && window.birdyIsCurrentShort()) {
                    return true;
                }
                var href = (location.href || "") + " " + (location.hash || "");
                if (SHORTS_URL_RE.test(href)) return true;
                var player = findShortPlayer();
                if (player && typeof player.getPlayerResponse === "function") {
                    var pr = player.getPlayerResponse();
                    if (pr && pr.videoDetails && pr.videoDetails.isShortsEligible) return true;
                }
                if (video && hasShortsAncestor(video)) return true;
                if (typeof document.querySelector === "function") {
                    var shortsEl = document.querySelector(SHORTS_SELECTORS);
                    if (shortsEl && isElementVisible(shortsEl)) return true;
                }
                if (video && video.videoHeight > video.videoWidth && video.videoWidth > 0) {
                    var dur = video.duration;
                    if (isFinite(dur) && dur > 0 && dur <= 185) {
                        var watchMeta = typeof document.querySelector === "function"
                            ? document.querySelector("ytlr-watch-metadata")
                            : null;
                        if (video.loop || !watchMeta || !isElementVisible(watchMeta)) return true;
                    }
                }
            } catch (e) {}
            return false;
        }

        function getCurrentShortId() {
            try {
                var player = findShortPlayer();
                if (player && typeof player.getVideoData === "function") {
                    var d = player.getVideoData();
                    if (d && d.video_id) return String(d.video_id);
                }
            } catch (e) {}
            var m = SHORT_ID_RE.exec((location.hash || "") + " " + (location.href || ""));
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

        function fireDownKey() {
            inSyntheticDown = true;
            try {
                var target = document.activeElement || document.body || window;
                var ev = new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true });
                try { Object.defineProperty(ev, "keyCode", { get: function () { return 40; } }); } catch (e) {}
                try { Object.defineProperty(ev, "which", { get: function () { return 40; } }); } catch (e) {}
                target.dispatchEvent(ev);
                var evUp = new KeyboardEvent("keyup", { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true });
                try { Object.defineProperty(evUp, "keyCode", { get: function () { return 40; } }); } catch (e) {}
                try { Object.defineProperty(evUp, "which", { get: function () { return 40; } }); } catch (e) {}
                target.dispatchEvent(evUp);
            } catch (e) {
            } finally {
                inSyntheticDown = false;
            }
        }

        function triggerNextShort(reason, video) {
            var now = Date.now();
            if (now - lastAdvanceAt < 2000) return;
            if (isAnyBirdyOverlayOpen()) return;
            if (!isAutoScrollEnabled() || !isShortsPlayerActive(video)) return;
            lastAdvanceAt = now;
            prevShortTime = 0;
            youtv.report("shorts-autoscroll: advancing (" + reason + ")");
            fireDownKey();
        }

        function checkShortProgress(video) {
            if (!video || !isAutoScrollEnabled()) return;
            if (isAnyBirdyOverlayOpen() || video.paused || video.seeking) return;

            var times = getPlaybackTimes(video);
            var dur = times.dur;
            var cur = times.cur;
            var vid = getCurrentShortId();
            var isShort = isShortsPlayerActive(video);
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

            // Detect loop-back (works even if video.duration is NaN/Infinity or slightly off)
            if (!userRecentlyPressed && prevShortTime > 2.5 && cur < 1.5 && (prevShortTime - cur) > 2.0) {
                triggerNextShort("loop", video);
                return;
            }

            // Detect reaching the very end of the Short when duration is valid
            if (isFinite(dur) && dur >= 1.2 && dur <= 190) {
                if (!userRecentlyPressed && prevShortTime > 0.5 && cur >= dur - 0.35) {
                    triggerNextShort("end", video);
                    return;
                }
            }

            prevShortTime = cur;
        }

        function bindShortVideo() {
            if (document.hidden || !isAutoScrollEnabled(false)) return;
            var video = findActiveVideo();
            if (!video) return;
            if (video !== boundShortVideo) {
                boundShortVideo = video;
                prevShortTime = 0;
                if (typeof video.addEventListener === "function") {
                    video.addEventListener("ended", function () {
                        if (isAutoScrollEnabled(false) && isShortsPlayerActive(video)) {
                            triggerNextShort("ended", video);
                        }
                    });
                    video.addEventListener("timeupdate", function () {
                        checkShortProgress(video);
                    });
                }
            }
            checkShortProgress(video);
        }

        window.birdyIsShortsPlayerActive = function () {
            return isShortsPlayerActive(findActiveVideo());
        };
        window.birdySyncShortsAutoScroll = function () {
            isAutoScrollEnabled(true);
        };

        setInterval(bindShortVideo, 250);
    }
})();
