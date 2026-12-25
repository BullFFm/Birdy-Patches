// Return YouTube Dislike: shows an estimated dislike count on the "No me gusta" button, with data
// from https://returnyoutubedislike.com (returnyoutubedislikeapi.com).
// The /next response (7.32.300) has the button as likeButtonRenderer (TRANSPORT_CONTROLS_BUTTON_TYPE_LIKE_BUTTON)
// with dislikeCountText / dislikeCountWithDislikeText / dislikeCountWithUndislikeText; the count is
// fetched through the app (youtv.request) and written into that same object, which the player reads
// when it draws its controls.
(function () {
    if (!window.youtv || !youtv.request) return;

    var cache = new Map(); // videoId -> { dislikes, expires }; bounded to long TV sessions.
    var CACHE_LIMIT = 100;
    var CACHE_TTL = 10 * 60 * 1000;
    var API_URL = "https://returnyoutubedislikeapi.com/votes?videoId=";
    var VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
    var MARKERS = ["likeButtonRenderer"];
    var hasOwn = Object.prototype.hasOwnProperty;
    // Branches response-tree.js does not walk (thumbnails, tracking, ...) never hold a like button either.
    var SKIP = youtv.treeSkipBranches || {};
    var numberFormatter = null;
    var formatterLocale = null;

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
        var label = youtv.t("ryd.count", { count: dislikes });
        var count = compact(dislikes);
        renderer.dislikeCountText = text(count, label);
        renderer.dislikeCountWithUndislikeText = text(count, label);
        renderer.dislikeCountWithDislikeText = text(compact(dislikes + 1), youtv.t("ryd.count", { count: dislikes + 1 }));
    }

    function findLikeButtons(node, depth, out) {
        if (!node || typeof node !== "object" || depth > 30) return out;
        var like = node.likeButtonRenderer;
        if (like && like.target && like.target.videoId) {
            out.push(like);
            return out;
        }
        if (Array.isArray(node)) {
            // Lists (the long ones of a feed response) by index: no property enumeration, no key lookups.
            for (var i = 0; i < node.length; i++) {
                var item = node[i];
                if (item && typeof item === "object") findLikeButtons(item, depth + 1, out);
            }
            return out;
        }
        for (var key in node) {
            if (hasOwn.call(node, key) && SKIP[key] !== true) findLikeButtons(node[key], depth + 1, out);
        }
        return out;
    }

    function cachedDislikes(id) {
        var cached = cache.get(id);
        if (!cached) return -1;
        if (cached.expires > Date.now()) return cached.dislikes;
        cache.delete(id);
        return -1;
    }

    function showDislikes(renderer) {
        if (renderer.hideDislikeButton) return;
        var id = renderer.target.videoId;
        if (!VIDEO_ID_RE.test(id)) return;
        var known = cachedDislikes(id);
        if (known >= 0) {
            apply(renderer, known);
            return;
        }
        youtv.request(API_URL + id, function (status, body) {
            // Callers of one request share its answer: the first stores it, the others find it in the cache.
            var dislikes = cachedDislikes(id);
            if (dislikes < 0) {
                if (status !== 200) return;
                var data;
                try { data = youtv.rawParse(body); } catch (e) { return; }
                if (!data || typeof data.dislikes !== "number" || !isFinite(data.dislikes) || data.dislikes < 0) return;
                dislikes = data.dislikes;
                if (!cache.has(id) && cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
                cache.set(id, { dislikes: dislikes, expires: Date.now() + CACHE_TTL });
                youtv.report("ryd: " + id + " " + dislikes + " dislikes");
            }
            apply(renderer, dislikes);
        });
    }

    youtv.feature({
        id: "ryd",
        nameKey: "feature.ryd.name",
        summaryKey: "feature.ryd.summary",
        defaultEnabled: true,
        onResponse: function (response, settings, text) {
            if (!response.transportControls && !response.contents && !response.frameworkUpdates) return;
            if (!youtv.mentions(text, MARKERS)) return;
            // The like button is one of the player controls (/next); only other responses are walked.
            var controls = response.transportControls && response.transportControls.transportControlsRenderer;
            var buttons = controls
                ? findLikeButtons([controls.promotedActions, controls.engagementActions, controls.settingActions], 0, [])
                : findLikeButtons(response, 0, []);
            buttons.forEach(showDislikes);
        }
    });
})();
