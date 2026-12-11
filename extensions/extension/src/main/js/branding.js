// Branding (Final production build v9 for Smart TV / Cobalt):
// Replaces the YouTube wordmark (top bar, sign-in screen) with the app's own (BirdyTV by
// default) and unifies YouTube red accents into Birdy Red.
// Only active when the "Custom branding" patch set window.__youtvBranding to the app name.
(function () {
    if (!window.youtv || !window.__youtvBranding) return;

    var hasAdopted = false;
    try {
        if (typeof document !== "undefined" && document.adoptedStyleSheets) {
            for (var s = 0; s < document.adoptedStyleSheets.length; s++) {
                if (document.adoptedStyleSheets[s] && document.adoptedStyleSheets[s]._birdyOwned) {
                    hasAdopted = true;
                    break;
                }
            }
        }
    } catch (e) {}

    var hasStyleTag = (typeof document !== "undefined" && typeof document.getElementById === "function")
        ? !!document.getElementById("birdy-branding-logo")
        : false;

    if (window.__youtvBrandingDone && (hasAdopted || hasStyleTag)) return;
    window.__youtvBrandingDone = true;

    var name = String(window.__youtvBranding);
    // "BirdyTV" -> "Birdy" in white + "TV" in red.
    var main = name, accentText = "";
    if (name.length > 2 && /TV$/.test(name)) {
        main = name.slice(0, -2);
        accentText = "TV";
    }
    function esc(s) {
        return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    // Helper to inject CSS safely in both Cobalt (<style>) and modern Chromium (adoptedStyleSheets)
    function createStyleController(id) {
        try {
            if (typeof CSSStyleSheet === "function" && typeof document !== "undefined" && "adoptedStyleSheets" in document) {
                var testSheet = new CSSStyleSheet();
                if (typeof testSheet.replaceSync === "function") {
                    testSheet._birdyOwned = true;
                    var prevLen = document.adoptedStyleSheets.length;
                    document.adoptedStyleSheets = document.adoptedStyleSheets.concat([testSheet]);
                    if (document.adoptedStyleSheets.length > prevLen) {
                        return {
                            update: function (cssText) {
                                testSheet.replaceSync(cssText);
                            }
                        };
                    }
                }
            }
        } catch (e) {}

        var styleEl = null;
        return {
            update: function (cssText) {
                if (typeof document === "undefined" || typeof document.createElement !== "function") return;
                var root = document.head || document.documentElement;
                if (!root) return;
                if (!styleEl) {
                    styleEl = typeof document.getElementById === "function" ? document.getElementById(id) : null;
                    if (!styleEl) {
                        styleEl = document.createElement("style");
                        styleEl.id = id;
                        root.appendChild(styleEl);
                    }
                }
                styleEl.textContent = cssText;
            }
        };
    }

    // The BirdyTV mark (branding/birdy-mark.svg), reduced with isolated gradient IDs.
    var MARK =
        '<defs><clipPath id="btv-r"><rect width="512" height="512" rx="116"/></clipPath>' +
        '<linearGradient id="btv-s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#12070A"/><stop offset="1" stop-color="#24080E"/></linearGradient>' +
        '<radialGradient id="btv-g" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FF1A35" stop-opacity="0.35"/><stop offset="1" stop-color="#FF1A35" stop-opacity="0"/></radialGradient>' +
        '<linearGradient id="btv-t" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#8C0014"/><stop offset="1" stop-color="#C62328"/></linearGradient>' +
        '<linearGradient id="btv-k" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#A50A19"/><stop offset="1" stop-color="#D7232D"/></linearGradient>' +
        '<linearGradient id="btv-w" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#E10F23"/><stop offset="1" stop-color="#FF3741"/></linearGradient>' +
        '<linearGradient id="btv-y" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#D70F1E"/><stop offset="1" stop-color="#FF1E2D"/></linearGradient>' +
        '<linearGradient id="btv-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFC107"/><stop offset="1" stop-color="#FF9800"/></linearGradient></defs>' +
        '<g clip-path="url(#btv-r)"><rect width="512" height="512" fill="url(#btv-s)"/>' +
        '<circle cx="256" cy="256" r="190" fill="url(#btv-g)"/>' +
        '<polygon points="120,310 65,385 125,360 95,425 175,350 150,310" fill="url(#btv-t)"/>' +
        '<polygon points="150,310 220,120 310,180 240,280" fill="url(#btv-k)"/>' +
        '<polygon points="200,280 315,95 375,160 280,270" fill="url(#btv-w)"/>' +
        '<polygon points="180,345 230,355 335,285 370,195 375,140 325,155 270,230 180,345" fill="url(#btv-y)"/>' +
        '<polygon points="365,145 435,170 360,190" fill="url(#btv-b)"/>' +
        '<circle cx="335" cy="160" r="5" fill="#FFFFFF"/>' +
        '<polygon points="248,198 338,259 248,320" fill="rgba(80,0,10,0.4)"/>' +
        '<polygon points="245,195 335,256 245,317" fill="#FFFFFF"/></g>';

    var iconUrl = "data:image/svg+xml," + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">' + MARK + '</svg>');

    var width = 64 + Math.round(name.length * 24);
    var svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' 56">' +
        '<g transform="translate(0, 2) scale(0.1015625)">' + MARK + '</g>' +
        '<text x="62" y="40" font-family="Roboto, Noto Sans, Arial, sans-serif" font-weight="700" font-size="38" letter-spacing="-0.5">' +
        '<tspan fill="#FFFFFF">' + esc(main) + '</tspan>' +
        (accentText ? '<tspan fill="#FF2028">' + accentText + '</tspan>' : '') +
        '</text></svg>';
    var url = "data:image/svg+xml," + encodeURIComponent(svg);

    var RED = /rgba?\(\s*225\s*,\s*0\s*,\s*45(?:\s*,\s*(?:\d*\.\d+|\d+))?\s*\)|rgb\(\s*255\s*,\s*0\s*,\s*(?:51|0)\s*\)|rgb\(\s*255\s*,\s*39\s*,\s*145\s*\)|#ff0033\b|#f03\b|#ff0000\b|#f00\b|#ff2791\b/gi;
    var RED_PINK_RE = /39\s*,\s*145|2791/i;
    var RED_ALPHA_RE = /225\s*,\s*0\s*,\s*45\s*,\s*(\d*\.\d+|\d+)/;

    function redAccent(value) {
        RED.lastIndex = 0;
        return value.replace(RED, function (m) {
            if (RED_PINK_RE.test(m)) return "#FF3741";
            var alpha = RED_ALPHA_RE.exec(m);
            return alpha ? "rgba(255, 32, 40, " + alpha[1] + ")" : "#FF2028";
        });
    }

    var accentSheet = createStyleController("birdy-branding-accent");
    var logoSheet = createStyleController("birdy-branding-logo");

    try {
        var WORDMARK = 'ytlr-thumbnail-details[style*="livingroom/youtube/wordmark"]';
        var image =
            ' background-image: url("' + url + '") !important;' +
            " background-size: contain !important;" +
            " background-repeat: no-repeat !important;";
        var logoRules = [
            WORDMARK + " {" + image + " background-position: left center !important; transform: scale(1.2); transform-origin: left center; overflow: visible !important; }",
            "ytlr-logo-entity ytlr-thumbnail-details, ytlr-logo-entity " + WORDMARK + " {" + image + " background-position: right center !important; transform: none; }",
            '[style*="yt_logo_premium_landing_page"], [style*="farotv=brand"] { background-image: url("' + iconUrl + '") !important; background-size: contain !important; background-repeat: no-repeat !important; background-position: center !important; background-color: transparent !important; }'
        ];
        logoSheet.update(logoRules.join("\n"));
        youtv.report("branding: " + name);
    } catch (e) {
        youtv.report("branding failed: " + e);
    }

    var seenRules = typeof Set === "function" ? new Set() : Object.create(null);
    var hasNativeSet = typeof Set === "function";
    var accentRules = [];
    var pendingRules = [];
    var scanning = false;
    var rescan = false;
    var lastSheetCount = -1;
    var metrics = window.__farotvDiagnostics ? { passes: 0, slices: 0, rules: 0, ms: 0, maxSliceMs: 0 } : null;
    if (metrics) window.__farotvBrandingPerformance = metrics;

    function now() {
        return window.performance && typeof performance.now === "function" ? performance.now() : Date.now();
    }

    function collectRule(rule, wrappers) {
        if (!rule.style || !rule.selectorText) return;
        var css = rule.style.cssText;
        RED.lastIndex = 0;
        if (!RED.test(css)) return;
        var prefixStr = wrappers && wrappers.length ? wrappers.join(" | ") : "";
        var cacheKey = prefixStr + "|" + rule.selectorText + "|" + css;
        if (hasNativeSet) {
            if (seenRules.has(cacheKey)) return;
            seenRules.add(cacheKey);
        } else {
            if (seenRules[cacheKey]) return;
            seenRules[cacheKey] = true;
        }

        var decls = [];
        for (var j = 0; j < rule.style.length; j++) {
            var prop = rule.style[j];
            var value = rule.style.getPropertyValue(prop);
            var replaced = redAccent(value);
            if (replaced !== value) {
                decls.push(prop + ": " + replaced + " !important");
            }
        }
        if (decls.length) {
            var block = rule.selectorText + " { " + decls.join("; ") + " }";
            if (wrappers && wrappers.length) {
                for (var w = wrappers.length - 1; w >= 0; w--) {
                    block = wrappers[w] + " { " + block + " }";
                }
            }
            accentRules.push(block);
        }
    }

    var rulesBeforeScan = 0;
    function scanSlice() {
        var started = now();
        var count = 0;
        while (pendingRules.length && count < 64 && (count === 0 || now() - started < 4)) {
            var frame = pendingRules[pendingRules.length - 1];
            try {
                if (frame.index >= frame.rules.length) { pendingRules.pop(); continue; }
                var rule = frame.rules[frame.index++];
                count++;
                if (rule.cssRules && !rule.selectorText) {
                    var cond = "";
                    if (rule.conditionText) {
                        cond = (rule.type === 12 ? "@supports " : "@media ") + rule.conditionText;
                    } else if (rule.media && rule.media.mediaText) {
                        cond = "@media " + rule.media.mediaText;
                    }
                    var nextWrappers = cond ? frame.wrappers.concat([cond]) : frame.wrappers;
                    pendingRules.push({ rules: rule.cssRules, index: 0, wrappers: nextWrappers });
                } else {
                    collectRule(rule, frame.wrappers);
                }
            } catch (ignored) {
                pendingRules.pop();
            }
        }
        if (pendingRules.length) {
            if (metrics) {
                var e1 = now() - started;
                metrics.slices++; metrics.rules += count; metrics.ms += e1;
                if (e1 > metrics.maxSliceMs) metrics.maxSliceMs = e1;
            }
            setTimeout(scanSlice, 0);
            return;
        }
        if (accentRules.length !== rulesBeforeScan) {
            rulesBeforeScan = accentRules.length;
            try {
                accentSheet.update(accentRules.join("\n"));
                if (document.styleSheets) lastSheetCount = document.styleSheets.length;
                youtv.report("branding: " + accentRules.length + " red rule(s) recoloured");
            } catch (e) {
                youtv.report("branding: recolour failed: " + e);
            }
        }
        scanning = false;
        if (metrics) {
            var e2 = now() - started;
            metrics.slices++; metrics.rules += count; metrics.ms += e2;
            if (e2 > metrics.maxSliceMs) metrics.maxSliceMs = e2;
        }
        if (rescan) { rescan = false; recolor(true); }
    }

    function recolor(force) {
        if (typeof document === "undefined" || !document.styleSheets) return;
        var sheets = document.styleSheets;
        if (!force && sheets.length === lastSheetCount) return;
        if (scanning) { rescan = true; return; }
        lastSheetCount = sheets.length;
        rulesBeforeScan = accentRules.length;
        pendingRules.length = 0;
        for (var i = sheets.length - 1; i >= 0; i--) {
            var sheet = sheets[i];
            if (sheet._birdyOwned) continue;
            var owner = sheet.ownerNode;
            if (owner && (owner.id === "birdy-branding-accent" || owner.id === "birdy-branding-logo")) continue;
            try {
                var rules = sheet.cssRules;
                if (rules && sheet._birdyRuleCount !== rules.length) {
                    sheet._birdyRuleCount = rules.length;
                    pendingRules.push({ rules: rules, index: 0, wrappers: [] });
                }
            } catch (ignored) {}
        }
        if (!pendingRules.length) return;
        scanning = true;
        if (metrics) metrics.passes++;
        setTimeout(scanSlice, 0);
    }

    recolor(false);
    if (typeof MutationObserver === "function") {
        var recolorDebounce = null;
        var triggerRecolor = function () {
            if (recolorDebounce) return;
            recolorDebounce = setTimeout(function () {
                recolorDebounce = null;
                recolor(true);
            }, 50);
        };
        var resetSheetCache = function (styleNode) {
            try {
                if (styleNode && styleNode.sheet) styleNode.sheet._birdyRuleCount = -1;
            } catch (e) {}
        };

        var headObserver = new MutationObserver(function (mutations) {
            var needForce = false;
            for (var i = 0; i < mutations.length; i++) {
                var m = mutations[i];
                var targetEl = m.target && (m.target.nodeType === 1 ? m.target : m.target.parentElement);
                if (targetEl) {
                    if (targetEl.tagName === "TITLE") continue;
                    if (targetEl.tagName === "STYLE") {
                        resetSheetCache(targetEl);
                        needForce = true;
                    }
                }
                var added = m.addedNodes;
                for (var j = 0; j < added.length; j++) {
                    var node = added[j];
                    var tag = node.tagName;
                    if (tag === "STYLE") {
                        resetSheetCache(node);
                        needForce = true;
                    } else if (tag === "LINK" && node.rel && node.rel.toLowerCase() === "stylesheet") {
                        needForce = true;
                        if (node.addEventListener) {
                            (function (linkNode) {
                                var onLinkLoad = function () {
                                    linkNode.removeEventListener("load", onLinkLoad);
                                    triggerRecolor();
                                };
                                linkNode.addEventListener("load", onLinkLoad);
                            })(node);
                        }
                    }
                }
            }
            if (needForce) triggerRecolor();
        });
        var headTarget = document.head || document.documentElement;
        if (headTarget) {
            headObserver.observe(headTarget, { childList: true, subtree: true, characterData: true });
        }
    } else {
        setInterval(function () {
            if (typeof document !== "undefined" && document.hidden) return;
            recolor(false);
        }, 2000);
    }
})();
