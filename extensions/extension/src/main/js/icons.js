// Vector icons for BirdyTV / FaroTV settings switches (injected into settings & hub thumbnails).
(function () {
    if (!window.youtv) return;

    var Y = "#FFD400";
    var R = "#FF1E42";
    var W = "#FFFFFF";
    var STROKE = ' stroke-linecap="round" stroke-linejoin="round" fill="none" ';

    function slash(x1, y1, x2, y2) {
        var mx = Math.round((x1 + (x2 - x1) * 0.18) * 10) / 10;
        var my = Math.round((y1 + (y2 - y1) * 0.18) * 10) / 10;
        return '<path d="M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2 + '"' + STROKE + 'stroke="' + R + '" stroke-width="10"/>' +
            '<path d="M' + x1 + ' ' + y1 + ' L' + mx + ' ' + my + '"' + STROKE + 'stroke="' + Y + '" stroke-width="10"/>';
    }

    var ICONS = {
        ads: '<rect x="18" y="22" width="108" height="64" rx="10"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
            '<text x="72" y="64" text-anchor="middle" fill="' + W + '" font-family="sans-serif" font-weight="900" font-size="30">AD</text>' +
            slash(26, 18, 118, 88),
        player: '<rect x="18" y="20" width="108" height="68" rx="10"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
            '<polygon points="62,40 62,68 88,54" fill="' + Y + '"/>',
        related: '<rect x="14" y="22" width="76" height="64" rx="8"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
            '<polygon points="44,42 44,66 64,54" fill="' + W + '"/>' +
            '<rect x="98" y="24" width="32" height="16" rx="4" fill="' + R + '"/>' +
            '<rect x="98" y="46" width="32" height="16" rx="4" fill="' + R + '"/>' +
            '<rect x="98" y="68" width="32" height="16" rx="4" fill="' + R + '"/>',
        premium: '<polygon points="24,78 34,34 56,54 72,26 88,54 110,34 120,78"' + STROKE + 'stroke="' + Y + '" stroke-width="6"/>' +
            '<line x1="24" y1="88" x2="120" y2="88"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
            slash(26, 20, 118, 92),
        shorts: '<rect x="46" y="12" width="52" height="84" rx="12"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
            '<polygon points="66,42 66,66 86,54" fill="' + R + '"/>' +
            slash(34, 18, 110, 90),
        topics: '<rect x="20" y="22" width="44" height="26" rx="6"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
            '<rect x="80" y="22" width="44" height="26" rx="6"' + STROKE + 'stroke="' + Y + '" stroke-width="6"/>' +
            '<rect x="20" y="60" width="44" height="26" rx="6"' + STROKE + 'stroke="' + Y + '" stroke-width="6"/>' +
            '<rect x="80" y="60" width="44" height="26" rx="6"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>',
        sponsorblock: '<path d="M72 14 L116 30 V56 C116 80 96 94 72 100 C48 94 28 80 28 56 V30 Z"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
            '<polygon points="56,42 56,68 74,55" fill="' + Y + '"/>' +
            '<polygon points="74,42 74,68 92,55" fill="' + R + '"/>',
        ryd: '<path d="M48 22 H92 C98 22 102 26 102 32 V58 C102 64 98 68 92 68 H74 L68 92 C66 96 60 96 58 90 L52 68 H48 V22 Z"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
            '<rect x="30" y="22" width="14" height="46" rx="4" fill="' + R + '"/>',
        creator: '<circle cx="72" cy="54" r="44"' + STROKE + 'stroke="' + Y + '" stroke-width="6"/>' +
            '<polygon points="62,38 62,70 90,54" fill="' + R + '"/>'
    };

    if (typeof youtv.setIcons === "function") {
        youtv.setIcons({
            ads: "ads", player: "player", "player.related": "related", "premium-promos": "premium",
            shorts: "shorts", topics: "topics", sponsorblock: "sponsorblock", "sponsorblock-colors": "sponsorblock", ryd: "ryd"
        });
    }

    var hasAdopted = false;
    try {
        hasAdopted = typeof document !== "undefined" && Array.isArray(document.adoptedStyleSheets) &&
            !!window.__farotvIconsSheet && document.adoptedStyleSheets.indexOf(window.__farotvIconsSheet) !== -1;
    } catch (e) {}

    var hasStyleTag = false;
    try {
        hasStyleTag = typeof document !== "undefined" && typeof document.getElementById === "function" &&
            !!document.getElementById("birdy-icons-style");
    } catch (e) {}

    if ((hasAdopted || hasStyleTag) && Array.isArray(youtv.iconUrls) && youtv.iconUrls.length) {
        return;
    }

    function url(name) {
        var isCreator = name === "creator";
        var dims = isCreator ? 'width="102" height="102" viewBox="21 3 102 102"' : 'width="144" height="108" viewBox="0 0 144 108"';
        return "data:image/svg+xml," + encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" ' + dims + '>' + ICONS[name] + '</svg>');
    }

    var iconKeys = Object.keys(ICONS);
    var urls = Array.isArray(youtv.iconUrls) && youtv.iconUrls.length === iconKeys.length ? youtv.iconUrls : null;
    if (!urls) {
        urls = [];
        for (var u = 0; u < iconKeys.length; u++) {
            urls.push(url(iconKeys[u]));
        }
    }

    var selectors = [];
    var rules = [];
    for (var i = 0; i < iconKeys.length; i++) {
        var name = iconKeys[i];
        var svgUrl = urls[i];
        var sel = '[style*="birdy=' + name + '"], [style*="farotv=' + name + '"]';
        selectors.push(sel);
        rules.push(sel + ' { background-image: url("' + svgUrl + '") !important; }');
    }

    var cssText = selectors.join(", ") +
        " { background-size: contain !important; background-repeat: no-repeat !important; background-position: center !important; background-color: transparent !important; }
" +
        rules.join("
");

    var injected = false;
    try {
        if (typeof CSSStyleSheet === "function" && typeof document !== "undefined" && Array.isArray(document.adoptedStyleSheets)) {
            var sheet = new CSSStyleSheet();
            if (typeof sheet.replaceSync === "function") {
                sheet.replaceSync(cssText);
                var prevLen = document.adoptedStyleSheets.length;
                document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
                if (document.adoptedStyleSheets.length > prevLen) {
                    window.__farotvIconsSheet = sheet;
                    injected = true;
                }
            }
        }
    } catch (e) {
        window.__farotvIconsSheet = undefined;
    }

    if (!injected && typeof document !== "undefined" && typeof document.createElement === "function") {
        try {
            var root = document.head || document.documentElement;
            if (root && typeof root.appendChild === "function") {
                var styleEl = document.createElement("style");
                styleEl.id = "birdy-icons-style";
                styleEl.textContent = cssText;
                root.appendChild(styleEl);
                injected = true;
            }
        } catch (e) {}
    }

    if (injected) {
        youtv.iconUrls = urls;
    }
})();
