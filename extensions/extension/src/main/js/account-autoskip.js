// Auto-skip the "Who's watching?" account picker on app launch by automatically
// selecting the last chosen account. Only runs during initial startup so manually
// opening "Switch account" later still works normally.
(function () {
    if (typeof window === "undefined" || !window.youtv || window._birdyAccountAutoSkipInstalled) return;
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

    var observer = null, startupTimer = null, debounceTimer = null, fallbackPoll = null;

    function markStartupDone() {
        if (startupDone) return;
        startupDone = true;
        if (observer) { observer.disconnect(); observer = null; }
        if (startupTimer) { clearTimeout(startupTimer); startupTimer = null; }
        if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
        if (fallbackPoll) { clearInterval(fallbackPoll); fallbackPoll = null; }
        try {
            if (typeof sessionStorage !== "undefined") sessionStorage.setItem(SESSION_SKIPPED_KEY, "1");
        } catch (e) {}
    }

    var attempts = 0, MAX_ATTEMPTS = 6, lastAttemptAt = 0;

    var HEADING_RE = /who'?s\s+watching|qui[eé]n\s+est[aá]\s+viendo|qui\s+regarde|من\s+يشاهد|choose\s+an?\s+account|select\s+an?\s+account|кто\s+смотрит|выберите\s+аккаунт/i;
    var COMBINED_IGNORE_RE = /^(?:use\s+signed\s+out|sign\s+in|kids|youtube\s+kids|remove|delete|settings|manage|usar\s+sin\s+cuenta|invitado|utiliser\s+sans\s+compte|الاستخدام\s+بدون\s+تسجيل|ضيف|использовать\s+без\s+входа|войти|детям|удалить|настройки|управление|ok|cancel|close|отмена|закрыть)$|add\s+account|signed\s+out|guest|إضافة\s+حساب|añadir\s+cuenta|ajouter\s+un\s+compte|добавить\s+аккаунт|без\s+входа|гость/i;
    var PICKER_HASH_RE = /who_is_watching|FEwho_is_watching|account_selector|profile_picker/i;
    var MAIN_HASH_RE = /^#\/(watch|shorts|search|settings|library|subscriptions)/i;
    var PLAYBACK_HASH_RE = /^#\/(watch|shorts|search)/i;
    var WS_RE = /\s+/g;

    var PICKER_ROOT_SELECTOR = "ytlr-who-is-watching, ytlr-account-selector, ytlr-account-picker, [idomkey*='who-is-watching'], [idomkey*='account-selector']";
    var MAIN_APP_SELECTOR = "ytlr-guide, ytlr-browse-section-list-renderer";
    var TILE_SELECTOR = "ytlr-account-item-renderer, ytlr-profile-item-renderer, ytlr-button, ytlr-button-renderer, [role='button']";
    var IGNORE_SETTINGS_SELECTOR = "#birdytv-settings-hub, #birdy-yt-settings-screen";

    var isPlaybackRoute = false, isMainRoute = false, isPickerRoute = false;
    function syncRouteFlags() {
        var hash = (typeof location !== "undefined" && location.hash) ? location.hash : "";
        isPlaybackRoute = PLAYBACK_HASH_RE.test(hash);
        isMainRoute = MAIN_HASH_RE.test(hash);
        isPickerRoute = PICKER_HASH_RE.test(hash);
    }
    syncRouteFlags();
    if (typeof window.addEventListener === "function") {
        window.addEventListener("hashchange", syncRouteFlags);
    }

    var cachedSavedAccount = null;
    function getSavedAccount() {
        if (cachedSavedAccount !== null) return cachedSavedAccount;
        try { cachedSavedAccount = localStorage.getItem(LAST_ACCOUNT_KEY) || ""; }
        catch (e) { cachedSavedAccount = ""; }
        return cachedSavedAccount;
    }

    function normalizeText(str) {
        if (!str) return "";
        var t = str.trim();
        return (t.indexOf("\n") === -1 && t.indexOf("\t") === -1 && t.indexOf("  ") === -1) ? t : t.replace(WS_RE, " ");
    }

    function saveAccount(name) {
        var clean = normalizeText(String(name || ""));
        if (!clean || clean.length > 80 || clean === cachedSavedAccount || COMBINED_IGNORE_RE.test(clean) || HEADING_RE.test(clean)) return;
        cachedSavedAccount = clean;
        try { localStorage.setItem(LAST_ACCOUNT_KEY, clean); } catch (e) {}
    }

    function detectPickerScope(allowHeadingScan) {
        if (typeof document === "undefined") return null;
        var rootEl = document.querySelector(PICKER_ROOT_SELECTOR);
        if (rootEl) return rootEl;
        if (isPickerRoute) return document;
        if (!allowHeadingScan || isMainRoute || isPlaybackRoute) return null;

        var tags = ["yt-formatted-string", "h1", "h2", "span"];
        for (var t = 0; t < tags.length; t++) {
            var nodes = document.getElementsByTagName(tags[t]);
            var max = nodes.length < 40 ? nodes.length : 40;
            for (var i = 0; i < max; i++) {
                var el = nodes[i];
                var txt = (el.textContent || "").trim();
                if (txt.length > 3 && txt.length < 60 && HEADING_RE.test(txt)) {
                    if (!el.hidden && el.offsetWidth > 0) return document;
                }
            }
        }
        return null;
    }

    function isMainAppLoaded() {
        return isMainRoute || (typeof document !== "undefined" && !!document.querySelector(MAIN_APP_SELECTOR) && !detectPickerScope(false));
    }

    function extractTileLabel(el) {
        if (!el) return "";
        var aria = el.getAttribute && el.getAttribute("aria-label");
        if (aria && aria.trim()) return aria.trim();
        if (el.querySelector) {
            var inner = el.querySelector("[aria-label]");
            if (inner) {
                var innerAria = inner.getAttribute("aria-label");
                if (innerAria && innerAria.trim()) return innerAria.trim();
            }
        }
        return normalizeText(el.textContent);
    }

    var bestMatch = { el: null, label: "" };
    function pickBestAccountTile(scope, savedLower) {
        var nodes = scope.querySelectorAll(TILE_SELECTOR);
        var len = nodes.length;
        if (!len) return null;

        var activeEl = document.activeElement;
        bestMatch.el = null;
        bestMatch.label = "";
        var bestPriority = 0;

        for (var i = 0; i < len; i++) {
            var el = nodes[i];
            if (!el || (el.closest && el.closest(IGNORE_SETTINGS_SELECTOR))) continue;

            var label = extractTileLabel(el);
            if (!label || label.length > 80 || COMBINED_IGNORE_RE.test(label) || HEADING_RE.test(label)) continue;

            var priority = 1;
            if (savedLower) {
                var tl = label.toLowerCase();
                if (tl === savedLower) {
                    priority = 4;
                } else if (tl.indexOf(savedLower) !== -1 || savedLower.indexOf(tl) !== -1) {
                    priority = 3;
                }
            }
            if (priority < 3 && (
                el === activeEl ||
                (el.classList && el.classList.contains("focused")) ||
                (el.hasAttribute && el.hasAttribute("focused")) ||
                (el.contains && activeEl && el.contains(activeEl))
            )) {
                priority = 2;
            }

            if (priority > bestPriority && el.offsetWidth >= 60 && el.offsetHeight >= 60) {
                bestMatch.el = el;
                bestMatch.label = label;
                bestPriority = priority;
                if (bestPriority === 4) break;
            }
        }
        return bestMatch.el ? bestMatch : null;
    }

    var cachedEnterDown = null, cachedEnterUp = null;
    function createEnterEvent(type) {
        try {
            var ev = new KeyboardEvent(type, { key: "Enter", code: "Enter", bubbles: true, cancelable: true });
            Object.defineProperty(ev, "keyCode", { value: 13 });
            Object.defineProperty(ev, "which", { value: 13 });
            return ev;
        } catch (e) { return null; }
    }

    function triggerSelect(el) {
        try { if (typeof el.focus === "function") el.focus(); } catch (e) {}
        try { if (typeof el.click === "function") el.click(); } catch (e) {}
        try {
            if (!cachedEnterDown) cachedEnterDown = createEnterEvent("keydown");
            if (!cachedEnterUp) cachedEnterUp = createEnterEvent("keyup");
            if (cachedEnterDown) el.dispatchEvent(cachedEnterDown);
            if (cachedEnterUp) el.dispatchEvent(cachedEnterUp);
        } catch (e) {}
    }

    function tryAutoSelectAccount() {
        if (startupDone) return;
        var now = Date.now();
        if (now - startedAt > STARTUP_WINDOW_MS || isMainAppLoaded() || attempts >= MAX_ATTEMPTS) {
            markStartupDone();
            return;
        }
        var scope = detectPickerScope(true);
        if (!scope || now - lastAttemptAt < 450) return;

        var chosen = pickBestAccountTile(scope, getSavedAccount().toLowerCase());
        if (!chosen) return;

        attempts++;
        lastAttemptAt = now;
        saveAccount(chosen.label);
        youtv.report("account: auto-selecting '" + chosen.label + "' on launch (attempt " + attempts + ")");
        triggerSelect(chosen.el);
    }

    function scheduleStartupCheck() {
        if (startupDone || debounceTimer || document.hidden) return;
        debounceTimer = setTimeout(function () {
            debounceTimer = null;
            tryAutoSelectAccount();
        }, 200);
    }

    function handleManualPick(e) {
        if (isMainRoute || isPlaybackRoute || document.hidden) return;
        var isKey = e.type === "keydown";
        if (isKey) {
            var code = e.keyCode || e.which;
            if (code !== 13 && code !== 23 && code !== 66) return;
        }
        if (!detectPickerScope(true)) return;

        var targetNode = isKey
            ? (document.activeElement || document.querySelector(".focused, [focused]"))
            : e.target;
        var tile = (targetNode && targetNode.closest) ? targetNode.closest(TILE_SELECTOR) : targetNode;
        var label = extractTileLabel(tile || targetNode);
        if (label) saveAccount(label);
    }

    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("keydown", handleManualPick, true);
        document.addEventListener("click", handleManualPick, true);
    }

    var hiddenAt = 0;
    function startStartupWatcher() {
        if (startupDone) return;
        if (startupTimer) clearTimeout(startupTimer);
        startupTimer = setTimeout(markStartupDone, STARTUP_WINDOW_MS);

        if (typeof MutationObserver === "function") {
            if (!observer) {
                var startObserver = function () {
                    if (startupDone || observer) return;
                    var target = document.body || document.documentElement;
                    if (!target) return;
                    observer = new MutationObserver(scheduleStartupCheck);
                    observer.observe(target, { childList: true, subtree: true });
                    scheduleStartupCheck();
                };
                if (document.body) startObserver();
                else document.addEventListener("DOMContentLoaded", startObserver);
            } else {
                scheduleStartupCheck();
            }
        } else if (typeof setInterval === "function" && !fallbackPoll) {
            fallbackPoll = setInterval(function () {
                if (startupDone) { markStartupDone(); return; }
                tryAutoSelectAccount();
            }, 300);
        }
    }

    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("visibilitychange", function () {
            if (document.hidden) {
                hiddenAt = Date.now();
            } else if (hiddenAt && Date.now() - hiddenAt > 30000) {
                hiddenAt = 0;
                if (!isMainRoute && !isPlaybackRoute && !document.querySelector(MAIN_APP_SELECTOR)) {
                    startupDone = false;
                    startedAt = Date.now();
                    attempts = 0;
                    try {
                        if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(SESSION_SKIPPED_KEY);
                    } catch (e) {}
                    startStartupWatcher();
                }
            }
        });
    }

    if (!startupDone) {
        startStartupWatcher();
    }
})();
