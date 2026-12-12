// Auto-skip the "Who's watching?" account picker on app launch by automatically
// selecting the last chosen account. Only runs during initial startup so manually
// opening "Switch account" later still works normally.
(function () {
    if (typeof window === "undefined" || !window.youtv) return;
    if (window._birdyAccountAutoSkipInstalled) return;
    window._birdyAccountAutoSkipInstalled = true;

    var LAST_ACCOUNT_KEY = "yt.leanback.default::BIRDY_LAST_ACCOUNT";
    var SESSION_SKIPPED_KEY = "birdy_account_autoskipped";
    var STARTUP_WINDOW_MS = 25000;
    var MAX_ATTEMPTS = 6;
    var ATTEMPT_COOLDOWN_MS = 450;

    var HASH_PICKER_RE = /who_is_watching|FEwho_is_watching|account_selector|profile_picker/i;
    var HASH_MAIN_RE = /^#\/(watch|shorts|search|settings)/i;
    var HEADING_RE = /who'?s\s+watching|qui[eé]n\s+est[aá]\s+viendo|qui\s+regarde|من\s+يشاهد|choose\s+an?\s+account|select\s+an?\s+account/i;
    var IGNORE_TILE_RE = /^(add\s+account|use\s+signed\s+out|sign\s+in|guest|kids|youtube\s+kids|remove|delete|settings|manage|añadir\s+cuenta|usar\s+sin\s+cuenta|invitado|ajouter\s+un\s+compte|utiliser\s+sans\s+compte|إضافة\s+حساب|الاستخدام\s+بدون\s+تسجيل|ضيف)$/i;
    var EXCLUDE_LABEL_RE = /add\s+account|signed\s+out|guest|إضافة\s+حساب|añadir\s+cuenta|ajouter\s+un\s+compte/i;

    var PICKER_SELECTOR =
        "ytlr-who-is-watching, ytlr-account-selector, ytlr-account-picker, " +
        "[idomkey*='who-is-watching'], [idomkey*='account-selector']";
    var HEADING_SELECTOR =
        "h1, h2, yt-formatted-string, ytlr-formatted-string, [idomkey='title'], [idomkey='header']";
    var MAIN_APP_SELECTOR =
        "ytlr-guide, ytlr-browse-section-list-renderer, #movie_player";
    var TILE_SELECTOR =
        "ytlr-who-is-watching ytlr-button, ytlr-account-selector ytlr-button, " +
        "ytlr-account-item-renderer, ytlr-profile-item-renderer, " +
        "ytlr-button, ytlr-button-renderer, [role='button']";

    var startedAt = Date.now();
    var startupDone = false;
    try {
        if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(SESSION_SKIPPED_KEY) === "1") {
            startupDone = true;
        }
    } catch (e) {}

    function markStartupDone() {
        startupDone = true;
        try {
            if (typeof sessionStorage !== "undefined") sessionStorage.setItem(SESSION_SKIPPED_KEY, "1");
        } catch (e) {}
    }

    var attempts = 0;
    var lastAttemptAt = 0;

    function getSavedAccount() {
        try {
            return localStorage.getItem(LAST_ACCOUNT_KEY) || "";
        } catch (e) {
            return "";
        }
    }

    function saveAccount(name) {
        if (!name) return;
        var clean = String(name).replace(/\s+/g, " ").trim();
        if (!clean || clean.length > 80 || IGNORE_TILE_RE.test(clean)) return;
        try {
            localStorage.setItem(LAST_ACCOUNT_KEY, clean);
        } catch (e) {}
    }

    function hasPositiveRect(el) {
        if (!el || typeof el.getBoundingClientRect !== "function") return true;
        try {
            var r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        } catch (e) {
            return true;
        }
    }

    function isWhoIsWatchingScreen() {
        if (typeof document === "undefined") return false;
        var hash = (typeof location !== "undefined" && location.hash) ? location.hash : "";
        if (hash && HASH_PICKER_RE.test(hash)) return true;
        if (typeof document.querySelector === "function" && document.querySelector(PICKER_SELECTOR)) {
            return true;
        }
        if (typeof document.querySelectorAll === "function") {
            var headings = document.querySelectorAll(HEADING_SELECTOR);
            for (var i = 0; i < headings.length; i++) {
                var h = headings[i];
                var txt = (h.textContent || "").trim();
                if (txt && txt.length < 60 && HEADING_RE.test(txt) && hasPositiveRect(h)) {
                    return true;
                }
            }
        }
        return false;
    }

    function isMainAppLoaded() {
        var hash = (typeof location !== "undefined" && location.hash) ? location.hash : "";
        if (hash && HASH_MAIN_RE.test(hash)) return true;
        if (typeof document !== "undefined" && typeof document.querySelector === "function") {
            if (document.querySelector(MAIN_APP_SELECTOR) && !isWhoIsWatchingScreen()) {
                return true;
            }
        }
        return false;
    }

    function extractTileLabel(el) {
        if (!el) return "";
        var aria = el.getAttribute && el.getAttribute("aria-label");
        if (aria && aria.trim()) return aria.trim();
        return (el.textContent || "").replace(/\s+/g, " ").trim();
    }

    function findAccountTiles() {
        if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return [];
        var nodes = document.querySelectorAll(TILE_SELECTOR);
        var out = [];
        for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            if (!el || (el.closest && el.closest("#birdytv-settings-hub"))) continue;
            var label = extractTileLabel(el);
            if (!label || label.length > 80) continue;
            if (IGNORE_TILE_RE.test(label) || HEADING_RE.test(label) || EXCLUDE_LABEL_RE.test(label)) continue;
            if (typeof el.getBoundingClientRect === "function") {
                try {
                    var r = el.getBoundingClientRect();
                    if (r.width < 60 || r.height < 60) continue;
                } catch (e) {}
            }
            out.push({ el: el, label: label });
        }
        return out;
    }

    function pickBestTile(tiles, savedLower) {
        if (!tiles.length) return null;
        if (savedLower) {
            for (var i = 0; i < tiles.length; i++) {
                if (tiles[i].label.toLowerCase() === savedLower) return tiles[i];
            }
            for (var j = 0; j < tiles.length; j++) {
                var tl = tiles[j].label.toLowerCase();
                if (tl.indexOf(savedLower) !== -1 || savedLower.indexOf(tl) !== -1) return tiles[j];
            }
        }
        var active = typeof document !== "undefined" ? document.activeElement : null;
        for (var k = 0; k < tiles.length; k++) {
            var el = tiles[k].el;
            if (el === active ||
                (el.classList && el.classList.contains("focused")) ||
                (el.hasAttribute && el.hasAttribute("focused")) ||
                (el.contains && active && el.contains(active))) {
                return tiles[k];
            }
        }
        return tiles[0];
    }

    function dispatchEnter(el, type) {
        var ev = new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true });
        try { Object.defineProperty(ev, "keyCode", { get: function () { return 13; } }); } catch (e) {}
        try { Object.defineProperty(ev, "which", { get: function () { return 13; } }); } catch (e) {}
        el.dispatchEvent(ev);
    }

    function triggerSelect(el) {
        try {
            if (typeof el.focus === "function") el.focus();
        } catch (e) {}
        try {
            if (typeof el.click === "function") el.click();
        } catch (e) {}
        try {
            dispatchEnter(el, "keydown");
            dispatchEnter(el, "keyup");
        } catch (e) {}
    }

    function tryAutoSelectAccount() {
        if (startupDone) return;
        var now = Date.now();
        if (now - startedAt > STARTUP_WINDOW_MS) {
            markStartupDone();
            return;
        }
        if (isMainAppLoaded()) {
            markStartupDone();
            return;
        }
        if (!isWhoIsWatchingScreen()) return;
        if (attempts >= MAX_ATTEMPTS) {
            markStartupDone();
            return;
        }
        if (now - lastAttemptAt < ATTEMPT_COOLDOWN_MS) return;

        var tiles = findAccountTiles();
        if (!tiles.length) return;

        var chosen = pickBestTile(tiles, getSavedAccount().toLowerCase());
        if (!chosen) return;

        attempts++;
        lastAttemptAt = now;
        saveAccount(chosen.label);
        markStartupDone();
        youtv.report("account: auto-selecting '" + chosen.label + "' on launch (attempt " + attempts + ")");
        triggerSelect(chosen.el);
    }

    // Track manual account picks whenever the user intentionally switches accounts later
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("keydown", function (e) {
            var code = e.keyCode || e.which;
            if (code !== 13 && code !== 23 && code !== 66) return;
            if (!isWhoIsWatchingScreen()) return;
            var active = document.activeElement;
            var foc = typeof document.querySelector === "function" ? document.querySelector(".focused, [focused]") : null;
            var label = extractTileLabel(active) || extractTileLabel(foc);
            if (label) saveAccount(label);
        }, true);

        document.addEventListener("click", function (e) {
            if (!isWhoIsWatchingScreen()) return;
            var btn = e.target && e.target.closest ? e.target.closest("ytlr-button, ytlr-button-renderer, [role='button']") : e.target;
            var label = extractTileLabel(btn);
            if (label) saveAccount(label);
        }, true);
    }

    if (typeof setInterval === "function") {
        var poll = setInterval(function () {
            if (startupDone) {
                clearInterval(poll);
                return;
            }
            tryAutoSelectAccount();
        }, 250);
    }
})();
