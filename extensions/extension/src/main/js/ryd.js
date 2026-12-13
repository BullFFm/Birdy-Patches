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
    var VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
    var API_BASE = "https://returnyoutubedislikeapi.com/votes?videoId=";
    var MARKERS = ["likeButtonRenderer"];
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
        var lbr = node.likeButtonRenderer;
        if (lbr && lbr.target && lbr.target.videoId) {
            out.push(lbr);
            return out;
        }
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                var child = node[i];
                if (child && typeof child === "object") findLikeButtons(child, depth + 1, out);
            }
            return out;
        }
        for (var key in node) {
            if (Object.prototype.hasOwnProperty.call(node, key)) {
                var val = node[key];
                if (val && typeof val === "object") findLikeButtons(val, depth + 1, out);
            }
        }
        return out;
    }

    youtv.feature({
        id: "ryd",
        nameKey: "feature.ryd.name",
        summaryKey: "feature.ryd.summary",
        defaultEnabled: true,
        onResponse: function (response, settings, text) {
            if (!response || (!response.transportControls && !response.contents && !response.frameworkUpdates)) return;
            if (!youtv.mentions(text, MARKERS)) return;
            // The like button is one of the player controls (/next); only other responses are walked.
            var controls = response.transportControls && response.transportControls.transportControlsRenderer;
            var buttons = findLikeButtons(
                controls ? [controls.promotedActions, controls.engagementActions, controls.settingActions] : response,
                0,
                []
            );
            var len = buttons.length;
            if (!len) return;
            var now = Date.now();
            for (var i = 0; i < len; i++) {
                var renderer = buttons[i];
                if (renderer.hideDislikeButton) continue;
                var id = renderer.target.videoId;
                if (typeof id !== "string" || !VIDEO_ID_RE.test(id)) continue;
                var cached = cache.get(id);
                if (cached && cached.expires > now) {
                    apply(renderer, cached.dislikes);
                    continue;
                }
                cache.delete(id);
                (function (videoId, targetRenderer) {
                    youtv.request(API_BASE + videoId, function (status, body) {
                        if (status !== 200) return;
                        var data;
                        try { data = youtv.rawParse(body); } catch (e) { return; }
                        if (!data || typeof data.dislikes !== "number" || !isFinite(data.dislikes) || data.dislikes < 0) return;
                        var dislikes = data.dislikes;
                        var ts = Date.now();
                        if (!cache.has(videoId) && cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
                        cache.set(videoId, { dislikes: dislikes, expires: ts + CACHE_TTL });
                        apply(targetRenderer, dislikes);
                        youtv.report("ryd: " + videoId + " " + dislikes + " dislikes");
                    });
                })(id, renderer);
            }
        }
    });
})();
