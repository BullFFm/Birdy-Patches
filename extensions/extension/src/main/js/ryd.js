// Return YouTube Dislike counts for the TV watch transport bar and Shorts overlay.
(function () {
    if (!window.youtv) return;

    var API_BASE = "https://returnyoutubedislikeapi.com";
    var API_PATH = "/votes?videoId=";
    var CACHE_TTL = 10 * 60 * 1000;
    var NEGATIVE_TTL = 2 * 60 * 1000;
    var CACHE_LIMIT = 100;

    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;

    var cache = new Map();
    var inFlight = new Map();
    var numberFormatter = null;
    var formatterLocale = null;

    function compact(n) {
        try {
            var language = youtv.locale();
            if (formatterLocale !== language) {
                formatterLocale = language;
                numberFormatter = null;
                var fmt = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
                var sample = fmt.format(1500);
                if (sample !== "1500" && sample !== "1,500") {
                    numberFormatter = fmt;
                }
            }
            if (numberFormatter) {
                return numberFormatter.format(n);
            }
        } catch (e) {
            numberFormatter = null;
        }
        if (n >= 1e9) return (Math.round(n / 1e8) / 10) + "B";
        if (n >= 1e6) return (Math.round(n / 1e5) / 10) + "M";
        if (n >= 1e3) return (Math.round(n / 1e2) / 10) + "K";
        return String(n);
    }

    function text(value, accessibilityLabel) {
        return {
            simpleText: value,
            accessibility: { accessibilityData: { label: accessibilityLabel } }
        };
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

    var SKIP_WALK_KEYS = {
        trackingParams: true,
        loggingDirectives: true,
        thumbnails: true,
        accessibility: true,
        responseContext: true
    };

    function findLikeButtons(node, buttons, depth) {
        if (!node || typeof node !== "object" || depth > 36) return;
        if (isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                findLikeButtons(node[i], buttons, depth + 1);
            }
            return;
        }
        if (node.segmentedLikeDislikeButtonRenderer) {
            var seg = node.segmentedLikeDislikeButtonRenderer;
            var likeBtn = seg.likeButton && seg.likeButton.likeButtonRenderer;
            var dislikeBtn = seg.dislikeButton && seg.dislikeButton.dislikeButtonRenderer;
            var segId = (likeBtn && likeBtn.target && likeBtn.target.videoId) ||
                (dislikeBtn && dislikeBtn.target && dislikeBtn.target.videoId);
            if (typeof segId === "string" && segId.length === 11) {
                buttons.push({
                    videoId: segId,
                    likeRenderer: likeBtn || null,
                    dislikeRenderer: dislikeBtn || null,
                    hidden: !!(likeBtn && likeBtn.hideDislikeCount)
                });
                return;
            }
        }
        if (node.likeButtonRenderer) {
            var lb = node.likeButtonRenderer;
            var id = lb.target && lb.target.videoId;
            if (typeof id === "string" && id.length === 11) {
                buttons.push({
                    videoId: id,
                    likeRenderer: lb,
                    dislikeRenderer: null,
                    hidden: !!lb.hideDislikeCount
                });
                return;
            }
        }
        if (node.dislikeButtonRenderer) {
            var db = node.dislikeButtonRenderer;
            var dbId = db.target && db.target.videoId;
            if (typeof dbId === "string" && dbId.length === 11) {
                buttons.push({
                    videoId: dbId,
                    likeRenderer: null,
                    dislikeRenderer: db,
                    hidden: false
                });
                return;
            }
        }
        for (var key in node) {
            if (SKIP_WALK_KEYS[key] || !hasOwn.call(node, key)) continue;
            var child = node[key];
            if (child && typeof child === "object") {
                findLikeButtons(child, buttons, depth + 1);
            }
        }
    }

    function putCache(id, dislikes, ttl) {
        cache.delete(id);
        if (cache.size >= CACHE_LIMIT) {
            cache.delete(cache.keys().next().value);
        }
        cache.set(id, { dislikes: dislikes, expires: Date.now() + ttl });
    }

    youtv.feature({
        id: "ryd",
        nameKey: "feature.ryd.name",
        summaryKey: "feature.ryd.summary",
        defaultEnabled: true,
        onResponse: function (response, settings, text) {
            if (!youtv.mentions(text, ["likeButtonRenderer", "segmentedLikeDislikeButtonRenderer", "dislikeButtonRenderer"])) return;
            var buttons = [];
            findLikeButtons(response, buttons, 0);
            if (!buttons.length) return;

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
                            var cleanDislikes = Math.floor(data.dislikes);
                            putCache(videoId, cleanDislikes, CACHE_TTL);
                            for (var t = 0; t < targets.length; t++) {
                                apply(targets[t], cleanDislikes);
                            }
                            youtv.report("ryd: " + videoId + " " + cleanDislikes + " dislikes");
                        });
                    } catch (e) {
                        inFlight.delete(videoId);
                    }
                })(id);
            }
        }
    });
})();
