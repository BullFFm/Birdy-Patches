// Return YouTube Dislike: shows an estimated dislike count on the dislike button, with data
// from https://returnyoutubedislike.com (returnyoutubedislikeapi.com).
(function () {
    if (!window.youtv || !youtv.request) return;

    var API_BASE = "https://returnyoutubedislikeapi.com";
    var API_PATH = "/votes?videoId=";

    var cache = new Map(); // videoId -> { dislikes, expires }; bounded to long TV sessions.
    var inFlight = new Map(); // videoId -> Array<target>
    var CACHE_LIMIT = 100;
    var CACHE_TTL = 10 * 60 * 1000;
    var NEGATIVE_TTL = 2 * 60 * 1000;
    var numberFormatter = null;
    var formatterLocale = null;
    var compactSupported = null;
    var VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;

    var SKIP_WALK_KEYS = {
        trackingParams: true,
        loggingDirectives: true,
        thumbnails: true,
        accessibility: true,
        menu: true
    };

    function putCache(id, dislikes, ttl) {
        cache.delete(id);
        if (cache.size >= CACHE_LIMIT) {
            cache.delete(cache.keys().next().value);
        }
        cache.set(id, { dislikes: dislikes, expires: Date.now() + ttl });
    }

    function compact(n) {
        try {
            var language = youtv.locale();
            if (compactSupported !== false && (!numberFormatter || formatterLocale !== language)) {
                var fmt = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
                // Verify Cobalt actually supports compact notation instead of returning full numbers
                if (fmt.format(1500000).length >= 6) {
                    compactSupported = false;
                } else {
                    compactSupported = true;
                    numberFormatter = fmt;
                    formatterLocale = language;
                }
            }
            if (compactSupported && numberFormatter) {
                return numberFormatter.format(n);
            }
        } catch (e) {
            compactSupported = false;
        }
        if (n >= 1e9) return (Math.round(n / 1e8) / 10) + "B";
        if (n >= 1e6) return (Math.round(n / 1e5) / 10) + "M";
        if (n >= 1e3) return (Math.round(n / 1e2) / 10) + "K";
        return String(n);
    }

    function text(value, label) {
        return { simpleText: value, accessibility: { accessibilityData: { label: label } } };
    }

    function apply(target, dislikes) {
        if (dislikes < 0) return;
        var label = youtv.t("ryd.count", { count: dislikes });
        var count = compact(dislikes);
        var labelPlus = youtv.t("ryd.count", { count: dislikes + 1 });
        var countPlus = compact(dislikes + 1);
        var likeBtn = target.likeRenderer;
        var dislikeBtn = target.dislikeRenderer;

        if (likeBtn) {
            likeBtn.dislikeCountText = text(count, label);
            likeBtn.dislikeCountWithUndislikeText = text(count, label);
            likeBtn.dislikeCountWithDislikeText = text(countPlus, labelPlus);
        }
        if (dislikeBtn) {
            dislikeBtn.defaultText = text(count, label);
            dislikeBtn.toggledText = text(countPlus, labelPlus);
        }
    }

    function findLikeButtons(node, depth, out) {
        if (!node || typeof node !== "object" || depth > 36) return out;

        if (isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                var el = node[i];
                if (el && typeof el === "object") findLikeButtons(el, depth + 1, out);
            }
            return out;
        }

        // Standard likeButtonRenderer (holds dislikeCountText in YouTube TV)
        var lbr = node.likeButtonRenderer;
        if (lbr && lbr.target && typeof lbr.target.videoId === "string" && VIDEO_ID_RE.test(lbr.target.videoId)) {
            out.push({
                videoId: lbr.target.videoId,
                hidden: !!lbr.hideDislikeButton,
                likeRenderer: lbr,
                dislikeRenderer: node.dislikeButtonRenderer || null
            });
            return out;
        }

        // Segmented like/dislike wrapper (Shorts & newer Leanback layouts)
        var seg = node.segmentedLikeDislikeButtonRenderer;
        if (seg && typeof seg === "object") {
            var segLike = seg.likeButton && seg.likeButton.likeButtonRenderer;
            var segDislike = seg.dislikeButton && seg.dislikeButton.dislikeButtonRenderer;
            var segId = (segLike && segLike.target && segLike.target.videoId) ||
                (segDislike && segDislike.target && segDislike.target.videoId);
            if (typeof segId === "string" && VIDEO_ID_RE.test(segId)) {
                out.push({
                    videoId: segId,
                    hidden: !!(segLike && segLike.hideDislikeButton),
                    likeRenderer: segLike || null,
                    dislikeRenderer: segDislike || null
                });
                return out;
            }
        }

        for (var key in node) {
            if (SKIP_WALK_KEYS[key] || !hasOwn.call(node, key)) continue;
            var child = node[key];
            if (child && typeof child === "object") findLikeButtons(child, depth + 1, out);
        }
        return out;
    }

    youtv.feature({
        id: "ryd",
        nameKey: "feature.ryd.name",
        summaryKey: "feature.ryd.summary",
        defaultEnabled: true,
        onResponse: function (response, settings, text) {
            if (!response.transportControls && !response.contents && !response.frameworkUpdates &&
                !response.playerOverlays && !response.onResponseReceivedActions && !response.onResponseReceivedEndpoints) {
                return;
            }
            if (!youtv.mentions(text, ["likeButtonRenderer", "segmentedLikeDislikeButtonRenderer"])) return;

            var controls = response.transportControls && response.transportControls.transportControlsRenderer;
            var buttons = controls
                ? findLikeButtons([controls.promotedActions, controls.engagementActions, controls.settingActions], 0, [])
                : findLikeButtons(response, 0, []);

            var now = Date.now();
            for (var i = 0; i < buttons.length; i++) {
                var target = buttons[i];
                if (target.hidden) continue;
                var id = target.videoId;

                var cached = cache.get(id);
                if (cached && cached.expires > now) {
                    cache.delete(id);
                    cache.set(id, cached);
                    apply(target, cached.dislikes);
                    continue;
                }
                cache.delete(id);

                var waiters = inFlight.get(id);
                if (waiters) {
                    waiters.push(target);
                    continue;
                }

                inFlight.set(id, [target]);
                (function (videoId) {
                    try {
                        youtv.request(API_BASE + API_PATH + encodeURIComponent(videoId), function (status, body) {
                            var targets = inFlight.get(videoId) || [];
                            inFlight.delete(videoId);

                            if (status !== 200) {
                                if (status === 404) putCache(videoId, -1, NEGATIVE_TTL);
                                return;
                            }
                            var data;
                            try { data = youtv.rawParse(body); } catch (e) { return; }
                            if (!data || typeof data.dislikes !== "number" || !isFinite(data.dislikes) || data.dislikes < 0) {
                                putCache(videoId, -1, NEGATIVE_TTL);
                                return;
                            }
                            putCache(videoId, data.dislikes, CACHE_TTL);
                            for (var t = 0; t < targets.length; t++) {
                                apply(targets[t], data.dislikes);
                            }
                            youtv.report("ryd: " + videoId + " " + data.dislikes + " dislikes");
                        });
                    } catch (e) {
                        inFlight.delete(videoId);
                    }
                })(id);
            }
        }
    });
})();
