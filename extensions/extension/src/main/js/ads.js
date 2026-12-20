// Block ads:
// - video ads: remove the ad schedule from player responses before the player reads it;
// - sponsored tiles in feeds ("Patrocinado"): remove ad slot items from every list.
// Based on utv-runtime's "adblock" patch (MIT License, Copyright (c) 2026 Dylan Duff) and
// ysamjo/morphe-patches (GPLv3).
(function () {
    if (!window.youtv) return;

    var AD_KEYS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams", "adSafetyReason"];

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

    // Selectors of the QR / companion / pause / shopping ad overlays; built once, applied on enable.
    var QR_AD_CSS = (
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
    // The page's CSP blocks <style> elements (branding.js, player.js and the other features use a
    // constructed stylesheet for that reason), so the rules also go into one. Where <style> works the
    // two are identical; where it does not, this is the one that hides the QR/companion ads.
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
            var qrAdCssText = enabled ? QR_AD_CSS : "";
            qrAdStyleEl.textContent = qrAdCssText;
            syncQrAdSheet(qrAdCssText);
            lastQrAdCssState = enabled;
        } catch (e) {}
    }

    function stripAds(value) {
        var hit = false;
        for (var i = 0; i < AD_KEYS.length; i++) {
            if (Object.prototype.hasOwnProperty.call(value, AD_KEYS[i])) {
                delete value[AD_KEYS[i]];
                hit = true;
            }
        }
        var nested = value.playerResponse;
        if (nested && typeof nested === "object") hit = stripAds(nested) || hit;
        return hit;
    }

    // Looked up by the item's own keys (usually 1-3) instead of testing all ~48 ad keys on every
    // list item of every response.
    var hasOwn = Object.prototype.hasOwnProperty;
    var AD_ITEM_KEY_SET = Object.create(null);
    for (var k = 0; k < AD_ITEM_KEYS.length; k++) AD_ITEM_KEY_SET[AD_ITEM_KEYS[k]] = true;
    // One pass over the response text instead of ~50 indexOf scans (about 7x faster on a response
    // without ads). "isAd" and "adInfo" are checked by isAdItem too, but are not item keys, so
    // without them a response that mentions only these was skipped by the text pre-check.
    var AD_MARKERS = new RegExp(AD_ITEM_KEYS.concat(["isAd", "adInfo"]).join("|"));

    function isAdItem(item) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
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
            syncQrAdCss(true);
            if (stripAds(response)) youtv.report("ads: removed ad schedule");
        },
        treeFilter: {
            markers: AD_MARKERS,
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
    // The bundle can be injected twice into one page; only the first copy (the one that owns the
    // "ads" feature) may run this block. A second copy has no feature object, so its poll would
    // clear the QR-ad stylesheet that the first copy keeps in sync.
    if (typeof document !== "undefined" && typeof setInterval === "function" && !window.__birdyAdsFallback) {
        window.__birdyAdsFallback = true;
        var SPONSORED_RE = /^(Sponsored|Ad|Anuncio|Patrocinado|إعلان|ممول|مُموَّل)$/i;
        var lastSkipAt = 0;

        function hasShortsAdBadge(root) {
            if (!root) return false;
            if (root.querySelector("ytlr-ad-badge-renderer, ytlr-ad-info-renderer, ytlr-ad-button-renderer, [idomkey*='ad-badge'], [idomkey*='ad_badge'], [class*='ad-badge'], [aria-label*='Sponsored']")) {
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

        function dispatchArrowDown(target, type) {
            var ev = new KeyboardEvent(type, { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true });
            try { Object.defineProperty(ev, "keyCode", { get: function () { return 40; } }); } catch (e) {}
            try { Object.defineProperty(ev, "which", { get: function () { return 40; } }); } catch (e) {}
            target.dispatchEvent(ev);
        }

        function fireDownKey() {
            try {
                var target = document.activeElement || document.body || window;
                dispatchArrowDown(target, "keydown");
                dispatchArrowDown(target, "keyup");
            } catch (e) {}
        }

        // Our own UI and catalog surfaces: never QR cards (shared by both scans).
        var QR_SKIP_COMMON = "#birdy-yt-settings-screen, #birdy-browse-overlay, #birdy-speed-drawer, #birdy-clock-overlay, " +
            "#birdy-quick-nav-bar, ytlr-pivot, ytlr-tile-renderer, ytlr-grid-renderer, ytlr-shelf-renderer, ytlr-guide-renderer";
        var QR_SKIP_SHORTS = QR_SKIP_COMMON + ", ytlr-browse-page, ytlr-library-page, ytlr-browse-renderer, ytlr-reel-item-renderer, " +
            "ytlr-shorts-lockup-view-model, ytlr-button, ytlr-button-renderer, ytlr-video-owner-renderer";
        var QR_SKIP_WATCH = QR_SKIP_COMMON + ", ytlr-video-owner-renderer, ytlr-transport-controls, ytlr-progress-bar, " +
            "ytlr-storyboard-frame, ytlr-endscreen-renderer, ytlr-autonav-renderer, ytlr-search-page";

        // Walks up from a matched element to the QR card wrapper (it includes the caption underneath)
        // while the parent still fits the card size, then hides the wrapper for good.
        function hideQrCard(el, maxCardW, maxCardH, maxRight, maxSteps) {
            var card = el;
            var parent = el.parentElement;
            var steps = 0;
            while (parent && parent !== document.body && steps < maxSteps) {
                var pr = parent.getBoundingClientRect ? parent.getBoundingClientRect() : null;
                if (!pr || pr.width > maxCardW || pr.height > maxCardH || pr.right > maxRight) break;
                card = parent;
                parent = parent.parentElement;
                steps++;
            }
            card._birdyQrHidden = true;
            card.style.setProperty("display", "none", "important");
        }

        // A fullscreen Short is on screen (never on browse, grid or library screens): a tall video that has data.
        function shortVideoShown() {
            var vids = document.querySelectorAll("video");
            var minH = (window.innerHeight || 1080) * 0.65;
            for (var vi = 0; vi < vids.length; vi++) {
                var vr = vids[vi].getBoundingClientRect ? vids[vi].getBoundingClientRect() : null;
                if (vr && vr.height >= minH && vids[vi].readyState >= 2) return true;
            }
            return false;
        }

        function hideShortsLeftQrCards() {
            try {
                // Only called once the caller has established that a Short is playing.
                var vw = window.innerWidth || 1920;
                var vh = window.innerHeight || 1080;
                var maxLeftRight = vw * 0.34;
                var maxCardW = vw * 0.36;
                var maxCardH = vh * 0.65;
                // Only explicit QR elements and images inside the Shorts player overlay: the wide
                // list (any img, svg, background-image) also matched the cover of a Library or
                // shelf card in the left third of the screen and hid it for good.
                var candidates = document.querySelectorAll(
                    "ytlr-qr-code-renderer, [class*='qr'], [idomkey*='qr'], [class*='shopping'], [class*='pause-ad'], [class*='companion-ad'], " +
                    "ytlr-reel-player-overlay-renderer yt-img-shadow, ytlr-shorts-player-overlay-renderer yt-img-shadow, " +
                    "ytlr-reel-player-overlay-renderer img, ytlr-shorts-player-overlay-renderer img"
                );
                if (!candidates.length || !shortVideoShown()) return;
                for (var i = 0; i < candidates.length; i++) {
                    var el = candidates[i];
                    if (!el || el._birdyQrHidden) continue;
                    // The size test comes before closest(): it drops nearly every candidate (icons,
                    // thumbnails), and closest() with a long selector list is the costlier test.
                    var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
                    if (!r || r.width < 80 || r.height < 80 || r.right > maxLeftRight || r.left < -10) continue;
                    if (r.width > maxCardW || r.height > maxCardH) continue;
                    if (el.closest && el.closest(QR_SKIP_SHORTS)) continue;
                    
                    var tag = el.tagName ? String(el.tagName).toLowerCase() : "";
                    var cls = typeof el.className === "string" ? el.className : "";
                    var idom = el.getAttribute ? (el.getAttribute("idomkey") || "") : "";
                    var src = (el.getAttribute ? (el.getAttribute("src") || "") : "") + " " +
                        (el.style && el.style.backgroundImage ? el.style.backgroundImage : "");
                    var explicitQr = tag.indexOf("qr") !== -1 || QR_URL_RE.test(cls + " " + idom + " " + src);

                    // Anything else must look like a QR card: a square, on a white box or with a scan caption.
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

                    hideQrCard(el, maxCardW, maxCardH, maxLeftRight + 30, 6);
                }
            } catch (e) {}
        }

        var QR_URL_RE = /qr[_-]?code|qrcode|chart\.googleapis|shopping|pause[_-]?ad|companion[_-]?ad/i;
        var QR_TEXT_RE = /\u2197|\bscan\b|\bqr\b/i;

        function hideWatchQrCards() {
            try {
                var isWatch = /watch/i.test(String(location.hash || "") + " " + String(location.pathname || "")) ||
                    !!document.querySelector("ytlr-watch-default");
                if (!isWatch) return;
                var vw = window.innerWidth || 1920;
                var vh = window.innerHeight || 1080;
                var maxCardW = vw * 0.42;
                var maxCardH = vh * 0.65;
                var candidates = document.querySelectorAll(
                    "ytlr-qr-code-renderer, [class*='qr'], [idomkey*='qr'], [class*='shopping'], [class*='timely-shelf'], " +
                    "[class*='pause-ad'], [class*='companion-ad'], yt-img-shadow, [style*='background-image'], img, canvas"
                );
                for (var i = 0; i < candidates.length; i++) {
                    var el = candidates[i];
                    if (!el || el._birdyQrHidden) continue;
                    var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
                    if (!r || r.width < 80 || r.height < 80 || r.width > maxCardW || r.height > maxCardH) continue;
                    if (el.closest && el.closest(QR_SKIP_WATCH)) continue;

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

                    hideQrCard(el, maxCardW, maxCardH, Infinity, 6);
                }
            } catch (e) {}
        }

        // The QR-card scans query every image/canvas and measure each one (forced layout), so they run
        // at most about once per second; the cheap Shorts-ad check below still runs on every tick.
        var QR_SCAN_INTERVAL_MS = 900;
        var lastQrScanAt = 0;
        // Off Shorts (catalog screens, regular videos) the Shorts-ad overlay is looked up this often only.
        var IDLE_OVERLAY_POLL_MS = 1200;
        var lastIdleOverlayAt = 0;

        // The current video first: birdyIsShortsPlayerActive() also goes by a portrait <video> left
        // in the DOM, which stayed true after leaving Shorts and kept the QR scan running on
        // the Library page.
        function isShortPlayingNow() {
            if (typeof window.birdyIsCurrentShort === "function") return !!window.birdyIsCurrentShort();
            return typeof window.birdyIsShortsPlayerActive === "function" && !!window.birdyIsShortsPlayerActive();
        }

        setInterval(function () {
            if (document.hidden) return;
            var adsOn = !!(adsFeature && adsFeature.enabled());
            syncQrAdCss(adsOn);
            if (!adsOn) return;
            var isShortNow = isShortPlayingNow();
            var tickAt = Date.now();
            if (tickAt - lastQrScanAt >= QR_SCAN_INTERVAL_MS) {
                if (isShortNow) {
                    lastQrScanAt = tickAt;
                    hideShortsLeftQrCards();
                } else if (/watch/i.test(String(location.hash || ""))) {
                    lastQrScanAt = tickAt;
                    hideWatchQrCards();
                }
            }
            if (tickAt - lastSkipAt < 1200) return;
            if (!isShortNow) {
                if (tickAt - lastIdleOverlayAt < IDLE_OVERLAY_POLL_MS) return;
                lastIdleOverlayAt = tickAt;
            }
            var overlay = document.querySelector
                ? document.querySelector("ytlr-reel-player-overlay-renderer, ytlr-shorts-player-overlay-renderer, ytlr-reel-video-renderer, ytlr-shorts-page, [class*='reel-player-overlay']")
                : null;
            if (!overlay) return;
            if (!hasShortsAdBadge(overlay)) return;
            lastSkipAt = Date.now();
            youtv.report("ads: skipping active Shorts ad");
            fireDownKey();
            var video = document.querySelector("video");
            if (video && isFinite(video.duration) && video.duration > 0) {
                try { video.currentTime = video.duration; } catch (e2) {}
            }
        }, 450);
    }
})();
