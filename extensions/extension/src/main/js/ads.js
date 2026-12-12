// Block ads:
// - video ads: remove the ad schedule from player responses before the player reads it;
// - sponsored tiles in feeds ("Patrocinado"): remove ad slot items from every list.
// Based on utv-runtime's "adblock" patch (MIT License, Copyright (c) 2026 Dylan Duff) and
// ysamjo/morphe-patches (GPLv3).
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var hasSet = typeof Set !== "undefined";

    var AD_KEYS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams", "adSafetyReason"];
    var AD_KEY_SET = hasSet ? new Set(AD_KEYS) : null;

    // Feed & overlay items that are ads (including TV QR code / companion / pause ads).
    var AD_ITEM_KEYS = ["adSlotRenderer", "inFeedAdLayoutRenderer", "promotedVideoRenderer",
        "compactPromotedVideoRenderer", "promotedSparklesWebRenderer", "promotedSparklesTextSearchRenderer",
        "reelAdRenderer", "shortsAdRenderer", "shortsAdsRenderer", "adParams", "adBreakParams",
        "adClientParams", "adPlaybackContext", "adBreakServiceRenderer", "adRenderer",
        "adPlacementRenderer", "reelPlayerAdOverlayRenderer", "adInfoRenderer", "adBadgeRenderer",
        "REEL_PLAYER_OVERLAY_STYLE_AD", "actionCompanionAdRenderer", "companionAdRenderer",
        "displayAdRenderer", "adPlayerOverlayRenderer", "invideoOverlayAdRenderer",
        "adActionInterstitialRenderer", "brandInteractionRenderer", "bannerPromoRenderer",
        "statementBannerRenderer", "qrCodeAdRenderer", "qrCodeBannerRenderer", "qrCodeRenderer",
        "shortsQrCodeRenderer", "reelQrCodeRenderer", "shortsAdOverlayRenderer",
        "reelAdOverlayRenderer", "pauseAdRenderer", "shoppingOverlayRenderer",
        "shoppingTimelyShelfRenderer", "productOverlayRenderer", "productListRenderer",
        "productCarouselRenderer", "merchandiseShelfRenderer", "sponsoredProductRenderer",
        "adLayoutLoggingData", "adSlotLoggingData"];
    var AD_ITEM_KEY_SET = hasSet ? new Set(AD_ITEM_KEYS) : null;

    var QR_AD_CSS_TEXT = (
        "ytlr-ad-overlay-renderer, ytlr-ad-player-overlay-renderer, ytlr-companion-ad-renderer, " +
        "ytlr-action-companion-ad-renderer, ytlr-pause-ad-renderer, ytlr-qr-code-ad-renderer, " +
        "ytlr-qr-code-banner-renderer, ytlr-shorts-qr-code-renderer, ytlr-reel-qr-code-renderer, " +
        "ytlr-shorts-ad-overlay-renderer, ytlr-reel-ad-overlay-renderer, " +
        "ytlr-invideo-overlay-ad-renderer, ytlr-shopping-overlay-renderer, ytlr-product-overlay-renderer, " +
        "ytlr-shopping-timely-shelf-renderer, ytlr-product-list-renderer, ytlr-merchandise-shelf-renderer, " +
        "[class*='qr-code-ad'], [class*='ad-qr'], [class*='pause-ad'], [class*='shopping-qr'], [class*='product-qr'], " +
        "[class*='timely-shelf'], [idomkey*='qr-ad'], [idomkey*='ad-qr'], [idomkey*='pause-ad'], " +
        "ytlr-watch-default [class*='qr-code'], ytlr-watch-default [class*='qrcode'], " +
        "ytlr-player-overlay [class*='qr-code'], ytlr-player-overlay [class*='qrcode'], " +
        "ytlr-watch-default ytlr-qr-code-renderer, ytlr-player-overlay ytlr-qr-code-renderer, " +
        "ytlr-shorts-page [class*='qr-code'], ytlr-shorts-page [class*='qrcode'], ytlr-shorts-page [idomkey*='qr'], " +
        "ytlr-shorts-page ytlr-qr-code-renderer, " +
        "ytlr-reel-player-overlay-renderer [class*='qr-code'], ytlr-reel-player-overlay-renderer [class*='qrcode'], " +
        "ytlr-reel-player-overlay-renderer [idomkey*='qr'], ytlr-reel-player-overlay-renderer ytlr-qr-code-renderer, " +
        "ytlr-shorts-player-overlay-renderer [class*='qr-code'], ytlr-shorts-player-overlay-renderer [class*='qrcode'], " +
        "ytlr-shorts-player-overlay-renderer [idomkey*='qr'], ytlr-shorts-player-overlay-renderer ytlr-qr-code-renderer, " +
        "ytlr-reel-video-renderer [class*='qr-code'], ytlr-reel-video-renderer [class*='qrcode'], " +
        "ytlr-reel-video-renderer ytlr-qr-code-renderer, " +
        "ytlr-shorts-player [class*='qr-code'], ytlr-shorts-player [class*='qrcode'], " +
        "ytlr-shorts-player ytlr-qr-code-renderer, " +
        "[class*='reel-player'] [class*='qr-code'], [class*='reel-player'] [class*='qrcode'], " +
        "[class*='reel-player'] ytlr-qr-code-renderer, " +
        "[class*='shorts-player'] [class*='qr-code'], [class*='shorts-player'] [class*='qrcode'], " +
        "[class*='shorts-player'] ytlr-qr-code-renderer { display: none !important; }"
    );

    var qrAdStyleEl = null;
    var lastQrAdCssState = null;
    function syncQrAdCss(enabled) {
        if (enabled === lastQrAdCssState) return;
        if (typeof document === "undefined" || typeof document.createElement !== "function") return;
        var root = document.head || document.documentElement;
        if (!root || typeof root.appendChild !== "function") return;
        try {
            if (!qrAdStyleEl) {
                qrAdStyleEl = document.getElementById ? document.getElementById("birdy-qr-ad-style") : null;
                if (!qrAdStyleEl) {
                    qrAdStyleEl = document.createElement("style");
                    qrAdStyleEl.id = "birdy-qr-ad-style";
                    root.appendChild(qrAdStyleEl);
                }
            }
            qrAdStyleEl.textContent = enabled ? QR_AD_CSS_TEXT : "";
            lastQrAdCssState = enabled;
        } catch (e) {}
    }

    function hasAdKey(obj) {
        if (AD_KEY_SET) {
            for (var key in obj) {
                if (hasOwn.call(obj, key) && AD_KEY_SET.has(key)) return true;
            }
            return false;
        }
        for (var i = 0; i < AD_KEYS.length; i++) {
            if (hasOwn.call(obj, AD_KEYS[i])) return true;
        }
        return false;
    }

    function stripAds(value) {
        if (!value || typeof value !== "object") return false;
        var hit = false;
        if (AD_KEY_SET) {
            for (var key in value) {
                if (hasOwn.call(value, key) && AD_KEY_SET.has(key)) {
                    delete value[key];
                    hit = true;
                }
            }
        } else {
            for (var i = 0; i < AD_KEYS.length; i++) {
                if (hasOwn.call(value, AD_KEYS[i])) {
                    delete value[AD_KEYS[i]];
                    hit = true;
                }
            }
        }
        var nested = value.playerResponse;
        if (nested && typeof nested === "object") hit = stripAds(nested) || hit;
        return hit;
    }

    function isAdItem(item) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        if (item.isAd === true) return true;

        if (AD_ITEM_KEY_SET) {
            for (var key in item) {
                if (hasOwn.call(item, key) && AD_ITEM_KEY_SET.has(key)) return true;
            }
        } else {
            for (var i = 0; i < AD_ITEM_KEYS.length; i++) {
                if (hasOwn.call(item, AD_ITEM_KEYS[i])) return true;
            }
        }

        var ep = (item.command && item.command.reelWatchEndpoint) || item.reelWatchEndpoint;
        if (ep && (ep.adParams || ep.adBreakParams || ep.adPlaybackContext || ep.adClientParams)) return true;

        var overlay = item.reelPlayerOverlayRenderer;
        if (overlay && (overlay.style === "REEL_PLAYER_OVERLAY_STYLE_AD" || overlay.adRenderer || overlay.adInfo || overlay.adBadgeRenderer)) return true;

        return false;
    }

    function isEligibleResponse(response) {
        return !!(response.contents || response.onResponseReceivedActions || response.onResponseReceivedEndpoints ||
            response.continuationContents || response.entries || response.replacementEntries || response.sequenceEntries ||
            response.overlay || response.playerOverlays || response.engagementPanels);
    }

    var adsFeature = youtv.feature({
        id: "ads",
        nameKey: "feature.ads.name",
        summaryKey: "feature.ads.summary",
        defaultEnabled: true,
        beforeTree: function (response) {
            if (lastQrAdCssState !== true) syncQrAdCss(true);
            if (stripAds(response)) youtv.report("ads: removed ad schedule");
        },
        treeFilter: {
            markers: AD_ITEM_KEYS,
            eligible: isEligibleResponse,
            item: isAdItem,
            report: function (removed) { youtv.report("ads: removed " + removed + " sponsored item(s)"); }
        }
    });

    // Fallback DOM skip for any Shorts ad that bypasses JSON filtering
    if (typeof document !== "undefined" && typeof setInterval === "function") {
        var SPONSORED_RE = /^(Sponsored|Ad|Anuncio|Patrocinado|إعلان|ممول|مُموَّل)$/i;
        var QR_URL_RE = /qr[_-]?code|qrcode|chart\.googleapis|shopping|pause[_-]?ad|companion[_-]?ad/i;
        var QR_TEXT_RE = /↗|scan|qr/i;

        var SHORTS_BADGE_SELECTOR = "ytlr-ad-badge-renderer, ytlr-ad-info-renderer, ytlr-ad-button-renderer, [idomkey*='ad-badge'], [idomkey*='ad_badge'], [class*='ad-badge'], [aria-label*='Sponsored']";
        var SHORTS_BADGE_NODES_SELECTOR = "yt-formatted-string, span, div";
        var SHORTS_QR_SELECTOR = "ytlr-qr-code-renderer, yt-img-shadow, [style*='background-image'], [class*='qr'], [idomkey*='qr'], canvas, img, svg";
        var SHORTS_QR_IGNORE_SELECTOR = "#birdy-yt-settings-screen, #birdy-browse-overlay, #birdy-speed-drawer, #birdy-clock-overlay";
        var WATCH_QR_SELECTOR = "ytlr-qr-code-renderer, [class*='qr'], [idomkey*='qr'], [class*='shopping'], [class*='timely-shelf'], [class*='pause-ad'], [class*='companion-ad'], yt-img-shadow, [style*='background-image'], img, canvas";
        var WATCH_QR_IGNORE_SELECTOR = "#birdy-yt-settings-screen, #birdy-browse-overlay, #birdy-speed-drawer, #birdy-clock-overlay, #birdy-quick-nav-bar, ytlr-pivot, ytlr-tile-renderer, ytlr-grid-renderer, ytlr-shelf-renderer, ytlr-video-owner-renderer, ytlr-transport-controls, ytlr-progress-bar, ytlr-storyboard-frame, ytlr-endscreen-renderer, ytlr-autonav-renderer, ytlr-search-page, ytlr-guide-renderer";
        var SHORTS_OVERLAY_SELECTOR = "ytlr-reel-player-overlay-renderer, ytlr-shorts-player-overlay-renderer, ytlr-reel-video-renderer, ytlr-shorts-page, [class*='reel-player-overlay']";

        var MAX_SCAN_CANDIDATES = 120;
        var lastSkipAt = 0;

        function isShortsPlayerActive() {
            return (typeof window.birdyIsShortsPlayerActive === "function" && window.birdyIsShortsPlayerActive()) ||
                (typeof window.birdyIsCurrentShort === "function" && window.birdyIsCurrentShort());
        }

        function hasShortsAdBadge(root) {
            if (!root || typeof root.querySelector !== "function") return false;
            if (root.querySelector(SHORTS_BADGE_SELECTOR)) {
                return true;
            }
            if (typeof root.querySelectorAll !== "function") return false;
            var nodes = root.querySelectorAll(SHORTS_BADGE_NODES_SELECTOR);
            for (var i = 0; i < nodes.length && i < MAX_SCAN_CANDIDATES; i++) {
                var n = nodes[i];
                if (n && n.childElementCount === 0) {
                    var t = (n.textContent || "").trim();
                    if (t && t.length <= 20 && SPONSORED_RE.test(t)) return true;
                }
            }
            return false;
        }

        function dispatchDownEvent(target, type) {
            var ev = new KeyboardEvent(type, { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true });
            try { Object.defineProperty(ev, "keyCode", { get: function () { return 40; } }); } catch (e) {}
            try { Object.defineProperty(ev, "which", { get: function () { return 40; } }); } catch (e) {}
            target.dispatchEvent(ev);
        }

        function fireDownKey() {
            try {
                var target = document.activeElement || document.body || window;
                dispatchDownEvent(target, "keydown");
                dispatchDownEvent(target, "keyup");
            } catch (e) {}
        }

        function hideShortsLeftQrCards() {
            try {
                if (!isShortsPlayerActive() || typeof document.querySelectorAll !== "function") return;
                var vw = window.innerWidth || 1920;
                var vh = window.innerHeight || 1080;
                var maxLeftRight = vw * 0.34;
                var maxCardW = vw * 0.36;
                var maxCardH = vh * 0.65;
                var candidates = document.querySelectorAll(SHORTS_QR_SELECTOR);
                var checked = 0;

                for (var i = 0; i < candidates.length && checked < MAX_SCAN_CANDIDATES; i++) {
                    var el = candidates[i];
                    if (!el || el._birdyQrHidden) continue;
                    if (el.closest && el.closest(SHORTS_QR_IGNORE_SELECTOR)) continue;
                    if (typeof el.getBoundingClientRect !== "function") continue;
                    checked++;

                    var r = el.getBoundingClientRect();
                    if (!r || r.width < 80 || r.height < 80 || r.right > maxLeftRight || r.left < -10) continue;
                    if (r.width > maxCardW || r.height > maxCardH) continue;

                    // Walk up to the left-side QR card wrapper (includes the caption underneath)
                    var card = el;
                    var parent = el.parentElement;
                    var steps = 0;
                    while (parent && parent !== document.body && steps < 8) {
                        var pr = typeof parent.getBoundingClientRect === "function" ? parent.getBoundingClientRect() : null;
                        if (!pr || pr.width > maxCardW || pr.height > maxCardH || pr.right > maxLeftRight + 30) break;
                        card = parent;
                        parent = parent.parentElement;
                        steps++;
                    }
                    card._birdyQrHidden = true;
                    if (card.style && typeof card.style.setProperty === "function") {
                        card.style.setProperty("display", "none", "important");
                    }
                }
            } catch (e) {}
        }

        function hideWatchQrCards() {
            try {
                if (typeof document.querySelectorAll !== "function") return;
                var loc = window.location || location;
                var isWatch = /watch/i.test(String((loc && loc.hash) || "") + " " + String((loc && loc.pathname) || "")) ||
                    (typeof document.querySelector === "function" && !!document.querySelector("ytlr-watch-default"));
                if (!isWatch) return;

                var vw = window.innerWidth || 1920;
                var vh = window.innerHeight || 1080;
                var maxCardW = vw * 0.42;
                var maxCardH = vh * 0.65;
                var candidates = document.querySelectorAll(WATCH_QR_SELECTOR);
                var checked = 0;

                for (var i = 0; i < candidates.length && checked < MAX_SCAN_CANDIDATES; i++) {
                    var el = candidates[i];
                    if (!el || el._birdyQrHidden) continue;
                    if (el.closest && el.closest(WATCH_QR_IGNORE_SELECTOR)) continue;
                    if (typeof el.getBoundingClientRect !== "function") continue;
                    checked++;

                    var r = el.getBoundingClientRect();
                    if (!r || r.width < 80 || r.height < 80 || r.width > maxCardW || r.height > maxCardH) continue;

                    var tag = el.tagName ? String(el.tagName).toLowerCase() : "";
                    var cls = typeof el.className === "string" ? el.className : "";
                    var idom = el.getAttribute ? (el.getAttribute("idomkey") || "") : "";
                    var src = (el.getAttribute ? (el.getAttribute("src") || "") : "") + " " +
                        (el.style && el.style.backgroundImage ? el.style.backgroundImage : "");
                    var explicitQr = tag.indexOf("qr") !== -1 || QR_URL_RE.test(cls + " " + idom + " " + src);

                    if (!explicitQr) {
                        // Match square white QR boxes or cards with a QR/Scan/↗ label
                        var isSquare = Math.abs(r.width - r.height) <= 28 && r.width >= 90 && r.width <= 380;
                        if (!isSquare) continue;
                        var cs = typeof window.getComputedStyle === "function" ? window.getComputedStyle(el) : null;
                        var bg = cs ? String(cs.backgroundColor || "") : "";
                        var parentBg = "";
                        if (el.parentElement && typeof window.getComputedStyle === "function") {
                            parentBg = String(window.getComputedStyle(el.parentElement).backgroundColor || "");
                        }
                        var isWhiteBox = bg.indexOf("255, 255, 255") !== -1 || parentBg.indexOf("255, 255, 255") !== -1;
                        var parentTxt = el.parentElement ? String(el.parentElement.textContent || "").trim() : "";
                        if (!isWhiteBox && !(parentTxt.length <= 80 && QR_TEXT_RE.test(parentTxt))) continue;
                    }

                    var card = el;
                    var parent = el.parentElement;
                    var steps = 0;
                    while (parent && parent !== document.body && steps < 6) {
                        var pr = typeof parent.getBoundingClientRect === "function" ? parent.getBoundingClientRect() : null;
                        if (!pr || pr.width > maxCardW || pr.height > maxCardH) break;
                        card = parent;
                        parent = parent.parentElement;
                        steps++;
                    }
                    card._birdyQrHidden = true;
                    if (card.style && typeof card.style.setProperty === "function") {
                        card.style.setProperty("display", "none", "important");
                    }
                }
            } catch (e) {}
        }

        setInterval(function () {
            if (document.hidden) return;
            var adsOn = !!(adsFeature && adsFeature.enabled());
            syncQrAdCss(adsOn);
            if (!adsOn) return;

            if (isShortsPlayerActive()) {
                hideShortsLeftQrCards();
            } else {
                var loc = window.location || location;
                if (/watch/i.test(String((loc && loc.hash) || ""))) {
                    hideWatchQrCards();
                }
            }

            if (Date.now() - lastSkipAt < 1200) return;
            var overlay = typeof document.querySelector === "function"
                ? document.querySelector(SHORTS_OVERLAY_SELECTOR)
                : null;
            if (!overlay) return;
            if (!hasShortsAdBadge(overlay)) return;

            lastSkipAt = Date.now();
            youtv.report("ads: skipping active Shorts ad");
            fireDownKey();
            var video = typeof document.querySelector === "function" ? document.querySelector("video") : null;
            if (video && isFinite(video.duration) && video.duration > 0) {
                try { video.currentTime = video.duration; } catch (e2) {}
            }
        }, 450);
    }
})();
