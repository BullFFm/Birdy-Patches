// Branding: replaces the YouTube wordmark (top bar, sign-in screen) with the app's own (BirdyTV by
// default). Only active when the "Custom branding" patch set window.__youtvBranding to the app name.
// The wordmark is an element whose inline style sets a gstatic image as background; a constructed
// stylesheet (the page's CSP blocks <style> elements) overrides it with !important.
(function () {
    if (!window.youtv || !window.__youtvBranding || window.__youtvBrandingDone) return;
    window.__youtvBrandingDone = true;

    var name = String(window.__youtvBranding);
    // "BirdyTV" -> "Birdy" in white + "TV" in red.
    var main = name, accent = "";
    if (name.length > 2 && /TV$/.test(name)) {
        main = name.slice(0, -2);
        accent = "TV";
    }
    function esc(s) {
        return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    var BIRD_DEFS =
        '<linearGradient id="t" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#8C0014"/><stop offset="1" stop-color="#C62328"/></linearGradient>' +
        '<linearGradient id="k" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#A50A19"/><stop offset="1" stop-color="#D7232D"/></linearGradient>' +
        '<linearGradient id="w" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#E10F23"/><stop offset="1" stop-color="#FF3741"/></linearGradient>' +
        '<linearGradient id="y" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#D70F1E"/><stop offset="1" stop-color="#FF1E2D"/></linearGradient>' +
        '<linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFC107"/><stop offset="1" stop-color="#FF9800"/></linearGradient>';

    var BIRD_SHAPES =
        '<polygon points="120,310 65,385 125,360 95,425 175,350 150,310" fill="url(#t)"/>' +
        '<polygon points="150,310 220,120 310,180 240,280" fill="url(#k)"/>' +
        '<polygon points="200,280 315,95 375,160 280,270" fill="url(#w)"/>' +
        '<polygon points="180,345 230,355 335,285 370,195 375,140 325,155 270,230 180,345" fill="url(#y)"/>' +
        '<polygon points="365,145 435,170 360,190" fill="url(#b)"/>' +
        '<circle cx="335" cy="160" r="5" fill="#FFFFFF"/>';

    // The BirdyTV mark (branding/birdy-mark.svg), reduced.
    var MARK =
        '<defs><clipPath id="r"><rect width="512" height="512" rx="116"/></clipPath>' +
        '<linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#12070A"/><stop offset="1" stop-color="#24080E"/></linearGradient>' +
        '<radialGradient id="g" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FF1A35" stop-opacity="0.35"/><stop offset="1" stop-color="#FF1A35" stop-opacity="0"/></radialGradient>' +
        BIRD_DEFS + '</defs>' +
        '<g clip-path="url(#r)"><rect width="512" height="512" fill="url(#s)"/>' +
        '<circle cx="256" cy="256" r="190" fill="url(#g)"/>' +
        BIRD_SHAPES +
        '<polygon points="248,198 338,259 248,320" fill="rgba(80,0,10,0.4)"/>' +
        '<polygon points="245,195 335,256 245,317" fill="#FFFFFF"/></g>';

    // Bird mark without background or play button, for the settings hub entry (see runtime.js).
    var iconUrl = "data:image/svg+xml," + encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="45 75 410 370"><defs>' + BIRD_DEFS + '</defs>' + BIRD_SHAPES + '</svg>');        

    var width = 64 + Math.round(name.length * 24);
    var svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' 56">' +
        '<svg x="0" y="2" width="52" height="52" viewBox="0 0 512 512">' + MARK + '</svg>' +
        '<text x="62" y="40" font-family="Roboto, Arial, sans-serif" font-weight="700" font-size="38" letter-spacing="-0.5">' +
        '<tspan fill="#FFFFFF">' + esc(main) + '</tspan>' +
        (accent ? '<tspan fill="#FF2028">' + accent + '</tspan>' : '') +
        '</text></svg>';
    var url = "data:image/svg+xml," + encodeURIComponent(svg);

    // ---- accent colour ------------------------------------------------------------------------
    // YouTube TV's red accent is maintained and unified into Birdy Red.
    // The browser writes "rgb(255, 0, 51)" for ordinary properties, but a custom property (--x: rgb(255,0,51)) keeps the
    // spacing of the stylesheet, so the commas may or may not have spaces around them.
    var RED = /rgba?\(\s*225\s*,\s*0\s*,\s*45\s*(?:,\s*[0-9.]+\s*)?\)|rgb\(\s*255\s*,\s*0\s*,\s*51\s*\)|rgb\(\s*255\s*,\s*0\s*,\s*0\s*\)|rgb\(\s*255\s*,\s*39\s*,\s*145\s*\)|#ff0033\b|#f03\b|#ff0000\b|#f00\b|#ff2791\b/gi;
    // The same colours without the g flag: test() on it keeps no position between calls.
    var HAS_RED = new RegExp(RED.source, "i");
    var PINK_RE = /39\s*,\s*145|2791/i;
    var ALPHA_RE = /225\s*,\s*0\s*,\s*45\s*,\s*([0-9.]+)/;
    function recolorMatch(m) {
        if (PINK_RE.test(m)) return "#FF3741";
        var alpha = ALPHA_RE.exec(m);
        return alpha ? "rgba(255, 32, 40, " + alpha[1] + ")" : "#FF2028";
    }
    function redAccent(value) {
        return value.replace(RED, recolorMatch);
    }
    var accentSheet = new CSSStyleSheet();
    var rulesBeforeScan = 0;
    var seenRules = {};
    var accentRules = [];
    // Walk CSS in small scheduled slices instead of scanning all sheets in one task.
    var pendingRules = [];
    var scanning = false;
    var rescan = false;
    // How many rules each sheet had when it was last queued (-1: it cannot be read). A new sheet, a sheet put in the
    // place of another one or a sheet that got more rules is scanned; a sheet that did not change is not walked again.
    var scannedLength = new WeakMap();
    var metrics = window.__farotvDiagnostics ? { passes: 0, slices: 0, rules: 0, ms: 0, maxSliceMs: 0 } : null;
    if (metrics) window.__farotvBrandingPerformance = metrics;
    var hasPerfNow = !!(window.performance && typeof performance.now === "function");
    function now() {
        return hasPerfNow ? performance.now() : Date.now();
    }
    // A slice stops after SLICE_MS or SLICE_RULES rules, the clock is read every 16 rules.
    var SLICE_MS = 4;
    var SLICE_RULES = 1024;
    var GROUP_RE = /^@(-webkit-)?keyframes/i;
    // `wrap` lists the conditions of the enclosing @media/@supports/... rules (outermost first). A recoloured rule
    // is emitted inside them again: flattened to top level it would apply in every situation.
    function collectRule(rule, wrap) {
        if (!rule.style || !rule.selectorText) return;
        var style = rule.style;
        var css = style.cssText;
        // Almost no rule has a red in it: the key is only built for those.
        if (!HAS_RED.test(css)) return;
        var seenKey = (wrap && wrap.length ? wrap.join("{") + "{" : "") + rule.selectorText + css;
        if (seenRules[seenKey]) return;
        seenRules[seenKey] = true;
        var decls = [];
        for (var j = 0; j < style.length; j++) {
            var prop = style[j];
            var value = style.getPropertyValue(prop);
            if (!HAS_RED.test(value)) continue;
            decls.push(prop + ": " + redAccent(value) + " !important");
        }
        if (decls.length) {
            var text = rule.selectorText + " { " + decls.join("; ") + " }";
            for (var w = (wrap ? wrap.length : 0) - 1; w >= 0; w--) text = wrap[w] + " { " + text + " }";
            accentRules.push(text);
        }
    }
    function recordSlice(started, count) {
        if (!metrics) return;
        var elapsed = now() - started;
        metrics.slices++; metrics.rules += count; metrics.ms += elapsed;
        metrics.maxSliceMs = Math.max(metrics.maxSliceMs, elapsed);
    }
    function scanSlice() {
        var started = now();
        var count = 0;
        while (pendingRules.length && count < SLICE_RULES && (count === 0 || (count & 15) !== 0 || now() - started < SLICE_MS)) {
            var frame = pendingRules[pendingRules.length - 1];
            var indexBefore = frame.index;
            try {
                if (frame.index >= frame.rules.length) { pendingRules.pop(); continue; }
                var rule = frame.rules[frame.index++];
                count++;
                if (rule.selectorText) {
                    collectRule(rule, frame.wrap);
                } else if (rule.cssRules) {
                    var head = String(rule.cssText || "");
                    head = head.slice(0, Math.max(0, head.indexOf("{"))).trim();
                    // Keyframes hold no selectors worth recolouring; other groups keep their condition.
                    if (GROUP_RE.test(head)) continue;
                    pendingRules.push({ rules: rule.cssRules, index: 0, wrap: head ? frame.wrap.concat([head]) : frame.wrap });
                }
            } catch (ignored) {
                // One rule that cannot be read is skipped; the rest of its list is still scanned. When the list itself
                // cannot be read (the index did not move), it is dropped.
                if (frame.index === indexBefore) pendingRules.pop();
            }
        }
        if (pendingRules.length) { recordSlice(started, count); setTimeout(scanSlice, 0); return; }
        if (accentRules.length !== rulesBeforeScan) {
            try {
                accentSheet.replaceSync(accentRules.join("\n"));
                youtv.report("branding: " + accentRules.length + " red rule(s) recoloured");
            } catch (e) { youtv.report("branding: recolour failed: " + e); }
        }
        scanning = false;
        recordSlice(started, count);
        if (rescan) { rescan = false; recolor(); }
    }
    function recolor() {
        var sheets = document.styleSheets;
        var changed = [], lengths = [];
        for (var i = sheets.length - 1; i >= 0; i--) { // backwards: rules keep their original cascade order
            var sh = sheets[i];
            var seen = scannedLength.get(sh);
            if (seen === -1) continue;
            var length = -1;
            try { length = sh.cssRules.length; } catch (ignored) {}
            if (length === seen) continue;
            changed.push(sh); lengths.push(length);
        }
        if (!changed.length) return;
        if (scanning) { rescan = true; return; }
        rulesBeforeScan = accentRules.length;
        for (var k = 0; k < changed.length; k++) {
            scannedLength.set(changed[k], lengths[k]);
            if (lengths[k] >= 0) pendingRules.push({ rules: changed[k].cssRules, index: 0, wrap: [] });
        }
        scanning = true;
        if (metrics) metrics.passes++;
        setTimeout(scanSlice, 0);
    }
    try {
        document.adoptedStyleSheets = document.adoptedStyleSheets.concat([accentSheet]);
    } catch (e) {}
    recolor();
    // YouTube loads more stylesheets as you move around; check again for a while.
    var checks = 0;
    var recolorTimer = setInterval(function () {
        recolor();
        if (++checks > 120) clearInterval(recolorTimer);
    }, 2000);

    try {
        var sheet = new CSSStyleSheet();
        // Top bar logo (right aligned), and any other YouTube wordmark image, such as the one on
        // the sign-in screen (left aligned). Both are ytlr-thumbnail-details with the wordmark
        // from gstatic .../livingroom/youtube/wordmark/... as inline background.
        var WORDMARK = 'ytlr-thumbnail-details[style*="livingroom/youtube/wordmark"]';
        var image =
            " background-image: url(\"" + url + "\") !important;" +
            " background-size: contain !important;" +
            " background-repeat: no-repeat !important;";
        sheet.replaceSync(
            // Sign-in / activation screen: 20% bigger, growing from its left edge.
            WORDMARK + " {" + image + " background-position: left center !important;" +
            " transform: scale(1.2); transform-origin: left center; }\n" +
            "ytlr-logo-entity ytlr-thumbnail-details, ytlr-logo-entity " + WORDMARK + " {" + image +
            " background-position: right center !important; transform: none; }\n" +
            // The settings hub entry keeps its gstatic thumbnail URL (a data: URL there is not drawn).
            '[style*="yt_logo_premium_landing_page"], [style*="birdy=brand"] { background-image: url("' + iconUrl + '") !important;' +
            " background-size: contain !important; background-repeat: no-repeat !important;" +
            " background-position: center !important; background-color: transparent !important; }");
        document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
        youtv.report("branding: " + name);
    } catch (e) {
        youtv.report("branding failed: " + e);
    }
})();
