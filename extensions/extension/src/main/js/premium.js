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

    var PREFIXES = [
        "mealbarPromo", "bannerPromo", "statementBanner", "backgroundPromo", "primetimePromo",
        "premiumUpsell", "upsellDialog", "tvUpsellDialog", "upsellPromo", "ypcPromo", "promoHeader"
    ];
    var MARKERS = PREFIXES.concat(["Upsell"]);

    // Shortest match is "UpsellRenderer" (14 chars); reject shorter keys in O(1).
    var MIN_KEY_LEN = 14;

    var rendererMatches = Object.create(null);
    var rendererMatchCount = 0;

    function isWordChars(str, start, end) {
        for (var i = start; i < end; i++) {
            var c = str.charCodeAt(i);
            if (!((c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95)) {
                return false;
            }
        }
        return true;
    }

    function matchPromoRule(key, len) {
        var suffixStart = len - 8;
        if (key.indexOf("Renderer", suffixStart) === -1) return false;

        for (var i = 0; i < PREFIXES.length; i++) {
            var p = PREFIXES[i];
            if (key.indexOf(p) === 0) {
                return isWordChars(key, p.length, suffixStart);
            }
        }

        var upsellIdx = key.indexOf("Upsell");
        if (upsellIdx !== -1 && upsellIdx <= suffixStart) {
            return isWordChars(key, upsellIdx + 6, suffixStart);
        }

        return false;
    }

    function isPromoKey(key) {
        var len = key.length;
        if (len < MIN_KEY_LEN || key.charCodeAt(len - 8) !== 82 /* 'R' */) return false;

        var cached = rendererMatches[key];
        if (cached !== undefined) return cached;

        if (rendererMatchCount >= 256) {
            rendererMatches = Object.create(null);
            rendererMatchCount = 0;
        }
        rendererMatchCount++;
        return (rendererMatches[key] = matchPromoRule(key, len));
    }

    function hasPromoKey(obj) {
        if (!obj || typeof obj !== "object" || isArray(obj)) return false;
        for (var key in obj) {
            if (hasOwn.call(obj, key) && isPromoKey(key)) return true;
        }
        return false;
    }

    function isPromo(item) {
        if (!item || typeof item !== "object" || isArray(item)) return false;
        if (hasPromoKey(item)) return true;
        var action = item.openPopupAction;
        return !!(action && hasPromoKey(action.popup));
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
