// Hide YouTube Premium promotions: "try Premium" banners and pop-ups in feeds, the player and the
// guide. Promotions are matched by renderer name (language independent):
// - list items whose renderer is a promo/upsell one (mealbarPromoRenderer, statementBannerRenderer,
//   upsellDialogRenderer, ...);
// - actions that open such a renderer as a pop-up (openPopupAction.popup.<promo renderer>).
// The "Obtener YouTube Premium" settings card is handled by runtime.js (Custom branding).
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var PREFIXES = ["mealbarPromo", "bannerPromo", "statementBanner", "backgroundPromo", "primetimePromo",
        "premiumUpsell", "upsellDialog", "tvUpsellDialog", "upsellPromo", "ypcPromo", "promoHeader"];
    var PROMO = new RegExp("^(" + PREFIXES.join("|") + ")\\w*Renderer$|Upsell\\w*Renderer$");
    // Every name PROMO matches contains one of these (checked on the raw text first: cheap).
    var MARKERS = PREFIXES.concat(["Upsell"]);

    // Most response fields cannot be renderers. Cache repeated renderer names only,
    // bounded so server-provided field names cannot accumulate indefinitely.
    var RENDERER_CACHE_LIMIT = 256;
    var rendererMatches = Object.create(null);
    var rendererMatchCount = 0;

    function isPromoKey(key) {
        if (typeof key !== "string" || key.indexOf("Renderer") === -1) return false;
        var cached = rendererMatches[key];
        if (cached !== undefined) return cached;
        if (rendererMatchCount >= RENDERER_CACHE_LIMIT) {
            rendererMatches = Object.create(null);
            rendererMatchCount = 0;
        }
        rendererMatchCount++;
        var matched = PROMO.test(key);
        rendererMatches[key] = matched;
        return matched;
    }

    function promoKey(object) {
        if (!object || typeof object !== "object" || Array.isArray(object)) return null;
        for (var key in object) {
            if (hasOwn.call(object, key) && isPromoKey(key)) return key;
        }
        return null;
    }

    function isPromo(item) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        if (promoKey(item) !== null) return true;
        var action = item.openPopupAction;
        if (!action || typeof action !== "object") return false;
        return promoKey(action.popup) !== null;
    }

    function reportRemoved(removed) {
        youtv.report("premium-promos: removed " + removed + " promotion(s)");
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
            report: reportRemoved
        }
    });
})();
