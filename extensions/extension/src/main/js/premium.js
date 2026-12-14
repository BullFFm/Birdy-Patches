// Hide YouTube Premium promotions: "try Premium" banners and pop-ups in feeds, the player and the
// guide. Promotions are matched by renderer name (language independent):
// - list items whose renderer is a promo/upsell one (mealbarPromoRenderer, statementBannerRenderer,
//   upsellDialogRenderer, ...);
// - actions that open such a renderer as a pop-up (openPopupAction.popup.<promo renderer>).
// The "Obtener YouTube Premium" settings card is handled by runtime.js (Custom branding).
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var PREFIXES = [
        "mealbarPromo", "bannerPromo", "statementBanner", "backgroundPromo", "primetimePromo",
        "premiumUpsell", "upsellDialog", "tvUpsellDialog", "upsellPromo", "ypcPromo", "promoHeader"
    ];
    var MARKERS = PREFIXES.concat(["Upsell"]);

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

    function matchPromoRule(key) {
        var len = key.length;
        if (len < 14 || !key.endsWith("Renderer")) return false;
        var suffixStart = len - 8;

        for (var i = 0; i < PREFIXES.length; i++) {
            var p = PREFIXES[i];
            if (key.startsWith(p)) {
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
        if (key.length < 14 || key.charCodeAt(key.length - 8) !== 82) return false;

        var cached = rendererMatches[key];
        if (cached !== undefined) return cached;

        if (rendererMatchCount >= 256) {
            rendererMatches = Object.create(null);
            rendererMatchCount = 0;
        }
        rendererMatchCount++;
        return rendererMatches[key] = matchPromoRule(key);
    }

    function hasPromoKey(object) {
        for (var key in object) {
            if (hasOwn.call(object, key) && isPromoKey(key)) return true;
        }
        return false;
    }

    function isPromo(item) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        if (hasPromoKey(item)) return true;
        var action = item.openPopupAction;
        if (action && typeof action === "object") {
            var popup = action.popup;
            if (popup && typeof popup === "object" && !Array.isArray(popup)) {
                return hasPromoKey(popup);
            }
        }
        return false;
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
