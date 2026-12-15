// Branding: replaces the YouTube wordmark (top bar, sign-in screen) with the app's own (BirdyTV by
// default). Only active when the "Custom branding" patch set window.__youtvBranding to the app name.
// The wordmark is an element whose inline style sets a gstatic image as background; a constructed
// stylesheet (the page's CSP blocks <style> elements) overrides it with !important.
(function () {
    if (!window.youtv || !window.__youtvBranding || window.__youtvBrandingDone) return;
    window.__youtvBrandingDone = true;

    if (typeof CSSStyleSheet !== "function" || !document || !document.adoptedStyleSheets) {
        youtv.report("branding skipped: adoptedStyleSheets unavailable");
        return;
    }

    var name = String(window.__youtvBranding);
    // "BirdyTV" -> "Birdy" in white + "TV" in red.
    var main = name, accentLabel = "";
    if (name.length > 2 && /TV$/.test(name)) {
        main = name.slice(0, -2);
        accentLabel = "TV";
    }
    function esc(s) {
        return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
    function encodeSvg(svgStr) {
        return "data:image/svg+xml," + svgStr
            .replace(/%/g, "%25")
            .replace(/#/g, "%23")
            .replace(/</g, "%3C")
            .replace(/>/g, "%3E");
    }

    // The BirdyTV mark (branding/birdy-mark.svg), reduced with single-quoted attributes for compact data URI.
    var MARK =
        "<defs><clipPath id='r'><rect width='512' height='512' rx='116'/></clipPath>" +
        "<linearGradient id='s' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#12070A'/><stop offset='1' stop-color='#24080E'/></linearGradient>" +
        "<radialGradient id='g' cx='0.5' cy='0.5' r='0.5'><stop offset='0' stop-color='#FF1A35' stop-opacity='0.35'/><stop offset='1' stop-color='#FF1A35' stop-opacity='0'/></radialGradient>" +
        "<linearGradient id='t' x1='0' y1='1' x2='1' y2='0'><stop offset='0' stop-color='#8C0014'/><stop offset='1' stop-color='#C62328'/></linearGradient>" +
        "<linearGradient id='k' x1='0' y1='1' x2='1' y2='0'><stop offset='0' stop-color='#A50A19'/><stop offset='1' stop-color='#D7232D'/></linearGradient>" +
        "<linearGradient id='w' x1='0' y1='1' x2='1' y2='0'><stop offset='0' stop-color='#E10F23'/><stop offset='1' stop-color='#FF3741'/></linearGradient>" +
        "<linearGradient id='y' x1='0' y1='1' x2='1' y2='0'><stop offset='0' stop-color='#D70F1E'/><stop offset='1' stop-color='#FF1E2D'/></linearGradient>" +
        "<linearGradient id='b' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#FFC107'/><stop offset='1' stop-color='#FF9800'/></linearGradient></defs>" +
        "<g clip-path='url(#r)'><rect width='512' height='512' fill='url(#s)'/>" +
        "<circle cx='256' cy='256' r='190' fill='url(#g)'/>" +
        "<polygon points='120,310 65,385 125,360 95,425 175,350 150,310' fill='url(#t)'/>" +
        "<polygon points='150,310 220,120 310,180 240,280' fill='url(#k)'/>" +
        "<polygon points='200,280 315,95 375,160 280,270' fill='url(#w)'/>" +
        "<polygon points='180,345 230,355 335,285 370,195 375,140 325,155 270,230 180,345' fill='url(#y)'/>" +
        "<polygon points='365,145 435,170 360,190' fill='url(#b)'/>" +
        "<circle cx='335' cy='160' r='5' fill='#FFFFFF'/>" +
        "<polygon points='248,198 338,259 248,320' fill='rgba(80,0,10,0.4)'/>" +
        "<polygon points='245,195 335,256 245,317' fill='#FFFFFF'/></g>";

    // The square app icon, for the card that replaces "Obtener YouTube Premium" (see runtime.js).
    var iconUrl = encodeSvg("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'>" + MARK + "</svg>");

    var width = 64 + Math.round(name.length * 24);
    var wordmarkSvg =
        "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 " + width + " 56'>" +
        "<svg x='0' y='2' width='52' height='52' viewBox='0 0 512 512'>" + MARK + "</svg>" +
        "<text x='62' y='40' font-family='Roboto, Arial, sans-serif' font-weight='700' font-size='38' letter-spacing='-0.5'>" +
        "<tspan fill='#FFFFFF'>" + esc(main) + "</tspan>" +
        (accentLabel ? "<tspan fill='#FF2028'>" + accentLabel + "</tspan>" : "") +
        "</text></svg>";
    var wordmarkUrl = encodeSvg(wordmarkSvg);

    var logoSheet = null;
    var accentSheet = null;
    try {
        logoSheet = new CSSStyleSheet();
        accentSheet = new CSSStyleSheet();
        var WORDMARK = 'ytlr-thumbnail-details[style*="livingroom/youtube/wordmark"]';
        var image =
            " background-image: url(\"" + wordmarkUrl + "\") !important;" +
            " background-size: contain !important;" +
            " background-repeat: no-repeat !important;";
        logoSheet.replaceSync(
            WORDMARK + " {" + image + " background-position: left center !important;" +
            " transform: scale(1.2); transform-origin: left center; }\n" +
            "ytlr-logo-entity ytlr-thumbnail-details, ytlr-logo-entity " + WORDMARK + " {" + image +
            " background-position: right center !important; transform: none; }\n" +
            '[style*="yt_logo_premium_landing_page"], [style*="farotv=brand"] { background-image: url("' + iconUrl + '") !important;' +
            " background-size: contain !important; background-repeat: no-repeat !important;" +
            " background-position: center !important; background-color: transparent !important; }"
        );
        // Attach both sheets in a single adoptedStyleSheets update to trigger only one style recalculation.
        document.adoptedStyleSheets = document.adoptedStyleSheets.concat([logoSheet, accentSheet]);
        youtv.report("branding: " + name);
    } catch (e) {
        youtv.report("branding failed: " + e);
        return;
    }

    // ---- accent colour ------------------------------------------------------------------------
    // YouTube TV's red accent is maintained and unified into Birdy Red.
    var RED = /rgba?\(225, 0, 45(?:, [0-9.]+)?\)|rgb\(255, 0, 51\)|rgb\(255, 0, 0\)|rgb\(255, 39, 145\)|#ff0033\b|#f03\b|#ff0000\b|#f00\b|#ff2791\b/gi;
    var PINK_RE = /39, 145|2791/i;
    var ALPHA_RE = /225, 0, 45, ([0-9.]+)/;

    function hasPossibleRed(css) {
        return css.indexOf("255") !== -1 ||
            css.indexOf("225") !== -1 ||
            css.indexOf("#f") !== -1 ||
            css.indexOf("#F") !== -1;
    }

    function redAccent(value) {
        return value.replace(RED, function (m) {
            if (PINK_RE.test(m)) return "#FF3741";
            var alpha = ALPHA_RE.exec(m);
            return alpha ? "rgba(255, 32, 40, " + alpha[1] + ")" : "#FF2028";
        });
    }

    var seenRules = Object.create(null);
    var accentRules = [];
    var scannedSheets = typeof WeakSet === "function" ? new WeakSet() : [];
    var pendingRules = [];
    var scanning = false;
    var rescan = false;
    var lastSheetCount = -1;
    var rulesBeforeScan = 0;

    var metrics = window.__farotvDiagnostics ? { passes: 0, slices: 0, rules: 0, ms: 0, maxSliceMs: 0 } : null;
    if (metrics) window.__farotvBrandingPerformance = metrics;

    var perfObj = window.performance;
    var hasPerfNow = !!(perfObj && typeof perfObj.now === "function");
    function now() {
        return hasPerfNow ? perfObj.now() : Date.now();
    }

    function isSheetScanned(sheet) {
        if (scannedSheets instanceof WeakSet) return scannedSheets.has(sheet);
        return scannedSheets.indexOf(sheet) !== -1;
    }

    function markSheetScanned(sheet) {
        if (scannedSheets instanceof WeakSet) {
            scannedSheets.add(sheet);
        } else if (scannedSheets.indexOf(sheet) === -1) {
            scannedSheets.push(sheet);
        }
    }

    function collectRule(rule) {
        var style = rule.style;
        var selector = rule.selectorText;
        if (!style || !selector) return;
        var css = style.cssText;
        if (!css || !hasPossibleRed(css)) return;
        RED.lastIndex = 0;
        if (!RED.test(css)) return;
        var key = selector + css;
        if (seenRules[key]) return;
        seenRules[key] = true;

        var decls = [];
        for (var j = 0, len = style.length; j < len; j++) {
            var prop = style[j];
            var value = style.getPropertyValue(prop);
            if (!value || !hasPossibleRed(value)) continue;
            RED.lastIndex = 0;
            var nextVal = redAccent(value);
            if (nextVal !== value) {
                decls.push(prop + ": " + nextVal + " !important");
            }
        }
        if (decls.length) accentRules.push(selector + " { " + decls.join("; ") + " }");
    }

    function scanSlice() {
        var started = now();
        var count = 0;
        while (pendingRules.length && count < 64 && (count === 0 || now() - started < 4)) {
            var frame = pendingRules[pendingRules.length - 1];
            try {
                if (frame.index >= frame.rules.length) {
                    pendingRules.pop();
                    continue;
                }
                var rule = frame.rules[frame.index++];
                count++;
                if (rule.cssRules && !rule.selectorText) {
                    pendingRules.push({ rules: rule.cssRules, index: 0 });
                } else {
                    collectRule(rule);
                }
            } catch (ignored) {
                pendingRules.pop();
            }
        }
        if (metrics) {
            var elapsed = now() - started;
            metrics.slices++;
            metrics.rules += count;
            metrics.ms += elapsed;
            if (elapsed > metrics.maxSliceMs) metrics.maxSliceMs = elapsed;
        }
        if (pendingRules.length) {
            setTimeout(scanSlice, 0);
            return;
        }
        if (accentRules.length !== rulesBeforeScan) {
            try {
                accentSheet.replaceSync(accentRules.join("\n"));
                youtv.report("branding: " + accentRules.length + " red rule(s) recoloured");
            } catch (e) {
                youtv.report("branding: recolour failed: " + e);
            }
        }
        scanning = false;
        if (rescan) {
            rescan = false;
            recolor();
        }
    }

    function recolor() {
        if (document.hidden) return;
        var sheets = document.styleSheets;
        if (!sheets || sheets.length === lastSheetCount) return;
        if (scanning) {
            rescan = true;
            return;
        }
        lastSheetCount = sheets.length;
        rulesBeforeScan = accentRules.length;

        var added = 0;
        // Push backwards so new sheets retain cascade order; skip sheets already scanned once.
        for (var i = sheets.length - 1; i >= 0; i--) {
            var st = sheets[i];
            if (!st || isSheetScanned(st)) continue;
            try {
                var rules = st.cssRules;
                markSheetScanned(st);
                if (rules && rules.length) {
                    pendingRules.push({ rules: rules, index: 0 });
                    added++;
                }
            } catch (ignored) {
                markSheetScanned(st);
            }
        }

        if (!added) return;
        scanning = true;
        if (metrics) metrics.passes++;
        setTimeout(scanSlice, 0);
    }

    recolor();

    // React immediately when new <style> / <link rel="stylesheet"> elements are injected instead of polling aggressively.
    var recolorDebounce = 0;
    function scheduleRecolor() {
        if (recolorDebounce) return;
        recolorDebounce = setTimeout(function () {
            recolorDebounce = 0;
            recolor();
        }, 120);
    }

    if (typeof MutationObserver === "function" && document.documentElement) {
        try {
            var styleObserver = new MutationObserver(function (mutations) {
                for (var m = 0; m < mutations.length; m++) {
                    var nodes = mutations[m].addedNodes;
                    for (var n = 0; n < nodes.length; n++) {
                        var node = nodes[n];
                        if (!node || node.nodeType !== 1) continue;
                        var tag = node.tagName;
                        if (tag === "STYLE" || (tag === "LINK" && node.rel === "stylesheet")) {
                            scheduleRecolor();
                            return;
                        }
                    }
                }
            });
            styleObserver.observe(document.documentElement, { childList: true, subtree: true });
        } catch (ignored) {}
    }

    // Low-frequency fallback check (stops automatically after 20 checks / ~100s).
    var checks = 0;
    var recolorTimer = setInterval(function () {
        recolor();
        if (++checks >= 20) clearInterval(recolorTimer);
    }, 5000);
})();
