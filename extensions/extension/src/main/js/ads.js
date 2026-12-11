// Block ads (Final production build v10 for Smart TV / Cobalt):
// - video ads: remove the ad schedule from player responses before the player reads it;
// - sponsored tiles in feeds ("Patrocinado"): remove ad slot items from every list.
// Based on utv-runtime's "adblock" patch (MIT License, Copyright (c) 2026 Dylan Duff) and
// ysamjo/morphe-patches (GPLv3).
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;

    var AD_ITEM_KEYS = [
        "adSlotRenderer", "inFeedAdLayoutRenderer", "promotedVideoRenderer",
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
        "adLayoutLoggingData", "adSlotLoggingData"
    ];

    var AD_ITEM_MAP = Object.create(null);
    for (var k = 0; k < AD_ITEM_KEYS.length; k++) {
        AD_ITEM_MAP[AD_ITEM_KEYS[k]] = true;
    }

    var SAFE_CARD_KEYS = {
        tileRenderer: true,
        gridVideoRenderer: true,
        videoRenderer: true,
        compactVideoRenderer: true,
        lockupViewModel: true
    };

    var SKIP_WALK_KEYS = {
        trackingParams: true,
        loggingDirectives: true,
        thumbnails: true,
        menu: true,
        onLongPressCommand: true,
        accessibility: true
    };

    var QR_AD_CSS =
        "ytlr-ad-overlay-renderer, ytlr-ad-player-overlay-renderer, ytlr-companion-ad-renderer, " +
        "ytlr-action-companion-ad-renderer, ytlr-pause-ad-renderer, ytlr-qr-code-ad-renderer, " +
        "ytlr-qr-code-banner-renderer, ytlr-shorts-qr-code-renderer, ytlr-reel-qr-code-renderer, " +
        "ytlr-shorts-ad-overlay-renderer, ytlr-reel-ad-overlay-renderer, " +
        "ytlr-invideo-overlay-ad-renderer, ytlr-shopping-overlay-renderer, ytlr-product-overlay-renderer, " +
        "ytlr-shopping-timely-shelf-renderer, ytlr-product-list-renderer, ytlr-merchandise-shelf-renderer, " +
        "[class*='ad-qr'], [class*='pause-ad'], [class*='shopping-qr'], [class*='product-qr'], " +
        "[class*='timely-shelf'], [idomkey*='qr-ad'], [idomkey*='ad-qr'], [idomkey*='pause-ad'], " +
        "ytlr-watch-default ytlr-qr-code-renderer, ytlr-player-overlay ytlr-qr-code-renderer, " +
        "ytlr-shorts-page ytlr-qr-code-renderer, ytlr-reel-player-overlay-renderer ytlr-qr-code-renderer, " +
        "ytlr-shorts-player-overlay-renderer ytlr-qr-code-renderer, ytlr-reel-video-renderer ytlr-qr-code-renderer, " +
        "ytlr-shorts-player ytlr-qr-code-renderer, " +
        "ytlr-watch-default [class*='qr-code'], ytlr-watch-default [class*='qrcode'], " +
        "ytlr-player-overlay [class*='qr-code'], ytlr-player-overlay [class*='qrcode'], " +
        "ytlr-shorts-page [class*='qr-code'], ytlr-shorts-page [class*='qrcode'], ytlr-shorts-page [idomkey*='qr'], " +
        "ytlr-reel-player-overlay-renderer [class*='qr-code'], ytlr-reel-player-overlay-renderer [class*='qrcode'], " +
        "ytlr-shorts-player-overlay-renderer [class*='qr-code'], ytlr-shorts-player-overlay-renderer [class*='qrcode'], " +
        "[data-birdy-qr-hidden='1'] { display: none !important; }";

    var qrAdStyleEl = null;
    var lastQrAdCssState = null;

    function syncQrAdCss(enabled) {
        if (enabled === lastQrAdCssState) return;
        if (typeof document === "undefined" || typeof document.createElement !== "function") return;
        var root = document.head || document.documentElement;
        if (!root) return;
        try {
            if (!qrAdStyleEl) {
                qrAdStyleEl = typeof document.getElementById === "function"
                    ? document.getElementById("birdy-qr-ad-style")
                    : null;
                if (!qrAdStyleEl) {
                    qrAdStyleEl = document.createElement("style");
                    qrAdStyleEl.id = "birdy-qr-ad-style";
                    root.appendChild(qrAdStyleEl);
                }
            }
            qrAdStyleEl.textContent = enabled ? QR_AD_CSS : "";
            lastQrAdCssState = enabled;
        } catch (e) {}
    }

    function stripAds(value) {
        var hit = false;
        if (value.adPlacements !== undefined) { delete value.adPlacements; hit = true; }
        if (value.adSlots !== undefined) { delete value.adSlots; hit = true; }
        if (value.playerAds !== undefined) { delete value.playerAds; hit = true; }
        if (value.adBreakHeartbeatParams !== undefined) { delete value.adBreakHeartbeatParams; hit = true; }
        if (value.adSafetyReason !== undefined) { delete value.adSafetyReason; hit = true; }
        var nested = value.playerResponse;
        if (nested && typeof nested === "object" && stripAds(nested)) {
            hit = true;
        }
        return hit;
    }

    var cachedHideMembersOnly = false;
    var lastMembersFlagCheck = 0;
    function refreshMembersOnlyFlag() {
        var now = Date.now();
        if (now - lastMembersFlagCheck < 5000) return;
        lastMembersFlagCheck = now;
        try {
            var raw = localStorage.getItem("yt.leanback.default::YOUTV_MEMBERS_ONLY");
            cachedHideMembersOnly = !!raw && (
                raw === "true" ||
                raw.indexOf('"data":true') !== -1 ||
                raw.indexOf('"data": true') !== -1
            );
        } catch (e) {
            cachedHideMembersOnly = false;
        }
    }

    function hasMembersOnlyBadge(node, depth) {
        if (!node || typeof node !== "object" || depth > 8) return false;
        if (node.style === "BADGE_STYLE_TYPE_MEMBERS_ONLY" ||
            node.badgeStyle === "BADGE_STYLE_TYPE_MEMBERS_ONLY") {
            return true;
        }
        if (Array.isArray(node)) {
            for (var i = 0, len = node.length; i < len; i++) {
                var el = node[i];
                if (el && typeof el === "object" && hasMembersOnlyBadge(el, depth + 1)) return true;
            }
            return false;
        }
        for (var key in node) {
            if (SKIP_WALK_KEYS[key] || !hasOwn.call(node, key)) continue;
            var child = node[key];
            if (child && typeof child === "object") {
                if (hasMembersOnlyBadge(child, depth + 1)) return true;
            }
        }
        return false;
    }

    function isMembersOnlyVideoCard(item) {
        var target = (item.richItemRenderer && item.richItemRenderer.content) || item;
        if (!target || typeof target !== "object") return false;

        var vidObj = target.tileRenderer || target.gridVideoRenderer || target.videoRenderer || target.compactVideoRenderer;
        if (vidObj && typeof vidObj === "object") {
            var hasVid = !!(vidObj.videoId ||
                (vidObj.onSelectCommand && vidObj.onSelectCommand.watchEndpoint && vidObj.onSelectCommand.watchEndpoint.videoId) ||
                (vidObj.navigationEndpoint && vidObj.navigationEndpoint.watchEndpoint && vidObj.navigationEndpoint.watchEndpoint.videoId));
            return hasVid && hasMembersOnlyBadge(vidObj, 0);
        }

        var lvm = target.lockupViewModel;
        if (lvm && typeof lvm === "object" && typeof lvm.contentId === "string" && lvm.contentId.length === 11) {
            if (lvm.contentType && lvm.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO") return false;
            return hasMembersOnlyBadge(lvm, 0);
        }
        return false;
    }

    function isEmptyShelfWrapper(entry) {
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
            var rContents = rsr.content.richShelfRenderer.contents;
            if (Array.isArray(rContents) && rContents.length === 0) return true;
        }
        return false;
    }

    function pruneEmptyShelves(node, depth) {
        if (!node || typeof node !== "object" || depth > 12) return;
        if (Array.isArray(node)) {
            var w = 0;
            for (var r = 0, len = node.length; r < len; r++) {
                var el = node[r];
                if (el && typeof el === "object") pruneEmptyShelves(el, depth + 1);
                if (isEmptyShelfWrapper(el)) continue;
                if (w !== r) node[w] = el;
                w++;
            }
            if (w !== node.length) node.length = w;
            return;
        }
        for (var key in node) {
            if (SKIP_WALK_KEYS[key] || !hasOwn.call(node, key)) continue;
            var child = node[key];
            if (child && typeof child === "object") {
                pruneEmptyShelves(child, depth + 1);
            }
        }
    }

    function isAdItem(item) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        if (item.isAd === true) return true;

        for (var key in item) {
            if (SKIP_WALK_KEYS[key] || !hasOwn.call(item, key)) continue;
            if (AD_ITEM_MAP[key] === true) return true;
            if (!cachedHideMembersOnly && SAFE_CARD_KEYS[key] === true) return false;
        }

        var cmd = item.command || item.navigationEndpoint || item.onSelectCommand;
        var ep = (cmd && cmd.reelWatchEndpoint) || item.reelWatchEndpoint;
        if (ep && (ep.adParams || ep.adBreakParams || ep.adPlaybackContext || ep.adClientParams)) return true;

        var overlay = item.reelPlayerOverlayRenderer;
        if (overlay && (overlay.style === "REEL_PLAYER_OVERLAY_STYLE_AD" || overlay.adRenderer || overlay.adInfo || overlay.adBadgeRenderer)) return true;

        if (cachedHideMembersOnly && isMembersOnlyVideoCard(item)) return true;
        return false;
    }

    var TREE_MARKERS = [
        "adSlotRenderer", "inFeedAdLayoutRenderer", "promotedVideoRenderer",
        "compactPromotedVideoRenderer", "promotedSparklesWebRenderer", "promotedSparklesTextSearchRenderer",
        "reelAdRenderer", "shortsAdRenderer", "shortsAdsRenderer", "adPlacementRenderer",
        "reelPlayerAdOverlayRenderer", "REEL_PLAYER_OVERLAY_STYLE_AD", "actionCompanionAdRenderer",
        "companionAdRenderer", "displayAdRenderer", "adPlayerOverlayRenderer", "invideoOverlayAdRenderer",
        "adActionInterstitialRenderer", "bannerPromoRenderer", "statementBannerRenderer",
        "qrCodeAdRenderer", "qrCodeBannerRenderer", "shortsQrCodeRenderer", "reelQrCodeRenderer",
        "pauseAdRenderer", "shoppingOverlayRenderer", "shoppingTimelyShelfRenderer",
        "merchandiseShelfRenderer", "sponsoredProductRenderer", "BADGE_STYLE_TYPE_MEMBERS_ONLY"
    ];

    var adsFeature = youtv.feature({
        id: "ads",
        nameKey: "feature.ads.name",
        summaryKey: "feature.ads.summary",
        defaultEnabled: true,
        beforeTree: function (response) {
            syncQrAdCss(true);
            refreshMembersOnlyFlag();
            if (stripAds(response)) youtv.report("ads: removed ad schedule");
        },
        afterTree: function (response, removed) {
            if (removed > 0) {
                pruneEmptyShelves(response, 0);
            }
        },
        treeFilter: {
            markers: TREE_MARKERS,
            eligible: function (response) {
                return !!(response.contents || response.onResponseReceivedActions || response.onResponseReceivedEndpoints ||
                    response.continuationContents || response.entries || response.replacementEntries || response.sequenceEntries ||
                    response.overlay || response.playerOverlays || response.engagementPanels);
            },
            item: isAdItem,
            report: function (removed) { youtv.report("ads: removed " + removed + " sponsored item(s)"); }
        }
    });

    if (typeof document !== "undefined") {
        var SPONSORED_RE = /^(Sponsored|Ad|Anuncio|Patrocinado|إعلان|ممول|مُموَّل|Реклама|Спонсор|Спонсировано)$/i;
        var QR_ATTR_RE = /qr[_-]?code|chart\.googleapis|shopping|pause[_-]?ad|companion[_-]?ad|timely[_-]?shelf/i;
        var QR_TEXT_RE = /↗| scan | qr /i;
        var NON_PLAYER_HASH_RE = /^#\/(browse|home|search|library|subscriptions|settings)/i;

        var IGNORE_ANCESTORS =
            "#birdy-yt-settings-screen, #birdy-browse-overlay, #birdy-speed-drawer, #birdy-clock-overlay, #birdy-quick-nav-bar, " +
            "ytlr-pivot, ytlr-pivot-bar-renderer, ytlr-tile-renderer, ytlr-grid-renderer, ytlr-shelf-renderer, " +
            "ytlr-horizontal-list-renderer, ytlr-compact-station-renderer, ytlr-playlist-renderer, ytlr-grid-playlist-renderer, " +
            "ytlr-video-owner-renderer, ytlr-transport-controls, ytlr-progress-bar, ytlr-storyboard-frame, " +
            "ytlr-endscreen-renderer, ytlr-autonav-renderer, ytlr-search-page, ytlr-guide-renderer, " +
            "ytlr-browse-page, ytlr-home-page, ytlr-library-page, [idomkey*='history'], [idomkey*='watch-later']";

        var QR_CANDIDATES_SELECTOR =
            "ytlr-qr-code-renderer, [class*='qr'], [idomkey*='qr'], [class*='shopping'], [class*='timely-shelf'], " +
            "[class*='pause-ad'], [class*='companion-ad'], yt-img-shadow, [style*='background-image'], img, canvas, svg";

        var SHORTS_OVERLAY_SELECTOR =
            "ytlr-reel-player-overlay-renderer, ytlr-shorts-player-overlay-renderer, ytlr-reel-video-renderer, ytlr-shorts-page, [class*='reel-player-overlay']";

        var SHORTS_AD_BADGE_SELECTOR =
            "ytlr-ad-badge-renderer, ytlr-ad-info-renderer, ytlr-ad-button-renderer, [idomkey*='ad-badge'], [idomkey*='ad_badge'], [class*='ad-badge'], [aria-label*='Sponsored']";

        var WATCH_SCOPE_SELECTOR = "ytlr-watch-default, ytlr-player-overlay";
        var lastSkipAt = 0;
        var hadHiddenQr = false;
        var checkedSafeNodes = typeof WeakSet === "function" ? new WeakSet() : null;

        var proto = typeof Element !== "undefined" ? Element.prototype : null;
        var nativeMatches = proto && (proto.matches || proto.webkitMatchesSelector || proto.msMatchesSelector);
        function matchesSelector(el, selector) {
            return !!(el && nativeMatches && nativeMatches.call(el, selector));
        }

        var cachedVw = window.innerWidth || 1920;
        var cachedVh = window.innerHeight || 1080;
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            window.addEventListener("resize", function () {
                cachedVw = window.innerWidth || 1920;
                cachedVh = window.innerHeight || 1080;
            });
        }

        var cachedKeyDown = null;
        var cachedKeyUp = null;
        function createKeyEvent(type) {
            try {
                var ev = new KeyboardEvent(type, { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true });
                Object.defineProperty(ev, "keyCode", { value: 40 });
                Object.defineProperty(ev, "which", { value: 40 });
                return ev;
            } catch (e) {
                return null;
            }
        }

        function fireDownKey() {
            try {
                if (!cachedKeyDown) cachedKeyDown = createKeyEvent("keydown");
                if (!cachedKeyUp) cachedKeyUp = createKeyEvent("keyup");
                var target = document.activeElement || document.body || window;
                if (cachedKeyDown) target.dispatchEvent(cachedKeyDown);
                if (cachedKeyUp) target.dispatchEvent(cachedKeyUp);
            } catch (e) {}
        }

        function clearRecycledQrMarks() {
            if (typeof WeakSet === "function") {
                checkedSafeNodes = new WeakSet();
            }
            if (!hadHiddenQr) return;
            try {
                var marked = document.querySelectorAll("[data-birdy-qr-hidden]");
                for (var i = 0; i < marked.length; i++) {
                    marked[i].removeAttribute("data-birdy-qr-hidden");
                }
                hadHiddenQr = false;
            } catch (e) {}
        }

        var cachedIsWatch = false;
        var cachedIsNonPlayer = false;
        function updateRouteCache() {
            var h = typeof location !== "undefined" ? (location.hash || "") : "";
            var p = typeof location !== "undefined" ? (location.pathname || "") : "";
            cachedIsWatch = !!((h && (h.indexOf("watch") !== -1 || h.indexOf("WATCH") !== -1)) ||
                (p && (p.indexOf("watch") !== -1 || p.indexOf("WATCH") !== -1)));
            cachedIsNonPlayer = !cachedIsWatch && NON_PLAYER_HASH_RE.test(h);
        }
        updateRouteCache();

        function getActiveShortsOverlay() {
            var candidates = document.querySelectorAll(SHORTS_OVERLAY_SELECTOR);
            var len = candidates.length;
            if (!len) return null;

            var minTop = -cachedVh * 0.25, maxTop = cachedVh * 0.75;
            var minLeft = -cachedVw * 0.25, maxLeft = cachedVw * 0.75;

            for (var i = 0; i < len; i++) {
                var el = candidates[i];
                var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
                if (r && r.width > 0 && r.height > 0 &&
                    r.top >= minTop && r.top < maxTop &&
                    r.left >= minLeft && r.left < maxLeft) {
                    return el;
                }
            }
            return len === 1 ? candidates[0] : null;
        }

        function isShortsActive() {
            if ((typeof window.birdyIsShortsPlayerActive === "function" && window.birdyIsShortsPlayerActive()) ||
                (typeof window.birdyIsCurrentShort === "function" && window.birdyIsCurrentShort())) {
                return true;
            }
            return !cachedIsWatch && !cachedIsNonPlayer && !!getActiveShortsOverlay();
        }

        function checkTagTexts(root, tagName) {
            var nodes = root.getElementsByTagName(tagName);
            var max = nodes.length < 30 ? nodes.length : 30;
            for (var i = 0; i < max; i++) {
                var t = (nodes[i].textContent || "").trim();
                if (t.length > 0 && t.length <= 20 && SPONSORED_RE.test(t)) return true;
            }
            return false;
        }

        function hasShortsAdBadge(root) {
            if (!root) return false;
            if (root.querySelector(SHORTS_AD_BADGE_SELECTOR)) return true;
            return checkTagTexts(root, "yt-formatted-string") || checkTagTexts(root, "span");
        }

        function hideQrCards(scopeRoot, isShort) {
            if (!scopeRoot) return;
            try {
                var candidates = scopeRoot.querySelectorAll(QR_CANDIDATES_SELECTOR);
                var len = candidates.length;
                if (!len) return;

                var maxLeftRight = cachedVw * 0.34;
                var maxCardW = cachedVw * (isShort ? 0.36 : 0.42);
                var maxCardH = cachedVh * 0.65;
                var maxSteps = isShort ? 8 : 6;

                for (var i = 0; i < len; i++) {
                    var el = candidates[i];
                    if (!el || el.hasAttribute("data-birdy-qr-hidden")) continue;
                    if (!isShort && checkedSafeNodes && checkedSafeNodes.has(el)) continue;

                    if (typeof el.offsetWidth === "number" && el.offsetWidth === 0 && el.offsetHeight === 0) continue;

                    var explicitQr = false;
                    if (!isShort) {
                        var tag = el.tagName ? el.tagName.toLowerCase() : "";
                        var cls = typeof el.className === "string"
                            ? el.className
                            : (el.className && typeof el.className.baseVal === "string" ? el.className.baseVal : "");
                        var idom = el.getAttribute ? (el.getAttribute("idomkey") || "") : "";
                        var src = el.getAttribute ? (el.getAttribute("src") || "") : "";
                        var bg = el.style && el.style.backgroundImage ? el.style.backgroundImage : "";

                        explicitQr = tag.indexOf("qr") !== -1 ||
                            (cls && QR_ATTR_RE.test(cls)) ||
                            (idom && QR_ATTR_RE.test(idom)) ||
                            (src && QR_ATTR_RE.test(src)) ||
                            (bg && QR_ATTR_RE.test(bg));

                        if (!explicitQr) {
                            var parentTxt = el.parentElement ? (el.parentElement.textContent || "").trim() : "";
                            if (!(parentTxt.length > 0 && parentTxt.length <= 80 && QR_TEXT_RE.test(parentTxt))) {
                                if (checkedSafeNodes && typeof el.offsetWidth === "number" && el.offsetWidth > 0 && el.offsetHeight > 0) {
                                    checkedSafeNodes.add(el);
                                }
                                continue;
                            }
                        }
                    }

                    if (el.closest && el.closest(IGNORE_ANCESTORS)) {
                        if (!isShort && checkedSafeNodes) checkedSafeNodes.add(el);
                        continue;
                    }

                    var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
                    if (!r || r.width < 80 || r.height < 80 || r.width > maxCardW || r.height > maxCardH) {
                        if (!isShort && r && r.width > 0 && r.height > 0 && checkedSafeNodes) checkedSafeNodes.add(el);
                        continue;
                    }

                    if (isShort) {
                        if (r.right > maxLeftRight || r.left < -10) continue;
                    } else if (!explicitQr) {
                        var isSquare = Math.abs(r.width - r.height) <= 28 && r.width >= 90 && r.width <= 380;
                        if (!isSquare) {
                            if (checkedSafeNodes) checkedSafeNodes.add(el);
                            continue;
                        }
                    }

                    var chain = [el];
                    var curr = el.parentElement;
                    var steps = 0;
                    while (curr && curr !== scopeRoot && curr !== document.body && steps < maxSteps) {
                        if (matchesSelector(curr, IGNORE_ANCESTORS)) break;
                        chain.push(curr);
                        curr = curr.parentElement;
                        steps++;
                    }

                    var card = el;
                    for (var c = 1; c < chain.length; c++) {
                        var pNode = chain[c];
                        var pw = pNode.offsetWidth;
                        var ph = pNode.offsetHeight;
                        if (typeof pw === "number") {
                            if (!pw || !ph || pw > maxCardW || ph > maxCardH) break;
                            if (isShort) {
                                var pr = pNode.getBoundingClientRect ? pNode.getBoundingClientRect() : null;
                                if (!pr || pr.right > maxLeftRight + 30) break;
                            }
                        } else {
                            var svgRect = pNode.getBoundingClientRect ? pNode.getBoundingClientRect() : null;
                            if (!svgRect || !svgRect.width || !svgRect.height || svgRect.width > maxCardW || svgRect.height > maxCardH || (isShort && svgRect.right > maxLeftRight + 30)) break;
                        }
                        card = pNode;
                    }

                    card.setAttribute("data-birdy-qr-hidden", "1");
                    hadHiddenQr = true;
                }
            } catch (e) {}
        }

        function runDomCleaner() {
            if (document.hidden) return;
            updateRouteCache();
            var adsOn = !!(adsFeature && adsFeature.enabled());
            syncQrAdCss(adsOn);
            if (!adsOn) {
                clearRecycledQrMarks();
                return;
            }

            if (isShortsActive()) {
                var shortsScope = getActiveShortsOverlay();
                if (shortsScope) hideQrCards(shortsScope, true);

                var now = Date.now();
                if (now - lastSkipAt < 650) return;
                if (shortsScope && hasShortsAdBadge(shortsScope)) {
                    lastSkipAt = now;
                    youtv.report("ads: skipping active Shorts ad");
                    fireDownKey();
                    var video = shortsScope.querySelector("video");
                    if (!video) {
                        var videos = document.getElementsByTagName("video");
                        for (var v = 0; v < videos.length; v++) {
                            if (!videos[v].paused && videos[v].readyState > 0) {
                                video = videos[v];
                                break;
                            }
                        }
                    }
                    if (video && !video.paused) {
                        try { video.pause(); } catch (e2) {}
                    }
                    setTimeout(scheduleDomCleaner, 700);
                }
                return;
            }

            if (cachedIsWatch) {
                var watchScope = document.querySelector(WATCH_SCOPE_SELECTOR);
                if (watchScope) hideQrCards(watchScope, false);
            } else {
                clearRecycledQrMarks();
            }
        }

        var domTimer = null;
        function scheduleDomCleaner(mutations) {
            if (domTimer || document.hidden) return;

            if (mutations && mutations.length > 0 && mutations.length <= 15) {
                var onlyPlayerTick = true;
                for (var i = mutations.length - 1; i >= 0; i--) {
                    var rawTarget = mutations[i].target;
                    var elTarget = rawTarget && (rawTarget.nodeType === 1 ? rawTarget : rawTarget.parentElement);
                    if (!elTarget || !elTarget.closest || !elTarget.closest("ytlr-progress-bar, ytlr-transport-controls")) {
                        onlyPlayerTick = false;
                        break;
                    }
                }
                if (onlyPlayerTick) return;
            }

            var adsOn = !!(adsFeature && adsFeature.enabled());
            if (!adsOn && !lastQrAdCssState && !hadHiddenQr) return;

            updateRouteCache();
            if (adsOn && cachedIsNonPlayer && !hadHiddenQr) return;

            var shorts = isShortsActive();
            if (adsOn && !shorts && !cachedIsWatch && !hadHiddenQr) return;

            domTimer = setTimeout(function () {
                domTimer = null;
                runDomCleaner();
            }, shorts ? 450 : 850);
        }

        var exitTimer1 = null;
        var exitTimer2 = null;
        function onRouteExit() {
            updateRouteCache();
            if (hadHiddenQr) {
                clearTimeout(exitTimer1);
                clearTimeout(exitTimer2);
                exitTimer1 = setTimeout(clearRecycledQrMarks, 150);
                exitTimer2 = setTimeout(clearRecycledQrMarks, 800);
            } else if (typeof WeakSet === "function") {
                checkedSafeNodes = new WeakSet();
            }
            scheduleDomCleaner();
        }

        if (typeof MutationObserver === "function") {
            var startObserver = function () {
                var target = document.body || document.documentElement;
                if (!target) return;
                new MutationObserver(scheduleDomCleaner).observe(target, { childList: true, subtree: true });
                if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
                    window.addEventListener("hashchange", onRouteExit);
                    window.addEventListener("popstate", onRouteExit);
                }

                if (typeof history !== "undefined" && history) {
                    var wrapHistory = function (method) {
                        var orig = history[method];
                        if (typeof orig !== "function" || orig._birdyWrapped) return;
                        var wrapped = function () {
                            var res = orig.apply(this, arguments);
                            onRouteExit();
                            return res;
                        };
                        wrapped._birdyWrapped = true;
                        history[method] = wrapped;
                    };
                    wrapHistory("pushState");
                    wrapHistory("replaceState");
                }

                if (typeof document.addEventListener === "function") {
                    document.addEventListener("visibilitychange", function () {
                        if (document.hidden) {
                            if (domTimer) {
                                clearTimeout(domTimer);
                                domTimer = null;
                            }
                        } else {
                            scheduleDomCleaner();
                        }
                    });

                    document.addEventListener("loadedmetadata", function (e) {
                        if (e.target && e.target.tagName === "VIDEO") {
                            clearRecycledQrMarks();
                            scheduleDomCleaner();
                        }
                    }, true);
                }

                scheduleDomCleaner();
            };
            if (document.body) startObserver();
            else if (typeof document.addEventListener === "function") {
                document.addEventListener("DOMContentLoaded", startObserver);
            }
        } else if (typeof setInterval === "function") {
            setInterval(function () {
                if (!document.hidden) runDomCleaner();
            }, 800);
        }
    }
})();
