// Settings icons: replaces the YouTube logo thumbnail on each YouTV setting with a clean vector
// icon in YouTube TV's monochrome white + red palette, injected via a single stylesheet.
// A setting thumbnail must be an http(s) image (a data: URL is not drawn), so runtime.js gives
// each switch a gstatic picture with "?farotv=<icon>" appended, and these rules paint over it.
// Uses CSSStyleSheet / adoptedStyleSheets when available, with a <style> tag fallback for older Smart TV engines.
(function () {
    if (!window.youtv) return;

    var hasAdopted = false;
    try {
        if (typeof document !== "undefined" && document.adoptedStyleSheets && window.__farotvIconsSheet) {
            for (var s = 0; s < document.adoptedStyleSheets.length; s++) {
                if (document.adoptedStyleSheets[s] === window.__farotvIconsSheet) {
                    hasAdopted = true;
                    break;
                }
            }
        }
    } catch (e) {}

    var hasStyleTag = (typeof document !== "undefined" && typeof document.getElementById === "function")
        ? !!document.getElementById("birdy-icons-style")
        : false;

    youtv.setIcons({
        ads: "ads", player: "player", "player.related": "related", "premium-promos": "premium",
        shorts: "shorts", topics: "topics", sponsorblock: "sponsorblock", "sponsorblock-colors": "sponsorblock", ryd: "ryd"
    });

    if ((hasAdopted || hasStyleTag) && Array.isArray(youtv.iconUrls) && youtv.iconUrls.length) return;

    var cache = window.__farotvIconsCache;
    if (!cache) {
        var W = "#F1F1F1", D = "#8E8E8E", R = "#FF0033", Y = "#FFD600";
        var STROKE = ' fill="none" stroke-linecap="round" stroke-linejoin="round" ';
        var BG = '<rect width="144" height="108" rx="18" fill="#212121"/>';
        function slash(x1, y1, x2, y2) {
            var mx = Math.round((x1 + (x2 - x1) * 0.18) * 10) / 10;
            var my = Math.round((y1 + (y2 - y1) * 0.18) * 10) / 10;
            return '<path d="M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2 + '"' + STROKE + 'stroke="' + R + '" stroke-width="10"/>' +
                '<path d="M' + x1 + ' ' + y1 + ' L' + mx + ' ' + my + '"' + STROKE + 'stroke="' + Y + '" stroke-width="10"/>';
        }

        var ICONS = {
            ads: BG +
                '<rect x="28" y="30" width="88" height="48" rx="11"' + STROKE + 'stroke="' + W + '" stroke-width="7"/>' +
                '<path d="M47 64 L54 44 L61 64 M49 58 H59"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
                '<path d="M74 44 V64 H83 C90 64 93 60 93 54 C93 48 90 44 83 44 Z"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
                slash(26, 18, 118, 88),
            player: BG +
                '<rect x="24" y="25" width="96" height="58" rx="12"' + STROKE + 'stroke="' + W + '" stroke-width="7"/>' +
                '<path d="M38 69 H106"' + STROKE + 'stroke="' + D + '" stroke-width="6"/>' +
                '<path d="M38 69 H78"' + STROKE + 'stroke="' + R + '" stroke-width="6"/>' +
                '<circle cx="78" cy="69" r="7" fill="' + W + '"/>',
            related: BG +
                '<rect x="24" y="24" width="96" height="58" rx="12"' + STROKE + 'stroke="' + W + '" stroke-width="7"/>' +
                '<rect x="34" y="54" width="23" height="16" rx="4" fill="' + R + '"/>' +
                '<rect x="61" y="54" width="23" height="16" rx="4" fill="' + R + '"/>' +
                '<rect x="88" y="54" width="23" height="16" rx="4" fill="' + R + '"/>',
            premium: BG +
                '<polygon points="72,22 106,36 106,62 72,88 38,62 38,36"' + STROKE + 'stroke="' + W + '" stroke-width="7"/>' +
                '<polygon points="64,43 64,65 84,54" fill="' + R + '"/>',
            shorts: BG +
                '<path d="M87 24 C95 29 97 39 90 45 L83 49 L91 53 C98 58 98 69 89 74 L63 87 C55 91 46 86 46 77 C46 71 49 67 54 64 L61 60 L53 56 C46 51 46 40 55 35 L81 22 C83 21 85 22 87 24 Z"' +
                STROKE + 'stroke="' + W + '" stroke-width="7"/>' +
                '<polygon points="66,44 66,64 84,54" fill="' + W + '"/>' +
                slash(34, 18, 110, 90),
            topics: BG +
                '<rect x="25" y="25" width="40" height="23" rx="11.5" fill="' + R + '"/>' +
                '<rect x="75" y="25" width="44" height="23" rx="11.5"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
                '<rect x="25" y="60" width="44" height="23" rx="11.5"' + STROKE + 'stroke="' + W + '" stroke-width="6"/>' +
                '<rect x="79" y="60" width="40" height="23" rx="11.5"' + STROKE + 'stroke="' + D + '" stroke-width="6"/>',
            sponsorblock: BG +
                '<path d="M72 20 L106 33 V57 C106 75 91 87 72 93 C53 87 38 75 38 57 V33 Z"' + STROKE + 'stroke="' + W + '" stroke-width="7"/>' +
                '<polygon points="55,44 55,66 73,55" fill="' + R + '"/>' +
                '<polygon points="73,44 73,66 91,55" fill="' + R + '"/>',
            ryd: BG +
                '<path d="M51 32 H87 C92 32 96 36 96 41 V60 C96 63 94 66 91 68 L74 83 C70 86 65 83 66 78 L69 66 H51 C46 66 42 62 42 57 V41 C42 36 46 32 51 32 Z"' +
                STROKE + 'stroke="' + W + '" stroke-width="7"/>' +
                '<rect x="96" y="32" width="12" height="34" rx="4" fill="' + R + '"/>',
            creator: '<rect x="21" y="3" width="102" height="102" rx="51" fill="#212121"/>' +
                '<circle cx="72" cy="54" r="46"' + STROKE + 'stroke="' + R + '" stroke-width="5"/>' +
                '<path d="M58 63 H86 L83 45 L72 52 L61 45 Z" fill="' + Y + '"/>' +
                '<path d="M64 38 L72 29 L80 38" fill="none" stroke="' + W + '" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>' +
                '<path d="M53 73 H91 M57 81 H87" fill="none" stroke="' + W + '" stroke-width="4" stroke-linecap="round"/>'
        };

        function url(name) {
            var isCreator = name === "creator";
            var dims = isCreator ? 'width="102" height="102" viewBox="21 3 102 102"' : 'width="144" height="108" viewBox="0 0 144 108"';
            return "data:image/svg+xml," + encodeURIComponent(
                '<svg xmlns="http://www.w3.org/2000/svg" ' + dims + '>' + ICONS[name] + '</svg>');
        }

        var iconKeys = Object.keys(ICONS);
        var urls = [];
        var selectors = [];
        var rules = [];

        for (var i = 0; i < iconKeys.length; i++) {
            var name = iconKeys[i];
            var svgUrl = url(name);
            urls.push(svgUrl);
            var sel = '[style*="birdy=' + name + '"], [style*="farotv=' + name + '"]';
            selectors.push(sel);
            rules.push(sel + ' { background-image: url("' + svgUrl + '") !important; }');
        }

        var baseCss = selectors.join(", ") + " { background-size: contain !important; background-repeat: no-repeat !important; background-position: center !important; background-color: transparent !important; }";
        cache = window.__farotvIconsCache = {
            urls: urls,
            cssText: baseCss + "\n" + rules.join("\n")
        };
    }

    var injected = false;
    try {
        if (typeof CSSStyleSheet === "function" && typeof document !== "undefined" && "adoptedStyleSheets" in document) {
            var sheet = new CSSStyleSheet();
            if (typeof sheet.replaceSync === "function") {
                sheet.replaceSync(cache.cssText);
                var prevLen = document.adoptedStyleSheets.length;
                document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
                if (document.adoptedStyleSheets.length > prevLen) {
                    window.__farotvIconsSheet = sheet;
                    injected = true;
                }
            }
        }
    } catch (e) {}

    if (!injected) {
        try {
            if (typeof document !== "undefined" && typeof document.createElement === "function") {
                var styleEl = typeof document.getElementById === "function" ? document.getElementById("birdy-icons-style") : null;
                var inDom = !!styleEl;
                if (!styleEl) {
                    var head = document.head || document.documentElement;
                    if (head && typeof head.appendChild === "function") {
                        styleEl = document.createElement("style");
                        styleEl.id = "birdy-icons-style";
                        head.appendChild(styleEl);
                        inDom = true;
                    }
                }
                if (styleEl && inDom) {
                    styleEl.textContent = cache.cssText;
                    injected = true;
                }
            }
        } catch (e) {}
    }

    if (injected) {
        youtv.iconUrls = cache.urls;
    }
})();
