// Auto-skip the "Who's watching?" account picker on app launch by automatically
// selecting the last chosen account, and auto-exit when returning to the picker on Back.
(function () {
    if (typeof window === "undefined" || !window.youtv || window._birdyAccountAutoSkipInstalled) return;
    window._birdyAccountAutoSkipInstalled = true;

    var LAST_ACCOUNT_KEY = "yt.leanback.default::BIRDY_LAST_ACCOUNT";
    var STARTUP_WINDOW_MS = 25000;
    var startedAt = Date.now();

    var startupDone = false;
    var wasInMainApp = false;
    var enteredMainAppAt = 0;
    var manualSwitchRequested = false;

    var observer = null, startupTimer = null, debounceTimer = null, fallbackPoll = null;

    var attempts = 0, MAX_ATTEMPTS = 6, lastAttemptAt = 0;
    var exitAttempts = 0, MAX_EXIT_ATTEMPTS = 4, lastExitAttemptAt = 0;

    var HEADING_RE = /who'?s\s+watching|qui[eé]n\s+est[aá]\s+viendo|qui\s+regarde|من\s+يشاهد|choose\s+an?\s+account|select\s+an?\s+account|кто\s+смотрит|выберите\s+аккаунт/i;
    var EXIT_RE = /^(?:exit|quit|salir|quitter|خروج|выход|выйти)$|exit\s+youtube|выйти\s+из\s+youtube/i;
    var SWITCH_ACCOUNT_RE = /switch\s+account|change\s+account|сменить\s+аккаунт|cambiar\s+de\s+cuenta|changer\s+de\s+compte|تبديل\s+الحساب/i;
    var GUIDE_ACCOUNT_RE = /switch\s+account|change\s+account|accounts?|profiles?|сменить\s+аккаунт|аккаунт|профил|cambiar\s+de\s+cuenta|changer\s+de\s+compte|تبديل\s+الحساب/i;
    var COMBINED_IGNORE_RE = /^(?:use\s+signed\s+out|sign\s+in|kids|youtube\s+kids|remove|delete|settings|manage|exit|quit|usar\s+sin\s+cuenta|invitado|salir|utiliser\s+sans\s+compte|quitter|الاستخدام\s+بدون\s+تسجيل|ضيف|خروج|использовать\s+без\s+входа|войти|детям|удалить|настройки|управление|выход|выйти|ok|cancel|close|отмена|закрыть)$|add\s+account|signed\s+out|guest|exit\s+youtube|إضافة\s+حساب|añadir\s+cuenta|ajouter\s+un\s+compte|добавить\s+аккаунт|без\s+входа|гость|выйти\s+из\s+youtube/i;
    var PICKER_HASH_RE = /who_is_watching|FEwho_is_watching|account_selector|profile_picker/i;
    var MAIN_HASH_RE = /^#\/(watch|shorts|search|settings|library|subscriptions)/i;
    var PLAYBACK_HASH_RE = /^#\/(watch|shorts|search)/i;
    var WS_RE = /\s+/g;

    var PICKER_ROOT_SELECTOR = "ytlr-who-is-watching, ytlr-account-selector, ytlr-account-picker, [idomkey*='who-is-watching'], [idomkey*='account-selector']";
    var MAIN_APP_SELECTOR = "ytlr-guide, ytlr-browse-section-list-renderer";
    var TILE_SELECTOR = "ytlr-account-item-renderer, ytlr-profile-item-renderer, ytlr-button, ytlr-button-renderer, [role='button']";
    var IGNORE_SETTINGS_SELECTOR = "#birdytv-settings-hub, #birdy-yt-settings-screen";

    var isPlaybackRoute = false, isMainRoute = false, isPickerRoute = false;

    function markStartupDone() {
        if (startupDone) return;
        startupDone = true;
        if (startupTimer) { clearTimeout(startupTimer); startupTimer = null; }
        if (fallbackPoll) { clearInterval(fallbackPoll); fallbackPoll = null; }
    }

    function onEnteredMainApp() {
        if (!wasInMainApp) enteredMainAppAt = Date.now();
        wasInMainApp = true;
        manualSwitchRequested = false;
        exitAttempts = 0;
        markStartupDone();
    }

    function syncRouteFlags() {
        var hash = (typeof location !== "undefined" && location.hash) ? location.hash : "";
        isPlaybackRoute = PLAYBACK_HASH_RE.test(hash);
        isMainRoute = MAIN_HASH_RE.test(hash);
        isPickerRoute = PICKER_HASH_RE.test(hash);
        if (isMainRoute || isPlaybackRoute) {
            onEnteredMainApp();
        } else if (isPickerRoute && wasInMainApp && !manualSwitchRequested) {
            scheduleCheck();
        }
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
        return isMainRoute || isPlaybackRoute || (typeof document !== "undefined" && !!document.querySelector(MAIN_APP_SELECTOR) && !detectPickerScope(false));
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

    function pickExitButton(scope) {
        var nodes = scope.querySelectorAll(TILE_SELECTOR);
        for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            if (!el || (el.closest && el.closest(IGNORE_SETTINGS_SELECTOR))) continue;
            var label = extractTileLabel(el);
            if (label && EXIT_RE.test(label) && el.offsetWidth > 0 && el.offsetHeight > 0) {
                return el;
            }
        }
        return null;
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

    var BACK_CODES = [27, 461, 10009, 8];
    var cachedBackEvents = Object.create(null);
    function fireBackKey(code) {
        try {
            var ev = cachedBackEvents[code];
            if (!ev) {
                ev = new KeyboardEvent("keydown", {
                    key: code === 27 ? "Escape" : "GoBack",
                    code: code === 27 ? "Escape" : "BrowserBack",
                    bubbles: true,
                    cancelable: true
                });
                Object.defineProperty(ev, "keyCode", { value: code });
                Object.defineProperty(ev, "which", { value: code });
                cachedBackEvents[code] = ev;
            }
            (document.activeElement || document.body || window).dispatchEvent(ev);
        } catch (e) {}
    }

    function tryAutoExitFromPicker() {
        if (!wasInMainApp || manualSwitchRequested || exitAttempts >= MAX_EXIT_ATTEMPTS) return;
        var now = Date.now();
        if (now - lastExitAttemptAt < 350) return;
        var scope = detectPickerScope(false);
        if (!scope) return;

        exitAttempts++;
        lastExitAttemptAt = now;
        youtv.report("account: auto-exiting from picker (attempt " + exitAttempts + ")");

        var exitBtn = pickExitButton(scope);
        if (exitBtn) {
            triggerSelect(exitBtn);
            return;
        }

        var code = BACK_CODES[Math.min(exitAttempts - 1, BACK_CODES.length - 1)];
        fireBackKey(code);
        if (exitAttempts >= 2) {
            try { if (typeof window.close === "function") window.close(); } catch (e) {}
        }
    }

    function tryAutoSelectAccount() {
        var now = Date.now();
        if (now - startedAt > STARTUP_WINDOW_MS || attempts >= MAX_ATTEMPTS) {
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

    function runCheck() {
        if (isMainAppLoaded()) {
            onEnteredMainApp();
            return;
        }
        if (!startupDone) {
            tryAutoSelectAccount();
            return;
        }
        if (wasInMainApp && !manualSwitchRequested && (Date.now() - enteredMainAppAt > 1200)) {
            tryAutoExitFromPicker();
        }
    }

    function scheduleCheck() {
        if (debounceTimer || (typeof document !== "undefined" && document.hidden)) return;
        debounceTimer = setTimeout(function () {
            debounceTimer = null;
            runCheck();
        }, 180);
    }

    function handleManualPick(e) {
        if (typeof document !== "undefined" && document.hidden) return;
        var isKey = e.type === "keydown";
        if (isKey) {
            var code = e.keyCode || e.which;
            if (code === 27 || code === 8 || code === 461 || code === 10009) {
                if (manualSwitchRequested && detectPickerScope(false)) {
                    manualSwitchRequested = false;
                    scheduleCheck();
                }
                return;
            }
            if (code !== 13 && code !== 23 && code !== 66) return;
        }

        var rawTarget = isKey
            ? (document.activeElement || document.querySelector(".focused, [focused]"))
            : e.target;
        var targetNode = (rawTarget && rawTarget.nodeType !== 1) ? rawTarget.parentElement : rawTarget;
        if (!targetNode) return;

        if (wasInMainApp) {
            var inGuide = targetNode.closest && targetNode.closest("ytlr-guide, [idomkey*='guide']");
            var btn = targetNode.closest ? targetNode.closest(TILE_SELECTOR) : targetNode;
            var btnLabel = extractTileLabel(btn || targetNode);
            if (btnLabel && (SWITCH_ACCOUNT_RE.test(btnLabel) || (inGuide && GUIDE_ACCOUNT_RE.test(btnLabel)))) {
                manualSwitchRequested = true;
                return;
            }
        }

        if (isMainRoute || isPlaybackRoute) return;
        if (!detectPickerScope(!wasInMainApp)) return;

        var tile = targetNode.closest ? targetNode.closest(TILE_SELECTOR) : targetNode;
        var label = extractTileLabel(tile || targetNode);
        if (label && !EXIT_RE.test(label)) {
            saveAccount(label);
        }
    }

    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("keydown", handleManualPick, true);
        document.addEventListener("click", handleManualPick, true);
        document.addEventListener("visibilitychange", function () {
            if (document.hidden && debounceTimer) {
                clearTimeout(debounceTimer);
                debounceTimer = null;
            }
        });
    }

    function startWatcher() {
        startupTimer = setTimeout(markStartupDone, STARTUP_WINDOW_MS);

        if (typeof MutationObserver === "function") {
            var startObserver = function () {
                if (observer) return;
                var target = document.body || document.documentElement;
                if (!target) return;
                observer = new MutationObserver(function (mutations) {
                    if (debounceTimer || document.hidden) return;
                    if (wasInMainApp && !isPickerRoute && document.querySelector(MAIN_APP_SELECTOR)) return;
                    var hasAddedElement = false;
                    for (var i = 0; i < mutations.length; i++) {
                        var added = mutations[i].addedNodes;
                        for (var j = 0; j < added.length; j++) {
                            if (added[j] && added[j].nodeType === 1) {
                                hasAddedElement = true;
                                break;
                            }
                        }
                        if (hasAddedElement) break;
                    }
                    if (hasAddedElement) scheduleCheck();
                });
                observer.observe(target, { childList: true, subtree: true });
                scheduleCheck();
            };
            if (document.body) startObserver();
            else if (typeof document.addEventListener === "function") {
                document.addEventListener("DOMContentLoaded", startObserver);
            }
        } else if (typeof setInterval === "function" && !fallbackPoll) {
            fallbackPoll = setInterval(function () {
                if (startupDone) { markStartupDone(); return; }
                runCheck();
            }, 300);
        }
    }

    startWatcher();
})();
