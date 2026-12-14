// Return YouTube Dislike: shows an estimated dislike count on the "No me gusta" button, with data
// from https://returnyoutubedislike.com (returnyoutubedislikeapi.com).
// The /next response (7.32.300) has the button as likeButtonRenderer (TRANSPORT_CONTROLS_BUTTON_TYPE_LIKE_BUTTON)
// with dislikeCountText / dislikeCountWithDislikeText / dislikeCountWithUndislikeText; the count is
// fetched through the app (youtv.request) and written into that same object, which the player reads
// when it draws its controls.
(function () {
    if (!window.youtv || !youtv.request) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var cache = new Map(); // videoId -> { dislikes, expires }; bounded to long TV sessions.
    var inFlight = new Map(); // videoId -> Array<renderer>
    var CACHE_LIMIT = 100;
    var CACHE_TTL = 10 * 60 * 1000;
    var MAX_DEPTH = 30;
    var VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
    var MARKERS = ["likeButtonRenderer"];

    var numberFormatter = null;
    var formatterLocale = null;
    var cachedLocale = null;
    var localeCheckedAt = 0;

    function getLocale(now) {
        if (cachedLocale !== null && now - localeCheckedAt < 5000) {
            return cachedLocale;
        }
        try {
            cachedLocale = typeof youtv.locale === "function" ? youtv.locale() : "en";
        } catch (e) {
            cachedLocale = "en";
        }
        localeCheckedAt = now;
        return cachedLocale;
    }

    function compact(n, now) {
        try {
            var language = getLocale(now);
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

    function apply(renderer, dislikes, now) {
        var label = youtv.t("ryd.count", { count: dislikes });
        var count = compact(dislikes, now);
        renderer.dislikeCountText = text(count, label);
        renderer.dislikeCountWithUndislikeText = text(count, label);
        renderer.dislikeCountWithDislikeText = text(
            compact(dislikes + 1, now),
            youtv.t("ryd.count", { count: dislikes + 1 })
        );
    }

    function setCached(id, dislikes, now) {
        if (cache.has(id)) {
            cache.delete(id);
        } else if (cache.size >= CACHE_LIMIT) {
            var oldestKey = cache.keys().next().value;
            if (oldestKey !== undefined) cache.delete(oldestKey);
        }
        cache.set(id, { dislikes: dislikes, expires: now + CACHE_TTL });
    }

    function findLikeButtons(node, depth, out) {
        if (!node || typeof node !== "object" || depth > MAX_DEPTH) return out;
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                var item = node[i];
                if (item && typeof item === "object") {
                    findLikeButtons(item, depth + 1, out);
                }
            }
            return out;
        }
        var lbr = node.likeButtonRenderer;
        if (lbr && lbr.target && lbr.target.videoId) {
            out.push(lbr);
            return out;
        }
        for (var key in node) {
            if (!hasOwn.call(node, key)) continue;
            var child = node[key];
            if (child && typeof child === "object") {
                findLikeButtons(child, depth + 1, out);
            }
        }
        return out;
    }

    function fetchDislikes(id, renderer) {
        var waiters = inFlight.get(id);
        if (waiters) {
            waiters.push(renderer);
            return;
        }
        inFlight.set(id, [renderer]);

        youtv.request("https://returnyoutubedislikeapi.com/votes?videoId=" + id, function (status, body) {
            var pending = inFlight.get(id) || [];
            inFlight.delete(id);

            if (status !== 200) return;
            var data;
            try {
                data = youtv.rawParse(body);
            } catch (e) {
                return;
            }
            if (!data || typeof data.dislikes !== "number" || !isFinite(data.dislikes) || data.dislikes < 0) {
                return;
            }

            var doneAt = Date.now();
            setCached(id, data.dislikes, doneAt);

            for (var i = 0; i < pending.length; i++) {
                apply(pending[i], data.dislikes, doneAt);
            }
            youtv.report("ryd: " + id + " " + data.dislikes + " dislikes");
        });
    }

    youtv.feature({
        id: "ryd",
        nameKey: "feature.ryd.name",
        summaryKey: "feature.ryd.summary",
        defaultEnabled: true,
        onResponse: function (response, settings, text) {
            if (!response || (!response.transportControls && !response.contents && !response.frameworkUpdates)) return;
            if (!youtv.mentions(text, MARKERS)) return;

            var controls = response.transportControls && response.transportControls.transportControlsRenderer;
            var buttons = controls
                ? findLikeButtons([controls.promotedActions, controls.engagementActions, controls.settingActions], 0, [])
                : findLikeButtons(response, 0, []);

            if (!buttons.length) return;
            var now = Date.now();

            for (var i = 0; i < buttons.length; i++) {
                var renderer = buttons[i];
                if (!renderer || renderer.hideDislikeButton) continue;
                var id = renderer.target && renderer.target.videoId;
                if (!id || !VIDEO_ID_RE.test(id)) continue;

                var cached = cache.get(id);
                if (cached) {
                    if (cached.expires > now) {
                        cache.delete(id);
                        cache.set(id, cached);
                        apply(renderer, cached.dislikes, now);
                        continue;
                    }
                    cache.delete(id);
                }

                fetchDislikes(id, renderer);
            }
        }
    });
})();
