// Hide YouTube Premium promotions: "try Premium" banners and pop-ups in feeds, the player and the
// guide. Promotions are matched by renderer name (language independent):
// - list items whose renderer is a promo/upsell one (mealbarPromoRenderer, statementBannerRenderer,
//   upsellDialogRenderer, ...);
// - actions that open such a renderer as a pop-up (openPopupAction.popup.<promo renderer>).
// The "Obtener YouTube Premium" settings card is handled by runtime.js (Custom branding).
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;

    // "backgroundPromo" is not here: YouTube also uses backgroundPromoRenderer for EMPTY-STATE messages ("No
    // results", "This playlist is empty"), which must stay. It is removed only when it is a Premium offer
    // (isPremiumBackgroundPromo below).
    var PREFIXES = ["mealbarPromo", "bannerPromo", "statementBanner", "primetimePromo",
        "premiumUpsell", "upsellDialog", "tvUpsellDialog", "upsellPromo", "ypcPromo", "promoHeader"];
    var PROMO = new RegExp("^(" + PREFIXES.join("|") + ")\\w*Renderer$|Upsell\\w*Renderer$");
    // Every name PROMO matches contains one of these. One regular expression scans the raw response text once,
    // several times faster than one indexOf per marker (youtv.mentions accepts it in place of a list of strings).
    var MARKERS = new RegExp(PREFIXES.concat(["Upsell", "backgroundPromo"]).join("|"));
    var PREMIUM_HINT = /premium|upsell|ypc|primetime/i;

    // Opaque tokens (base64 tracking and endpoint parameters) hold "ypc" or "premium" by chance now and then,
    // and the old test (a regular expression over the whole serialized renderer) removed an empty-state message
    // for it. Their values are not read; their keys still are (ypcGetOffersEndpoint, ...).
    var OPAQUE_FIELDS = Object.create(null);
    ["trackingParams", "clickTrackingParams", "loggingDirectives", "params", "token", "continuation",
        "serializedShareEntity", "serializedContextData"].forEach(function (name) { OPAQUE_FIELDS[name] = true; });

    // True when a key or a string value anywhere inside the node mentions Premium (no serialized copy is made).
    function hasPremiumHint(node, depth) {
        if (typeof node === "string") return PREMIUM_HINT.test(node);
        if (!node || typeof node !== "object" || depth > 30) return false;
        if (isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                if (hasPremiumHint(node[i], depth + 1)) return true;
            }
            return false;
        }
        for (var key in node) {
            if (!hasOwn.call(node, key)) continue;
            if (PREMIUM_HINT.test(key)) return true;
            if (OPAQUE_FIELDS[key] === true) continue;
            if (hasPremiumHint(node[key], depth + 1)) return true;
        }
        return false;
    }

    function isPremiumBackgroundPromo(object) {
        var renderer = object && object.backgroundPromoRenderer;
        if (!renderer || typeof renderer !== "object") return false;
        try { return hasPremiumHint(renderer, 0); } catch (e) { return false; }
    }

    // Most response fields cannot be renderers. Cache repeated renderer names only,
    // bounded so server-provided field names cannot accumulate indefinitely.
    var rendererMatches = Object.create(null);
    var rendererMatchCount = 0;
    function isPromoKey(key) {
        var last = key.length - 1;
        // Every promo name ends with "Renderer" (the shortest, "UpsellRenderer", has 14 characters).
        if (last < 13 || key.charCodeAt(last) !== 114 || key.charCodeAt(last - 7) !== 82) return false;
        var cached = rendererMatches[key];
        if (cached !== undefined) return cached;
        if (rendererMatchCount >= 256) {
            rendererMatches = Object.create(null);
            rendererMatchCount = 0;
        }
        rendererMatchCount++;
        return rendererMatches[key] = PROMO.test(key);
    }

    function hasPromoKey(object) {
        if (!object || typeof object !== "object" || isArray(object)) return false;
        for (var key in object) {
            if (hasOwn.call(object, key) && isPromoKey(key)) return true;
        }
        return false;
    }

    function isPromo(item) {
        if (!item || typeof item !== "object" || isArray(item)) return false;
        var action = null;
        for (var key in item) {
            if (!hasOwn.call(item, key)) continue;
            if (isPromoKey(key)) return true;
            if (key === "openPopupAction") action = item[key];
            else if (key === "backgroundPromoRenderer" && isPremiumBackgroundPromo(item)) return true;
        }
        var popup = action && action.popup;
        return hasPromoKey(popup) || isPremiumBackgroundPromo(popup);
    }

    youtv.feature({
        id: "premium-promos",
        nameKey: "feature.premium-promos.name",
        summaryKey: "feature.premium-promos.summary",
        defaultEnabled: true,
        treeFilter: {
            markers: MARKERS,
            item: isPromo,
            key: isPromoKey,
            report: function (removed) { youtv.report("premium-promos: removed " + removed + " promotion(s)"); }
        }
    });
})();
