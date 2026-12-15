// Hide Shorts: the Shorts entry in the main menu and the Shorts shelves in feeds.
// Based on utv-runtime's "shorts" patch (MIT License, Copyright (c) 2026 Dylan Duff).
(function () {
    if (!window.youtv) return;

    var isArray = Array.isArray;

    function hasShortsTimeOverlay(overlays) {
        if (!isArray(overlays)) return false;
        for (var i = 0; i < overlays.length; i++) {
            var ts = overlays[i] && overlays[i].thumbnailOverlayTimeStatusRenderer;
            if (ts && ts.style === "SHORTS") return true;
        }
        return false;
    }

    function isShorts(item) {
        if (!item || typeof item !== "object") return false;
        var entry = item.guideEntryRenderer;
        if (entry) return !!(entry.navigationEndpoint && entry.navigationEndpoint.reelWatchEndpoint);
        var shelf = item.shelfRenderer;
        return !!shelf && shelf.tvhtml5ShelfRendererType === "TVHTML5_SHELF_RENDERER_TYPE_SHORTS";
    }

    function isShortItemAnywhere(item) {
        if (!item || typeof item !== "object") return false;
        if (item.reelShelfRenderer || item.reelItemRenderer || item.shortsLockupViewModel) return true;
        var entry = item.guideEntryRenderer;
        if (entry) return !!(entry.navigationEndpoint && entry.navigationEndpoint.reelWatchEndpoint);
        var shelf = item.shelfRenderer;
        if (shelf && shelf.tvhtml5ShelfRendererType === "TVHTML5_SHELF_RENDERER_TYPE_SHORTS") return true;

        var r = item.tileRenderer || item.gridVideoRenderer || item.videoRenderer ||
            item.compactVideoRenderer || item.lockupViewModel;
        if (!r || typeof r !== "object") return false;
        if (r.style === "TILE_STYLE_YTLR_SHORTS" || r.contentType === "TILE_CONTENT_TYPE_SHORTS") return true;
        var nav = r.navigationEndpoint || r.onSelectCommand;
        if (nav && nav.reelWatchEndpoint) return true;
        var rc = r.rendererContext;
        var cmd = rc && rc.commandContext && rc.commandContext.onTap && rc.commandContext.onTap.innertubeCommand;
        if (cmd && cmd.reelWatchEndpoint) return true;
        if (hasShortsTimeOverlay(r.thumbnailOverlays)) return true;
        var th = r.header && r.header.tileHeaderRenderer;
        return !!th && hasShortsTimeOverlay(th.thumbnailOverlays);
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
    var shortsEverywhereFeature = youtv.feature({
        id: "shorts-everywhere",
        nameKey: "shorts.everywhere.title",
        summaryKey: "shorts.everywhere.summary",
        defaultEnabled: false,
        treeFilter: {
            markers: ["reelWatchEndpoint", "SHORTS", "reelItemRenderer", "reelShelfRenderer", "shortsLockupViewModel"],
            eligible: function (response) {
                return !!response && typeof response === "object" &&
                    !!(shortsEverywhereFeature && shortsEverywhereFeature.enabled());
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
        if (!forceRefresh && autoScrollCheckedAt && (now - autoScrollCheckedAt) < 2500) {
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

    if (typeof document !== "undefined" && typeof window !== "undefined" && !window.__birdyShortsAutoScroll) {
        window.__birdyShortsAutoScroll = true;

        var SHORTS_OVERLAY_SELECTOR =
            "ytlr-shorts-page, ytlr-reel-player-overlay-renderer, ytlr-shorts-player-overlay-renderer, " +
            "ytlr-reel-video-renderer, ytlr-shorts-player, [class*='reel-player-overlay'], [class*='shorts-player']";
        var URL_SHORTS_RE = /\/shorts\b|reelWatchEndpoint|isShorts|\breel\b/i;
        var VID_RE = /(?:\/shorts\/|[?&#]v=)([A-Za-z0-9_-]{11})/;

        var lastUserKeyAt = 0;
        var lastAdvanceAt = 0;
        var lastProgressCheckAt = 0;
        var lastShortVid = "";
        var prevShortTime = 0;
        var boundShortVideo = null;
        var inSyntheticDown = false;

        if (typeof window.addEventListener === "function") {
            window.addEventListener("keydown", function (e) {
                if (inSyntheticDown || (e && e.isTrusted === false)) return;
                lastUserKeyAt = Date.now();
            }, true);
        }

        function isAnyBirdyOverlayOpen() {
            if (typeof document.getElementById !== "function") return false;
            var s1 = document.getElementById("birdy-yt-settings-screen");
            if (s1 && s1.classList && s1.classList.contains("show")) return true;
            var s2 = document.getElementById("birdy-speed-drawer");
            if (s2 && s2.classList && s2.classList.contains("show")) return true;
            var s3 = document.getElementById("birdy-browse-overlay");
            return !!(s3 && s3.classList && s3.classList.contains("show"));
        }

        function isElementVisible(el) {
            if (!el || typeof el.getBoundingClientRect !== "function") return false;
            try {
                var vw = window.innerWidth || 1920;
                var vh = window.innerHeight || 1080;
                var r = el.getBoundingClientRect();
                if (r.width <= 10 || r.height <= 10) return false;
                if (r.right <= 10 || r.left >= vw - 10 || r.bottom <= 10 || r.top >= vh - 10) return false;
                if (window.getComputedStyle) {
                    var cs = window.getComputedStyle(el);
                    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) return false;
                }
                return true;
            } catch (e) {
                return false;
            }
        }

        function findShortPlayer() {
            if (typeof document.getElementById === "function") {
                var p = document.getElementById("movie_player");
                if (p) return p;
            }
            return typeof document.querySelector === "function" ? document.querySelector(".html5-video-player") : null;
        }

        function hasShortsAncestor(el) {
            if (!el) return false;
            if (typeof el._birdyHasShortsAncestor === "boolean") {
                return el._birdyHasShortsAncestor;
            }
            var node = el;
            var depth = 0;
            var found = false;
            while (node && node !== document.documentElement && depth < 16) {
                var tag = node.tagName ? String(node.tagName).toLowerCase() : "";
                var cls = typeof node.className === "string" ? node.className.toLowerCase() : "";
                if (tag.indexOf("short") !== -1 || tag.indexOf("reel") !== -1 ||
                    cls.indexOf("short") !== -1 || cls.indexOf("reel") !== -1) {
                    found = true;
                    break;
                }
                node = node.parentElement;
                depth++;
            }
            if (el.parentElement) el._birdyHasShortsAncestor = found;
            return found;
        }

        function isShortsContextLikely() {
            if (typeof window.birdyIsCurrentShort === "function" && window.birdyIsCurrentShort()) {
                return true;
            }
            var href = (location.hash || "") + " " + (location.href || "");
            if (URL_SHORTS_RE.test(href)) return true;
            if (typeof document.querySelector === "function") {
                var shortsEl = document.querySelector(SHORTS_OVERLAY_SELECTOR);
                if (shortsEl && isElementVisible(shortsEl)) return true;
            }
            return false;
        }

        function isShortsPlayerActive(video) {
            try {
                if (typeof window.birdyIsCurrentShort === "function" && window.birdyIsCurrentShort()) {
                    return true;
                }
                var href = (location.hash || "") + " " + (location.href || "");
                if (URL_SHORTS_RE.test(href)) return true;

                var player = findShortPlayer();
                if (player && typeof player.getPlayerResponse === "function") {
                    var pr = player.getPlayerResponse();
                    var canon = pr && pr.microformat && pr.microformat.playerMicroformatRenderer &&
                        pr.microformat.playerMicroformatRenderer.canonicalUrl;
                    if (typeof canon === "string" && canon.indexOf("/shorts/") !== -1) return true;
                }
                if (video && hasShortsAncestor(video)) return true;
                if (typeof document.querySelector === "function") {
                    var shortsEl = document.querySelector(SHORTS_OVERLAY_SELECTOR);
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
            var m = VID_RE.exec((location.hash || "") + " " + (location.href || ""));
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
                var opts = { key: "ArrowDown", code: "ArrowDown", keyCode: 40, which: 40, bubbles: true, cancelable: true };
                target.dispatchEvent(new KeyboardEvent("keydown", opts));
                target.dispatchEvent(new KeyboardEvent("keyup", opts));
            } catch (e) {
            } finally {
                inSyntheticDown = false;
            }
        }

        function triggerNextShort(reason, video) {
            var now = Date.now();
            if (now - lastAdvanceAt < 2000) return;
            if (isAnyBirdyOverlayOpen()) return;
            if (!isAutoScrollEnabled(false) || !isShortsPlayerActive(video)) return;
            lastAdvanceAt = now;
            prevShortTime = 0;
            youtv.report("shorts-autoscroll: advancing (" + reason + ")");
            fireDownKey();
        }

        function checkShortProgress(video) {
            if (!video || !isAutoScrollEnabled(false)) return;
            lastProgressCheckAt = Date.now();
            if (isAnyBirdyOverlayOpen() || video.paused || video.seeking) return;

            var times = getPlaybackTimes(video);
            var dur = times.dur;
            var cur = times.cur;
            if (!isFinite(cur)) return;

            var vid = getCurrentShortId();
            if (vid && vid !== lastShortVid) {
                lastShortVid = vid;
                prevShortTime = cur;
                return;
            }

            if (!isShortsPlayerActive(video)) {
                prevShortTime = 0;
                return;
            }

            var now = lastProgressCheckAt;
            var userRecentlyPressed = (now - lastUserKeyAt) < 1200;

            if (!userRecentlyPressed && prevShortTime > 2.5 && cur < 1.5 && (prevShortTime - cur) > 2.0) {
                triggerNextShort("loop", video);
                return;
            }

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
            if (!isShortsContextLikely()) {
                boundShortVideo = null;
                prevShortTime = 0;
                return;
            }
            var video = findActiveVideo();
            if (!video) return;
            if (video !== boundShortVideo) {
                boundShortVideo = video;
                prevShortTime = 0;
                if (typeof video.addEventListener === "function" && !video._birdyShortsBound) {
                    video._birdyShortsBound = true;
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
            if (Date.now() - lastProgressCheckAt >= 500) {
                checkShortProgress(video);
            }
        }

        window.birdyIsShortsPlayerActive = function () {
            return isShortsPlayerActive(findActiveVideo());
        };
        window.birdySyncShortsAutoScroll = function () {
            isAutoScrollEnabled(true);
        };

        setInterval(bindShortVideo, 300);
    }
})();
