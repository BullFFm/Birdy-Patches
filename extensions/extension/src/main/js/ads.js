// Block ads:
// - video ads: remove the ad schedule from player responses before the player reads it;
// - sponsored tiles in feeds ("Patrocinado"): remove ad slot items from every list.
// Based on utv-runtime's "adblock" patch (MIT License, Copyright (c) 2026 Dylan Duff) and
// ysamjo/morphe-patches (GPLv3).
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;

    var AD_KEYS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams", "adSafetyReason"];

    // Feed & overlay items that are ads (including TV QR code / companion / pause ads).
    // Note: tracking fields like adParams / adClientParams are intentionally excluded from top-level
    // item keys so regular Library navigation tiles ("History", "Watch later", etc.) are preserved.
    var AD_ITEM_KEYS = [
        "adSlotRenderer", "inFeedAdLayoutRenderer", "promotedVideoRenderer",
        "compactPromotedVideoRenderer", "promotedSparklesWebRenderer", "promotedSparklesTextSearchRenderer",
        "reelAdRenderer", "shortsAdRenderer", "shortsAdsRenderer",
        "adBreakServiceRenderer", "adRenderer",
        "adPlacementRenderer", "reelPlayerAdOverlayRenderer", "adInfoRenderer", "adBadgeRenderer",
        "REEL_PLAYER_OVERLAY_STYLE_AD", "actionCompanionAdRenderer", "companionAdRenderer",
        "displayAdRenderer", "adPlayerOverlayRenderer", "invideoOverlayAdRenderer",
        "adActionInterstitialRenderer", "brandInteractionRenderer",
        "qrCodeAdRenderer", "qrCodeBannerRenderer", "qrCodeRenderer",
        "shortsQrCodeRenderer", "reelQrCodeRenderer", "shortsAdOverlayRenderer",
        "reelAdOverlayRenderer", "pauseAdRenderer", "shoppingOverlayRenderer",
        "shoppingTimelyShelfRenderer", "productOverlayRenderer", "productListRenderer",
        "productCarouselRenderer", "merchandiseShelfRenderer", "sponsoredProductRenderer"
    ];

    var QR_AD_CSS =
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
        "[class*='shorts-player'] ytlr-qr-code-renderer { display: none !important; }";

    var qrAdStyleEl = null;
    var lastQrAdCssState = null;
    var qrAdSheet = null;

    function syncQrAdSheet(cssText) {
        try {
            if (!qrAdSheet) {
                if (typeof CSSStyleSheet !== "function" || !document.adoptedStyleSheets) return;
                qrAdSheet = new CSSStyleSheet();
                document.adoptedStyleSheets = document.adoptedStyleSheets.concat([qrAdSheet]);
            }
            qrAdSheet.replaceSync(cssText);
        } catch (e) {}
    }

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
            var cssText = enabled ? QR_AD_CSS : "";
            qrAdStyleEl.textContent = cssText;
            syncQrAdSheet(cssText);
            lastQrAdCssState = enabled;
        } catch (e) {}
    }

    function stripAds(value) {
        var hit = false;
        for (var i = 0; i < AD_KEYS.length; i++) {
            if (hasOwn.call(value, AD_KEYS[i])) {
                delete value[AD_KEYS[i]];
                hit = true;
            }
        }
        var nested = value.playerResponse;
        if (nested && typeof nested === "object") hit = stripAds(nested) || hit;
        return hit;
    }

    var AD_ITEM_KEY_SET = Object.create(null);
    for (var k = 0; k < AD_ITEM_KEYS.length; k++) AD_ITEM_KEY_SET[AD_ITEM_KEYS[k]] = true;

    function isAdItem(item) {
        if (!item || typeof item !== "object" || isArray(item)) return false;
        if (item.isAd === true) return true;
        for (var key in item) {
            if (AD_ITEM_KEY_SET[key] === true && hasOwn.call(item, key)) return true;
        }
        var ep = (item.command && item.command.reelWatchEndpoint) || item.reelWatchEndpoint;
        if (ep && (ep.adParams || ep.adBreakParams || ep.adPlaybackContext || ep.adClientParams)) return true;
        var overlay = item.reelPlayerOverlayRenderer;
        if (overlay && (overlay.style === "REEL_PLAYER_OVERLAY_STYLE_AD" || overlay.adRenderer || overlay.adInfo || overlay.adBadgeRenderer)) return true;
        return false;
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
            markers: AD_ITEM_KEYS.concat(["isAd", "adInfo"]),
            eligible: function (response) {
                return !!(response.contents || response.onResponseReceivedActions || response.onResponseReceivedEndpoints ||
                    response.continuationContents || response.entries || response.replacementEntries || response.sequenceEntries ||
                    response.overlay || response.playerOverlays || response.engagementPanels);
            },
            item: isAdItem,
            report: function (removed) { youtv.report("ads: removed " + removed + " sponsored item(s)"); }
        }
    });

    // Fallback DOM skip for any Shorts ad that bypasses JSON filtering.
    if (typeof document !== "undefined" && typeof setInterval === "function" && !window.__birdyAdsFallback) {
        window.__birdyAdsFallback = true;
        var SPONSORED_RE = /^(Sponsored|Ad|Anuncio|Patrocinado|Реклама|إعلان|ممول|مُموَّل)$/i;
        var SHORTS_OVERLAY_SELECTOR = "ytlr-reel-player-overlay-renderer, ytlr-shorts-player-overlay-renderer, ytlr-reel-video-renderer, ytlr-shorts-page, [class*='reel-player-overlay']";
        var SHORTS_BADGE_SELECTOR = "ytlr-ad-badge-renderer, ytlr-ad-info-renderer, ytlr-ad-button-renderer, [idomkey*='ad-badge'], [idomkey*='ad_badge'], [class*='ad-badge'], [aria-label*='Sponsored']";
        var SHORTS_QR_SELECTOR = "ytlr-qr-code-renderer, yt-img-shadow, [style*='background-image'], [class*='qr'], [idomkey*='qr'], canvas, img, svg";
        var WATCH_QR_SELECTOR = "ytlr-qr-code-renderer, [class*='qr'], [idomkey*='qr'], [class*='shopping'], [class*='timely-shelf'], [class*='pause-ad'], [class*='companion-ad'], yt-img-shadow, [style*='background-image'], img, canvas";
        var WATCH_IGNORE_ANCESTORS = "#birdy-yt-settings-screen, #birdy-browse-overlay, #birdy-speed-drawer, #birdy-clock-overlay, #birdy-quick-nav-bar, ytlr-pivot, ytlr-tile-renderer, ytlr-grid-renderer, ytlr-shelf-renderer, ytlr-video-owner-renderer, ytlr-transport-controls, ytlr-progress-bar, ytlr-storyboard-frame, ytlr-endscreen-renderer, ytlr-autonav-renderer, ytlr-search-page, ytlr-guide-renderer";
        var SHORTS_IGNORE_ANCESTORS = "#birdy-yt-settings-screen, #birdy-browse-overlay, #birdy-speed-drawer, #birdy-clock-overlay, ytlr-browse-page, ytlr-tile-renderer, ytlr-shelf-renderer, ytlr-grid-renderer, ytlr-guide-renderer";
        var QR_URL_RE = /qr[_-]?code|qrcode|chart\.googleapis|shopping|pause[_-]?ad|companion[_-]?ad/i;
        var QR_TEXT_RE = /\u2197|\bscan\b|\bqr\b/i;

        var lastSkipAt = 0;

        function hasShortsAdBadge(root) {
            if (!root) return false;
            if (root.querySelector(SHORTS_BADGE_SELECTOR)) {
                return true;
            }
            var nodes = root.querySelectorAll("yt-formatted-string, span, div");
            for (var i = 0; i < nodes.length && i < 120; i++) {
                var n = nodes[i];
                if (n.childElementCount === 0) {
                    var t = (n.textContent || "").trim();
                    if (t && t.length <= 20 && SPONSORED_RE.test(t)) return true;
                }
            }
            return false;
        }

        function fireDownKey() {
            try {
                var target = document.activeElement || document.body || window;
                var ev = new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", keyCode: 40, which: 40, bubbles: true, cancelable: true });
                target.dispatchEvent(ev);
                var evUp = new KeyboardEvent("keyup", { key: "ArrowDown", code: "ArrowDown", keyCode: 40, which: 40, bubbles: true, cancelable: true });
                target.dispatchEvent(evUp);
            } catch (e) {}
        }

        function hideShortsLeftQrCards() {
            try {
                var h = String(location.hash || "").toLowerCase();
                if (h && h.indexOf("browse") !== -1) return;
                var vw = window.innerWidth || 1920;
                var vh = window.innerHeight || 1080;
                var maxLeftRight = vw * 0.34;
                var maxCardW = vw * 0.36;
                var maxCardH = vh * 0.65;
                var candidates = document.querySelectorAll(SHORTS_QR_SELECTOR);
                for (var i = 0; i < candidates.length; i++) {
                    var el = candidates[i];
                    if (!el || el._birdyQrHidden || el.offsetParent === null) continue;
                    if (el.closest && el.closest(SHORTS_IGNORE_ANCESTORS)) continue;
                    var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
                    if (!r || r.width < 80 || r.height < 80 || r.right > maxLeftRight || r.left < -10) continue;
                    if (r.width > maxCardW || r.height > maxCardH) continue;
                    var card = el;
                    var parent = el.parentElement;
                    var steps = 0;
                    while (parent && parent !== document.body && steps < 8) {
                        var pr = parent.getBoundingClientRect ? parent.getBoundingClientRect() : null;
                        if (!pr || pr.width > maxCardW || pr.height > maxCardH || pr.right > maxLeftRight + 30) break;
                        card = parent;
                        parent = parent.parentElement;
                        steps++;
                    }
                    card._birdyQrHidden = true;
                    card.style.setProperty("display", "none", "important");
                }
            } catch (e) {}
        }

        function hideWatchQrCards() {
            try {
                var vw = window.innerWidth || 1920;
                var vh = window.innerHeight || 1080;
                var maxCardW = vw * 0.42;
                var maxCardH = vh * 0.65;
                var candidates = document.querySelectorAll(WATCH_QR_SELECTOR);
                for (var i = 0; i < candidates.length; i++) {
                    var el = candidates[i];
                    if (!el || el._birdyQrHidden || el.offsetParent === null) continue;
                    if (el.closest && el.closest(WATCH_IGNORE_ANCESTORS)) continue;
                    var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
                    if (!r || r.width < 80 || r.height < 80 || r.width > maxCardW || r.height > maxCardH) continue;

                    var tag = el.tagName ? String(el.tagName).toLowerCase() : "";
                    var cls = typeof el.className === "string" ? el.className : "";
                    var idom = el.getAttribute ? (el.getAttribute("idomkey") || "") : "";
                    var src = (el.getAttribute ? (el.getAttribute("src") || "") : "") + " " +
                        (el.style && el.style.backgroundImage ? el.style.backgroundImage : "");
                    var explicitQr = tag.indexOf("qr") !== -1 || QR_URL_RE.test(cls + " " + idom + " " + src);

                    if (!explicitQr) {
                        var isSquare = Math.abs(r.width - r.height) <= 28 && r.width >= 90 && r.width <= 380;
                        if (!isSquare) continue;
                        var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
                        var bg = cs ? String(cs.backgroundColor || "") : "";
                        var parentBg = "";
                        if (el.parentElement && window.getComputedStyle) {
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
                        var pr = parent.getBoundingClientRect ? parent.getBoundingClientRect() : null;
                        if (!pr || pr.width > maxCardW || pr.height > maxCardH) break;
                        card = parent;
                        parent = parent.parentElement;
                        steps++;
                    }
                    card._birdyQrHidden = true;
                    card.style.setProperty("display", "none", "important");
                }
            } catch (e) {}
        }

        var QR_SCAN_INTERVAL_MS = 900;
        var IDLE_POLL_INTERVAL_MS = 1200;
        var lastQrScanAt = 0;
        var lastIdlePollAt = 0;

        function isShortPlayingNow() {
            if (typeof window.birdyIsShortsPlayerActive === "function") return !!window.birdyIsShortsPlayerActive();
            return typeof window.birdyIsCurrentShort === "function" && !!window.birdyIsCurrentShort();
        }

        setInterval(function () {
            if (document.hidden) return;
            var adsOn = !!(adsFeature && adsFeature.enabled());
            if (adsOn !== lastQrAdCssState) syncQrAdCss(adsOn);
            if (!adsOn) return;

            var tickAt = Date.now();
            var isShortNow = isShortPlayingNow();
            if (isShortNow) {
                if (tickAt - lastQrScanAt >= QR_SCAN_INTERVAL_MS) {
                    lastQrScanAt = tickAt;
                    hideShortsLeftQrCards();
                }
                if (tickAt - lastSkipAt >= 1200) {
                    var overlay = document.querySelector ? document.querySelector(SHORTS_OVERLAY_SELECTOR) : null;
                    if (overlay && hasShortsAdBadge(overlay)) {
                        lastSkipAt = tickAt;
                        youtv.report("ads: skipping active Shorts ad");
                        fireDownKey();
                        var video = document.querySelector("video");
                        if (video && isFinite(video.duration) && video.duration > 0) {
                            try { video.currentTime = video.duration; } catch (e2) {}
                        }
                    }
                }
                return;
            }

            // Throttle DOM checks when browsing regular catalog screens (Home, Library, Subscriptions)
            if (tickAt - lastIdlePollAt < IDLE_POLL_INTERVAL_MS) return;
            lastIdlePollAt = tickAt;

            if (tickAt - lastQrScanAt >= QR_SCAN_INTERVAL_MS) {
                var hashStr = String(location.hash || "");
                if (hashStr.indexOf("watch") !== -1 || (document.querySelector && document.querySelector("ytlr-watch-default"))) {
                    lastQrScanAt = tickAt;
                    hideWatchQrCards();
                }
            }
        }, 450);
    }
})();
