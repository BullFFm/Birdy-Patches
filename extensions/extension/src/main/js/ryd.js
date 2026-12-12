// Return YouTube Dislike: shows an estimated dislike count on the "No me gusta" button, with data
// from https://returnyoutubedislike.com (returnyoutubedislikeapi.com).
// The /next response (7.32.300) has the button as likeButtonRenderer (TRANSPORT_CONTROLS_BUTTON_TYPE_LIKE_BUTTON)
// with dislikeCountText / dislikeCountWithDislikeText / dislikeCountWithUndislikeText; the count is
// fetched through the app (youtv.request) and written into that same object, which the player reads
// when it draws its controls.
(function () {
    if (!window.youtv || !youtv.request) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
    var CACHE_LIMIT = 100;
    var CACHE_TTL = 10 * 60 * 1000;

    var cache = new Map(); // videoId -> { dislikes, expires }; bounded to long TV sessions.
    var numberFormatter = null;
    var formatterLocale = null;

    function pruneExpired(now) {
        cache.forEach(function (entry, key) {
            if (!entry || entry.expires <= now) cache.delete(key);
        });
    }

    function storeCache(id, dislikes, now) {
        if (cache.has(id)) cache.delete(id);
        pruneExpired(now);
        while (cache.size >= CACHE_LIMIT) {
            var oldestKey = cache.keys().next().value;
            if (oldestKey === undefined) break;
            cache.delete(oldestKey);
        }
        cache.set(id, { dislikes: dislikes, expires: now + CACHE_TTL });
    }

    function compact(n) {
        try {
            var language = youtv.locale();
            if (!numberFormatter || formatterLocale !== language) {
                numberFormatter = new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 });
                formatterLocale = language;
            }
            return numberFormatter.format(n);
        } catch (e) {}
        if (n >= 1e6) return (Math.round(n / 1e5) / 10) + " M";
        if (n >= 1e3) return (Math.round(n / 1e2) / 10) + " K";
        return String(n);
    }

    function text(value, label) {
        return { simpleText: value, accessibility: { accessibilityData: { label: label } } };
    }

    function apply(renderer, dislikes) {
        if (!renderer || typeof renderer !== "object") return;
        var label = youtv.t("ryd.count", { count: dislikes });
        var count = compact(dislikes);
        var nextDislikes = dislikes + 1;
        renderer.dislikeCountText = text(count, label);
        renderer.dislikeCountWithUndislikeText = text(count, label);
        renderer.dislikeCountWithDislikeText = text(compact(nextDislikes), youtv.t("ryd.count", { count: nextDislikes }));
    }

    function collectLikeButtons(node, depth, out) {
        if (!node || typeof node !== "object" || depth > 30) return;
        var renderer = node.likeButtonRenderer;
        if (renderer && typeof renderer === "object" && renderer.target && renderer.target.videoId) {
            out.push(renderer);
            return;
        }
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                collectLikeButtons(node[i], depth + 1, out);
            }
            return;
        }
        for (var key in node) {
            if (hasOwn.call(node, key)) {
                collectLikeButtons(node[key], depth + 1, out);
            }
        }
    }

    function handleRenderer(renderer) {
        if (!renderer || renderer.hideDislikeButton) return;
        var target = renderer.target;
        var id = target && target.videoId;
        if (typeof id !== "string" || !VIDEO_ID_RE.test(id)) return;

        var now = Date.now();
        var cached = cache.get(id);
        if (cached) {
            if (cached.expires > now) {
                cache.delete(id);
                cache.set(id, cached);
                apply(renderer, cached.dislikes);
                return;
            }
            cache.delete(id);
        }

        youtv.request("https://returnyoutubedislikeapi.com/votes?videoId=" + id, function (status, body) {
            if (status !== 200 || renderer.hideDislikeButton) return;
            var data;
            try { data = youtv.rawParse(body); } catch (e) { return; }
            if (!data || typeof data.dislikes !== "number" || !isFinite(data.dislikes) || data.dislikes < 0) return;
            var stamp = Date.now();
            storeCache(id, data.dislikes, stamp);
            apply(renderer, data.dislikes);
            youtv.report("ryd: " + id + " " + data.dislikes + " dislikes");
        });
    }

    youtv.feature({
        id: "ryd",
        nameKey: "feature.ryd.name",
        summaryKey: "feature.ryd.summary",
        defaultEnabled: true,
        onResponse: function (response, settings, text) {
            if (!response.transportControls && !response.contents && !response.frameworkUpdates) return;
            if (!youtv.mentions(text, ["likeButtonRenderer"])) return;
            // The like button is one of the player controls (/next); only other responses are walked.
            var controls = response.transportControls && response.transportControls.transportControlsRenderer;
            var source = controls
                ? [controls.promotedActions, controls.engagementActions, controls.settingActions]
                : response;
            var buttons = [];
            collectLikeButtons(source, 0, buttons);
            for (var i = 0; i < buttons.length; i++) {
                handleRenderer(buttons[i]);
            }
        }
    });
})();
