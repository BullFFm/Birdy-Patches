// Hide YouTube Premium promotions: "try Premium" banners and pop-ups in feeds, the player and the
// guide. Promotions are matched by renderer/viewModel name (language independent):
// - list items whose renderer is a promo/upsell one (mealbarPromoRenderer, statementBannerRenderer,
//   upsellDialogRenderer, ...);
// - actions that open such a renderer as a pop-up (openPopupAction.popup.<promo renderer>).
// The "Obtener YouTube Premium" settings card is handled by runtime.js (Custom branding).
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;

    var PREFIXES = [
        "mealbarPromo", "bannerPromo", "statementBanner", "backgroundPromo", "primetimePromo",
        "premiumUpsell", "upsellDialog", "tvUpsellDialog", "upsellPromo", "ypcPromo",
        "promoHeader", "unlimitedOffer", "brandPromo", "interstitialPromo", "tvSurfacePromo"
    ];
    var PROMO = new RegExp("^(" + PREFIXES.join("|") + ")\\w*(Renderer|ViewModel)$|Upsell\\w*(Renderer|ViewModel)$");
    var MARKERS = PREFIXES.concat(["Upsell"]);

    var SKIP_WALK_KEYS = {
        trackingParams: true,
        thumbnails: true,
        loggingDirectives: true,
        accessibility: true,
        menu: true,
        onLongPressCommand: true
    };

    // Bounded cache for repeated renderer/viewModel names
    var rendererMatches = Object.create(null);
    var rendererMatchCount = 0;

    function isPromoKey(key) {
        var len = key.length;
        if (len < 13) return false;
        var last = key.charCodeAt(len - 1);
        if (last !== 114 && last !== 108) return false; // 'r' (Renderer) or 'l' (ViewModel)
        if (last === 114 ? key.slice(-8) !== "Renderer" : key.slice(-9) !== "ViewModel") return false;

        var cacheKey = ":" + key;
        var cached = rendererMatches[cacheKey];
        if (cached !== undefined) return cached;
        if (rendererMatchCount >= 1024) {
            rendererMatches = Object.create(null);
            rendererMatchCount = 0;
        }
        rendererMatchCount++;
        return (rendererMatches[cacheKey] = PROMO.test(key));
    }

    function promoKey(object) {
        if (!object || typeof object !== "object" || Array.isArray(object)) return null;
        for (var key in object) {
            if (!SKIP_WALK_KEYS[key] && hasOwn.call(object, key) && isPromoKey(key)) return key;
        }
        return null;
    }

    function hasPromoAction(obj, depth) {
        if (!obj || typeof obj !== "object" || depth > 4) return false;
        var popup = (obj.openPopupAction && obj.openPopupAction.popup) ||
            (obj.command && obj.command.openPopupAction && obj.command.openPopupAction.popup);
        if (promoKey(popup)) return true;

        var dlgCmd = obj.showDialogCommand || (obj.command && obj.command.showDialogCommand);
        if (dlgCmd) {
            var dialog = (dlgCmd.panelLoadingStrategy && dlgCmd.panelLoadingStrategy.inlineContent) || dlgCmd.dialog;
            if (promoKey(dialog)) return true;
        }

        var exec = obj.commandExecutorCommand || (obj.command && obj.command.commandExecutorCommand);
        if (exec && Array.isArray(exec.commands)) {
            for (var i = 0; i < exec.commands.length; i++) {
                if (hasPromoAction(exec.commands[i], depth + 1)) return true;
            }
        }
        return false;
    }

    function isPromo(item) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        if (promoKey(item)) return true;
        if (hasPromoAction(item, 0)) return true;
        if (item.onSelectCommand && hasPromoAction(item.onSelectCommand, 0)) return true;
        if (item.navigationEndpoint && hasPromoAction(item.navigationEndpoint, 0)) return true;
        return false;
    }

    function isEmptyPromoWrapper(entry) {
        if (!entry || typeof entry !== "object") return false;
        var isr = entry.itemSectionRenderer;
        var shelf = entry.shelfRenderer || (isr && Array.isArray(isr.contents) &&
            isr.contents.length === 1 && isr.contents[0] && isr.contents[0].shelfRenderer);

        if (shelf && shelf.content && typeof shelf.content === "object") {
            var list = shelf.content.horizontalListRenderer || shelf.content.gridRenderer || shelf.content.expandedShelfContentsRenderer;
            if (list && Array.isArray(list.items) && list.items.length === 0) return true;
        }
        if (isr && Array.isArray(isr.contents) && isr.contents.length === 0) return true;

        var rsr = entry.richSectionRenderer;
        if (rsr && rsr.content && rsr.content.richShelfRenderer) {
            var c = rsr.content.richShelfRenderer.contents;
            if (Array.isArray(c) && c.length === 0) return true;
        }

        var gsr = entry.guideSectionRenderer;
        if (gsr && Array.isArray(gsr.items) && gsr.items.length === 0) return true;

        return false;
    }

    function pruneEmptyWrappers(node, depth) {
        if (!node || typeof node !== "object" || depth > 10) return;
        if (Array.isArray(node)) {
            var w = 0;
            for (var r = 0, len = node.length; r < len; r++) {
                var el = node[r];
                if (el && typeof el === "object") pruneEmptyWrappers(el, depth + 1);
                if (isEmptyPromoWrapper(el)) continue;
                if (w !== r) node[w] = el;
                w++;
            }
            if (w !== len) node.splice(w, len - w);
            return;
        }
        for (var k in node) {
            if (SKIP_WALK_KEYS[k] || !hasOwn.call(node, k)) continue;
            var child = node[k];
            if (child && typeof child === "object") {
                pruneEmptyWrappers(child, depth + 1);
            }
        }
    }

    youtv.feature({
        id: "premium-promos",
        nameKey: "feature.premium-promos.name",
        summaryKey: "feature.premium-promos.summary",
        defaultEnabled: true,
        afterTree: function (response, removed) {
            if (removed > 0) pruneEmptyWrappers(response, 0);
        },
        treeFilter: {
            markers: MARKERS,
            item: isPromo,
            key: isPromoKey,
            report: function (removed) { youtv.report("premium-promos: removed " + removed + " promotion(s)"); }
        }
    });
})();
