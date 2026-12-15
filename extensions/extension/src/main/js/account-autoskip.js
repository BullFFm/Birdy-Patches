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
    var MIN_ATTEMPT_GAP_MS = 400;
    var MAX_ATTEMPTS = 6;
    var POLL_MS = 300;

    var startedAt = Date.now();
    var startupDone = false;
    var lastAttemptAt = 0;
    var attemptCount = 0;
    var cachedAccount = null;

    var pollTimer = null;
    var observer = null;
    var scheduledTry = 0;

    var SCREEN_SELECTOR =
        "ytlr-who-is-watching, ytlr-account-selector, ytlr-account-picker, " +
        "[idomkey*='who-is-watching'], [idomkey*='account-selector']";
    var MAIN_APP_SELECTOR =
        "ytlr-guide, ytlr-browse-section-list-renderer, #movie_player";
    var HEADING_SELECTOR =
        "h1, h2, yt-formatted-string, ytlr-formatted-string, [idomkey='title'], [idomkey='header']";
    var TILE_SELECTOR =
        "ytlr-who-is-watching ytlr-button, ytlr-account-selector ytlr-button, " +
        "ytlr-account-item-renderer, ytlr-profile-item-renderer, " +
        "ytlr-button, ytlr-button-renderer, [role='button']";
    var BTN_CLOSEST_SELECTOR = "ytlr-button, ytlr-button-renderer, [role='button']";

    var HASH_PICKER_RE = /who_is_watching|FEwho_is_watching|account_selector|profile_picker/i;
    var HASH_MAIN_RE = /^#\/(watch|shorts|search|settings)/i;
    var HEADING_RE = /who'?s\s+watching|кто\s+смотрит|выберите\s+аккаунт|qui[eé]n\s+est[aá]\s+viendo|qui\s+regarde|من\s+يشاهد|choose\s+an?\s+account|select\s+an?\s+account/i;
    var IGNORE_TILE_RE = /^(add\s+account|use\s+signed\s+out|sign\s+in|guest|kids|youtube\s+kids|remove|delete|settings|manage|добавить\s+аккаунт|войти|гость|без\s+аккаунта|использовать\s+без\s+входа|удалить|настройки|управление|añadir\s+cuenta|usar\s+sin\s+cuenta|invitado|ajouter\s+un\s+compte|utiliser\s+sans\s+compte|إضافة\s+حساب|الاستخدام\s+بدون\s+تسجيل|ضيف)$/i;
    var SKIP_SUBSTR_RE = /add\s+account|signed\s+out|guest|добавить\s+аккаунт|без\s+аккаунта|гость|إضافة\s+حساب|añadir\s+cuenta|ajouter\s+un\s+compte/i;
    var WS_RE = /\s+/g;

    try {
        if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(SESSION_SKIPPED_KEY) === "1") {
            startupDone = true;
        }
    } catch (e) {}

    function cleanupListeners() {
        if (pollTimer !== null) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
        if (scheduledTry) {
            clearTimeout(scheduledTry);
            scheduledTry = 0;
        }
        if (observer) {
            try { observer.disconnect(); } catch (e) {}
            observer = null;
        }
        if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
            window.removeEventListener("hashchange", scheduleAutoSelect);
        }
    }

    function markStartupDone() {
        if (startupDone) return;
        startupDone = true;
        cleanupListeners();
        try {
            if (typeof sessionStorage !== "undefined") sessionStorage.setItem(SESSION_SKIPPED_KEY, "1");
        } catch (e) {}
    }

    function getSavedAccount() {
        if (cachedAccount !== null) return cachedAccount;
        try {
            cachedAccount = localStorage.getItem(LAST_ACCOUNT_KEY) || "";
        } catch (e) {
            cachedAccount = "";
        }
        return cachedAccount;
    }

    function saveAccount(name) {
        if (!name) return;
        var clean = String(name).replace(WS_RE, " ").trim();
        if (!clean || clean.length > 80 || IGNORE_TILE_RE.test(clean) || SKIP_SUBSTR_RE.test(clean)) return;
        cachedAccount = clean;
        try {
            localStorage.setItem(LAST_ACCOUNT_KEY, clean);
        } catch (e) {}
    }

    function findAccountScreenRoot() {
        if (typeof document === "undefined") return null;
        return document.querySelector(SCREEN_SELECTOR);
    }

    function isWhoIsWatchingScreen() {
        if (typeof document === "undefined") return false;
        var hash = (typeof location !== "undefined" && location.hash) ? location.hash : "";
        if (HASH_PICKER_RE.test(hash)) return true;
        if (findAccountScreenRoot()) return true;

        var headings = document.querySelectorAll(HEADING_SELECTOR);
        var limit = headings.length < 30 ? headings.length : 30;
        for (var i = 0; i < limit; i++) {
            var h = headings[i];
            var txt = (h.textContent || "").trim();
            if (!txt || txt.length >= 60 || !HEADING_RE.test(txt)) continue;
            if (h.offsetParent !== null || !h.getBoundingClientRect) return true;
            var r = h.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) return true;
        }
        return false;
    }

    function isMainAppLoaded() {
        var hash = (typeof location !== "undefined" && location.hash) ? location.hash : "";
        if (HASH_MAIN_RE.test(hash)) return true;
        if (typeof document !== "undefined" && document.querySelector(MAIN_APP_SELECTOR)) {
            return !isWhoIsWatchingScreen();
        }
        return false;
    }

    function extractTileLabel(el) {
        if (!el) return "";
        var aria = el.getAttribute && el.getAttribute("aria-label");
        if (aria && aria.trim()) return aria.replace(WS_RE, " ").trim();
        return (el.textContent || "").replace(WS_RE, " ").trim();
    }

    function usableAccountLabel(el) {
        var label = extractTileLabel(el);
        return (label && label.length <= 80) ? label : "";
    }

    function findAccountTiles() {
        if (typeof document === "undefined") return [];
        var root = findAccountScreenRoot() || document;
        var nodes = root.querySelectorAll(TILE_SELECTOR);
        var out = [];
        for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            if (!el || el.offsetParent === null || (el.closest && el.closest("#birdytv-settings-hub"))) continue;
            var label = extractTileLabel(el);
            if (!label || label.length > 80) continue;
            if (IGNORE_TILE_RE.test(label) || HEADING_RE.test(label) || SKIP_SUBSTR_RE.test(label)) continue;
            if (el.getBoundingClientRect) {
                var r = el.getBoundingClientRect();
                if (r.width < 60 || r.height < 60) continue;
            }
            out.push({ el: el, label: label });
        }
        return out;
    }

    function triggerSelect(el) {
        try {
            if (typeof el.focus === "function") el.focus({ preventScroll: true });
        } catch (e) {
            try { if (typeof el.focus === "function") el.focus(); } catch (e2) {}
        }
        try {
            if (typeof el.click === "function") el.click();
        } catch (e) {}
        try {
            var opts = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
            el.dispatchEvent(new KeyboardEvent("keydown", opts));
            el.dispatchEvent(new KeyboardEvent("keyup", opts));
        } catch (e) {}
    }

    function pickBestTile(tiles, activeEl) {
        var saved = getSavedAccount().toLowerCase();
        if (saved) {
            for (var i = 0; i < tiles.length; i++) {
                if (tiles[i].label.toLowerCase() === saved) return tiles[i];
            }
            for (var k = 0; k < tiles.length; k++) {
                var tl = tiles[k].label.toLowerCase();
                if (tl.indexOf(saved) !== -1 || saved.indexOf(tl) !== -1) {
                    return tiles[k];
                }
            }
        }
        for (var j = 0; j < tiles.length; j++) {
            var el = tiles[j].el;
            if (el === activeEl ||
                (el.classList && el.classList.contains("focused")) ||
                (el.hasAttribute && el.hasAttribute("focused")) ||
                (activeEl && el.contains && el.contains(activeEl))) {
                return tiles[j];
            }
        }
        return tiles[0];
    }

    function tryAutoSelectAccount() {
        if (startupDone || (typeof document !== "undefined" && document.hidden)) return;
        var now = Date.now();
        if (now - startedAt > STARTUP_WINDOW_MS || attemptCount >= MAX_ATTEMPTS) {
            markStartupDone();
            return;
        }
        if (isMainAppLoaded()) {
            markStartupDone();
            return;
        }
        if (now - lastAttemptAt < MIN_ATTEMPT_GAP_MS) return;
        if (!isWhoIsWatchingScreen()) return;

        var tiles = findAccountTiles();
        if (!tiles.length) return;

        var activeEl = typeof document !== "undefined" ? document.activeElement : null;
        var chosen = pickBestTile(tiles, activeEl);

        attemptCount++;
        lastAttemptAt = now;
        saveAccount(chosen.label);
        if (attemptCount >= MAX_ATTEMPTS) markStartupDone();
        youtv.report("account: auto-selecting '" + chosen.label + "' on launch (attempt " + attemptCount + ")");
        triggerSelect(chosen.el);
    }

    function scheduleAutoSelect() {
        if (startupDone || scheduledTry) return;
        scheduledTry = setTimeout(function () {
            scheduledTry = 0;
            tryAutoSelectAccount();
        }, 10);
    }

    function bindManualAccountTracking() {
        if (typeof document === "undefined" || typeof document.addEventListener !== "function") return;
        if (window._birdyAccountManualTrackBound) return;
        window._birdyAccountManualTrackBound = true;

        document.addEventListener("keydown", function (e) {
            var code = e.keyCode || e.which;
            if (code !== 13 && code !== 23 && code !== 66) return;
            if (!isWhoIsWatchingScreen()) return;
            var label = usableAccountLabel(document.activeElement);
            if (!label) {
                var foc = document.querySelector(".focused, [focused]");
                label = usableAccountLabel(foc);
            }
            if (label) saveAccount(label);
        }, true);

        document.addEventListener("click", function (e) {
            var target = e.target;
            if (!target || !isWhoIsWatchingScreen()) return;
            var btn = target.closest ? target.closest(BTN_CLOSEST_SELECTOR) : target;
            var label = usableAccountLabel(btn);
            if (label) saveAccount(label);
        }, true);
    }

    bindManualAccountTracking();

    if (!startupDone) {
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            window.addEventListener("hashchange", scheduleAutoSelect);
        }

        if (typeof MutationObserver === "function" && typeof document !== "undefined" && document.documentElement) {
            try {
                observer = new MutationObserver(scheduleAutoSelect);
                observer.observe(document.documentElement, { childList: true, subtree: true });
            } catch (e) {
                observer = null;
            }
        }

        if (typeof setInterval === "function") {
            pollTimer = setInterval(function () {
                if (startupDone) {
                    cleanupListeners();
                    return;
                }
                if (Date.now() - startedAt > STARTUP_WINDOW_MS) {
                    markStartupDone();
                    return;
                }
                tryAutoSelectAccount();
            }, POLL_MS);
        }

        scheduleAutoSelect();
    }
})();
