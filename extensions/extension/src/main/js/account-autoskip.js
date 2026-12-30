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
    var startedAt = Date.now();
    var startupDone = false;
    try {
        if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(SESSION_SKIPPED_KEY) === "1") {
            startupDone = true;
        }
    } catch (e) {}
    // The session flag is written at the first click already: a page reload after picking an account must not
    // auto-pick again. The in-memory flag stays off until the picker is really gone, so a click that did not take
    // is retried (MAX_ATTEMPTS).
    function markSessionSkipped() {
        try {
            if (typeof sessionStorage !== "undefined") sessionStorage.setItem(SESSION_SKIPPED_KEY, "1");
        } catch (e) {}
    }
    function markStartupDone() {
        startupDone = true;
        markSessionSkipped();
    }
    var attempts = 0;
    var MAX_ATTEMPTS = 6;
    var lastAttemptAt = 0;

    var HEADING_RE = /who'?s\s+watching|qui[eé]n\s+est[aá]\s+viendo|qui\s+regarde|من\s+يشاهد|кто\s+смотрит|выберите\s+аккаунт|choose\s+an?\s+account|select\s+an?\s+account/i;
    var PICKER_HASH_RE = /who_is_watching|FEwho_is_watching|account_selector|profile_picker/i;
    var MAIN_HASH_RE = /^#\/(watch|shorts|search|settings)/i;
    var NOT_ACCOUNT_RE = /add\s+account|signed\s+out|guest|إضافة\s+حساب|añadir\s+cuenta|ajouter\s+un\s+compte|добавить\s+аккаунт|(?:^|\s)гость(?:\s|$)/i;
    var ENTER_KEYS = { 13: true, 23: true, 66: true };
    var IGNORE_TILE_RE = /^(add\s+account|use\s+signed\s+out|sign\s+in|guest|kids|youtube\s+kids|remove|delete|settings|manage|añadir\s+cuenta|usar\s+sin\s+cuenta|invitado|ajouter\s+un\s+compte|utiliser\s+sans\s+compte|добавить\s+аккаунт|войти|гость|выйти|удалить|настройки|управление|إضافة\s+حساب|الاستخدام\s+بدون\s+تسجيل|ضيف)$/i;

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
        if (!clean || clean.length > 80 || IGNORE_TILE_RE.test(clean) || NOT_ACCOUNT_RE.test(clean) || HEADING_RE.test(clean)) return;
        try {
            localStorage.setItem(LAST_ACCOUNT_KEY, clean);
        } catch (e) {}
    }

    function currentHash() {
        return (typeof location !== "undefined" && location.hash) ? location.hash : "";
    }

    // Live collections by tag name are cached by the browser: asking whether a tag is on the page costs next to
    // nothing, while querySelector walks the whole document when it finds nothing. The Enter-key and click
    // listeners below ask this on every press for the whole session.
    var PICKER_TAGS = ["ytlr-who-is-watching", "ytlr-account-selector", "ytlr-account-picker"];
    var APP_TAGS = ["ytlr-guide", "ytlr-browse-section-list-renderer"];
    function anyTag(tags) {
        for (var i = 0; i < tags.length; i++) {
            if (document.getElementsByTagName(tags[i]).length > 0) return true;
        }
        return false;
    }

    function isWhoIsWatchingScreen() {
        if (typeof document === "undefined") return false;
        if (PICKER_HASH_RE.test(currentHash())) return true;
        if (anyTag(PICKER_TAGS)) return true;
        if (document.querySelector("[idomkey*='who-is-watching'], [idomkey*='account-selector']")) return true;
        var headings = document.querySelectorAll("h1, h2, yt-formatted-string, ytlr-formatted-string, [idomkey='title'], [idomkey='header']");
        for (var i = 0; i < headings.length; i++) {
            var txt = (headings[i].textContent || "").trim();
            if (txt && txt.length < 60 && HEADING_RE.test(txt)) {
                var r = headings[i].getBoundingClientRect ? headings[i].getBoundingClientRect() : null;
                if (!r || (r.width > 0 && r.height > 0)) return true;
            }
        }
        return false;
    }

    function extractTileLabel(el) {
        if (!el) return "";
        var aria = el.getAttribute && el.getAttribute("aria-label");
        if (aria && aria.trim()) return aria.trim();
        var txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        return txt;
    }

    function usableAccountLabel(el) {
        var label = extractTileLabel(el);
        return (label && label.length <= 80) ? label : "";
    }

    function findAccountTiles() {
        var nodes = document.querySelectorAll(
            "ytlr-who-is-watching ytlr-button, ytlr-account-selector ytlr-button, " +
            "ytlr-account-item-renderer, ytlr-profile-item-renderer, " +
            "ytlr-button, ytlr-button-renderer, [role='button']"
        );
        var out = [];
        for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            if (!el || (el.closest && el.closest("#birdytv-settings-hub"))) continue;
            var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
            if (r && (r.width < 60 || r.height < 60)) continue;
            var label = extractTileLabel(el);
            if (!label || label.length > 80) continue;
            if (IGNORE_TILE_RE.test(label) || HEADING_RE.test(label) || NOT_ACCOUNT_RE.test(label)) continue;
            // <ytlr-button-renderer><ytlr-button> and [role=button] wrappers carry the same label: one tile
            // (the outer element, as before), or the "which tiles match the saved name" count below doubles.
            var prev = out.length ? out[out.length - 1] : null;
            if (prev && prev.label === label && prev.el.contains && prev.el.contains(el)) continue;
            out.push({ el: el, label: label });
        }
        return out;
    }

    // One way per attempt: a click and an Enter press in the same tick could pick the account and then press OK
    // on whatever the first one had already opened. 1st attempt: click, 2nd: the Enter key, later: both.
    // Our own Enter press travels through the document like a real one: the listener below must not take it for the
    // viewer's pick (it would save whichever tile has the focus class, which need not be the one we chose).
    var pressingOurselves = false;
    function triggerSelect(el, attempt) {
        try {
            if (typeof el.focus === "function") el.focus();
        } catch (e) {}
        if (attempt !== 2) {
            try {
                if (typeof el.click === "function") el.click();
            } catch (e) {}
        }
        if (attempt !== 1) {
            pressingOurselves = true;
            try {
                ["keydown", "keyup"].forEach(function (type) {
                    el.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
                });
            } catch (e) {}
            pressingOurselves = false;
        }
    }

    // The saved name decides when it is the label of exactly one tile; a part-of-the-label match ("Alex" in "Alexey")
    // counts only when it is unambiguous, otherwise the pre-focused tile is a better guess than the first match.
    function pickSavedTile(tiles, saved) {
        var i;
        for (i = 0; i < tiles.length; i++) {
            if (tiles[i].label.toLowerCase() === saved) return tiles[i];
        }
        var found = null;
        for (i = 0; i < tiles.length; i++) {
            var tl = tiles[i].label.toLowerCase();
            if (tl.indexOf(saved) !== -1 || saved.indexOf(tl) !== -1) {
                if (found) return null;
                found = tiles[i];
            }
        }
        return found;
    }

    function tryAutoSelectAccount() {
        if (startupDone) return;
        var now = Date.now();
        if (now - startedAt > STARTUP_WINDOW_MS) {
            markStartupDone();
            return;
        }
        if (typeof document === "undefined") return;
        // The app is up when a watch / Shorts / search / settings page is open, or its guide or a browse list is
        // on screen without the account picker. The picker is asked once (it is the dearest check).
        if (MAIN_HASH_RE.test(currentHash())) {
            markStartupDone();
            return;
        }
        var picker = isWhoIsWatchingScreen();
        if (!picker && (anyTag(APP_TAGS) || document.getElementById("movie_player"))) {
            markStartupDone();
            return;
        }
        if (!picker) return;
        if (attempts >= MAX_ATTEMPTS) {
            markStartupDone();
            return;
        }
        // The gap grows (0.45 s, 0.9 s, ...): a weak TV needs a second or two to leave the picker after a click.
        if (now - lastAttemptAt < 450 * Math.max(attempts, 1)) return;

        var tiles = findAccountTiles();
        if (!tiles.length) return;

        var saved = getSavedAccount().toLowerCase();
        var chosen = null;

        // 1. Prefer the last chosen account saved in localStorage
        if (saved) chosen = pickSavedTile(tiles, saved);
        // 2. Otherwise pick the pre-focused account tile (YouTube pre-focuses last used)
        if (!chosen) {
            for (var j = 0; j < tiles.length; j++) {
                var el = tiles[j].el;
                if (el === document.activeElement ||
                    (el.classList && el.classList.contains("focused")) ||
                    (el.hasAttribute && el.hasAttribute("focused")) ||
                    (el.contains && document.activeElement && el.contains(document.activeElement))) {
                    chosen = tiles[j];
                    break;
                }
            }
        }
        // 3. Fallback to first real account tile
        if (!chosen) chosen = tiles[0];

        attempts++;
        lastAttemptAt = now;
        saveAccount(chosen.label);
        markSessionSkipped();
        youtv.report("account: auto-selecting '" + chosen.label + "' on launch (attempt " + attempts + ")");
        triggerSelect(chosen.el, attempts);
    }

    // Track manual account picks whenever the user intentionally switches accounts later
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("keydown", function (e) {
            if (pressingOurselves || ENTER_KEYS[e.keyCode || e.which] !== true) return;
            if (!isWhoIsWatchingScreen()) return;
            var active = document.activeElement;
            var foc = document.querySelector(".focused, [focused]");
            // Leanback focus is class based, so activeElement is often <body>, whose text is the whole page
            // (too long to be an account name). Take the first candidate that can be one.
            var label = usableAccountLabel(active) || usableAccountLabel(foc);
            if (label) saveAccount(label);
        }, true);
        document.addEventListener("click", function (e) {
            if (!isWhoIsWatchingScreen()) return;
            var btn = e.target && e.target.closest ? e.target.closest("ytlr-button, ytlr-button-renderer, [role='button']") : e.target;
            var label = extractTileLabel(btn);
            if (label) saveAccount(label);
        }, true);
    }

    if (!startupDone && typeof setInterval === "function") {
        var poll = setInterval(function () {
            if (startupDone) {
                clearInterval(poll);
                return;
            }
            tryAutoSelectAccount();
        }, 250);
    }
})();
