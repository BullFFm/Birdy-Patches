// Player: hide buttons of the playback screen and the related videos row.
// The /next response (7.32.300) has transportControls.transportControlsRenderer with three lists:
// promotedActions, engagementActions and settingActions; each item is
// { type: "TRANSPORT_CONTROLS_BUTTON_TYPE_...", button: { <type>Renderer } }.
// Buttons are matched by that type (language independent), with the icon as a fallback.
(function () {
    if (!window.youtv) return;
    if (window._birdyPlayerInstalled) return;
    window._birdyPlayerInstalled = true;

    var P = "TRANSPORT_CONTROLS_BUTTON_TYPE_";
    var BUTTONS = [
        { key: "channel", titleKey: "player.channel.title", types: ["CHANNEL_BUTTON"] },
        { key: "description", titleKey: "player.description.title", types: ["ABOUT_BUTTON"] },
        { key: "subscribe", titleKey: "player.subscribe.title", types: ["SUBSCRIBE", "SUBSCRIBE_BUTTON"] },
        { key: "join", titleKey: "player.join.title", types: ["SPONSORSHIPS", "JOIN", "MEMBERSHIP", "CHANNEL_MEMBERSHIP"], icons: ["LOYALTY", "MEMBERSHIP", "MONETIZATION_ON"] },
        { key: "like", titleKey: "player.like.title", types: ["LIKE_BUTTON"] },
        { key: "comments", titleKey: "player.comments.title", types: ["COMMENTS"], icons: ["COMMENT"] },
        { key: "ask", titleKey: "player.ask.title", icons: ["SPARK"] },
        { key: "save", titleKey: "player.save.title", types: ["ADD_TO_PLAYLIST"], icons: ["BOOKMARK_BORDER", "BOOKMARK"] },
        { key: "shop", titleKey: "player.shop.title", types: ["SHOPPING", "PRODUCTS", "MERCH", "MERCHANDISE", "VIEW_PRODUCTS", "PRODUCT_LIST"], icons: ["SHOPPING_BAG", "LOCAL_MALL", "STOREFRONT", "SHOPPING_CART", "TAG", "SELL"] },
        { key: "thanks", titleKey: "player.thanks.title", types: ["SUPER_THANKS"], icons: ["MONEY_HEART"] },
        { key: "report", titleKey: "player.report.title", types: ["REPORT_VIDEO", "FEEDBACK"], icons: ["FLAG", "FEEDBACK"] },
        { key: "stats", titleKey: "player.stats.title", types: ["STATS_FOR_NERDS"], icons: ["BUG_REPORT"] },
        { key: "captions", titleKey: "player.captions.title", types: ["CLOSED_CAPTIONS", "CAPTIONS", "SUBTITLES"], icons: ["CLOSED_CAPTION", "CLOSED_CAPTION_OUTLINE", "SUBTITLES", "SUBTITLES_OUTLINE"] }
    ];
    var LISTS = ["promotedActions", "engagementActions", "settingActions"];

    function iconOf(item) {
        var button = item.button || {};
        var renderer = button[Object.keys(button)[0]] || {};
        return (renderer.icon && renderer.icon.iconType) || (renderer.defaultIcon && renderer.defaultIcon.iconType) || "";
    }

    function matches(spec, item) {
        var type = item.type || "";
        if (spec.types && spec.types.some(function (t) { return type === P + t; })) return true;
        var button = item.button || {};
        if (spec.key === "subscribe" && button.subscribeButtonRenderer) return true;
        if (spec.key === "join" && (button.sponsorshipsOfferButtonRenderer || /sponsorship/i.test(JSON.stringify(button)))) return true;
        if (spec.key === "shop" && /shopping|product|merch|storefront|local_mall/i.test(JSON.stringify(button))) return true;
        var icon = iconOf(item);
        return !!icon && !!spec.icons && spec.icons.indexOf(icon) !== -1;
    }

    function filterControls(controls, settings) {
        var removed = 0;
        LISTS.forEach(function (list) {
            var items = controls[list];
            if (!Array.isArray(items)) return;
            controls[list] = items.filter(function (item) {
                if (!item || !item.button) return true;
                for (var i = 0; i < BUTTONS.length; i++) {
                    if (settings.get(BUTTONS[i].key) && matches(BUTTONS[i], item)) {
                        removed++;
                        return false;
                    }
                }
                return true;
            });
        });
        return removed;
    }

    // CSS-based hiding for related videos, end-screen cards, and channel watermark.
    var sheet = null;
    var lastCssKey = "";
    var currentPlayerCss = "";
    var currentThemeCss = "";
    // True when the rules are in the page's sheet; false when they could not be put there (the callers try again).
    function flushPlayerSheet() {
        try {
            if (!sheet && typeof CSSStyleSheet === "function" && document && document.adoptedStyleSheets) {
                sheet = new CSSStyleSheet();
                document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
            }
            if (!sheet) return false;
            sheet.replaceSync(currentThemeCss ? (currentPlayerCss + " " + currentThemeCss) : currentPlayerCss);
            return true;
        } catch (e) {
            youtv.report("player: stylesheet failed: " + e);
            return false;
        }
    }
    function applyPlayerCss(hideRelated, hideEndscreen, hideWatermark) {
        var key = (hideRelated ? "1" : "0") + (hideEndscreen ? "1" : "0") + (hideWatermark ? "1" : "0");
        if (key === lastCssKey) return;
        var parts = [];
        if (hideRelated) parts.push("ytlr-pivot { display: none !important; }");
        if (hideEndscreen) parts.push("ytlr-endscreen-renderer, .ytp-ce-element, .html5-endscreen, .ytp-endscreen-content { display: none !important; }");
        if (hideWatermark) parts.push(".branding-img-container, .iv-branding, .annotation-type-custom, ytlr-channel-watermark-renderer { display: none !important; }");
        currentPlayerCss = parts.join(" ");
        if (flushPlayerSheet()) lastCssKey = key;
    }

    var toastEl = null;
    var toastTimer = null;
    function showPlayerToast(text, side) {
        if (typeof document === "undefined") return;
        var isLeft = side === "left";
        var player = document.getElementById("movie_player") || document.querySelector(".html5-video-player");
        var mount = player || document.body || document.documentElement;
        if (!mount) return;
        if (!toastEl) {
            toastEl = document.createElement("div");
            toastEl.className = "birdy-player-toast";
            if (toastEl.style) {
                toastEl.style.display = "inline-flex";
                toastEl.style.alignItems = "center";
                toastEl.style.justifyContent = "center";
                toastEl.style.padding = "0.7rem 1.6rem";
                toastEl.style.borderRadius = "9999px";
                // No backdrop blur: it makes the GPU re-blur the playing video on every frame.
                toastEl.style.background = "rgba(15, 15, 15, 0.84)";
                toastEl.style.border = "1px solid rgba(255, 255, 255, 0.18)";
                toastEl.style.color = "#ffffff";
                toastEl.style.font = "500 1.4rem Roboto, 'YouTube Sans', Arial, sans-serif";
                toastEl.style.boxShadow = "0 4px 16px rgba(0, 0, 0, 0.45)";
                toastEl.style.pointerEvents = "none";
                toastEl.style.transition = "opacity 220ms ease, transform 220ms ease";
            }
        }
        if (toastEl.parentNode !== mount) {
            mount.appendChild(toastEl);
        }
        if (toastEl.style) {
            if (player) {
                toastEl.style.position = "absolute";
                toastEl.style.left = isLeft ? "3.5%" : "auto";
                toastEl.style.right = isLeft ? "auto" : "3.5%";
                toastEl.style.bottom = "18%";
                toastEl.style.top = "auto";
                toastEl.style.zIndex = "65";
            } else {
                toastEl.style.position = "fixed";
                toastEl.style.left = isLeft ? "4.5rem" : "auto";
                toastEl.style.right = isLeft ? "auto" : "4.5rem";
                toastEl.style.bottom = "9.5rem";
                toastEl.style.top = "auto";
                toastEl.style.zIndex = "2147483647";
            }
        }
        toastEl.textContent = text;
        if (toastEl.style) {
            toastEl.style.opacity = "1";
            toastEl.style.transform = "translateY(0)";
        }
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
            if (toastEl && toastEl.style) {
                toastEl.style.opacity = "0";
                toastEl.style.transform = "translateY(0.6rem)";
            }
        }, 1800);
    }
    if (typeof window !== "undefined") window.birdyShowPlayerToast = showPlayerToast;

    // ---- Volume Boost (+100% via native Android LoudnessEnhancer) -----------------------------
    var BOOST_STATE_KEY = "yt.leanback.default::YOUTV_PLAYER_BOOST_ACTIVE";
    var volumeBoostActive = false;
    try {
        var rawBoost = localStorage.getItem(BOOST_STATE_KEY);
        if (rawBoost && JSON.parse(rawBoost).data === true) {
            volumeBoostActive = true;
            youtv.report("@boost 1");
        }
    } catch (e) {}

    function toggleVolumeBoost() {
        volumeBoostActive = !volumeBoostActive;
        try { localStorage.setItem(BOOST_STATE_KEY, JSON.stringify({ data: volumeBoostActive })); } catch (e) {}
        youtv.report("@boost " + (volumeBoostActive ? "1" : "0"));
        var msg = volumeBoostActive
            ? T("player.boost.on", "Volume Boost: +100%")
            : T("player.boost.off", "Volume Boost: Off");
        showPlayerToast(msg);
        syncPlayerButtonStates();
    }

    // The list a Birdy button goes into (the engagement row, else the settings row); null when there is none or the
    // button is already there.
    function controlTargetList(controls, itemId) {
        var targetList = Array.isArray(controls.engagementActions) ? controls.engagementActions
            : (Array.isArray(controls.settingActions) ? controls.settingActions : null);
        if (!targetList) return null;
        for (var i = 0; i < targetList.length; i++) {
            var br = targetList[i] && targetList[i].button && targetList[i].button.buttonRenderer;
            if (br && br.itemId === itemId) return null;
        }
        return targetList;
    }
    function pushControlButton(targetList, itemId, iconType, text, tooltip, label, endpoint) {
        var renderer = {
            itemId: itemId,
            icon: { iconType: iconType },
            text: { runs: [{ text: text }] },
            tooltip: tooltip,
            accessibility: { label: label },
            accessibilityData: { accessibilityData: { label: label } }
        };
        if (endpoint) {
            renderer.serviceEndpoint = endpoint;
            renderer.command = endpoint;
        }
        targetList.push({ type: "TRANSPORT_CONTROLS_BUTTON_TYPE_UNKNOWN", button: { buttonRenderer: renderer } });
    }

    function injectBoostButton(controls) {
        var targetList = controlTargetList(controls, "BIRDY_BOOST_BUTTON");
        if (!targetList) return;
        pushControlButton(targetList, "BIRDY_BOOST_BUTTON", "HISTORY", boostText(), "Volume Boost", "Volume Boost");
    }

    // The key or click is ours: nothing below (the app) gets to see it.
    function swallow(e) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    }
    // The same without the handlers on the same element after this one.
    function halt(e) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
    }
    // Default action and the other listeners of the same node are stopped, bubbling is not.
    function stealKey(e) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    }

    // The text of a catalog key; the English text when the catalogs are not there.
    function T(key, fallback, values) {
        try {
            var v = youtv.t(key, values);
            if (v && v !== key) return v;
        } catch (e) {}
        return String(fallback).replace(/\{([A-Za-z0-9_]+)\}/g, function (token, name) {
            return values && Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : token;
        });
    }
    // The settings hub (settings-hub.js) is on screen. It is modal and covers the page, so what only the page shows
    // (the state of the player buttons, the clock, the preview of the channel search) is not worked out while it is.
    function settingsHubOpen() {
        try {
            var hub = window.birdyTvSettingsHub;
            return !!(hub && typeof hub.isOpen === "function" && hub.isOpen());
        } catch (e) {
            return false;
        }
    }

    // The first <ytlr-pivot> of the page, as document.querySelector("ytlr-pivot") gives it. A live collection by tag
    // name is kept by the browser, while querySelector walks the whole document each time it finds nothing (on every
    // key press and tick, on every page that has no list of other videos).
    function firstPivot() {
        if (typeof document.getElementsByTagName !== "function") return document.querySelector("ytlr-pivot");
        var list = document.getElementsByTagName("ytlr-pivot");
        return list.length ? list[0] : null;
    }

    // What the controls say. The aria-labels ("Volume Boost", "Sleep Timer", ...) are not text for the screen:
    // the code finds the buttons by them, so they stay as they are.
    function boostText() { return T("player.btn.boost", "Boost"); }
    function sleepText(time) { return time ? T("player.btn.sleep_with", "Sleep {time}", { time: time }) : T("player.btn.sleep", "Sleep"); }
    function dimText() { return T("player.btn.dim", "Dim"); }
    function queueText(count) { var q = T("queue.drawer.title", "Queue"); return count > 0 ? q + " (" + count + ")" : q; }
    function chaptersText() { return T("player.chapters.title", "Chapters"); }

    // The text of an element without the white space around it. The text is rebuilt from the whole subtree on
    // every read, so it is read once (a shelf or the page has tens of kilobytes of it).
    function trimmedText(el) {
        var t = el.textContent;
        return t ? t.trim() : "";
    }

    // The element or one of its ancestors carries this aria-label.
    function hasLabelAbove(el, label) {
        var cur = el;
        while (cur && cur !== document.documentElement) {
            if (cur.getAttribute && cur.getAttribute("aria-label") === label) return true;
            cur = cur.parentElement;
        }
        return false;
    }

    function isBoostElement(el) {
        var word = boostText();
        var cur = el;
        while (cur && cur !== document.documentElement) {
            if (cur.getAttribute && cur.getAttribute("aria-label") === "Volume Boost") return true;
            var t = trimmedText(cur);
            if (t === "Boost" || t === "Boost ON" || t === "Boost +100%" || t === word) return true;
            cur = cur.parentElement;
        }
        return false;
    }

    // ---- Sleep Timer (Cycling Player Control Button: Off -> 15m -> 30m -> 60m -> 90m -> Off) --
    var SLEEP_STATE_KEY = "yt.leanback.default::YOUTV_PLAYER_SLEEP_STATE";
    var SLEEP_PRESETS = [0, 15, 30, 60, 90];
    var sleepPresetMins = 0;
    var sleepDeadline = 0;

    function loadSleepState() {
        try {
            var raw = localStorage.getItem(SLEEP_STATE_KEY);
            if (!raw) return;
            var st = JSON.parse(raw);
            if (st && st.deadline > Date.now() && st.preset > 0) {
                sleepDeadline = st.deadline;
                sleepPresetMins = st.preset;
            } else {
                localStorage.removeItem(SLEEP_STATE_KEY);
            }
        } catch (e) {}
    }
    loadSleepState();

    function saveSleepState() {
        try {
            if (sleepDeadline > 0 && sleepPresetMins > 0) {
                localStorage.setItem(SLEEP_STATE_KEY, JSON.stringify({ deadline: sleepDeadline, preset: sleepPresetMins }));
            } else {
                localStorage.removeItem(SLEEP_STATE_KEY);
            }
        } catch (e) {}
    }

    function cycleSleepTimer() {
        var idx = SLEEP_PRESETS.indexOf(sleepPresetMins);
        var nextMins = SLEEP_PRESETS[(idx + 1) % SLEEP_PRESETS.length];
        sleepPresetMins = nextMins;
        if (nextMins > 0) {
            sleepDeadline = Date.now() + nextMins * 60 * 1000;
            saveSleepState();
            youtv.report("player: sleep timer set for " + nextMins + " min");
            showPlayerToast(T("player.sleep_timer.set", "Sleep Timer: {minutes} min", { minutes: String(nextMins) }));
        } else {
            sleepDeadline = 0;
            saveSleepState();
            youtv.report("player: sleep timer cancelled");
            showPlayerToast(T("player.sleep_timer.off_toast", "Sleep Timer: Off"));
        }
        syncPlayerButtonStates();
    }

    function injectSleepButton(controls) {
        var targetList = controlTargetList(controls, "BIRDY_SLEEP_BUTTON");
        if (!targetList) return;
        var labelText = sleepText((sleepPresetMins > 0 && sleepDeadline > Date.now()) ? (sleepPresetMins + "m") : "");
        pushControlButton(targetList, "BIRDY_SLEEP_BUTTON", "HISTORY", labelText, "Sleep Timer", "Sleep Timer");
    }

    var SLEEP_LABEL_RE = /^Sleep(\s+\d+(m|:\d\d))?$/;
    // The same for the word the button shows in the language of the screen.
    var sleepReWord = "", sleepRe = null;
    function sleepTextRe() {
        // Built from the two labels the button can show ("Sleep" and "Sleep {time}"), so a catalog that writes the
        // time after a colon ("Сон: 5:00") is recognised as well as one that writes it after a space.
        var word = sleepText("");
        var withTime = sleepText("\u0001");
        var key = word + "\u0002" + withTime;
        if (key !== sleepReWord || !sleepRe) {
            sleepReWord = key;
            var esc = function (text) { return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"); };
            var timed = esc(withTime).replace("\u0001", "\\d+(?:m|:\\d\\d)");
            sleepRe = new RegExp("^(?:" + esc(word) + "(?:\\s+\\d+(?:m|:\\d\\d))?|" + timed + ")$");
        }
        return sleepRe;
    }
    function isSleepElement(el) {
        var re = sleepTextRe();
        var cur = el;
        while (cur && cur !== document.documentElement) {
            if (cur.getAttribute && cur.getAttribute("aria-label") === "Sleep Timer") return true;
            var t = trimmedText(cur);
            // Only the button's own labels ("Sleep", "Sleep 30m", "Sleep 12:30"): a bare /^Sleep\s/ also
            // matched any tile or shelf whose text starts with "Sleep " ("Sleep Music 8 hours"), so OK on it
            // started the sleep timer instead of opening the video.
            if (SLEEP_LABEL_RE.test(t) || re.test(t)) return true;
            cur = cur.parentElement;
        }
        return false;
    }

    function formatRemaining(ms) {
        var totalSec = Math.max(0, Math.ceil(ms / 1000));
        var mins = Math.floor(totalSec / 60);
        var secs = totalSec % 60;
        return mins + ":" + (secs < 10 ? "0" : "") + secs;
    }

    // Native outlined (OFF) vs filled (ON) icons via CSS mask (like YouTube's Captions button)
    // + live Sleep Timer countdown line under the Sleep Timer icon.
    var BOOST_OFF_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='1.9' stroke-linejoin='round' d='M3 9v6h4l5 5V4L7 9H3z'/%3E%3Cpath fill='none' stroke='black' stroke-width='1.9' stroke-linecap='round' d='M16.2 8.5a4.8 4.8 0 0 1 0 7M18.8 5.5a8.5 8.5 0 0 1 0 13'/%3E%3C/svg%3E\")";
    var BOOST_ON_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' stroke='black' stroke-width='1.9' stroke-linejoin='round' d='M3 9v6h4l5 5V4L7 9H3z'/%3E%3Cpath fill='none' stroke='black' stroke-width='1.9' stroke-linecap='round' d='M16.2 8.5a4.8 4.8 0 0 1 0 7M18.8 5.5a8.5 8.5 0 0 1 0 13'/%3E%3C/svg%3E\")";
    var SLEEP_OFF_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' d='M15 1H9v2h6V1zm-4 13h2V8h-2v6zm8.03-6.61l1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42A8.962 8.962 0 0 0 12 4c-4.97 0-9 4.03-9 9s4.02 9 9 9a8.994 8.994 0 0 0 7.03-14.61zM12 20c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z'/%3E%3C/svg%3E\")";
    var SLEEP_ON_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' d='M15 1H9v2h6V1zm4.03 6.39l1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42A8.962 8.962 0 0 0 12 4c-4.97 0-9 4.03-9 9s4.02 9 9 9a8.994 8.994 0 0 0 7.03-14.61zM13 14h-2V8h2v6z'/%3E%3C/svg%3E\")";
    var DIM_OFF_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linejoin='round' d='M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'/%3E%3C/svg%3E\")";
    var DIM_ON_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' d='M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'/%3E%3C/svg%3E\")";
    var QUEUE_OFF_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' d='M3 6h14v2H3V6zm0 5h14v2H3v-2zm0 5h10v2H3v-2zm13 0v6l5-3-5-3z'/%3E%3C/svg%3E\")";
    var QUEUE_ON_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' d='M3 6h14v2H3V6zm0 5h14v2H3v-2zm0 5h10v2H3v-2zm13-1v7l6-3.5L16 15z'/%3E%3C/svg%3E\")";
    var CHAPTERS_OFF_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' d='M4 6h3v2.2H4V6zm5 0h11v2.2H9V6zM4 10.9h3v2.2H4v-2.2zm5 0h11v2.2H9v-2.2zM4 15.8h3V18H4v-2.2zm5 0h11V18H9v-2.2z'/%3E%3C/svg%3E\")";
    var CHAPTERS_ON_SVG = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='black' d='M3.5 5.5h3.5v2.8H3.5V5.5zm5.5 0h11.5v2.8H9V5.5zM3.5 10.6h3.5v2.8H3.5v-2.8zm5.5 0h11.5v2.8H9v-2.8zM3.5 15.7h3.5v2.8H3.5v-2.8zm5.5 0h11.5v2.8H9v-2.8z'/%3E%3C/svg%3E\")";

    // ---- Screen Dimming (App-wide Overlay + Player Toggle Button + Player Settings Menu Drawer)
    var DIM_LEVELS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    var DIM_SESSION_LVL_KEY = "birdy_dim_session_level";
    var DIM_SESSION_ACT_KEY = "birdy_dim_session_active";
    var sessionDimLevel = 50;
    var dimActive = false;
    try {
        if (typeof sessionStorage !== "undefined") {
            var sl = parseInt(sessionStorage.getItem(DIM_SESSION_LVL_KEY), 10);
            if (sl >= 10 && sl <= 100) sessionDimLevel = sl;
            if (sessionStorage.getItem(DIM_SESSION_ACT_KEY) === "1") dimActive = true;
        }
    } catch (e) {}
    function saveDimSession() {
        try {
            if (typeof sessionStorage !== "undefined") {
                sessionStorage.setItem(DIM_SESSION_LVL_KEY, String(sessionDimLevel));
                sessionStorage.setItem(DIM_SESSION_ACT_KEY, dimActive ? "1" : "0");
            }
        } catch (e) {}
    }
    var dimOverlayEl = null;
    var dimDrawerBackdrop = null;
    var dimDrawerItems = [];
    var dimDrawerFocusIdx = 0;

    function applyDimOverlay() {
        if (typeof document === "undefined") return;
        var root = document.body || document.documentElement;
        if (!root) return;
        if (!dimOverlayEl || !dimOverlayEl.parentNode) {
            dimOverlayEl = document.getElementById("birdy-screen-dim-overlay");
            if (!dimOverlayEl) {
                dimOverlayEl = document.createElement("div");
                dimOverlayEl.id = "birdy-screen-dim-overlay";
                dimOverlayEl.style.cssText =
                    "position:fixed;left:0;top:0;width:100vw;height:100vh;" +
                    "background:#000000;pointer-events:none;z-index:2147483640;" +
                    "opacity:0;display:none;transition:opacity 0.18s ease-out;";
                root.appendChild(dimOverlayEl);
            }
        }
        // A dim level restored from sessionStorage must not stay on screen once the Player feature is off
        // (its buttons, the only way to undo it, are gone then).
        if (dimActive && sessionDimLevel > 0 && (!playerFeature || playerFeature.enabled())) {
            dimOverlayEl.style.display = "block";
            dimOverlayEl.style.opacity = String(Math.max(0, Math.min(1, sessionDimLevel / 100)));
        } else {
            dimOverlayEl.style.opacity = "0";
            dimOverlayEl.style.display = "none";
        }
    }

    var lastDimToggleAt = 0;
    function toggleScreenDim() {
        var now = Date.now();
        if (now - lastDimToggleAt < 250) return;
        lastDimToggleAt = now;
        dimActive = !dimActive;
        saveDimSession();
        applyDimOverlay();
        if (dimActive) {
            showPlayerToast(T("player.dim.on_toast", "Screen Dimming: {percent}%", { percent: String(sessionDimLevel) }));
            youtv.report("player: screen dim ON (" + sessionDimLevel + "%)");
        } else {
            showPlayerToast(T("player.dim.off_toast", "Screen Dimming: Off"));
            youtv.report("player: screen dim OFF");
        }
        syncPlayerButtonStates();
        syncDimInsideSettingsMenu();
    }

    function setScreenDimLevel(pct) {
        if (pct > 0) {
            sessionDimLevel = pct;
            dimActive = true;
            showPlayerToast(T("player.dim.on_toast", "Screen Dimming: {percent}%", { percent: String(pct) }));
            youtv.report("player: screen dim set to " + pct + "%");
        } else {
            dimActive = false;
            showPlayerToast(T("player.dim.off_toast", "Screen Dimming: Off"));
            youtv.report("player: screen dim set to Off");
        }
        saveDimSession();
        applyDimOverlay();
        syncPlayerButtonStates();
        syncDimInsideSettingsMenu();
    }

    function createDimCheckSvg(visible) {
        var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.style.width = "36px";
        svg.style.height = "36px";
        svg.style.fill = "currentColor";
        svg.style.flexShrink = "0";
        svg.style.visibility = visible ? "visible" : "hidden";
        var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", "M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z");
        svg.appendChild(path);
        return svg;
    }

    function closeDimDrawer() {
        if (!dimDrawerBackdrop) return;
        var bd = dimDrawerBackdrop;
        var dr = document.getElementById("birdy-dim-drawer");
        dimDrawerBackdrop = null;
        dimDrawerItems = [];
        try {
            if (dr && dr.classList) dr.classList.add("closing");
            if (bd && bd.classList) bd.classList.add("closing");
        } catch (e0) {}
        setTimeout(function () {
            try {
                if (bd && bd.parentNode) bd.parentNode.removeChild(bd);
            } catch (e) {}
        }, 220);
    }

    function updateDimDrawerFocus(newIdx) {
        if (!dimDrawerItems.length) return;
        dimDrawerFocusIdx = Math.max(0, Math.min(dimDrawerItems.length - 1, newIdx));
        for (var i = 0; i < dimDrawerItems.length; i++) {
            var item = dimDrawerItems[i];
            var isFoc = i === dimDrawerFocusIdx;
            if (item.classList) item.classList.toggle("focused", isFoc);
            item.style.background = isFoc ? "#ffffff" : "rgba(255,255,255,0.08)";
            item.style.color = isFoc ? "#0f0f0f" : "#f1f1f1";
            item.style.boxShadow = isFoc ? "0 4px 16px rgba(0, 0, 0, 0.4)" : "none";
            var svg = item.querySelector("svg");
            if (svg) svg.style.fill = isFoc ? "#0f0f0f" : "#f1f1f1";
        }
        var target = dimDrawerItems[dimDrawerFocusIdx];
        if (target && typeof target.scrollIntoView === "function") {
            try { target.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (e) {}
        }
    }

    function openDimDrawer() {
        if (typeof document === "undefined") return;
        if (dimDrawerBackdrop && dimDrawerBackdrop.parentNode) {
            try { dimDrawerBackdrop.parentNode.removeChild(dimDrawerBackdrop); } catch (e0) {}
            dimDrawerBackdrop = null;
            dimDrawerItems = [];
        }
        var root = document.body || document.documentElement;
        if (!root) return;
        ensureCtrlUiSheet();

        var backdrop = document.createElement("div");
        backdrop.id = "birdy-dim-drawer-backdrop";
        backdrop.className = "birdy-dim-backdrop";
        backdrop.style.cssText =
            "position:fixed !important;inset:0 !important;z-index:2147483645 !important;" +
            "background:rgba(0,0,0,0.45) !important;display:flex !important;" +
            "justify-content:flex-end !important;align-items:stretch !important;";
        backdrop.addEventListener("click", function (ev) {
            if (ev.target === backdrop) closeDimDrawer();
        });

        var drawer = document.createElement("div");
        drawer.id = "birdy-dim-drawer";
        drawer.className = "birdy-dim-drawer";
        drawer.setAttribute("data-birdy-drawer", "true");
        drawer.setAttribute("role", "dialog");
        drawer.setAttribute("aria-modal", "true");
        drawer.setAttribute("aria-label", T("player.dim.menu_title", "Screen Dimming"));
        drawer.style.cssText =
            "position:fixed !important;top:0 !important;right:0 !important;width:680px !important;" +
            "height:100vh !important;background:#0f0f0f !important;" +
            "box-shadow:-16px 0 60px rgba(0,0,0,0.95) !important;z-index:2147483647 !important;" +
            "padding:44px 38px 32px 38px !important;box-sizing:border-box !important;" +
            "display:flex !important;flex-direction:column !important;outline:none !important;";

        var title = document.createElement("div");
        title.textContent = T("player.dim.menu_title", "Screen Dimming");
        title.style.cssText =
            "font-size:38px !important;font-weight:700 !important;color:#ffffff !important;" +
            "margin-bottom:26px !important;padding-left:4px !important;" +
            "font-family:Roboto,'YouTube Sans',sans-serif !important;flex-shrink:0 !important;";
        drawer.appendChild(title);

        var list = document.createElement("div");
        list.id = "birdy-dim-list";
        list.setAttribute("role", "menu");
        list.style.cssText =
            "display:flex !important;flex-direction:column !important;gap:12px !important;" +
            "max-height:calc(100vh - 140px) !important;overflow-y:auto !important;" +
            "overflow-x:hidden !important;scrollbar-width:none !important;" +
            "outline:none !important;padding-bottom:24px !important;";
        drawer.appendChild(list);

        var currentVal = dimActive ? sessionDimLevel : 0;
        dimDrawerItems = [];
        dimDrawerFocusIdx = 0;

        for (var i = 0; i < DIM_LEVELS.length; i++) {
            (function (pct, idx) {
                var isSelected = pct === currentVal;
                var row = document.createElement("div");
                row.className = "birdy-dim-item";
                row.setAttribute("role", "menuitemradio");
                row.setAttribute("aria-checked", isSelected ? "true" : "false");
                row.style.cssText =
                    "display:flex !important;align-items:center !important;justify-content:space-between !important;" +
                    "min-height:98px !important;height:98px !important;border-radius:22px !important;" +
                    "padding:0 36px !important;font-size:28px !important;font-weight:500 !important;" +
                    "font-family:Roboto,'YouTube Sans',sans-serif !important;" +
                    "background:rgba(255,255,255,0.08);color:#f1f1f1;cursor:pointer !important;" +
                    "outline:none !important;box-sizing:border-box !important;flex-shrink:0 !important;" +
                    "transition:background 0.12s,color 0.12s !important;";
                var lbl = document.createElement("span");
                lbl.textContent = pct === 0 ? T("player.dim.off_label", "Off") : (pct + "%");
                row.appendChild(lbl);
                row.appendChild(createDimCheckSvg(isSelected));
                if (isSelected) dimDrawerFocusIdx = idx;
                row.addEventListener("click", function (ev) {
                    halt(ev);
                    setScreenDimLevel(pct);
                    closeDimDrawer();
                });
                list.appendChild(row);
                dimDrawerItems.push(row);
            })(DIM_LEVELS[i], i);
        }

        backdrop.appendChild(drawer);
        root.appendChild(backdrop);
        dimDrawerBackdrop = backdrop;
        updateDimDrawerFocus(dimDrawerFocusIdx);
    }

    function injectDimToggleButton(controls) {
        var targetList = controlTargetList(controls, "BIRDY_DIM_BUTTON");
        if (!targetList) return;
        pushControlButton(targetList, "BIRDY_DIM_BUTTON", "HISTORY", dimText(), "Screen Dimming Toggle", "Screen Dimming Toggle");
    }

    var dimSettingsRowFocused = false;
    var dimSettingsLastNativeBtn = null;

    function isPlayerSettingsMenuPanel(panel) {
        if (!panel || !panel.textContent) return false;
        if (panel.closest && panel.closest("#birdytv-settings-hub, #birdy-dim-drawer, #birdy-custom-speed-drawer")) return false;
        var txt = panel.textContent;
        if (txt.length > 2500) return false;
        var hits = 0;
        if (/(Quality|Calidad|Qualit[eé]|الجودة|\u041a\u0430\u0447\u0435\u0441\u0442\u0432\u043e)/i.test(txt)) hits++;
        if (/(Captions|Subtitles|Subt[ií]tulos|Sous-titres|الترجمة|\u0421\u0443\u0431\u0442\u0438\u0442\u0440\u044b)/i.test(txt)) hits++;
        if (/(Speed|Playback speed|Velocidad|Vitesse|السرعة|\u0421\u043a\u043e\u0440\u043e\u0441\u0442\u044c)/i.test(txt)) hits++;
        if (/(Audio|Pista de audio|Piste audio|الصوت|\u0410\u0443\u0434\u0438\u043e|\u0417\u0432\u0443\u043a)/i.test(txt)) hits++;
        if (/(Stats for nerds|Estad[ií]sticas|Statistiques|إحصاءات|\u0421\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043a\u0430)/i.test(txt)) hits++;
        return hits >= 2;
    }

    function updateDimSettingsRowVisual() {
        var row = typeof document !== "undefined" ? document.getElementById("birdy-dim-settings-row") : null;
        if (!row) {
            dimSettingsRowFocused = false;
            return;
        }
        var sub = row.querySelector("[data-birdy-dim-sub]");
        if (sub) {
            sub.textContent = dimActive ? (sessionDimLevel + "%") : T("player.dim.off_label", "Off");
        }
        row.style.background = dimSettingsRowFocused ? "#ffffff" : "rgba(255,255,255,0.1)";
        row.style.color = dimSettingsRowFocused ? "#0f0f0f" : "#f1f1f1";
        if (sub) sub.style.color = dimSettingsRowFocused ? "#383838" : "rgba(255,255,255,0.65)";
    }

    function injectDimMenuItem(controls) {
        var targetList = controls && Array.isArray(controls.settingActions) ? controls.settingActions : null;
        if (!targetList) return;
        for (var i = 0; i < targetList.length; i++) {
            var br = targetList[i] && targetList[i].button && targetList[i].button.buttonRenderer;
            if (br && br.itemId === "BIRDY_DIM_MENU") return;
        }
        var label = T("player.dim.menu_title", "Screen Dimming");
        targetList.push({
            type: "TRANSPORT_CONTROLS_BUTTON_TYPE_STATS_FOR_NERDS",
            button: {
                buttonRenderer: {
                    itemId: "BIRDY_DIM_MENU",
                    icon: { iconType: "DARK_MODE" },
                    text: { runs: [{ text: label }] },
                    tooltip: label,
                    accessibility: { label: "Screen Dimming Menu" },
                    accessibilityData: { accessibilityData: { label: "Screen Dimming Menu" } }
                }
            }
        });
        youtv.report("dim: injected native settingActions item (STATS_FOR_NERDS slot)");
    }

    function syncDimInsideSettingsMenu() {
        if (typeof document === "undefined" || document.hidden) return;
        // Nothing to decorate unless the Screen Dimming menu entry is enabled (the old poll checked
        // this too, but focus and key handlers did not and walked every button on screen).
        if (!playerFeature || !playerFeature.enabled() || !playerFeature.settings.get("show_dim_menu")) return;
        var hash = (typeof location !== "undefined" && location.hash) ? location.hash : "";
        if (hash && hash.indexOf("watch") === -1) return;
        ensureCtrlUiSheet();
        var label = T("player.dim.menu_title", "Screen Dimming").toLowerCase();
        var valText = (dimActive ? (sessionDimLevel + "%") : T("player.dim.off_label", "Off")) + "  ›";
        var btns = document.querySelectorAll("ytlr-button, ytlr-button-renderer, ytlr-menu-item-renderer, [aria-label='Screen Dimming Menu']");
        for (var i = 0; i < btns.length; i++) {
            var b = btns[i];
            if (!b) continue;
            var txt = (b.textContent || "").trim().toLowerCase();
            if ((b.getAttribute && b.getAttribute("aria-label") === "Screen Dimming Menu") ||
                (txt && txt.length < 60 && (txt === label || txt.indexOf(label) === 0 || txt.indexOf("screen dimming") === 0))) {
                // The ancestor test is the costly one, and the rows are excluded only if they are the menu row: it is asked of them alone.
                if (b.closest && b.closest("#birdytv-settings-hub, #birdy-dim-drawer, ytlr-transport-controls")) continue;
                if (b.classList) {
                    b.classList.add("birdy-dim-menu-row");
                    b.classList.toggle("birdy-dim-menu-on", !!dimActive);
                    b.classList.toggle("birdy-dim-menu-focused", isNodeFocused(b) || b.classList.contains("focused"));
                }
                b.setAttribute("data-birdy-dim-val", valText);
                // Hide any native trailing checkbox / glyph / icon child on the right side of the row
                try {
                    var bRect = b.getBoundingClientRect ? b.getBoundingClientRect() : null;
                    if (bRect && bRect.width > 120 && b.querySelectorAll) {
                        var kids = b.querySelectorAll("*");
                        for (var k = 0; k < kids.length; k++) {
                            var kid = kids[k];
                            var kt = (kid.textContent || "").trim().toLowerCase();
                            if (kt && (kt.indexOf(label) !== -1 || kt.indexOf("screen dimming") !== -1)) continue;
                            var kr = kid.getBoundingClientRect ? kid.getBoundingClientRect() : null;
                            if (kr && kr.width > 0 && kr.height > 0 && kr.left > bRect.left + bRect.width * 0.55) {
                                kid.style.setProperty("display", "none", "important");
                                kid.style.setProperty("opacity", "0", "important");
                                kid.style.setProperty("visibility", "hidden", "important");
                            }
                        }
                    }
                } catch (eHide) {}
            }
        }
    }

    function isDimToggleElement(el) {
        return hasLabelAbove(el, "Screen Dimming Toggle");
    }

    function isDimMenuElement(el) {
        if (!el) return false;
        if (el.closest && el.closest("#birdytv-settings-hub, #birdy-dim-drawer, #birdy-custom-speed-drawer")) return false;
        var label = T("player.dim.menu_title", "Screen Dimming").toLowerCase();
        var cur = el;
        while (cur && cur !== document.documentElement) {
            if (cur.getAttribute && cur.getAttribute("aria-label") === "Screen Dimming Menu") return true;
            // Lower-casing never shortens a text: a long one is not the label, and is not copied to find that out.
            var raw = trimmedText(cur);
            if (raw && raw.length < 60) {
                var txt = raw.toLowerCase();
                if (txt.length < 60 && (txt === label || txt.indexOf(label) === 0 || txt.indexOf("screen dimming") === 0)) {
                    return true;
                }
            }
            cur = cur.parentElement;
        }
        return false;
    }

    function injectQueueButton(controls) {
        var targetList = controlTargetList(controls, "BIRDY_QUEUE_BUTTON");
        if (!targetList) return;
        pushControlButton(targetList, "BIRDY_QUEUE_BUTTON", "HISTORY", queueText(0), "Video Queue", "Video Queue");
    }

    // ---- Video Chapters (Player Button + Chapters Navigation Drawer) --------------------------
    var currentChaptersVideoId = "";
    var chaptersByVideoId = {};
    var chaptersVideoOrder = [];
    var chaptersDrawerBackdrop = null;
    var chaptersDrawerItems = [];
    var chaptersDrawerFocusIdx = 0;
    var chaptersViewportEl = null;
    var chaptersTrackEl = null;

    function getCurrentPlayingVideoId() {
        try {
            var mp = document.getElementById("movie_player");
            if (mp && typeof mp.getVideoData === "function") {
                var vd = mp.getVideoData();
                if (vd && vd.video_id) return vd.video_id;
            }
        } catch (e) {}
        try {
            var href = String(location.href || "");
            var m = href.match(/[?&#]v=([A-Za-z0-9_-]{11})/);
            if (m && m[1]) return m[1];
        } catch (e2) {}
        return currentChaptersVideoId || "";
    }

    function getActiveVideoChapters() {
        var vid = getCurrentPlayingVideoId();
        if (vid && chaptersByVideoId[vid] && chaptersByVideoId[vid].length) {
            return chaptersByVideoId[vid];
        }
        if (currentChaptersVideoId && chaptersByVideoId[currentChaptersVideoId] && chaptersByVideoId[currentChaptersVideoId].length) {
            return chaptersByVideoId[currentChaptersVideoId];
        }
        return [];
    }

    function storeVideoChapters(vid, list, isOfficial) {
        if (!vid || !Array.isArray(list) || !list.length) return;
        var existing = chaptersByVideoId[vid];
        if (existing && existing.length) {
            var newHasThumbs = list.some(function (c) { return !!c.thumbUrl; });
            var oldHasThumbs = existing.some(function (c) { return !!c.thumbUrl; });
            var oldOfficial = !!existing._official;
            if (oldOfficial && !isOfficial) return;
            if (oldOfficial === !!isOfficial && oldHasThumbs && !newHasThumbs && existing.length >= list.length) return;
            if (oldOfficial === !!isOfficial && !newHasThumbs && existing.length > list.length) return;
        }
        list._official = !!isOfficial;
        chaptersByVideoId[vid] = list;
        if (chaptersVideoOrder.indexOf(vid) === -1) {
            chaptersVideoOrder.push(vid);
            while (chaptersVideoOrder.length > 30) {
                var oldVid = chaptersVideoOrder.shift();
                delete chaptersByVideoId[oldVid];
            }
        }
    }

    function formatChapterTime(sec) {
        var s = Math.max(0, Math.floor(sec || 0));
        var h = Math.floor(s / 3600);
        var m = Math.floor((s % 3600) / 60);
        var r = s % 60;
        var rs = r < 10 ? "0" + r : String(r);
        if (h > 0) {
            return h + ":" + (m < 10 ? "0" + m : String(m)) + ":" + rs;
        }
        return m + ":" + rs;
    }

    function parseTimestampStr(str) {
        if (!str || typeof str !== "string") return -1;
        var m = str.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/);
        if (!m) return -1;
        var h = m[1] ? parseInt(m[1], 10) : 0;
        var min = parseInt(m[2], 10);
        var sec = parseInt(m[3], 10);
        if (min > 59 || sec > 59) return -1;
        return h * 3600 + min * 60 + sec;
    }

    function extractChapterText(obj) {
        if (!obj) return "";
        if (typeof obj === "string") return obj.trim();
        if (typeof obj.simpleText === "string") return obj.simpleText.trim();
        if (Array.isArray(obj.runs)) {
            var out = "";
            for (var i = 0; i < obj.runs.length; i++) {
                if (obj.runs[i] && typeof obj.runs[i].text === "string") out += obj.runs[i].text;
            }
            return out.trim();
        }
        return "";
    }

    function pickChapterThumb(thumbObj) {
        if (!thumbObj || !Array.isArray(thumbObj.thumbnails) || !thumbObj.thumbnails.length) return "";
        var best = thumbObj.thumbnails[thumbObj.thumbnails.length - 1];
        for (var i = 0; i < thumbObj.thumbnails.length; i++) {
            var t = thumbObj.thumbnails[i];
            if (t && t.url && t.width >= 120 && t.width <= 360) { best = t; break; }
        }
        return (best && typeof best.url === "string") ? best.url : "";
    }

    function parseChaptersFromDescription(desc) {
        if (!desc || typeof desc !== "string") return [];
        var lines = desc.split(/\r?\n/);
        var found = [];
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line || line.length > 220) continue;
            var m1 = line.match(/^(?:[-•*[\]()]*\s*)?((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\s*[\])\-–—:|]+\s*|\s+)(.+)$/);
            var m2 = !m1 ? line.match(/^(.+?)(?:\s*[-–—:|]+\s*|\s+)[\[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?$/) : null;
            var tsStr = m1 ? m1[1] : (m2 ? m2[2] : "");
            var title = m1 ? m1[2] : (m2 ? m2[1] : "");
            var sec = parseTimestampStr(tsStr);
            if (sec >= 0 && title) {
                title = title.replace(/^[-–—:|•*\s]+|[-–—:|•*\s]+$/g, "").trim();
                if (title.length > 0) {
                    found.push({ title: title, timeSec: sec, timeLabel: formatChapterTime(sec), thumbUrl: "" });
                }
            }
        }
        if (found.length < 2) return [];
        return normalizeChaptersList(found);
    }

    function normalizeChaptersList(list) {
        if (!Array.isArray(list) || !list.length) return [];
        list.sort(function (a, b) { return a.timeSec - b.timeSec; });
        var out = [];
        var seen = {};
        for (var i = 0; i < list.length; i++) {
            var c = list[i];
            var key = Math.floor(c.timeSec);
            if (seen[key]) continue;
            seen[key] = true;
            out.push({
                title: c.title || formatChapterTime(c.timeSec),
                timeSec: c.timeSec,
                timeLabel: c.timeLabel || formatChapterTime(c.timeSec),
                thumbUrl: c.thumbUrl || ""
            });
        }
        return out;
    }

    // What a response must name to hold chapters: the chapter renderers and marker lists, or a description to read
    // them from. Most responses (feeds, search) name none of these, and walking their whole tree found nothing.
    var CHAPTER_MARKERS = ["chapterRenderer", "macroMarkersList", "attributedDescription", "shortDescription"];

    function extractChaptersFromResponse(response, text) {
        if (!response || typeof response !== "object") return;
        var vid = (response.videoDetails && response.videoDetails.videoId) ||
            (response.playerResponse && response.playerResponse.videoDetails && response.playerResponse.videoDetails.videoId) ||
            (response.currentVideoEndpoint && response.currentVideoEndpoint.watchEndpoint && response.currentVideoEndpoint.watchEndpoint.videoId) ||
            "";
        if (vid) currentChaptersVideoId = vid;
        if (!youtv.mentions(text, CHAPTER_MARKERS)) return;
        if (!vid) vid = getCurrentPlayingVideoId();
        var collected = [];
        var descFallback = "";
        var walk = function (node, depth) {
            if (!node || typeof node !== "object" || depth > 18) return;
            if (Array.isArray(node)) {
                for (var i = 0; i < node.length; i++) walk(node[i], depth + 1);
                return;
            }
            if (node.chapterRenderer && typeof node.chapterRenderer === "object") {
                var cr = node.chapterRenderer;
                var ms = parseInt(cr.timeRangeStartMillis, 10);
                if (!isNaN(ms) && ms >= 0) {
                    var sec = Math.floor(ms / 1000);
                    collected.push({
                        title: extractChapterText(cr.title) || formatChapterTime(sec),
                        timeSec: sec,
                        timeLabel: formatChapterTime(sec),
                        thumbUrl: pickChapterThumb(cr.thumbnail || cr.thumbnailDetails)
                    });
                }
                return;
            }
            if (node.macroMarkersListItemRenderer && typeof node.macroMarkersListItemRenderer === "object") {
                var mr = node.macroMarkersListItemRenderer;
                var startSec = mr.onTap && mr.onTap.watchEndpoint && typeof mr.onTap.watchEndpoint.startTimeSeconds === "number"
                    ? mr.onTap.watchEndpoint.startTimeSeconds
                    : parseTimestampStr(extractChapterText(mr.timeDescription));
                if (startSec >= 0) {
                    collected.push({
                        title: extractChapterText(mr.title) || formatChapterTime(startSec),
                        timeSec: startSec,
                        timeLabel: extractChapterText(mr.timeDescription) || formatChapterTime(startSec),
                        thumbUrl: pickChapterThumb(mr.thumbnail || mr.thumbnailDetails)
                    });
                }
                return;
            }
            if (node.macroMarkersListEntity && typeof node.macroMarkersListEntity === "object") {
                var ml = node.macroMarkersListEntity.markersList;
                if (ml && Array.isArray(ml.markers)) {
                    var mType = String(ml.markerType || "");
                    if (!/HEATMAP|KEY_MOMENT/i.test(mType)) {
                        for (var mi = 0; mi < ml.markers.length; mi++) {
                            var mk = ml.markers[mi];
                            if (!mk || typeof mk !== "object") continue;
                            var mkTitle = extractChapterText(mk.title);
                            var mkMs = parseInt(mk.startMillis, 10);
                            if (mkTitle && !isNaN(mkMs) && mkMs >= 0) {
                                var mkSec = Math.floor(mkMs / 1000);
                                collected.push({
                                    title: mkTitle,
                                    timeSec: mkSec,
                                    timeLabel: formatChapterTime(mkSec),
                                    thumbUrl: pickChapterThumb(mk.thumbnailDetails || mk.thumbnail)
                                });
                            }
                        }
                    }
                }
                return;
            }
            if (!descFallback && node.attributedDescription && typeof node.attributedDescription.content === "string" &&
                node.attributedDescription.content.length > 20) {
                descFallback = node.attributedDescription.content;
            }
            var keys = Object.keys(node);
            for (var k = 0; k < keys.length; k++) {
                var key = keys[k];
                if (key === "streamingData" || key === "formats" || key === "adaptiveFormats" ||
                    key === "responseContext" || key === "trackingParams" || key === "loggingDirectives" ||
                    key === "storyboardSpec" || key === "captions") continue;
                var v = node[key];
                if (v && typeof v === "object") walk(v, depth + 1);
            }
        };
        if (response.frameworkUpdates) walk(response.frameworkUpdates, 0);
        if (response.playerOverlays) walk(response.playerOverlays, 0);
        if (response.engagementPanels) walk(response.engagementPanels, 0);
        if (response.transportControls) walk(response.transportControls, 0);
        if (response.onResponseReceivedEndpoints) walk(response.onResponseReceivedEndpoints, 0);
        if (response.contents && !collected.length) walk(response.contents, 0);

        if (collected.length > 0 && vid) {
            var norm = normalizeChaptersList(collected);
            if (norm.length > 0) {
                storeVideoChapters(vid, norm, true);
                return;
            }
        }
        var desc = (response.videoDetails && response.videoDetails.shortDescription) ||
            (response.playerResponse && response.playerResponse.videoDetails && response.playerResponse.videoDetails.shortDescription) ||
            descFallback || "";
        if (desc && vid) {
            var fromDesc = parseChaptersFromDescription(desc);
            if (fromDesc.length >= 2) {
                storeVideoChapters(vid, fromDesc, false);
            }
        }
    }

    function injectChaptersButton(controls) {
        var targetList = controlTargetList(controls, "BIRDY_CHAPTERS_BUTTON");
        if (!targetList) return;
        pushControlButton(targetList, "BIRDY_CHAPTERS_BUTTON", "HISTORY", chaptersText(), "Chapters", "Video Chapters");
    }

    function getActiveChapterIndex(chapters) {
        if (!chapters || !chapters.length) return 0;
        var curSec = 0;
        try {
            var v = document.querySelector("video");
            if (v && typeof v.currentTime === "number" && isFinite(v.currentTime)) curSec = v.currentTime;
        } catch (e) {}
        var activeIdx = 0;
        for (var i = 0; i < chapters.length; i++) {
            if (chapters[i].timeSec <= curSec + 0.5) activeIdx = i;
        }
        return activeIdx;
    }

    function scrollChapterItemIntoView(idx) {
        if (!chaptersViewportEl || !chaptersTrackEl || !chaptersDrawerItems[idx]) return;
        var el = chaptersDrawerItems[idx];
        var viewH = chaptersViewportEl.clientHeight;
        if (!viewH) return;
        var totalH = chaptersTrackEl.scrollHeight || chaptersTrackEl.offsetHeight || 0;
        var maxY = Math.max(0, totalH - viewH);
        if (idx === 0) {
            chaptersTrackEl._scrollY = 0;
            chaptersTrackEl.style.transform = "translateY(0px)";
            return;
        }
        var elTop = el.offsetTop;
        var elBottom = elTop + el.offsetHeight;
        var curY = chaptersTrackEl._scrollY || 0;
        var pad = 28;
        var nextY = curY;
        if (elTop - pad < curY) {
            nextY = Math.max(0, elTop - pad);
        } else if (elBottom + pad > curY + viewH) {
            nextY = Math.min(maxY, elBottom + pad - viewH);
        }
        if (nextY > maxY) nextY = maxY;
        if (nextY < 0) nextY = 0;
        chaptersTrackEl._scrollY = nextY;
        chaptersTrackEl.style.transform = "translateY(-" + Math.round(nextY) + "px)";
    }

    function updateChaptersDrawerFocus(idx) {
        if (!chaptersDrawerItems.length) return;
        if (idx < 0) idx = 0;
        if (idx >= chaptersDrawerItems.length) idx = chaptersDrawerItems.length - 1;
        chaptersDrawerFocusIdx = idx;
        for (var i = 0; i < chaptersDrawerItems.length; i++) {
            var item = chaptersDrawerItems[i];
            var isFoc = i === idx;
            item.style.background = isFoc ? "#ffffff" : "rgba(255,255,255,0.08)";
            item.style.color = isFoc ? "#0f0f0f" : "#f1f1f1";
            item.style.transform = isFoc ? "scale(1.015)" : "scale(1)";
            var ts = item.querySelector("[data-birdy-ch-ts]");
            if (ts) {
                ts.style.background = isFoc ? "rgba(0,0,0,0.14)" : "rgba(255,255,255,0.14)";
                ts.style.color = isFoc ? "#0f0f0f" : "#d0d0d0";
            }
            var nowBadge = item.querySelector("[data-birdy-ch-now]");
            if (nowBadge) {
                nowBadge.style.background = isFoc ? "#cc0000" : "rgba(255,255,255,0.22)";
                nowBadge.style.color = "#ffffff";
            }
        }
        scrollChapterItemIntoView(idx);
    }

    function closeChaptersDrawer() {
        var bd = chaptersDrawerBackdrop;
        var dr = document.getElementById("birdy-chapters-drawer");
        chaptersDrawerBackdrop = null;
        chaptersDrawerItems = [];
        chaptersViewportEl = null;
        chaptersTrackEl = null;
        try {
            if (bd) {
                bd.classList.add("closing");
                if (dr) dr.classList.add("closing");
                setTimeout(function () {
                    try { if (bd.parentNode) bd.parentNode.removeChild(bd); } catch (e0) {}
                }, 220);
            }
        } catch (e) {
            try { if (bd && bd.parentNode) bd.parentNode.removeChild(bd); } catch (e1) {}
        }
    }

    function jumpToChapter(ch) {
        if (!ch) return;
        var seeked = false;
        try {
            var mp = document.getElementById("movie_player");
            if (mp && typeof mp.seekTo === "function") {
                mp.seekTo(ch.timeSec, true);
                seeked = true;
            }
        } catch (e0) {}
        try {
            var v = document.querySelector("video");
            if (v) {
                if (!seeked) v.currentTime = ch.timeSec;
                if (v.paused && typeof v.play === "function") {
                    try { v.play(); } catch (ePlay) {}
                }
            }
        } catch (e) {}
        closeChaptersDrawer();
        showPlayerToast(ch.title + " (" + ch.timeLabel + ")");
    }

    var activeChaptersList = [];

    function openChaptersDrawer() {
        if (typeof document === "undefined") return;
        var chapters = getActiveVideoChapters();
        if (!chapters || !chapters.length) {
            showPlayerToast(T("player.chapters.none", "No chapters in this video"));
            return;
        }
        activeChaptersList = chapters;
        if (chaptersDrawerBackdrop && chaptersDrawerBackdrop.parentNode) {
            try { chaptersDrawerBackdrop.parentNode.removeChild(chaptersDrawerBackdrop); } catch (e0) {}
            chaptersDrawerBackdrop = null;
            chaptersDrawerItems = [];
        }
        var root = document.body || document.documentElement;
        if (!root) return;
        ensureCtrlUiSheet();

        var backdrop = document.createElement("div");
        backdrop.id = "birdy-chapters-drawer-backdrop";
        backdrop.className = "birdy-dim-backdrop";
        backdrop.style.cssText =
            "position:fixed !important;inset:0 !important;z-index:2147483645 !important;" +
            "background:rgba(0,0,0,0.45) !important;display:flex !important;" +
            "justify-content:flex-end !important;align-items:stretch !important;";
        backdrop.addEventListener("click", function (ev) {
            if (ev.target === backdrop) closeChaptersDrawer();
        });

        var drawer = document.createElement("div");
        drawer.id = "birdy-chapters-drawer";
        drawer.className = "birdy-dim-drawer";
        drawer.setAttribute("data-birdy-drawer", "true");
        drawer.setAttribute("role", "dialog");
        drawer.setAttribute("aria-modal", "true");
        drawer.setAttribute("aria-label", T("player.chapters.title", "Chapters"));
        drawer.style.cssText =
            "position:fixed !important;top:0 !important;right:0 !important;width:720px !important;" +
            "height:100vh !important;background:#0f0f0f !important;" +
            "box-shadow:-16px 0 60px rgba(0,0,0,0.95) !important;z-index:2147483647 !important;" +
            "padding:40px 36px 28px 36px !important;box-sizing:border-box !important;" +
            "display:flex !important;flex-direction:column !important;outline:none !important;";

        var header = document.createElement("div");
        header.style.cssText =
            "display:flex !important;align-items:baseline !important;justify-content:space-between !important;" +
            "margin-bottom:24px !important;padding:0 4px !important;flex-shrink:0 !important;";
        var title = document.createElement("div");
        title.textContent = T("player.chapters.title", "Chapters");
        title.style.cssText =
            "font-size:38px !important;font-weight:700 !important;color:#ffffff !important;" +
            "font-family:Roboto,'YouTube Sans',sans-serif !important;";
        var countLbl = document.createElement("div");
        countLbl.textContent = String(chapters.length);
        countLbl.style.cssText =
            "font-size:22px !important;font-weight:600 !important;color:rgba(255,255,255,0.6) !important;" +
            "background:rgba(255,255,255,0.1) !important;padding:4px 14px !important;border-radius:999px !important;" +
            "font-family:Roboto,'YouTube Sans',sans-serif !important;";
        header.appendChild(title);
        header.appendChild(countLbl);
        drawer.appendChild(header);

        var viewport = document.createElement("div");
        viewport.id = "birdy-chapters-viewport";
        viewport.style.cssText =
            "position:relative !important;flex:1 !important;min-height:0 !important;" +
            "height:calc(100vh - 136px) !important;overflow:hidden !important;outline:none !important;";

        var list = document.createElement("div");
        list.id = "birdy-chapters-list";
        list.setAttribute("role", "menu");
        list.style.cssText =
            "position:relative !important;display:flex !important;flex-direction:column !important;gap:12px !important;" +
            "outline:none !important;padding:4px 4px 28px 4px !important;" +
            "transition:transform 0.16s ease-out !important;will-change:transform !important;";
        list._scrollY = 0;
        viewport.appendChild(list);
        drawer.appendChild(viewport);
        chaptersViewportEl = viewport;
        chaptersTrackEl = list;

        var activeIdx = getActiveChapterIndex(chapters);
        chaptersDrawerItems = [];
        chaptersDrawerFocusIdx = activeIdx;

        for (var i = 0; i < chapters.length; i++) {
            (function (ch, idx) {
                var isPlaying = idx === activeIdx;
                var row = document.createElement("div");
                row.className = "birdy-chapter-item";
                row.setAttribute("role", "menuitem");
                row.style.cssText =
                    "display:flex !important;align-items:center !important;gap:18px !important;" +
                    "min-height:92px !important;border-radius:20px !important;" +
                    "padding:14px 22px !important;font-family:Roboto,'YouTube Sans',sans-serif !important;" +
                    "background:rgba(255,255,255,0.08);color:#f1f1f1;cursor:pointer !important;" +
                    "outline:none !important;box-sizing:border-box !important;flex-shrink:0 !important;" +
                    "transition:background 0.12s,color 0.12s,transform 0.12s !important;";

                if (ch.thumbUrl) {
                    var img = document.createElement("img");
                    img.src = ch.thumbUrl;
                    img.alt = "";
                    img.style.cssText =
                        "width:112px !important;height:63px !important;border-radius:10px !important;" +
                        "object-fit:cover !important;flex-shrink:0 !important;background:#1f1f1f !important;";
                    row.appendChild(img);
                }

                var info = document.createElement("div");
                info.style.cssText =
                    "display:flex !important;flex-direction:column !important;gap:6px !important;" +
                    "min-width:0 !important;flex:1 !important;";

                var chTitle = document.createElement("div");
                chTitle.textContent = ch.title;
                chTitle.style.cssText =
                    "font-size:24px !important;font-weight:600 !important;line-height:1.25 !important;" +
                    "display:-webkit-box !important;-webkit-box-orient:vertical !important;-webkit-line-clamp:2 !important;" +
                    "overflow:hidden !important;text-overflow:ellipsis !important;";
                info.appendChild(chTitle);

                var meta = document.createElement("div");
                meta.style.cssText = "display:flex !important;align-items:center !important;gap:10px !important;";
                var ts = document.createElement("span");
                ts.setAttribute("data-birdy-ch-ts", "1");
                ts.textContent = ch.timeLabel;
                ts.style.cssText =
                    "font-size:18px !important;font-weight:600 !important;padding:2px 10px !important;" +
                    "border-radius:8px !important;background:rgba(255,255,255,0.14);color:#d0d0d0;";
                meta.appendChild(ts);

                if (isPlaying) {
                    var now = document.createElement("span");
                    now.setAttribute("data-birdy-ch-now", "1");
                    now.textContent = T("player.chapters.playing", "Now playing");
                    now.style.cssText =
                        "font-size:16px !important;font-weight:700 !important;padding:2px 10px !important;" +
                        "border-radius:8px !important;background:rgba(255,255,255,0.22);color:#ffffff;";
                    meta.appendChild(now);
                }
                info.appendChild(meta);
                row.appendChild(info);

                row.addEventListener("click", function (ev) {
                    halt(ev);
                    jumpToChapter(ch);
                });
                list.appendChild(row);
                chaptersDrawerItems.push(row);
            })(chapters[i], i);
        }

        backdrop.appendChild(drawer);
        root.appendChild(backdrop);
        chaptersDrawerBackdrop = backdrop;
        updateChaptersDrawerFocus(chaptersDrawerFocusIdx);
        if (typeof requestAnimationFrame === "function") {
            requestAnimationFrame(function () { scrollChapterItemIntoView(chaptersDrawerFocusIdx); });
        }
    }

    // ---- Subscriptions Channels Search (Native Search Bar Entry + Built-in TV Keyboard) -------
    var SUB_CHANNELS_CACHE_KEY = "yt.leanback.default::BIRDY_SUB_CHANNELS_CACHE_V2";
    var subChannelsById = {};
    var subChannelsSaveTimer = null;
    var subSearchBackdrop = null;
    var subSearchQueryEl = null;
    var subSearchViewport = null;
    var subSearchTrack = null;
    var subSearchCountEl = null;
    var subSearchItems = [];
    var subSearchFiltered = [];
    var subSearchQuery = "";
    var subSearchActive = false; // false = preview over skeleton while Search tab focused; true = typing/browsing inside Search UI
    var subSearchMode = "kb"; // "kb" | "list"
    var subSearchKbNums = false;
    var subSearchKbRow = 0;
    var subSearchKbCol = 0;
    var subSearchKbGridEl = null;
    var subSearchKbBtns = [];
    var subSearchFocusIdx = 0;

    function extractChannelIdFromParams(params) {
        if (!params || typeof params !== "string") return "";
        try {
            var norm = decodeURIComponent(params).replace(/-/g, "+").replace(/_/g, "/");
            while (norm.length % 4) norm += "=";
            if (typeof atob === "function") {
                var bin = atob(norm);
                var m = bin.match(/UC[A-Za-z0-9_-]{22}/);
                if (m && m[0]) return m[0];
            }
        } catch (e) {}
        return "";
    }

    (function loadCachedSubChannels() {
        try {
            if (typeof localStorage === "undefined") return;
            var raw = localStorage.getItem(SUB_CHANNELS_CACHE_KEY);
            if (!raw) return;
            var arr = JSON.parse(raw);
            if (Array.isArray(arr)) {
                for (var i = 0; i < arr.length; i++) {
                    var c = arr[i];
                    if (c && c.browseId && c.title) {
                        // The key the entry had when it was read: a tab without a channel id of its own (the id could
                        // not be taken from its address) is kept by its title, not under "FEsubscriptions" where all
                        // of them would be one entry and its params, the only way to open it, would be lost.
                        var cKey = isChannelBrowseId(c.browseId) ? c.browseId : ("subtab:" + String(c.title).trim().toLowerCase());
                        var cached = { browseId: c.browseId, title: c.title, thumbUrl: c.thumbUrl || "" };
                        if (typeof c.params === "string" && c.params) cached.params = c.params;
                        subChannelsById[cKey] = cached;
                    }
                }
            }
        } catch (e) {}
    })();

    function scheduleSaveSubChannels() {
        if (subChannelsSaveTimer || typeof setTimeout !== "function") return;
        subChannelsSaveTimer = setTimeout(function () {
            subChannelsSaveTimer = null;
            try {
                if (typeof localStorage === "undefined") return;
                var keys = Object.keys(subChannelsById);
                var list = [];
                for (var i = 0; i < keys.length && i < 400; i++) {
                    list.push(subChannelsById[keys[i]]);
                }
                localStorage.setItem(SUB_CHANNELS_CACHE_KEY, JSON.stringify(list));
            } catch (e) {}
        }, 600);
    }

    function isChannelBrowseId(id) {
        return typeof id === "string" && /^UC[A-Za-z0-9_-]{20,}$/.test(id);
    }

    function isOnSubscriptionsSurface() {
        try {
            var h = String((typeof location !== "undefined" && location.href) || "");
            return /FEsubscriptions/i.test(h);
        } catch (e) {
            return false;
        }
    }

    function getItemChannelBrowseId(item) {
        if (!item || typeof item !== "object") return "";
        var r = item.tileRenderer || item.gridChannelRenderer || item.channelRenderer ||
            item.compactChannelRenderer || item.pivotChannelRenderer || item.guideEntryRenderer ||
            item.lockupViewModel || item;
        if (!r || typeof r !== "object") return "";
        var id = (r.onSelectCommand && r.onSelectCommand.browseEndpoint && r.onSelectCommand.browseEndpoint.browseId) ||
            (r.navigationEndpoint && r.navigationEndpoint.browseEndpoint && r.navigationEndpoint.browseEndpoint.browseId) ||
            (r.rendererContext && r.rendererContext.commandContext && r.rendererContext.commandContext.onTap &&
                r.rendererContext.commandContext.onTap.innertubeCommand &&
                r.rendererContext.commandContext.onTap.innertubeCommand.browseEndpoint &&
                r.rendererContext.commandContext.onTap.innertubeCommand.browseEndpoint.browseId) ||
            "";
        return isChannelBrowseId(id) ? id : "";
    }

    function extractChannelEntry(item) {
        if (!item || typeof item !== "object") return null;
        var r = item.tileRenderer || item.gridChannelRenderer || item.channelRenderer ||
            item.compactChannelRenderer || item.pivotChannelRenderer || item.guideEntryRenderer ||
            item.lockupViewModel;
        if (!r || typeof r !== "object") return null;
        var bid = getItemChannelBrowseId(item);
        if (!bid) return null;
        var title = "";
        if (item.tileRenderer) {
            title = extractChapterText(r.metadata && r.metadata.tileMetadataRenderer && r.metadata.tileMetadataRenderer.title) ||
                extractChapterText(r.title);
        } else if (item.lockupViewModel) {
            title = (r.metadata && r.metadata.lockupMetadataViewModel && r.metadata.lockupMetadataViewModel.title &&
                r.metadata.lockupMetadataViewModel.title.content) || "";
        } else {
            title = extractChapterText(r.formattedTitle || r.title);
        }
        if (!title) {
            title = (r.accessibility && r.accessibility.accessibilityData && r.accessibility.accessibilityData.label) ||
                (r.accessibility && r.accessibility.label) || "";
        }
        title = String(title || "").trim();
        if (!title || title === "Search subscribed channels") return null;
        var thumbObj = (r.header && r.header.tileHeaderRenderer && (r.header.tileHeaderRenderer.thumbnail || r.header.tileHeaderRenderer.avatar)) ||
            r.thumbnail || r.avatar ||
            (r.contentImage && r.contentImage.collectionThumbnailViewModel && r.contentImage.collectionThumbnailViewModel.primaryThumbnail &&
                r.contentImage.collectionThumbnailViewModel.primaryThumbnail.thumbnailViewModel &&
                r.contentImage.collectionThumbnailViewModel.primaryThumbnail.thumbnailViewModel.image);
        var thumbUrl = pickChapterThumb(thumbObj);
        return { browseId: bid, title: title, thumbUrl: thumbUrl };
    }

    function extractTabChannelEntry(tabItem) {
        var tr = tabItem && tabItem.tabRenderer;
        if (!tr || tr.birdySubSearch) return null;
        var title = typeof tr.title === "string" ? tr.title.trim() : extractChapterText(tr.title);
        if (!title) return null;
        var ep = (tr.endpoint && tr.endpoint.browseEndpoint) ||
            (tr.navigationEndpoint && tr.navigationEndpoint.browseEndpoint) || null;
        var tabId = typeof tr.tabIdentifier === "string" ? tr.tabIdentifier : "";
        var epBid = ep && typeof ep.browseId === "string" ? ep.browseId : "";
        var params = ep && typeof ep.params === "string" ? ep.params : "";
        var thumbUrl = pickChapterThumb(tr.thumbnail);
        // The id inside the params (base64 + a pattern match) is looked for only when neither of the two plain ones is a channel id.
        var browseId = isChannelBrowseId(epBid) ? epBid : (isChannelBrowseId(tabId) ? tabId : "");
        if (!browseId) {
            var fromParams = extractChannelIdFromParams(params);
            if (isChannelBrowseId(fromParams)) browseId = fromParams;
        }
        if (!browseId && !(thumbUrl && epBid === "FEsubscriptions" && params)) return null;
        var key = browseId || ("subtab:" + title.toLowerCase());
        return {
            key: key,
            browseId: browseId || epBid,
            params: params,
            title: title,
            thumbUrl: thumbUrl
        };
    }

    function makeSubSearchTabEntry(sampleTab) {
        try {
            // The copy is made without the tab's page (content): it is thrown away below, and on the tab that is open
            // it holds the whole grid of videos, which was serialized and parsed again for nothing.
            var shallow = sampleTab;
            var srcTr = sampleTab && sampleTab.tabRenderer;
            if (srcTr && typeof srcTr === "object" && srcTr.content) {
                var trCopy = {};
                var trKeys = Object.keys(srcTr);
                for (var tk = 0; tk < trKeys.length; tk++) {
                    if (trKeys[tk] !== "content") trCopy[trKeys[tk]] = srcTr[trKeys[tk]];
                }
                shallow = {};
                var tabKeys = Object.keys(sampleTab);
                for (var sk = 0; sk < tabKeys.length; sk++) shallow[tabKeys[sk]] = sampleTab[tabKeys[sk]];
                shallow.tabRenderer = trCopy;
            }
            var clone = JSON.parse(JSON.stringify(shallow));
            var tr = clone.tabRenderer;
            if (!tr) return null;
            var label = T("subs.search.button", "Search channels");
            tr.birdySubSearch = true;
            tr.selected = false;
            tr.tabIdentifier = "BIRDY_SUB_SEARCH_TAB";
            tr.title = label;
            if (tr.endpoint) tr.endpoint = {};
            if (tr.navigationEndpoint) tr.navigationEndpoint = {};
            if (tr.content) delete tr.content;
            if (tr.presentationStyle) delete tr.presentationStyle;
            if (tr.thumbnail) delete tr.thumbnail;
            tr.icon = { iconType: "SEARCH" };
            tr.accessibility = { label: "Search subscribed channels", accessibilityData: { label: "Search subscribed channels" } };
            tr.accessibilityData = { accessibilityData: { label: "Search subscribed channels" } };
            return clone;
        } catch (e) {
            return null;
        }
    }

    function processSubscriptionsResponse(response, injectEnabled, text) {
        if (!response || typeof response !== "object") return;
        var hasGuide = Array.isArray(response.items);
        var onSubs = isOnSubscriptionsSurface();
        // The actions are serialized only when the response text names the Subscriptions page at all.
        if (!onSubs && response.onResponseReceivedActions && (!text || text.indexOf("FEsubscriptions") !== -1)) {
            try {
                if (JSON.stringify(response.onResponseReceivedActions).indexOf("FEsubscriptions") !== -1) onSubs = true;
            } catch (e) {}
        }
        var hasTvSecNav = !!(response.contents &&
            response.contents.tvBrowseRenderer &&
            response.contents.tvBrowseRenderer.content &&
            response.contents.tvBrowseRenderer.content.tvSecondaryNavRenderer);
        if (!hasGuide && !onSubs && !hasTvSecNav) return;

        var addedAny = false;
        var walk = function (node, depth) {
            if (!node || typeof node !== "object" || depth > 16) return;
            if (Array.isArray(node)) {
                if (onSubs && node.length >= 2) {
                    for (var ci = 0; ci < node.length; ci++) {
                        var it = node[ci];
                        if (!it || typeof it !== "object") continue;
                        var entry = extractChannelEntry(it);
                        if (entry) {
                            var prev = subChannelsById[entry.browseId];
                            if (!prev || (!prev.thumbUrl && entry.thumbUrl) || prev.title !== entry.title) {
                                subChannelsById[entry.browseId] = entry;
                                addedAny = true;
                            }
                        }
                    }
                }
                for (var i = 0; i < node.length; i++) walk(node[i], depth + 1);
                return;
            }
            if (node.tvSecondaryNavSectionRenderer && Array.isArray(node.tvSecondaryNavSectionRenderer.tabs)) {
                var tabs = node.tvSecondaryNavSectionRenderer.tabs;
                var chTabCount = 0;
                var hasSearchTab = false;
                var sampleTab = null;
                for (var ti = 0; ti < tabs.length; ti++) {
                    var tb = tabs[ti];
                    if (tb && tb.tabRenderer && tb.tabRenderer.birdySubSearch) hasSearchTab = true;
                    var chTab = extractTabChannelEntry(tb);
                    if (chTab) {
                        chTabCount++;
                        if (!sampleTab) sampleTab = tb;
                        var prevT = subChannelsById[chTab.key];
                        if (!prevT || (!prevT.thumbUrl && chTab.thumbUrl) || prevT.title !== chTab.title) {
                            subChannelsById[chTab.key] = {
                                browseId: chTab.browseId,
                                params: chTab.params || "",
                                title: chTab.title,
                                thumbUrl: chTab.thumbUrl || ""
                            };
                            addedAny = true;
                        }
                    }
                }
                if (injectEnabled && !hasSearchTab && chTabCount >= 2 && sampleTab) {
                    var iconTemplate = (tabs[0] && tabs[0].tabRenderer && tabs[0].tabRenderer.icon) ? tabs[0] : sampleTab;
                    var searchTab = makeSubSearchTabEntry(iconTemplate);
                    if (searchTab) tabs.unshift(searchTab);
                }
            }
            if (node.guideEntryRenderer) {
                var gEntry = extractChannelEntry(node);
                if (gEntry) {
                    var gPrev = subChannelsById[gEntry.browseId];
                    if (!gPrev || (!gPrev.thumbUrl && gEntry.thumbUrl) || gPrev.title !== gEntry.title) {
                        subChannelsById[gEntry.browseId] = gEntry;
                        addedAny = true;
                    }
                }
                return;
            }
            var keys = Object.keys(node);
            for (var k = 0; k < keys.length; k++) {
                var key = keys[k];
                if (key === "streamingData" || key === "formats" || key === "adaptiveFormats" ||
                    key === "responseContext" || key === "trackingParams" || key === "loggingDirectives") continue;
                var v = node[key];
                if (v && typeof v === "object") walk(v, depth + 1);
            }
        };
        if (hasGuide) walk(response.items, 0);
        if (onSubs || hasTvSecNav) {
            if (response.header) walk(response.header, 0);
            if (response.contents) walk(response.contents, 0);
            if (response.onResponseReceivedActions) walk(response.onResponseReceivedActions, 0);
        }
        if (addedAny) scheduleSaveSubChannels();
    }

    function getSortedSubChannels(query) {
        var q = String(query || "").trim().toLowerCase();
        var keys = Object.keys(subChannelsById);
        var list = [];
        for (var i = 0; i < keys.length; i++) {
            var ch = subChannelsById[keys[i]];
            if (!ch || !ch.title) continue;
            if (!q || ch.title.toLowerCase().indexOf(q) !== -1) {
                list.push(ch);
            }
        }
        list.sort(function (a, b) {
            if (q) {
                var aStarts = a.title.toLowerCase().indexOf(q) === 0 ? 0 : 1;
                var bStarts = b.title.toLowerCase().indexOf(q) === 0 ? 0 : 1;
                if (aStarts !== bStarts) return aStarts - bStarts;
            }
            return a.title.localeCompare(b.title);
        });
        return list;
    }

    function scrollSubSearchItemIntoView(idx) {
        if (!subSearchViewport || !subSearchTrack || !subSearchItems[idx]) return;
        var el = subSearchItems[idx];
        var viewH = subSearchViewport.clientHeight;
        if (!viewH) return;
        var totalH = subSearchTrack.scrollHeight || subSearchTrack.offsetHeight || 0;
        var maxY = Math.max(0, totalH - viewH);
        if (idx === 0) {
            subSearchTrack._scrollY = 0;
            subSearchTrack.style.transform = "translateY(0px)";
            return;
        }
        var elTop = el.offsetTop;
        var elBottom = elTop + el.offsetHeight;
        var curY = subSearchTrack._scrollY || 0;
        var pad = 24;
        var nextY = curY;
        if (elTop - pad < curY) nextY = Math.max(0, elTop - pad);
        else if (elBottom + pad > curY + viewH) nextY = Math.min(maxY, elBottom + pad - viewH);
        if (nextY > maxY) nextY = maxY;
        if (nextY < 0) nextY = 0;
        subSearchTrack._scrollY = nextY;
        subSearchTrack.style.transform = "translateY(-" + Math.round(nextY) + "px)";
    }

    var SUB_KB_ALPHA = [
        ["A", "B", "C", "D", "E", "F", "G"],
        ["H", "I", "J", "K", "L", "M", "N"],
        ["O", "P", "Q", "R", "S", "T", "U"],
        ["V", "W", "X", "Y", "Z", "123", "DEL"],
        ["SPACE", "CLEAR"]
    ];
    var SUB_KB_NUMS = [
        ["1", "2", "3", "4", "5", "6", "7"],
        ["8", "9", "0", "-", "_", ".", "&"],
        ["!", "@", "#", "$", "+", "'", "/"],
        ["ABC", "SPACE", "DEL", "CLEAR"]
    ];

    function getSubKbRows() {
        return subSearchKbNums ? SUB_KB_NUMS : SUB_KB_ALPHA;
    }

    function updateSubSearchQueryDisplay() {
        if (!subSearchQueryEl) return;
        if (subSearchQuery) {
            subSearchQueryEl.textContent = subSearchQuery;
            subSearchQueryEl.style.color = "#ffffff";
        } else {
            subSearchQueryEl.textContent = T("subs.search.placeholder", "Search subscribed channels...");
            subSearchQueryEl.style.color = "rgba(255,255,255,0.48)";
        }
    }

    function updateSubSearchFocus() {
        try {
            if (document.documentElement && document.documentElement.classList) {
                document.documentElement.classList.toggle("birdy-sub-search-editing", !!subSearchActive);
            }
        } catch (e0) {}
        var inKb = subSearchActive && subSearchMode === "kb";
        var inList = subSearchActive && subSearchMode === "list";
        for (var r = 0; r < subSearchKbBtns.length; r++) {
            var rowBtns = subSearchKbBtns[r];
            for (var c = 0; c < rowBtns.length; c++) {
                var btn = rowBtns[c];
                var isFoc = inKb && r === subSearchKbRow && c === subSearchKbCol;
                btn.style.background = isFoc ? "#ffffff" : "rgba(255,255,255,0.10)";
                btn.style.color = isFoc ? "#0f0f0f" : "#f1f1f1";
                btn.style.transform = isFoc ? "scale(1.06)" : "scale(1)";
            }
        }
        for (var i = 0; i < subSearchItems.length; i++) {
            var item = subSearchItems[i];
            var isFocItem = inList && i === subSearchFocusIdx;
            item.style.background = isFocItem ? "#ffffff" : "rgba(255,255,255,0.08)";
            item.style.color = isFocItem ? "#0f0f0f" : "#f1f1f1";
            item.style.transform = isFocItem ? "scale(1.015)" : "scale(1)";
        }
        if (inList && subSearchItems.length) {
            scrollSubSearchItemIntoView(subSearchFocusIdx);
        }
    }

    function handleSubKbKeyPress(key) {
        if (key === "123") {
            subSearchKbNums = true;
            subSearchKbRow = 0;
            subSearchKbCol = 0;
            buildSubKbGrid();
            updateSubSearchFocus();
            return;
        }
        if (key === "ABC") {
            subSearchKbNums = false;
            subSearchKbRow = 0;
            subSearchKbCol = 0;
            buildSubKbGrid();
            updateSubSearchFocus();
            return;
        }
        if (key === "DEL") {
            if (subSearchQuery.length > 0) {
                subSearchQuery = subSearchQuery.slice(0, -1);
                updateSubSearchQueryDisplay();
                renderSubSearchList(subSearchQuery);
            }
            return;
        }
        if (key === "CLEAR") {
            if (subSearchQuery.length > 0) {
                subSearchQuery = "";
                updateSubSearchQueryDisplay();
                renderSubSearchList(subSearchQuery);
            }
            return;
        }
        if (key === "SPACE") {
            subSearchQuery += " ";
        } else {
            subSearchQuery += key.toLowerCase();
        }
        updateSubSearchQueryDisplay();
        renderSubSearchList(subSearchQuery);
    }

    function buildSubKbGrid() {
        if (!subSearchKbGridEl) return;
        while (subSearchKbGridEl.firstChild) subSearchKbGridEl.removeChild(subSearchKbGridEl.firstChild);
        subSearchKbBtns = [];
        var rows = getSubKbRows();
        for (var r = 0; r < rows.length; r++) {
            var rowEl = document.createElement("div");
            rowEl.style.cssText = "display:flex !important;gap:8px !important;width:100% !important;";
            var rowBtns = [];
            for (var c = 0; c < rows[r].length; c++) {
                (function (keyVal, rr, cc) {
                    var btn = document.createElement("div");
                    btn.setAttribute("role", "button");
                    btn.textContent = keyVal === "DEL" ? "\u232B" : (keyVal === "SPACE" ? "SPACE" : keyVal);
                    var isWide = keyVal === "SPACE" || keyVal === "CLEAR" || keyVal === "123" || keyVal === "ABC";
                    btn.style.cssText =
                        "flex:" + (keyVal === "SPACE" ? "2.4" : (isWide ? "1.35" : "1")) + " !important;" +
                        "height:58px !important;border-radius:14px !important;" +
                        "display:flex !important;align-items:center !important;justify-content:center !important;" +
                        "font-size:" + (isWide ? "20px" : "24px") + " !important;font-weight:600 !important;" +
                        "font-family:Roboto,'YouTube Sans',sans-serif !important;" +
                        "background:rgba(255,255,255,0.10);color:#f1f1f1;cursor:pointer !important;" +
                        "user-select:none !important;transition:background 0.08s,color 0.08s,transform 0.08s !important;";
                    btn.addEventListener("click", function (ev) {
                        halt(ev);
                        subSearchMode = "kb";
                        subSearchKbRow = rr;
                        subSearchKbCol = cc;
                        handleSubKbKeyPress(keyVal);
                        updateSubSearchFocus();
                    });
                    rowEl.appendChild(btn);
                    rowBtns.push(btn);
                })(rows[r][c], r, c);
            }
            subSearchKbGridEl.appendChild(rowEl);
            subSearchKbBtns.push(rowBtns);
        }
    }

    function closeSubSearchDrawer() {
        var bd = subSearchBackdrop;
        subSearchBackdrop = null;
        subSearchActive = false;
        subSearchQueryEl = null;
        subSearchViewport = null;
        subSearchTrack = null;
        subSearchCountEl = null;
        subSearchKbGridEl = null;
        subSearchKbBtns = [];
        subSearchItems = [];
        subSearchFiltered = [];
        try {
            if (document.documentElement && document.documentElement.classList) {
                document.documentElement.classList.remove("birdy-sub-search-editing");
            }
        } catch (e0) {}
        try {
            if (bd && bd.parentNode) bd.parentNode.removeChild(bd);
        } catch (e) {}
    }

    function navigateToSubChannel(ch) {
        if (!ch) return;
        closeSubSearchDrawer();
        // 1. Try instant in-place switch if the channel tab is already rendered in Subscriptions nav (0ms, no black screen!)
        try {
            var want = (ch.title || "").trim().toLowerCase();
            var nav = document.querySelector("ytlr-tv-secondary-nav-renderer");
            if (want && nav) {
                var navItems = nav.querySelectorAll("ytlr-tab-renderer, [role='tab'], ytlr-tv-secondary-nav-section-renderer > * > *");
                for (var i = 0; i < navItems.length; i++) {
                    var el = navItems[i];
                    if (el.id === "birdy-sub-search-pill") continue;
                    var txt = (el.textContent || "").trim().toLowerCase();
                    if (txt === want) {
                        if (typeof el.focus === "function") el.focus();
                        if (typeof el.click === "function") el.click();
                        try {
                            el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, which: 13, bubbles: true }));
                        } catch (eK) {}
                        return;
                    }
                }
            }
        } catch (eDom) {}
        // 2. Fallback for channels not yet rendered in the virtual list: navigate via channel UC browseId
        var cid = isChannelBrowseId(ch.browseId) ? ch.browseId : extractChannelIdFromParams(ch.params);
        if (cid) {
            var targetUrl = "https://www.youtube.com/tv?birdy_ch=" + encodeURIComponent(cid) +
                "#/zylon-surface?c=" + encodeURIComponent(cid) + "&resume";
            try {
                location.assign(targetUrl);
            } catch (e) {
                try { location.href = targetUrl; } catch (e2) {}
            }
        }
    }

    function renderSubSearchList(query) {
        if (!subSearchTrack) return;
        while (subSearchTrack.firstChild) subSearchTrack.removeChild(subSearchTrack.firstChild);
        subSearchTrack._scrollY = 0;
        subSearchTrack.style.transform = "translateY(0px)";
        subSearchItems = [];
        var total = Object.keys(subChannelsById).length;
        var allMatches = getSortedSubChannels(query);
        var MAX_RENDER = 25;
        subSearchFiltered = allMatches.slice(0, MAX_RENDER);
        if (subSearchCountEl) {
            subSearchCountEl.textContent = allMatches.length + " / " + total;
        }
        if (!subSearchFiltered.length) {
            var empty = document.createElement("div");
            empty.textContent = total === 0
                ? T("subs.search.no_channels", "Scroll Subscriptions to load your channels")
                : T("subs.search.empty", "No matching channels found");
            empty.style.cssText =
                "padding:40px 20px !important;text-align:center !important;font-size:22px !important;" +
                "color:rgba(255,255,255,0.6) !important;font-family:Roboto,'YouTube Sans',sans-serif !important;";
            subSearchTrack.appendChild(empty);
            return;
        }
        for (var i = 0; i < subSearchFiltered.length; i++) {
            (function (ch) {
                var row = document.createElement("div");
                row.className = "birdy-sub-search-item";
                row.setAttribute("role", "menuitem");
                row.style.cssText =
                    "display:flex !important;align-items:center !important;gap:16px !important;" +
                    "min-height:72px !important;border-radius:16px !important;" +
                    "padding:10px 18px !important;font-family:Roboto,'YouTube Sans',sans-serif !important;" +
                    "background:rgba(255,255,255,0.08);color:#f1f1f1;cursor:pointer !important;" +
                    "outline:none !important;box-sizing:border-box !important;flex-shrink:0 !important;" +
                    "transition:background 0.1s,color 0.1s,transform 0.1s !important;";

                if (ch.thumbUrl) {
                    var av = document.createElement("img");
                    av.src = ch.thumbUrl;
                    av.alt = "";
                    av.style.cssText =
                        "width:48px !important;height:48px !important;border-radius:9999px !important;" +
                        "object-fit:cover !important;flex-shrink:0 !important;background:#272727 !important;";
                    row.appendChild(av);
                } else {
                    var badge = document.createElement("div");
                    badge.textContent = ch.title.charAt(0).toUpperCase();
                    badge.style.cssText =
                        "width:48px !important;height:48px !important;border-radius:9999px !important;" +
                        "background:rgba(255,255,255,0.16) !important;color:#ffffff !important;" +
                        "display:flex !important;align-items:center !important;justify-content:center !important;" +
                        "font-size:22px !important;font-weight:700 !important;flex-shrink:0 !important;";
                    row.appendChild(badge);
                }

                var name = document.createElement("div");
                name.textContent = ch.title;
                name.style.cssText =
                    "font-size:23px !important;font-weight:600 !important;line-height:1.2 !important;" +
                    "overflow:hidden !important;text-overflow:ellipsis !important;white-space:nowrap !important;" +
                    "flex:1 !important;min-width:0 !important;";
                row.appendChild(name);

                row.addEventListener("click", function (ev) {
                    halt(ev);
                    navigateToSubChannel(ch);
                });
                subSearchTrack.appendChild(row);
                subSearchItems.push(row);
            })(subSearchFiltered[i]);
        }
        if (subSearchFocusIdx >= subSearchItems.length) subSearchFocusIdx = 0;
        updateSubSearchFocus();
    }

    function openSubSearchDrawer(activateNow) {
        if (typeof document === "undefined") return;
        if (subSearchBackdrop && subSearchBackdrop.parentNode) {
            if (activateNow && !subSearchActive) {
                subSearchActive = true;
                subSearchMode = "kb";
                updateSubSearchFocus();
            }
            return;
        }
        var root = document.body || document.documentElement;
        if (!root) return;
        ensureCtrlUiSheet();

        // Fit flush into the exact right-side content pane of Subscriptions (like a native page!)
        var leftEdge = 360;
        try {
            var contentArea = document.querySelector("ytlr-tv-secondary-nav-renderer ytlr-tv-surface-content-renderer");
            var secNav = document.querySelector("ytlr-tv-secondary-nav-section-renderer") ||
                document.querySelector("[aria-label='Search subscribed channels']");
            if (contentArea && typeof contentArea.getBoundingClientRect === "function") {
                var cr = contentArea.getBoundingClientRect();
                if (cr && cr.left > 180 && cr.left < 620) leftEdge = Math.round(cr.left);
            } else if (secNav && typeof secNav.getBoundingClientRect === "function") {
                var sr = secNav.getBoundingClientRect();
                if (sr && sr.right > 180 && sr.right < 620) leftEdge = Math.round(sr.right);
            }
        } catch (eR) {}

        var backdrop = document.createElement("div");
        backdrop.id = "birdy-sub-search-backdrop";
        backdrop.style.cssText =
            "position:fixed !important;top:0 !important;right:0 !important;bottom:0 !important;" +
            "left:" + leftEdge + "px !important;z-index:2147483635 !important;" +
            "background:#0f0f0f !important;display:flex !important;" +
            "align-items:stretch !important;justify-content:flex-start !important;" +
            "padding:48px 36px 28px 28px !important;box-sizing:border-box !important;";

        var container = document.createElement("div");
        container.id = "birdy-sub-search-drawer";
        container.setAttribute("data-birdy-drawer", "true");
        container.setAttribute("role", "dialog");
        container.setAttribute("aria-modal", "false");
        container.setAttribute("aria-label", T("subs.search.button", "Search channels"));
        container.style.cssText =
            "display:flex !important;gap:24px !important;width:100% !important;" +
            "height:100% !important;box-sizing:border-box !important;outline:none !important;";

        // Left column: Search display + YouTube-TV-style on-screen keyboard
        var leftCol = document.createElement("div");
        leftCol.style.cssText =
            "flex:0 0 48% !important;max-width:460px !important;min-width:340px !important;" +
            "display:flex !important;flex-direction:column !important;gap:16px !important;";

        var searchBar = document.createElement("div");
        searchBar.style.cssText =
            "height:62px !important;border-radius:9999px !important;" +
            "border:2px solid rgba(255,255,255,0.32) !important;background:rgba(255,255,255,0.10) !important;" +
            "display:flex !important;align-items:center !important;gap:14px !important;" +
            "padding:0 20px !important;box-sizing:border-box !important;flex-shrink:0 !important;";

        var sIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        sIcon.setAttribute("viewBox", "0 0 24 24");
        sIcon.style.cssText = "width:24px;height:24px;flex-shrink:0;fill:none;stroke:#ffffff;stroke-width:2.3;stroke-linecap:round;";
        var sc = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        sc.setAttribute("cx", "10.5"); sc.setAttribute("cy", "10.5"); sc.setAttribute("r", "6.5");
        var sl = document.createElementNS("http://www.w3.org/2000/svg", "line");
        sl.setAttribute("x1", "15.5"); sl.setAttribute("y1", "15.5"); sl.setAttribute("x2", "20.5"); sl.setAttribute("y2", "20.5");
        sIcon.appendChild(sc);
        sIcon.appendChild(sl);
        searchBar.appendChild(sIcon);

        var queryEl = document.createElement("div");
        queryEl.style.cssText =
            "flex:1 !important;min-width:0 !important;font-size:23px !important;font-weight:500 !important;" +
            "overflow:hidden !important;text-overflow:ellipsis !important;white-space:nowrap !important;" +
            "font-family:Roboto,'YouTube Sans',sans-serif !important;";
        searchBar.appendChild(queryEl);

        var countEl = document.createElement("div");
        countEl.style.cssText =
            "font-size:16px !important;font-weight:600 !important;color:rgba(255,255,255,0.75) !important;" +
            "background:rgba(255,255,255,0.12) !important;padding:4px 12px !important;border-radius:999px !important;" +
            "flex-shrink:0 !important;font-family:Roboto,'YouTube Sans',sans-serif !important;";
        searchBar.appendChild(countEl);
        leftCol.appendChild(searchBar);

        var kbGrid = document.createElement("div");
        kbGrid.style.cssText =
            "display:flex !important;flex-direction:column !important;gap:8px !important;width:100% !important;";
        leftCol.appendChild(kbGrid);
        container.appendChild(leftCol);

        // Right column: Live-filtered subscribed channels list
        var rightCol = document.createElement("div");
        rightCol.style.cssText =
            "flex:1 !important;min-width:0 !important;display:flex !important;flex-direction:column !important;" +
            "height:100% !important;";

        var viewport = document.createElement("div");
        viewport.id = "birdy-sub-search-viewport";
        viewport.style.cssText =
            "position:relative !important;flex:1 !important;min-height:0 !important;" +
            "overflow:hidden !important;outline:none !important;";

        var track = document.createElement("div");
        track.id = "birdy-sub-search-list";
        track.setAttribute("role", "menu");
        track.style.cssText =
            "position:relative !important;display:flex !important;flex-direction:column !important;gap:8px !important;" +
            "outline:none !important;padding:4px 4px 28px 4px !important;" +
            "transition:transform 0.14s ease-out !important;will-change:transform !important;";
        track._scrollY = 0;
        viewport.appendChild(track);
        rightCol.appendChild(viewport);
        container.appendChild(rightCol);

        backdrop.appendChild(container);
        root.appendChild(backdrop);

        subSearchBackdrop = backdrop;
        subSearchActive = !!activateNow;
        subSearchQueryEl = queryEl;
        subSearchViewport = viewport;
        subSearchTrack = track;
        subSearchCountEl = countEl;
        subSearchKbGridEl = kbGrid;
        subSearchQuery = "";
        subSearchMode = "kb";
        subSearchKbNums = false;
        subSearchKbRow = 0;
        subSearchKbCol = 0;
        subSearchFocusIdx = 0;

        buildSubKbGrid();
        updateSubSearchQueryDisplay();
        renderSubSearchList("");
    }

    // The focused "Search subscribed channels" tab. Every form of the question needs an element with this label on
    // the page, which is only so on one page: the long selector (it walks the focus classes of all elements) is not
    // asked elsewhere.
    function focusedSubSearchTab() {
        if (!document.querySelector("[aria-label='Search subscribed channels']")) return false;
        return !!document.querySelector("[aria-label='Search subscribed channels'].focused, .focused [aria-label='Search subscribed channels'], [aria-label='Search subscribed channels'][focused], [aria-label='Search subscribed channels'][aria-selected='true']");
    }

    function syncSubSearchPreviewForFocus() {
        if (typeof document === "undefined") return;
        if (subSearchActive) return;
        if (settingsHubOpen()) return;
        var onSearchTab = isSubSearchElement(document.activeElement) || focusedSubSearchTab();
        if (onSearchTab) {
            if (!subSearchBackdrop) openSubSearchDrawer(false);
        } else if (subSearchBackdrop) {
            closeSubSearchDrawer();
        }
    }

    // The label of a button plus some white space or an icon glyph around it; a longer text belongs to a container.
    var MAX_LABEL_TEXT = 400;

    function isSubSearchElement(el) {
        if (!el) return false;
        if (el.closest && el.closest("#birdytv-settings-hub, #birdy-sub-search-drawer")) return false;
        var cur = el;
        var label = T("subs.search.button", "Search channels").toLowerCase();
        var textTooLong = false;
        while (cur && cur !== document.documentElement) {
            if (cur.getAttribute && cur.getAttribute("aria-label") === "Search subscribed channels") return true;
            // The text of a shelf or a page (tens of kilobytes) was lower-cased here on every focus move and key
            // press to be compared with a two-word label: a text that long is not the label.
            // The text of an element holds the text of all it contains: once one is too long, so are the texts of
            // every element above it, and they are not read at all (building the text of each ancestor of a tile
            // up to the page walked the whole document on every focus move).
            if (!textTooLong) {
                var raw = cur.textContent;
                if (raw && raw.length <= MAX_LABEL_TEXT) {
                    var t = raw.trim().toLowerCase().replace(/^[^\w\u0600-\u06FF\u0400-\u04FF]+/, "").trim();
                    if (t === label || t === "search channels") return true;
                } else if (raw) {
                    textTooLong = true;
                }
            }
            cur = cur.parentElement;
        }
        return false;
    }

    // ---- Custom Quick Actions Pill Bar ([Search] [Home]) above suggested videos --
    // Runs fn `delay` ms after a call; calls made while that timer is pending are absorbed, but
    // they schedule one more run, so fn always runs at least `delay` ms after the LAST call (as
    // one timer per call used to). Key handlers use it so holding a D-pad key does not pile up
    // one timer per repeat: at most one timer is ever pending.
    function coalesce(fn, delay) {
        var pending = 0;
        var again = false;
        function fire() {
            pending = 0;
            var rerun = again;
            again = false;
            try { fn(); } finally {
                if (rerun && !pending) pending = setTimeout(fire, delay);
            }
        }
        return function () {
            if (pending) { again = true; return; }
            pending = setTimeout(fire, delay);
        };
    }

    var quickNavEl = null;
    var quickNavBtns = [];
    var quickNavFocused = false;
    var quickNavFromPivot = false;
    var quickNavIdx = 0;
    var quickNavBypassDown = false;
    var quickNavBypassUp = false;
    var quickNavHiddenFocus = [];
    var quickNavDimmedStyles = [];
    var quickNavPrevActiveEl = null;

    function isLightBgColor(bg) {
        if (!bg || bg === "transparent" || bg === "rgba(0, 0, 0, 0)") return false;
        var m = bg.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)/);
        if (!m) return false;
        var a = m[4] !== undefined ? parseFloat(m[4]) : 1;
        return a >= 0.7 && parseInt(m[1], 10) >= 210 && parseInt(m[2], 10) >= 210 && parseInt(m[3], 10) >= 210;
    }

    function suppressNativeFocusVisuals(append) {
        if (!append) restoreNativeFocusVisuals();
        if (typeof document === "undefined") return;
        var list = document.querySelectorAll("[class*='focus'], [focused]");
        for (var i = 0; i < list.length; i++) {
            var el = list[i];
            if (!el || (el.closest && el.closest("#birdy-quick-nav-bar"))) continue;
            var removedClasses = [];
            if (el.classList) {
                for (var c = el.classList.length - 1; c >= 0; c--) {
                    var cls = el.classList[c];
                    if (/focus/i.test(cls) && cls.indexOf("birdy-") !== 0) {
                        removedClasses.push(cls);
                        el.classList.remove(cls);
                    }
                }
            }
            var hadAttr = !!(el.hasAttribute && el.hasAttribute("focused"));
            var attrVal = hadAttr ? el.getAttribute("focused") : null;
            if (hadAttr) el.removeAttribute("focused");
            if (removedClasses.length || hadAttr) {
                quickNavHiddenFocus.push({ el: el, classes: removedClasses, hadAttr: hadAttr, attrVal: attrVal });
            }
        }
        // Class-name-independent fallback: dim any player button whose computed background is white (focused)
        try {
            if (typeof window.getComputedStyle === "function") {
                var btns = document.querySelectorAll("ytlr-button, ytlr-toggle-button-renderer, [role='button']");
                for (var b = 0; b < btns.length; b++) {
                    var btn = btns[b];
                    if (!btn || (btn.closest && btn.closest("#birdy-quick-nav-bar, ytlr-pivot"))) continue;
                    var targets = [btn];
                    var inner = btn.querySelectorAll ? btn.querySelectorAll("div, span") : [];
                    for (var ii = 0; ii < inner.length && ii < 6; ii++) targets.push(inner[ii]);
                    var dimmedThisBtn = false;
                    for (var ti = 0; ti < targets.length; ti++) {
                        var t = targets[ti];
                        if (t._birdyQuickDimmed) continue;
                        var cs = window.getComputedStyle(t);
                        if (cs && isLightBgColor(cs.backgroundColor)) {
                            t._birdyQuickDimmed = true;
                            quickNavDimmedStyles.push({
                                el: t,
                                bg: t.style.backgroundColor,
                                col: t.style.color
                            });
                            t.style.setProperty("background-color", "rgba(255, 255, 255, 0.16)", "important");
                            t.style.setProperty("color", "#f1f1f1", "important");
                            dimmedThisBtn = true;
                        }
                    }
                    if (dimmedThisBtn && btn.querySelectorAll) {
                        var icons = btn.querySelectorAll("yt-icon, ytlr-icon, svg, path, span");
                        for (var ic = 0; ic < icons.length; ic++) {
                            var ico = icons[ic];
                            if (ico._birdyQuickDimmed) continue;
                            ico._birdyQuickDimmed = true;
                            quickNavDimmedStyles.push({
                                el: ico,
                                bg: null,
                                col: ico.style.color,
                                fill: ico.style.fill
                            });
                            ico.style.setProperty("color", "#f1f1f1", "important");
                            ico.style.setProperty("fill", "#f1f1f1", "important");
                        }
                    }
                }
            }
        } catch (eStyle) {}
        try {
            var ae = document.activeElement;
            if (ae && ae !== document.body && ae !== document.documentElement && typeof ae.blur === "function") {
                if (!quickNavPrevActiveEl) quickNavPrevActiveEl = ae;
                ae.blur();
            }
        } catch (eBlur) {}
    }

    function restoreNativeFocusVisuals() {
        var pv = typeof document !== "undefined" ? firstPivot() : null;
        for (var i = 0; i < quickNavHiddenFocus.length; i++) {
            var rec = quickNavHiddenFocus[i];
            try {
                // Never restore stale .zylon-focus onto a suggested video tile inside ytlr-pivot
                if (pv && rec.el && pv.contains(rec.el)) continue;
                if (rec.classes && rec.el.classList) {
                    for (var c = 0; c < rec.classes.length; c++) rec.el.classList.add(rec.classes[c]);
                }
                if (rec.hadAttr && rec.el.setAttribute) rec.el.setAttribute("focused", rec.attrVal || "");
            } catch (e) {}
        }
        quickNavHiddenFocus = [];
        for (var s = 0; s < quickNavDimmedStyles.length; s++) {
            var ds = quickNavDimmedStyles[s];
            try {
                delete ds.el._birdyQuickDimmed;
                if (ds.bg !== null) {
                    if (ds.bg) ds.el.style.backgroundColor = ds.bg;
                    else ds.el.style.removeProperty("background-color");
                }
                if (ds.col) ds.el.style.color = ds.col;
                else ds.el.style.removeProperty("color");
                if (ds.fill !== undefined) {
                    if (ds.fill) ds.el.style.fill = ds.fill;
                    else ds.el.style.removeProperty("fill");
                }
            } catch (e2) {}
        }
        quickNavDimmedStyles = [];
        if (quickNavPrevActiveEl) {
            try {
                var prevEl = quickNavPrevActiveEl;
                var inPivotList = !!(pv && pv.contains(prevEl));
                // The page focus was taken away (blur) while the bar had it. An element outside the list of other
                // videos gets it back as always. One inside it did not, and the list was left with no focus at all
                // (nothing on the page responded to Up / Down, only OK): it gets the focus back too, unless the
                // app has put it somewhere itself meanwhile. The focus marks of the list's tiles stay unrestored.
                var focusNow = document.activeElement;
                var focusLost = !focusNow || focusNow === document.body || focusNow === document.documentElement;
                if ((!inPivotList || (focusLost && prevEl.isConnected !== false)) && typeof prevEl.focus === "function") {
                    prevEl.focus();
                }
            } catch (eFoc) {}
            quickNavPrevActiveEl = null;
        }
    }

    function createQuickNavIcon(kind) {
        var ns = "http://www.w3.org/2000/svg";
        var svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("width", "26");
        svg.setAttribute("height", "26");
        svg.style.flexShrink = "0";
        if (kind === "search") {
            var sc = document.createElementNS(ns, "circle");
            sc.setAttribute("cx", "10.5"); sc.setAttribute("cy", "10.5"); sc.setAttribute("r", "6.5");
            sc.setAttribute("fill", "none"); sc.setAttribute("stroke", "currentColor"); sc.setAttribute("stroke-width", "2.2");
            var sl = document.createElementNS(ns, "line");
            sl.setAttribute("x1", "15.5"); sl.setAttribute("y1", "15.5"); sl.setAttribute("x2", "20.5"); sl.setAttribute("y2", "20.5");
            sl.setAttribute("stroke", "currentColor"); sl.setAttribute("stroke-width", "2.4"); sl.setAttribute("stroke-linecap", "round");
            svg.appendChild(sc); svg.appendChild(sl);
        } else {
            var hp = document.createElementNS(ns, "path");
            hp.setAttribute("d", "M4 10.5L12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1v-9.5z");
            hp.setAttribute("fill", "none"); hp.setAttribute("stroke", "currentColor");
            hp.setAttribute("stroke-width", "2"); hp.setAttribute("stroke-linejoin", "round");
            svg.appendChild(hp);
        }
        return svg;
    }

    function updateQuickNavVisuals() {
        if (typeof document !== "undefined" && document.documentElement && document.documentElement.classList) {
            document.documentElement.classList.toggle("birdy-quick-nav-active", !!quickNavFocused);
        }
        if (quickNavFocused) {
            suppressNativeFocusVisuals(quickNavHiddenFocus.length > 0);
            setTimeout(function () { if (quickNavFocused) suppressNativeFocusVisuals(true); }, 150);
            setTimeout(function () { if (quickNavFocused) suppressNativeFocusVisuals(true); }, 300);
        } else if (quickNavHiddenFocus.length) {
            restoreNativeFocusVisuals();
        }
        for (var i = 0; i < quickNavBtns.length; i++) {
            var b = quickNavBtns[i];
            var isFoc = quickNavFocused && i === quickNavIdx;
            if (b._birdyFocState === isFoc) continue;
            b._birdyFocState = isFoc;
            b.style.background = isFoc ? "#ffffff" : "rgba(255, 255, 255, 0.14)";
            b.style.color = isFoc ? "#0f0f0f" : "#f1f1f1";
            b.style.transform = isFoc ? "scale(1.04)" : "scale(1)";
        }
    }

    var searchReturnTimer = null;
    var quickNavPivotDepth = 0;

    // Asking the page whether any element of a few tags exists: the live lists by tag name are kept by the browser
    // and answer at once, while a selector list that matches nothing walks the whole document on every call.
    // Without the lists (a fake page) the answer is "maybe", and the caller goes on to its selector.
    var SEARCH_TAGS = ["ytlr-search-page", "ytlr-search-container", "ytlr-search-text-box", "ytlr-keyboard", "ytlr-search-keyboard"];
    function anyTagOnPage(tags) {
        if (typeof document.getElementsByTagName !== "function") return true;
        for (var i = 0; i < tags.length; i++) {
            if (document.getElementsByTagName(tags[i]).length > 0) return true;
        }
        return false;
    }

    function isSearchVisibleNow() {
        try {
            var h = String(location.hash || "").toLowerCase();
            if (h && h.indexOf("search") !== -1) return true;
            var vw = window.innerWidth || 1920;
            var vh = window.innerHeight || 1080;
            if (!anyTagOnPage(SEARCH_TAGS)) return false;
            var els = document.querySelectorAll("ytlr-search-page, ytlr-search-container, ytlr-search-text-box, ytlr-keyboard, ytlr-search-keyboard");
            for (var i = 0; i < els.length; i++) {
                var r = els[i].getBoundingClientRect();
                if (r.width <= 80 || r.height <= 80) continue;
                if (r.right <= 20 || r.left >= vw - 20 || r.bottom <= 20 || r.top >= vh - 20) continue;
                var cs = window.getComputedStyle ? window.getComputedStyle(els[i]) : null;
                if (cs && (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05)) continue;
                return true;
            }
        } catch (e) {}
        return false;
    }

    function wakePlayerControlsHud() {
        try {
            var tc = document.querySelector("ytlr-transport-controls, ytlr-transport-controls-renderer");
            if (tc && window.getComputedStyle) {
                var cs = window.getComputedStyle(tc);
                var r = tc.getBoundingClientRect();
                if (cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.5 && r.height > 20 && r.top < (window.innerHeight || 1080) - 20) {
                    return; // Player controls are already visible
                }
            }
            quickNavBypassUp = true;
            setTimeout(function () { quickNavBypassUp = false; }, 220);
            var target = document.activeElement || document.querySelector("ytlr-watch-default") || document.body || document;
            ["keydown", "keyup"].forEach(function (evType) {
                try {
                    var ev = new KeyboardEvent(evType, {
                        key: "ArrowUp",
                        code: "ArrowUp",
                        keyCode: 38,
                        which: 38,
                        bubbles: true,
                        cancelable: true
                    });
                    try { Object.defineProperty(ev, "keyCode", { get: function () { return 38; } }); } catch (e0) {}
                    try { Object.defineProperty(ev, "which", { get: function () { return 38; } }); } catch (e1) {}
                    target.dispatchEvent(ev);
                } catch (e2) {}
            });
        } catch (e) {}
    }

    // ---- Controls that do not come up on Up / Down ---------------------------------------------
    // In the player a press of Up or Down brings up the controls (pause, progress bar, other videos). Sometimes
    // nothing happens, and only OK works (it shows them, and Up / Down work again after it). When the controls were
    // hidden at the press, are still hidden a moment later, and nothing on the screen has the focus or is one of
    // our own screens, the controls are woken the same way as after a search (wakePlayerControlsHud).
    var HUD_WAKE_CHECK_MS = 320;
    var HUD_WAKE_MIN_GAP_MS = 1500;
    var HUD_OVERLAYS = "#birdy-queue-drawer-backdrop, #birdy-browse-overlay-backdrop, #birdytv-settings-hub, " +
        "#birdy-custom-speed-drawer, #birdy-yt-settings-screen, #birdy-speed-drawer, #birdy-dim-drawer, " +
        "#birdy-chapters-drawer, #birdy-sub-search-drawer, #birdy-sub-search-pill";
    var hudWakeTimer = null, hudWakeLastAt = 0;

    function playerControlsShown() {
        var tc = document.querySelector("ytlr-transport-controls, ytlr-transport-controls-renderer");
        if (!tc || !window.getComputedStyle) return false;
        var cs = window.getComputedStyle(tc);
        var r = tc.getBoundingClientRect();
        return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.5 &&
            r.height > 20 && r.top < (window.innerHeight || 1080) - 20;
    }

    // Something other than the player has the focus on the screen (a menu, the list of other videos, a dialog).
    function focusShownOnScreen() {
        var vw = window.innerWidth || 1920, vh = window.innerHeight || 1080;
        var els = document.querySelectorAll(".zylon-focus, .focused, [focused]");
        for (var i = 0; i < els.length; i++) {
            var r = els[i].getBoundingClientRect();
            if (r.width < 10 || r.height < 10 || r.right <= 0 || r.left >= vw || r.bottom <= 0 || r.top >= vh) continue;
            // The controls themselves keep their focus mark while they are hidden.
            if (els[i].closest && els[i].closest("ytlr-transport-controls, ytlr-transport-controls-renderer, ytlr-progress-bar, ytlr-multi-markers-player-bar-renderer")) continue;
            if (hiddenByStyle(els[i])) continue;
            return true;
        }
        return false;
    }

    function hiddenByStyle(el) {
        for (var n = el, depth = 0; n && n !== document.documentElement && depth < 8; n = n.parentElement, depth++) {
            var cs = window.getComputedStyle(n);
            if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) return true;
        }
        return false;
    }

    function playerWithoutFocusOrOverlay() {
        var h = String(location.hash || "").toLowerCase();
        if (h.indexOf("watch") === -1 || document.hidden) return false;
        if (quickNavFocused || dimDrawerBackdrop || chaptersDrawerBackdrop || subSearchBackdrop) return false;
        if (document.querySelector(HUD_OVERLAYS)) return false;
        if (!document.querySelector("video")) return false;
        return !focusShownOnScreen();
    }

    function checkControlsWoke(keyCode) {
        hudWakeTimer = null;
        try {
            var now = Date.now();
            if (now - hudWakeLastAt < HUD_WAKE_MIN_GAP_MS) return;
            if (!playerWithoutFocusOrOverlay() || playerControlsShown()) return;
            hudWakeLastAt = now;
            var ae = document.activeElement;
            youtv.report("player: controls did not open on key " + keyCode + ", waking them (active=" +
                (ae && ae.tagName ? ae.tagName.toLowerCase() : "none") + ")");
            wakePlayerControlsHud();
        } catch (e) {}
    }

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        window.addEventListener("keydown", function (e) {
            if (!e || e.isTrusted === false || e.repeat || hudWakeTimer) return;
            var code = e.keyCode || e.which;
            if (code !== 38 && code !== 40) return;
            try {
                // Only a press made while the controls were hidden and nothing else was on screen can be one that
                // should have brought them up.
                if (!playerWithoutFocusOrOverlay() || playerControlsShown()) return;
            } catch (err) { return; }
            hudWakeTimer = setTimeout(function () { checkControlsWoke(code); }, HUD_WAKE_CHECK_MS);
        }, true);
    }

    function watchReturnFromSearch() {
        if (searchReturnTimer) {
            clearInterval(searchReturnTimer);
            searchReturnTimer = null;
        }
        var sawSearch = false;
        var startedAt = Date.now();
        searchReturnTimer = setInterval(function () {
            if (Date.now() - startedAt > 300000) {
                clearInterval(searchReturnTimer);
                searchReturnTimer = null;
                return;
            }
            var inSearch = isSearchVisibleNow();
            if (inSearch) {
                sawSearch = true;
            } else if (sawSearch) {
                clearInterval(searchReturnTimer);
                searchReturnTimer = null;
                setTimeout(wakePlayerControlsHud, 140);
            }
        }, 200);
    }

    function triggerQuickNavAction(kind) {
        quickNavFocused = false;
        quickNavFromPivot = false;
        quickNavPivotDepth = 0;
        restoreNativeFocusVisuals();
        updateQuickNavVisuals();

        if (kind === "search") {
            watchReturnFromSearch();
            youtv.report("@search");
            return;
        }
        // Home: open our in-player Home & Subscriptions overlay right on top of the playing video!
        if (window.birdyQueue && typeof window.birdyQueue.openBrowseOverlay === "function") {
            window.birdyQueue.openBrowseOverlay("home");
            return;
        }
        youtv.report("@home");
    }

    var quickNavPivotObs = null;
    var quickNavObservedPivot = null;

    function kickQuickNavTracking() {
        positionQuickNavBar();
    }

    function observeQuickNavPivot(pivot) {
        if (typeof MutationObserver !== "function" || !pivot) return;
        if (quickNavObservedPivot === pivot && quickNavPivotObs) return;
        if (quickNavPivotObs) {
            try { quickNavPivotObs.disconnect(); } catch (e) {}
            quickNavPivotObs = null;
        }
        quickNavObservedPivot = pivot;
        try {
            quickNavPivotObs = new MutationObserver(function () {
                if (quickNavEl && pivot && quickNavEl.parentNode !== pivot &&
                    playerFeature && playerFeature.enabled() && playerFeature.settings.get("show_top_nav")) {
                    try { pivot.appendChild(quickNavEl); } catch (e) {}
                }
            });
            quickNavPivotObs.observe(pivot, { childList: true });
        } catch (e) {}
    }

    // The bar lives inside the pivot, so it moves with it; what is left to decide here is whether to show it. The
    // pivot element is kept until it leaves the document (looked up again at least every 400 ms in case the app
    // swapped it without removing it) and the "an overlay or dialog is open" test is cached for 100 ms.
    var QUICK_NAV_BLOCKED_SELECTOR = ".birdy-yt-screen.show, #birdytv-settings-hub, #birdy-dim-drawer-backdrop, " +
        "#birdy-chapters-drawer-backdrop, #birdy-sub-search-backdrop, #birdy-queue-drawer-backdrop, " +
        "#birdy-custom-speed-drawer, ytlr-overlay-panel, ytlr-dialog-renderer, [role='dialog']";
    var quickNavPivot = null;
    var quickNavPivotAt = 0;
    var quickNavBlockedAt = 0;
    var quickNavBlocked = false;

    function currentPivotElement() {
        var at = Date.now();
        if (quickNavPivot && quickNavPivot.isConnected === true && at - quickNavPivotAt < 400 && at >= quickNavPivotAt) {
            return quickNavPivot;
        }
        quickNavPivot = firstPivot();
        quickNavPivotAt = at;
        return quickNavPivot;
    }

    function positionQuickNavBar() {
        if (typeof document === "undefined") return;
        if (!playerFeature || !playerFeature.enabled() || !playerFeature.settings.get("show_top_nav")) {
            hideQuickNavBar();
            return;
        }
        var pivot = currentPivotElement();
        if (!pivot) {
            if (quickNavEl && quickNavEl.style.visibility !== "hidden") quickNavEl.style.visibility = "hidden";
            return;
        }
        if (!quickNavEl) ensureQuickNavBar(pivot);
        if (!quickNavEl) return;
        if (quickNavEl.parentNode !== pivot) {
            try { pivot.appendChild(quickNavEl); } catch (e) {}
        }
        observeQuickNavPivot(pivot);
        var frameAt = Date.now();
        if (frameAt - quickNavBlockedAt >= 100 || frameAt < quickNavBlockedAt) {
            quickNavBlockedAt = frameAt;
            quickNavBlocked = !!document.querySelector(QUICK_NAV_BLOCKED_SELECTOR);
        }
        if (quickNavBlocked) {
            quickNavFocused = false;
            if (quickNavEl.style.visibility !== "hidden") quickNavEl.style.visibility = "hidden";
            return;
        }
        if (quickNavEl.style.display !== "flex") quickNavEl.style.display = "flex";
        if (quickNavEl.style.opacity !== "1") quickNavEl.style.opacity = "1";
        if (quickNavEl.style.visibility !== "visible") quickNavEl.style.visibility = "visible";
    }

    function ensureQuickNavBar(pivot) {
        if (typeof document === "undefined") return null;
        var mount = pivot || firstPivot();
        if (!mount) return null;
        if (quickNavEl) {
            if (quickNavEl.parentNode !== mount) {
                try { mount.appendChild(quickNavEl); } catch (eAp) {}
            }
            observeQuickNavPivot(mount);
            return quickNavEl;
        }

        var bar = document.createElement("div");
        bar.id = "birdy-quick-nav-bar";
        bar.style.cssText =
            "position:absolute;top:12px;left:4.5%;display:flex;flex-direction:row;align-items:center;gap:16px;" +
            "z-index:25;pointer-events:auto;background:transparent;visibility:visible;" +
            "font-family:Roboto,'YouTube Sans',Arial,sans-serif;";

        var defs = [
            { kind: "search", label: T("player.quicknav.search", "Search") },
            { kind: "home", label: T("browse.tab.home", "Home") }
        ];
        quickNavBtns = [];
        for (var i = 0; i < defs.length; i++) {
            (function (def) {
                var btn = document.createElement("div");
                btn.setAttribute("role", "button");
                btn.style.cssText =
                    "display:inline-flex;align-items:center;gap:12px;height:60px;padding:0 28px;" +
                    "border-radius:9999px;font-size:24px;font-weight:600;cursor:pointer;" +
                    "background:rgba(255,255,255,0.16);color:#f1f1f1;border:none;" +
                    "transition:background 0.12s,color 0.12s,transform 0.12s;" +
                    "white-space:nowrap;box-sizing:border-box;";
                btn.appendChild(createQuickNavIcon(def.kind));
                var sp = document.createElement("span");
                sp.textContent = def.label;
                btn.appendChild(sp);
                btn.addEventListener("click", function (ev) {
                    halt(ev);
                    triggerQuickNavAction(def.kind);
                });
                bar.appendChild(btn);
                quickNavBtns.push(btn);
            })(defs[i]);
        }
        mount.appendChild(bar);
        quickNavEl = bar;
        observeQuickNavPivot(mount);
        updateQuickNavVisuals();
        return bar;
    }

    function hideQuickNavBar(keepPaddingClass) {
        quickNavFocused = false;
        quickNavFromPivot = false;
        quickNavPivotDepth = 0;
        restoreNativeFocusVisuals();
        if (typeof document !== "undefined" && document.documentElement && document.documentElement.classList) {
            document.documentElement.classList.remove("birdy-quick-nav-active");
            if (!keepPaddingClass) document.documentElement.classList.remove("birdy-has-quick-nav");
        }
        if (quickNavEl) {
            quickNavEl.style.visibility = "hidden";
            quickNavEl.style.display = "none";
        }
    }

    function syncQuickNavBar() {
        if (typeof document === "undefined") return;
        if (!playerFeature || !playerFeature.enabled() || !playerFeature.settings.get("show_top_nav")) {
            hideQuickNavBar(false);
            return;
        }
        ensureCtrlUiSheet();
        if (document.documentElement && document.documentElement.classList) {
            document.documentElement.classList.add("birdy-has-quick-nav");
        }
        var pivot = firstPivot();
        if (!pivot) {
            hideQuickNavBar(true);
            return;
        }
        var bar = ensureQuickNavBar();
        if (!bar) return;
        positionQuickNavBar();
        updateQuickNavVisuals();
    }

    function isQueueElement(el) {
        return hasLabelAbove(el, "Video Queue");
    }

    function isChaptersElement(el) {
        return hasLabelAbove(el, "Video Chapters");
    }

    var ctrlUiSheet = null;
    function ensureCtrlUiSheet() {
        if (ctrlUiSheet || typeof CSSStyleSheet !== "function" || !document || !document.adoptedStyleSheets) return;
        try {
            ctrlUiSheet = new CSSStyleSheet();
            ctrlUiSheet.replaceSync(
                "[aria-label='Volume Boost'], [aria-label='Sleep Timer'], [aria-label='Screen Dimming Toggle'], [aria-label='Screen Dimming Menu'], [aria-label='Video Queue'], .birdy-custom-icon-btn { position: relative !important; }\n" +
                "[aria-label='Volume Boost'] yt-icon, [aria-label='Volume Boost'] [idomkey='icon'], [aria-label='Volume Boost'] svg," +
                " [aria-label='Sleep Timer'] yt-icon, [aria-label='Sleep Timer'] [idomkey='icon'], [aria-label='Sleep Timer'] svg," +
                " [aria-label='Screen Dimming Toggle'] yt-icon, [aria-label='Screen Dimming Toggle'] [idomkey='icon'], [aria-label='Screen Dimming Toggle'] svg," +
                " [aria-label='Screen Dimming Menu'] yt-icon, [aria-label='Screen Dimming Menu'] [idomkey='icon'], [aria-label='Screen Dimming Menu'] svg," +
                " [aria-label='Video Queue'] yt-icon, [aria-label='Video Queue'] [idomkey='icon'], [aria-label='Video Queue'] svg," +
                " [aria-label='Video Chapters'] yt-icon, [aria-label='Video Chapters'] [idomkey='icon'], [aria-label='Video Chapters'] svg," +
                " .birdy-custom-icon-btn yt-icon, .birdy-custom-icon-btn [idomkey='icon'], .birdy-custom-icon-btn svg { opacity: 0 !important; }\n" +
                ".birdy-custom-icon-btn::before { content: ''; position: absolute; left: 50%; top: 50%; width: 38px; height: 38px;" +
                " -webkit-transform: translate(-50%, -50%); transform: translate(-50%, -50%);" +
                " background-color: #f1f1f1; pointer-events: none; z-index: 6;" +
                " -webkit-mask-size: contain; mask-size: contain; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;" +
                " -webkit-mask-position: center; mask-position: center; }\n" +
                ".birdy-btn-focused::before { background-color: #0f0f0f !important; }\n" +
                ".birdy-boost-off::before { -webkit-mask-image: " + BOOST_OFF_SVG + "; mask-image: " + BOOST_OFF_SVG + "; }\n" +
                ".birdy-boost-on::before { -webkit-mask-image: " + BOOST_ON_SVG + "; mask-image: " + BOOST_ON_SVG + "; }\n" +
                ".birdy-sleep-off::before { -webkit-mask-image: " + SLEEP_OFF_SVG + "; mask-image: " + SLEEP_OFF_SVG + "; }\n" +
                ".birdy-sleep-on::before { -webkit-mask-image: " + SLEEP_ON_SVG + "; mask-image: " + SLEEP_ON_SVG + "; }\n" +
                ".birdy-dim-off::before { -webkit-mask-image: " + DIM_OFF_SVG + "; mask-image: " + DIM_OFF_SVG + "; }\n" +
                ".birdy-dim-on::before { -webkit-mask-image: " + DIM_ON_SVG + "; mask-image: " + DIM_ON_SVG + "; }\n" +
                ".birdy-queue-off::before { -webkit-mask-image: " + QUEUE_OFF_SVG + "; mask-image: " + QUEUE_OFF_SVG + "; }\n" +
                ".birdy-queue-on::before { -webkit-mask-image: " + QUEUE_ON_SVG + "; mask-image: " + QUEUE_ON_SVG + "; }\n" +
                ".birdy-chapters-off::before { -webkit-mask-image: " + CHAPTERS_OFF_SVG + "; mask-image: " + CHAPTERS_OFF_SVG + "; }\n" +
                ".birdy-chapters-on::before { -webkit-mask-image: " + CHAPTERS_ON_SVG + "; mask-image: " + CHAPTERS_ON_SVG + "; }\n" +
                ".birdy-sleep-countdown { overflow: visible !important; }\n" +
                ".birdy-sleep-countdown::after { content: attr(data-birdy-countdown); position: absolute; left: 50%; top: calc(100% + 4px);" +
                " -webkit-transform: translateX(-50%); transform: translateX(-50%);" +
                " font: 600 0.85rem Roboto, 'YouTube Sans', Arial, sans-serif; color: #f1f1f1;" +
                " background: rgba(15, 15, 15, 0.62); padding: 2px 7px; border-radius: 9999px;" +
                " white-space: nowrap; pointer-events: none; z-index: 7; letter-spacing: 0.02em; }\n" +
                ".birdy-btn-focused.birdy-sleep-countdown::after { display: none !important; }\n" +
                "[aria-label='Screen Dimming Menu'], .birdy-dim-menu-row { position: relative !important; }\n" +
                "[aria-label='Screen Dimming Menu'] yt-icon, [aria-label='Screen Dimming Menu'] ytlr-icon, [aria-label='Screen Dimming Menu'] [idomkey='icon'], [aria-label='Screen Dimming Menu'] svg," +
                " [aria-label='Screen Dimming Menu'] [idomkey*='check'], [aria-label='Screen Dimming Menu'] [idomkey*='toggle'], [aria-label='Screen Dimming Menu'] [idomkey*='trailing'], [aria-label='Screen Dimming Menu'] ytlr-checkbox," +
                " [aria-label='Screen Dimming Menu'] [class*='check'], [aria-label='Screen Dimming Menu'] [class*='toggle'], [aria-label='Screen Dimming Menu'] [class*='icon']," +
                " .birdy-dim-menu-row yt-icon, .birdy-dim-menu-row ytlr-icon, .birdy-dim-menu-row [idomkey='icon'], .birdy-dim-menu-row svg," +
                " .birdy-dim-menu-row [idomkey*='check'], .birdy-dim-menu-row [idomkey*='toggle'], .birdy-dim-menu-row [idomkey*='trailing'], .birdy-dim-menu-row ytlr-checkbox," +
                " .birdy-dim-menu-row [class*='check'], .birdy-dim-menu-row [class*='toggle'], .birdy-dim-menu-row [class*='icon'] { opacity: 0 !important; visibility: hidden !important; }\n" +
                "@keyframes birdyDimSlideIn { from { transform: translateX(100%); opacity: 0.8; } to { transform: translateX(0); opacity: 1; } }\n" +
                "@keyframes birdyDimSlideOut { from { transform: translateX(0); opacity: 1; } to { transform: translateX(100%); opacity: 0.8; } }\n" +
                "@keyframes birdyDimFadeIn { from { opacity: 0; } to { opacity: 1; } }\n" +
                "@keyframes birdyDimFadeOut { from { opacity: 1; } to { opacity: 0; } }\n" +
                ".birdy-dim-drawer { animation: birdyDimSlideIn 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards !important; }\n" +
                ".birdy-dim-drawer.closing { animation: birdyDimSlideOut 0.22s cubic-bezier(0.4, 0, 1, 1) forwards !important; }\n" +
                ".birdy-dim-backdrop { animation: birdyDimFadeIn 0.3s ease-out forwards !important; }\n" +
                ".birdy-dim-backdrop.closing { animation: birdyDimFadeOut 0.22s ease-in forwards !important; }\n" +
                "#birdy-dim-list::-webkit-scrollbar, #birdy-chapters-list::-webkit-scrollbar { display: none !important; width: 0 !important; }\n" +
                "html.birdy-has-quick-nav ytlr-pivot { position: relative !important; padding-top: 92px !important; box-sizing: border-box !important; }\n" +
                ".birdy-quick-nav-active ytlr-transport-controls .focused, .birdy-quick-nav-active ytlr-transport-controls [focused], .birdy-quick-nav-active ytlr-transport-controls .zylon-focus," +
                " .birdy-quick-nav-active ytlr-transport-controls-renderer .focused, .birdy-quick-nav-active ytlr-transport-controls-renderer [focused], .birdy-quick-nav-active ytlr-transport-controls-renderer .zylon-focus," +
                " .birdy-quick-nav-active ytlr-watch-metadata .focused, .birdy-quick-nav-active ytlr-watch-metadata [focused], .birdy-quick-nav-active ytlr-watch-metadata .zylon-focus {" +
                " background-color: rgba(255, 255, 255, 0.14) !important; color: #f1f1f1 !important; box-shadow: none !important; outline: none !important; transition: none !important; }\n" +
                ".birdy-quick-nav-active .birdy-btn-focused::before { background-color: #f1f1f1 !important; }\n" +
                ".birdy-quick-nav-active ytlr-pivot .focused, .birdy-quick-nav-active ytlr-pivot [focused] {" +
                " outline: none !important; box-shadow: none !important; border-color: transparent !important; }\n" +
                "[aria-label='Screen Dimming Menu']::before, .birdy-dim-menu-row::before { content: ''; position: absolute; left: 26px; top: 50%; width: 32px; height: 32px;" +
                " -webkit-transform: translateY(-50%); transform: translateY(-50%);" +
                " background-color: #f1f1f1; pointer-events: none; z-index: 8;" +
                " -webkit-mask-image: " + DIM_OFF_SVG + "; mask-image: " + DIM_OFF_SVG + ";" +
                " -webkit-mask-size: contain; mask-size: contain; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;" +
                " -webkit-mask-position: center; mask-position: center; }\n" +
                "[aria-label='Screen Dimming Menu'].birdy-dim-menu-on::before, .birdy-dim-menu-row.birdy-dim-menu-on::before { -webkit-mask-image: " + DIM_ON_SVG + "; mask-image: " + DIM_ON_SVG + "; }\n" +
                "[aria-label='Screen Dimming Menu'].focused::before, [aria-label='Screen Dimming Menu']:focus::before, .birdy-dim-menu-row.birdy-dim-menu-focused::before, .birdy-dim-menu-row.focused::before { background-color: #0f0f0f !important; }\n" +
                "[aria-label='Screen Dimming Menu']::after, .birdy-dim-menu-row::after { content: attr(data-birdy-dim-val); position: absolute; right: 28px; top: 50%;" +
                " -webkit-transform: translateY(-50%); transform: translateY(-50%);" +
                " font: 500 22px Roboto, 'YouTube Sans', Arial, sans-serif; color: rgba(255, 255, 255, 0.72);" +
                " pointer-events: none; z-index: 8; white-space: nowrap; }\n" +
                "[aria-label='Screen Dimming Menu'].focused::after, [aria-label='Screen Dimming Menu']:focus::after, .birdy-dim-menu-row.birdy-dim-menu-focused::after, .birdy-dim-menu-row.focused::after { color: #0f0f0f !important; }\n" +
                "[aria-label='Search subscribed channels'] { border-radius: 9999px !important; border: 1.5px solid rgba(255,255,255,0.22) !important; background: rgba(255,255,255,0.10) !important; margin-bottom: 10px !important; box-sizing: border-box !important; }\n" +
                "[aria-label='Search subscribed channels'].focused, [aria-label='Search subscribed channels'][focused], [aria-label='Search subscribed channels']:focus { background: #ffffff !important; border-color: #ffffff !important; color: #0f0f0f !important; }\n" +
                "html.birdy-sub-search-editing [aria-label='Search subscribed channels'], html.birdy-sub-search-editing [aria-label='Search subscribed channels'].focused, html.birdy-sub-search-editing [aria-label='Search subscribed channels'][focused], html.birdy-sub-search-editing [aria-label='Search subscribed channels']:focus { background: rgba(255,255,255,0.16) !important; border-color: rgba(255,255,255,0.35) !important; color: #f1f1f1 !important; }"
            );
            document.adoptedStyleSheets = document.adoptedStyleSheets.concat([ctrlUiSheet]);
        } catch (e) {}
    }

    // One query that says whether any element the OK key can act on is on the page at all.
    var LABELED_CONTROLS_SELECTOR = "[aria-label='Picture-in-Picture'], [aria-label='Volume Boost'], [aria-label='Sleep Timer'], " +
        "[aria-label='Screen Dimming Toggle'], [aria-label='Video Queue'], [aria-label='Video Chapters'], " +
        "[aria-label='Search subscribed channels'], [aria-label='Screen Dimming Menu'], .birdy-dim-menu-row";
    function labeledControlsPresent() {
        return !!document.querySelector(LABELED_CONTROLS_SELECTOR);
    }
    // The control with this aria-label is focused (it is, or it is inside, an element with a focus class).
    function focusedControl(labeledPresent, label) {
        return labeledPresent && !!document.querySelector("[aria-label='" + label + "'].focused, .focused [aria-label='" + label + "']");
    }

    function isNodeFocused(btn) {
        if (!btn) return false;
        try {
            var ae = document.activeElement;
            if (ae && (ae === btn || (btn.contains && btn.contains(ae)))) return true;
        } catch (e) {}
        return false;
    }

    // The four/five buttons are looked up by one query per pass of syncPlayerButtonStates (ours, sorted by label),
    // not by one page-wide query each. Null outside a pass: a call from anywhere else asks the page itself.
    var ctrlButtonBuckets = null;
    function bucketControlButtons() {
        var buckets = {};
        var all = document.querySelectorAll(CONTROL_BUTTONS_SELECTOR);
        for (var i = 0; i < all.length; i++) {
            var label = all[i].getAttribute("aria-label");
            (buckets[label] || (buckets[label] = [])).push(all[i]);
        }
        return buckets;
    }

    function updateControlButtonDom(ariaLabel, kind, isActive, activeText, inactiveText, countdownText) {
        if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
        var els = ctrlButtonBuckets ? (ctrlButtonBuckets[ariaLabel] || []) : document.querySelectorAll("[aria-label='" + ariaLabel + "']");
        if (!els || !els.length) return;
        ensureCtrlUiSheet();
        var wantText = isActive ? activeText : inactiveText;
        for (var i = 0; i < els.length; i++) {
            var el = els[i];
            var btn = (el.closest && el.closest("ytlr-button, ytlr-button-renderer")) || el;
            if (btn && btn.classList) {
                btn.classList.add("birdy-custom-icon-btn");
                btn.classList.toggle("birdy-" + kind + "-on", !!isActive);
                btn.classList.toggle("birdy-" + kind + "-off", !isActive);
                btn.classList.toggle("birdy-btn-focused", isNodeFocused(btn));
                if (countdownText) {
                    btn.classList.add("birdy-sleep-countdown");
                    btn.setAttribute("data-birdy-countdown", countdownText);
                } else {
                    btn.classList.remove("birdy-sleep-countdown");
                    if (btn.removeAttribute) btn.removeAttribute("data-birdy-countdown");
                }
            }
            var textNodes = btn.querySelectorAll ? btn.querySelectorAll("yt-formatted-string, span") : [];
            for (var j = 0; j < textNodes.length; j++) {
                var n = textNodes[j];
                if (n.childElementCount === 0 && n.textContent && n.textContent.trim().length > 0) {
                    if (n.textContent.trim() !== wantText) n.textContent = wantText;
                }
            }
        }
    }

    // One query that says whether any of our four control buttons is on screen. Most of the time
    // (controls closed) none is, and updateControlButtonDom would run four queries to find that out.
    var CONTROL_BUTTONS_SELECTOR = "[aria-label='Volume Boost'], [aria-label='Sleep Timer'], " +
        "[aria-label='Screen Dimming Toggle'], [aria-label='Video Queue'], [aria-label='Video Chapters']";
    function anyControlButtonPresent() {
        if (typeof document === "undefined" || typeof document.querySelector !== "function") return false;
        return !!document.querySelector(CONTROL_BUTTONS_SELECTOR);
    }

    function syncPlayerButtonStates() {
        if (typeof document !== "undefined" && document.hidden) return;
        if (settingsHubOpen()) return;
        var hash = (typeof location !== "undefined" && location.hash) ? location.hash : "";
        if (hash && hash.indexOf("watch") === -1) return;
        if (anyControlButtonPresent()) {
            ctrlButtonBuckets = bucketControlButtons();
            try {
                updateControlButtonDom("Volume Boost", "boost", volumeBoostActive, boostText(), boostText(), "");
                var rem = sleepDeadline - Date.now();
                var sleepOn = sleepPresetMins > 0 && rem > 0;
                var remStr = sleepOn ? formatRemaining(rem) : "";
                updateControlButtonDom(
                    "Sleep Timer",
                    "sleep",
                    sleepOn,
                    sleepText(remStr),
                    sleepText(""),
                    remStr
                );
                updateControlButtonDom(
                    "Screen Dimming Toggle",
                    "dim",
                    dimActive,
                    dimText(),
                    dimText(),
                    ""
                );
                var qCount = (window.birdyQueue && typeof window.birdyQueue.count === "function") ? window.birdyQueue.count() : 0;
                updateControlButtonDom(
                    "Video Queue",
                    "queue",
                    qCount > 0,
                    queueText(qCount),
                    queueText(0),
                    qCount > 0 ? String(qCount) : ""
                );
                var chList = getActiveVideoChapters();
                updateControlButtonDom(
                    "Video Chapters",
                    "chapters",
                    chList.length > 0,
                    chaptersText(),
                    chaptersText(),
                    ""
                );
            } finally { ctrlButtonBuckets = null; }
        }
        syncDimInsideSettingsMenu();
    }
    if (typeof window !== "undefined") window.birdySyncQueueButton = syncPlayerButtonStates;

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        window.addEventListener("focusin", function () {
            syncPlayerButtonStates();
            syncSubSearchPreviewForFocus();
        }, true);
        // The focus is going to another element (relatedTarget): its focusin comes at once, in the same task, and
        // does the same work, so this one would only be overwritten before anything is drawn.
        window.addEventListener("focusout", function (e) {
            if (e && e.relatedTarget) return;
            syncPlayerButtonStates();
        }, true);
        var syncButtonsSoon = coalesce(syncPlayerButtonStates, 30);
        var syncDimMenuSoon = coalesce(syncDimInsideSettingsMenu, 120);
        var syncSubSearchSoon = coalesce(syncSubSearchPreviewForFocus, 45);
        var syncQuickNavSoon = coalesce(syncQuickNavBar, 80);
        window.addEventListener("keydown", function (ev) {
            syncButtonsSoon();
            syncDimMenuSoon();
            syncSubSearchSoon();
            kickQuickNavTracking();
            syncQuickNavSoon();
        }, true);
    }

    function injectPipButton(controls) {
        var targetList = controlTargetList(controls, "BIRDY_PIP_BUTTON");
        if (!targetList) return;
        var pipAction = {
            setClientSettingEndpoint: {
                settingDatas: [{ clientSettingEnum: { item: "BIRDY_ENTER_PIP_REQUEST" }, boolValue: true }]
            }
        };
        pushControlButton(targetList, "BIRDY_PIP_BUTTON", "OPEN_IN_NEW", "PiP", "Picture-in-Picture", "Picture-in-Picture", pipAction);
    }

    // OK on the PiP button produces a keydown AND a click, and the app handles the key too: ask the native
    // side once per press instead of up to three times (it could toggle PiP in and straight out again).
    var lastEnterPipAt = 0;
    function requestEnterPip() {
        var now = Date.now();
        if (now - lastEnterPipAt < 600 && now >= lastEnterPipAt) return;
        lastEnterPipAt = now;
        youtv.report("@enterpip");
    }

    function isPipElement(el) {
        return hasLabelAbove(el, "Picture-in-Picture");
    }

    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("click", function (e) {
            if (isPipElement(e.target)) {
                requestEnterPip();
            } else if (isBoostElement(e.target)) {
                halt(e);
                toggleVolumeBoost();
            } else if (isSleepElement(e.target)) {
                halt(e);
                cycleSleepTimer();
            } else if (isDimToggleElement(e.target)) {
                halt(e);
                toggleScreenDim();
            } else if (isDimMenuElement(e.target)) {
                halt(e);
                openDimDrawer();
            } else if (isQueueElement(e.target)) {
                halt(e);
                if (window.birdyQueue && typeof window.birdyQueue.openDrawer === "function") window.birdyQueue.openDrawer();
            } else if (isChaptersElement(e.target)) {
                halt(e);
                openChaptersDrawer();
            } else if (isSubSearchElement(e.target)) {
                halt(e);
                openSubSearchDrawer(true);
            }
        }, true);
        function isNativeOverlayOrSearchOpen() {
            try {
                var h = String(location.hash || "").toLowerCase();
                if (h && h.indexOf("watch") === -1) return true;
                if (document.getElementById("birdy-custom-speed-drawer") || document.getElementById("birdy-dim-drawer")) return true;
                var vw = window.innerWidth || 1920;
                var vh = window.innerHeight || 1080;
                // If our injected Screen Dimming row in Video Settings is visible on-screen, Settings menu is open!
                var dimRow = document.querySelector("[aria-label='Screen Dimming Menu'], .birdy-dim-menu-row");
                if (dimRow && dimRow.getBoundingClientRect) {
                    var dr = dimRow.getBoundingClientRect();
                    if (dr.width > 80 && dr.height > 20 && dr.right > 20 && dr.left < vw - 20 && dr.bottom > 20 && dr.top < vh - 20) {
                        var dcs = window.getComputedStyle ? window.getComputedStyle(dimRow) : null;
                        if (!dcs || (dcs.display !== "none" && dcs.visibility !== "hidden" && parseFloat(dcs.opacity) >= 0.05)) return true;
                    }
                }
                var els = document.querySelectorAll(
                    "ytlr-search-page, ytlr-search-container, ytlr-search-text-box, ytlr-keyboard, ytlr-search-keyboard, " +
                    "ytlr-overlay-panel, ytlr-modal-overlay, ytlr-dialog, ytlr-dialog-renderer, ytlr-overlay-two-column-renderer, " +
                    "ytlr-engagement-panel-section-list-renderer, ytlr-multi-page-menu-renderer, ytlr-menu-renderer"
                );
                for (var i = 0; i < els.length; i++) {
                    var el = els[i];
                    var r = el.getBoundingClientRect();
                    if (r.width <= 80 || r.height <= 80) continue;
                    if (r.right <= 20 || r.left >= vw - 20 || r.bottom <= 20 || r.top >= vh - 20) continue;
                    var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
                    if (cs && (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05)) continue;
                    return true;
                }
            } catch (e) {}
            return false;
        }

        document.addEventListener("keydown", function (e) {
            var code = e.keyCode || e.which;
            if (document.getElementById("birdy-queue-drawer-backdrop") || document.getElementById("birdy-browse-overlay-backdrop")) return;
            // Handle custom Quick Actions pill bar focus & D-pad navigation (ONLY when enabled and Search / native overlays are NOT open)
            if (playerFeature && playerFeature.enabled() && playerFeature.settings.get("show_top_nav") &&
                quickNavEl && quickNavEl.style.display === "flex" && quickNavEl.style.visibility !== "hidden") {
                if (isNativeOverlayOrSearchOpen()) {
                    quickNavPivotDepth = 0;
                    if (quickNavFocused) {
                        quickNavFocused = false;
                        quickNavFromPivot = false;
                        updateQuickNavVisuals();
                    }
                } else if (quickNavFocused) {
                    if (code === 37) {
                        quickNavIdx = Math.max(0, quickNavIdx - 1);
                        updateQuickNavVisuals();
                        stealKey(e);
                        return;
                    }
                    if (code === 39) {
                        quickNavIdx = Math.min(quickNavBtns.length - 1, quickNavIdx + 1);
                        updateQuickNavVisuals();
                        stealKey(e);
                        return;
                    }
                    if (code === 13 || code === 23 || code === 66) {
                        var kinds = ["search", "home"];
                        triggerQuickNavAction(kinds[quickNavIdx] || "search");
                        stealKey(e);
                        return;
                    }
                    if (code === 27 || code === 8 || code === 4) {
                        quickNavFocused = false;
                        quickNavFromPivot = false;
                        updateQuickNavVisuals();
                        stealKey(e);
                        return;
                    }
                    if (code === 38) {
                        var cameFromPivot = quickNavFromPivot;
                        quickNavFocused = false;
                        quickNavFromPivot = false;
                        updateQuickNavVisuals();
                        if (cameFromPivot) {
                            quickNavBypassUp = true;
                            setTimeout(function () { quickNavBypassUp = false; }, 140);
                            return;
                        }
                        stealKey(e);
                        return;
                    }
                    if (code === 40) {
                        var wasFromPivot = quickNavFromPivot;
                        quickNavFocused = false;
                        quickNavFromPivot = false;
                        quickNavPivotDepth = 0;
                        updateQuickNavVisuals();
                        if (wasFromPivot) {
                            stealKey(e);
                            return;
                        }
                        quickNavBypassDown = true;
                        setTimeout(function () { quickNavBypassDown = false; }, 140);
                        return;
                    }
                } else if (code === 27 || code === 8 || code === 4) {
                    quickNavPivotDepth = 0;
                } else if (code === 40 && !quickNavBypassDown) {
                    var pv = firstPivot();
                    var qRectD = quickNavEl && quickNavEl.getBoundingClientRect ? quickNavEl.getBoundingClientRect() : null;
                    var vhD = window.innerHeight || 1080;
                    var vwD = window.innerWidth || 1920;
                    // 1. If ANY element inside ytlr-pivot (Suggested videos) is focused, NEVER steal Down!
                    var pivFocD = pv ? pv.querySelector(".zylon-focus, .focused, [focused]") : null;
                    var pivotHasFocus = !!pivFocD;
                    if (pivotHasFocus) {
                        // Track how many rows down the user scrolled inside ytlr-pivot (only increment if a row exists below)
                        var fdr = pivFocD.getBoundingClientRect ? pivFocD.getBoundingClientRect() : null;
                        var hasBelow = false;
                        if (fdr) {
                            var belowEls = pv.querySelectorAll("ytlr-shelf-renderer, ytlr-tile-renderer");
                            for (var bi = 0; bi < belowEls.length; bi++) {
                                var br = belowEls[bi].getBoundingClientRect ? belowEls[bi].getBoundingClientRect() : null;
                                if (br && br.height > 40 && br.top > fdr.bottom - 20) {
                                    hasBelow = true;
                                    break;
                                }
                            }
                        }
                        if (hasBelow) quickNavPivotDepth++;
                    }
                    // 2. Quick nav bar is only reachable via Down when quickNavEl itself is ACTUALLY visible on-screen
                    //    (not faded out during fullscreen video!) AND focus is NOT on the seekbar.
                    var barVisible = isElementTreeVisible(quickNavEl);
                    var aeD = document.activeElement;
                    var onSeekbar = !!(aeD && aeD.closest && aeD.closest(
                        "[idomkey='progress-bar'], [idomkey='slider'], ytlr-progress-bar, ytlr-multi-markers-player-bar-renderer, ytlr-scrubber, [role='slider']"
                    ));
                    var barInPlayerPosition = !!(barVisible && !onSeekbar &&
                        qRectD && qRectD.height > 20 && qRectD.top > vhD * 0.42 && qRectD.top < vhD - 10);
                    if (!pivotHasFocus && barInPlayerPosition) {
                        quickNavPivotDepth = 0;
                        var focList = document.querySelectorAll(".zylon-focus, .focused, [focused]");
                        var inWideMenuRow = false;
                        for (var fli = 0; fli < focList.length; fli++) {
                            var fn = focList[fli];
                            if (quickNavEl && quickNavEl.contains(fn)) continue;
                            if (fn.closest && fn.closest("ytlr-progress-bar, .ytlr-progress-bar, ytlr-multi-markers-player-bar-renderer, [role='slider']")) {
                                onSeekbar = true;
                                break;
                            }
                            var fr = fn.getBoundingClientRect ? fn.getBoundingClientRect() : null;
                            if (!fr || fr.width < 10 || fr.height < 10) continue;
                            if (fr.right <= 10 || fr.left >= vwD - 10 || fr.bottom <= 10 || fr.top >= vhD - 10) continue;
                            // Right-side Settings / Quality / Captions / Audio / Comments rows are wide (>320px) on the right side
                            if (fr.width > 320 && fr.left > vwD * 0.42) {
                                inWideMenuRow = true;
                                break;
                            }
                            if (pv && pv.contains(fn)) {
                                pivotHasFocus = true;
                                break;
                            }
                        }
                        if (!pivotHasFocus && !inWideMenuRow && !onSeekbar) {
                            quickNavFocused = true;
                            quickNavFromPivot = false;
                            quickNavIdx = 0;
                            updateQuickNavVisuals();
                            stealKey(e);
                            return;
                        }
                    }
                } else if (code === 38 && !quickNavBypassUp) {
                    var pvUp = firstPivot();
                    var pivFoc = pvUp ? pvUp.querySelector(".zylon-focus, .focused, [focused]") : null;
                    var aeUp = document.activeElement;
                    var focUpNode = pivFoc || (aeUp && pvUp && pvUp.contains(aeUp) ? aeUp : null);
                    if (focUpNode && quickNavPivotDepth > 0) {
                        quickNavPivotDepth--;
                        return;
                    }
                    var qRect = quickNavEl && quickNavEl.getBoundingClientRect ? quickNavEl.getBoundingClientRect() : null;
                    var focUpRect = focUpNode && focUpNode.getBoundingClientRect ? focUpNode.getBoundingClientRect() : null;
                    var hasRowAbove = false;
                    if (pvUp && focUpRect) {
                        var pivRows = pvUp.querySelectorAll("ytlr-shelf-renderer, ytlr-tile-renderer");
                        for (var pri = 0; pri < pivRows.length; pri++) {
                            var pr = pivRows[pri];
                            if (pr === focUpNode || pr.contains(focUpNode) || (focUpNode.contains && focUpNode.contains(pr))) continue;
                            var prRect = pr.getBoundingClientRect ? pr.getBoundingClientRect() : null;
                            if (prRect && prRect.height > 40 && prRect.top < focUpRect.top - 80) {
                                hasRowAbove = true;
                                break;
                            }
                        }
                    }
                    var inPivotFirstRow = !!(focUpNode && quickNavPivotDepth === 0 && !hasRowAbove && qRect && qRect.height > 0 &&
                        qRect.top >= -20 && qRect.top < (window.innerHeight || 1080));
                    if (inPivotFirstRow) {
                        // Immediately activate quick-nav focus synchronously (0ms) so Play/Pause never flashes white,
                        // while letting Up pass through so YouTube TV smoothly slides back up to the player layout.
                        quickNavBypassUp = true;
                        quickNavFocused = true;
                        quickNavFromPivot = false;
                        quickNavIdx = 0;
                        updateQuickNavVisuals();
                        var reStrip = function () {
                            if (quickNavFocused) suppressNativeFocusVisuals(true);
                        };
                        if (typeof requestAnimationFrame === "function") requestAnimationFrame(reStrip);
                        setTimeout(reStrip, 35);
                        setTimeout(function () {
                            quickNavBypassUp = false;
                            reStrip();
                        }, 110);
                        return;
                    }
                }
            }
            if (dimDrawerBackdrop) {
                swallow(e);
                if (code === 38) {
                    updateDimDrawerFocus(dimDrawerFocusIdx - 1);
                } else if (code === 40) {
                    updateDimDrawerFocus(dimDrawerFocusIdx + 1);
                } else if (code === 13 || code === 23 || code === 66) {
                    setScreenDimLevel(DIM_LEVELS[dimDrawerFocusIdx]);
                    closeDimDrawer();
                } else if (code === 27 || code === 8 || code === 4 || code === 37) {
                    closeDimDrawer();
                }
                return;
            }
            if (chaptersDrawerBackdrop) {
                swallow(e);
                if (code === 38) {
                    updateChaptersDrawerFocus(chaptersDrawerFocusIdx - 1);
                } else if (code === 40) {
                    updateChaptersDrawerFocus(chaptersDrawerFocusIdx + 1);
                } else if (code === 13 || code === 23 || code === 66) {
                    jumpToChapter(activeChaptersList[chaptersDrawerFocusIdx]);
                } else if (code === 27 || code === 8 || code === 4 || code === 37) {
                    closeChaptersDrawer();
                }
                return;
            }
            if (subSearchBackdrop && subSearchActive) {
                swallow(e);
                if (code === 27 || code === 4) {
                    subSearchActive = false;
                    updateSubSearchFocus();
                    return;
                }
                // Hardware keyboard typing support
                if (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey &&
                    code !== 13 && code !== 23 && code !== 66) {
                    subSearchQuery += e.key.toLowerCase();
                    updateSubSearchQueryDisplay();
                    renderSubSearchList(subSearchQuery);
                    return;
                }
                if (code === 8) {
                    if (subSearchQuery.length > 0) {
                        subSearchQuery = subSearchQuery.slice(0, -1);
                        updateSubSearchQueryDisplay();
                        renderSubSearchList(subSearchQuery);
                    } else {
                        subSearchActive = false;
                        updateSubSearchFocus();
                    }
                    return;
                }
                if (subSearchMode === "kb") {
                    var kbRows = getSubKbRows();
                    if (code === 38) {
                        if (subSearchKbRow > 0) {
                            subSearchKbRow--;
                            if (subSearchKbCol >= kbRows[subSearchKbRow].length) subSearchKbCol = kbRows[subSearchKbRow].length - 1;
                            updateSubSearchFocus();
                        }
                    } else if (code === 40) {
                        if (subSearchKbRow < kbRows.length - 1) {
                            subSearchKbRow++;
                            if (subSearchKbCol >= kbRows[subSearchKbRow].length) subSearchKbCol = kbRows[subSearchKbRow].length - 1;
                            updateSubSearchFocus();
                        }
                    } else if (code === 37) {
                        if (subSearchKbCol > 0) {
                            subSearchKbCol--;
                            updateSubSearchFocus();
                        } else {
                            // Pressing Left from col 0 returns focus cleanly to the Search channels tab
                            subSearchActive = false;
                            updateSubSearchFocus();
                        }
                    } else if (code === 39) {
                        if (subSearchKbCol < kbRows[subSearchKbRow].length - 1) {
                            subSearchKbCol++;
                            updateSubSearchFocus();
                        } else if (subSearchItems.length > 0) {
                            subSearchMode = "list";
                            subSearchFocusIdx = 0;
                            updateSubSearchFocus();
                        }
                    } else if (code === 13 || code === 23 || code === 66) {
                        var kVal = kbRows[subSearchKbRow] && kbRows[subSearchKbRow][subSearchKbCol];
                        if (kVal) handleSubKbKeyPress(kVal);
                    }
                    return;
                }
                // List mode
                if (code === 38) {
                    if (subSearchFocusIdx > 0) {
                        subSearchFocusIdx--;
                        updateSubSearchFocus();
                    }
                } else if (code === 40) {
                    if (subSearchFocusIdx < subSearchItems.length - 1) {
                        subSearchFocusIdx++;
                        updateSubSearchFocus();
                    }
                } else if (code === 37) {
                    subSearchMode = "kb";
                    updateSubSearchFocus();
                } else if (code === 13 || code === 23 || code === 66) {
                    navigateToSubChannel(subSearchFiltered[subSearchFocusIdx]);
                }
                return;
            }
            // Pressing Right (39) while focused on the Search channels tab enters the embedded Search UI directly!
            if (code === 39 && subSearchBackdrop && !subSearchActive) {
                swallow(e);
                subSearchActive = true;
                subSearchMode = "kb";
                updateSubSearchFocus();
                return;
            }
            var dimSettingsRow = document.getElementById("birdy-dim-settings-row");
            if (dimSettingsRow) {
                if (dimSettingsRowFocused) {
                    if (code === 38) {
                        halt(e);
                        dimSettingsRowFocused = false;
                        updateDimSettingsRowVisual();
                        if (dimSettingsLastNativeBtn && typeof dimSettingsLastNativeBtn.focus === "function") {
                            try { dimSettingsLastNativeBtn.focus(); } catch (err) {}
                        }
                        return;
                    } else if (code === 13 || code === 23 || code === 66) {
                        halt(e);
                        openDimDrawer();
                        return;
                    } else if (code === 27 || code === 8 || code === 4 || code === 37) {
                        dimSettingsRowFocused = false;
                        if (dimSettingsRow.parentNode) dimSettingsRow.parentNode.removeChild(dimSettingsRow);
                    } else if (code === 40) {
                        halt(e);
                        return;
                    }
                } else if (code === 27 || code === 8 || code === 4) {
                    dimSettingsRowFocused = false;
                    if (dimSettingsRow.parentNode) dimSettingsRow.parentNode.removeChild(dimSettingsRow);
                } else if (code === 40 && dimSettingsLastNativeBtn) {
                    var ae = document.activeElement;
                    var isOnLast = (ae && (ae === dimSettingsLastNativeBtn || (dimSettingsLastNativeBtn.contains && dimSettingsLastNativeBtn.contains(ae)))) ||
                        (dimSettingsLastNativeBtn.classList && dimSettingsLastNativeBtn.classList.contains("focused")) ||
                        !!(dimSettingsLastNativeBtn.querySelector && dimSettingsLastNativeBtn.querySelector(".focused, [focused], [aria-selected='true']"));
                    if (isOnLast) {
                        swallow(e);
                        dimSettingsRowFocused = true;
                        updateDimSettingsRowVisual();
                        return;
                    }
                }
            }
            if (code === 13 || code === 23 || code === 66) {
                var activeEl = document.activeElement;
                // Each of the questions below needs an element with its label on the page: when there is none of
                // them (any page but the player with open controls and the subscriptions), none is asked.
                var labeled = labeledControlsPresent();
                if (isPipElement(activeEl) || focusedControl(labeled, "Picture-in-Picture")) {
                    requestEnterPip();
                    return;
                }
                if (isBoostElement(activeEl) || focusedControl(labeled, "Volume Boost")) {
                    halt(e);
                    toggleVolumeBoost();
                    return;
                }
                if (isSleepElement(activeEl) || focusedControl(labeled, "Sleep Timer")) {
                    halt(e);
                    cycleSleepTimer();
                    return;
                }
                if (isDimToggleElement(activeEl) || focusedControl(labeled, "Screen Dimming Toggle")) {
                    halt(e);
                    toggleScreenDim();
                    return;
                }
                if (isQueueElement(activeEl) || focusedControl(labeled, "Video Queue")) {
                    swallow(e);
                    if (window.birdyQueue && typeof window.birdyQueue.openDrawer === "function") window.birdyQueue.openDrawer();
                    return;
                }
                if (isChaptersElement(activeEl) || focusedControl(labeled, "Video Chapters")) {
                    swallow(e);
                    openChaptersDrawer();
                    return;
                }
                var allFoc = document.querySelectorAll(".focused, [focused], [aria-selected='true']");
                var focEl = allFoc && allFoc.length ? allFoc[allFoc.length - 1] : null;
                if (isSubSearchElement(activeEl) || focusedControl(labeled, "Search subscribed channels") || (focEl && isSubSearchElement(focEl))) {
                    swallow(e);
                    openSubSearchDrawer(true);
                    return;
                }
                var anyFocDimMenu = false;
                if (allFoc && allFoc.length) {
                    for (var dfi = 0; dfi < allFoc.length; dfi++) {
                        if (isDimMenuElement(allFoc[dfi])) { anyFocDimMenu = true; break; }
                    }
                }
                if (isDimMenuElement(activeEl) || anyFocDimMenu || (labeled && !!document.querySelector("[aria-label='Screen Dimming Menu'].focused, .focused [aria-label='Screen Dimming Menu'], .birdy-dim-menu-row.focused, .birdy-dim-menu-row[focused], .birdy-dim-menu-row.birdy-dim-menu-focused"))) {
                    swallow(e);
                    openDimDrawer();
                }
            }
        }, true);
    }

    function unlockSpeedButton(controls) {
        LISTS.forEach(function (list) {
            var items = controls[list];
            if (!Array.isArray(items)) return;
            for (var i = 0; i < items.length; i++) {
                var item = items[i];
                if (!item || !item.button) continue;
                var type = item.type || "";
                var br = item.button.buttonRenderer || item.button[Object.keys(item.button)[0]];
                if (!br) continue;
                if (/SPEED|PLAYBACK_RATE/i.test(type) || /SPEED|SLOW_MOTION/i.test(iconOf(item))) {
                    if (br.isDisabled) br.isDisabled = false;
                    if (br.disabledServiceEndpoint) delete br.disabledServiceEndpoint;
                }
            }
        });
    }

    // ---- Sidebar Tab Reordering (/guide) ------------------------------------------------------
    var SIDEBAR_ORDER_KEY = "yt.leanback.default::YOUTV_SIDEBAR_ORDER";

    // The parsed order is kept per stored string: /guide comes back several times per session and the setting
    // rarely changes between them.
    var sidebarRawSeen = null;
    var sidebarRanksSeen = null;

    function readSidebarOrder() {
        try {
            var raw = localStorage.getItem(SIDEBAR_ORDER_KEY);
            if (!raw) return null;
            if (raw === sidebarRawSeen) return sidebarRanksSeen;
            sidebarRawSeen = raw;
            sidebarRanksSeen = null;
            var parsed = youtv.rawParse(raw);
            var str = typeof parsed === "string"
                ? parsed.trim()
                : (parsed && typeof parsed.data === "string" ? parsed.data.trim() : "");
            if (!str) return null;
            var list = str.split(",").map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
            if (!list.length) return null;
            var ranks = Object.create(null);
            for (var r = 0; r < list.length; r++) ranks[list[r]] = r;
            sidebarRanksSeen = ranks;
            return ranks;
        } catch (e) {
            return null;
        }
    }

    var GUIDE_TOPIC_KEYS = ["gaming", "music", "news", "sports", "podcasts", "movies"];

    function classifyGuideEntry(entry) {
        var rdr = entry && entry.guideEntryRenderer;
        if (!rdr) return null;
        var nav = rdr.navigationEndpoint || {};
        var bid = nav.browseEndpoint && nav.browseEndpoint.browseId ? String(nav.browseEndpoint.browseId) : "";
        var iconType = rdr.icon && rdr.icon.iconType ? String(rdr.icon.iconType).toUpperCase() : "";
        if (nav.searchEndpoint || bid === "FEsearch" || iconType === "SEARCH") return "search";
        if (nav.reelWatchEndpoint || bid === "FEshorts" || iconType === "TAB_SHORTS" || iconType === "SHORTS") return "shorts";
        if (bid === "FEwhat_to_watch" || bid === "FEtopics" || iconType === "WHAT_TO_WATCH" || iconType === "HOME") return "home";
        if (bid === "FEsubscriptions" || iconType === "SUBSCRIPTIONS" || iconType === "TAB_SUBSCRIPTIONS") return "subscriptions";
        if (bid === "FElibrary" || bid === "FEyou" || bid === "FEmy_youtube" ||
            iconType === "VIDEO_LIBRARY" || iconType === "LIBRARY_OUTLINE" || iconType === "TAB_LIBRARY") return "library";
        if (/^FEtopics_./.test(bid)) {
            var suf = bid.slice("FEtopics_".length).toLowerCase();
            for (var i = 0; i < GUIDE_TOPIC_KEYS.length; i++) {
                if (suf.indexOf(GUIDE_TOPIC_KEYS[i]) === 0) return GUIDE_TOPIC_KEYS[i];
            }
        }
        return null;
    }

    function wasTouched(list, sec) {
        for (var i = 0; i < list.length; i++) if (list[i].sec === sec) return true;
        return false;
    }

    function reorderGuideTabs(response) {
        if (!response || !Array.isArray(response.items)) return;
        var rankMap = readSidebarOrder();
        if (!rankMap) return;

        var collected = [];
        var primarySec = null;
        var firstSlotInPrimary = -1;
        var touchedSections = [];

        for (var si = 0; si < response.items.length; si++) {
            var sec = response.items[si] && response.items[si].guideSectionRenderer;
            if (!sec || !Array.isArray(sec.items)) continue;
            var hasAny = false;
            var keptNonReorderable = [];
            for (var ei = 0; ei < sec.items.length; ei++) {
                var entry = sec.items[ei];
                var tabId = classifyGuideEntry(entry);
                if (tabId) {
                    if (!primarySec) {
                        primarySec = sec;
                        firstSlotInPrimary = keptNonReorderable.length;
                    }
                    hasAny = true;
                    collected.push({
                        entry: entry,
                        rank: typeof rankMap[tabId] === "number" ? rankMap[tabId] : 999,
                        origIdx: collected.length
                    });
                } else {
                    keptNonReorderable.push(entry);
                }
            }
            if (hasAny) touchedSections.push({ sec: sec, kept: keptNonReorderable });
        }

        // Nothing is taken out of the response before it is certain the tabs go back in: with a single tab the
        // sections used to be emptied here and the tab was gone from the menu.
        if (!primarySec || collected.length < 2) return;
        for (var ts = 0; ts < touchedSections.length; ts++) touchedSections[ts].sec.items = touchedSections[ts].kept;

        collected.sort(function (a, b) {
            return a.rank !== b.rank ? (a.rank - b.rank) : (a.origIdx - b.origIdx);
        });
        var sortedEntries = collected.map(function (c) { return c.entry; });
        var insertAt = firstSlotInPrimary >= 0 && firstSlotInPrimary <= primarySec.items.length ? firstSlotInPrimary : 0;
        Array.prototype.splice.apply(primarySec.items, [insertAt, 0].concat(sortedEntries));

        // Remove any secondary section that became completely empty after consolidation
        for (var rm = response.items.length - 1; rm >= 0; rm--) {
            var s = response.items[rm] && response.items[rm].guideSectionRenderer;
            if (s && s !== primarySec && Array.isArray(s.items) && s.items.length === 0 && wasTouched(touchedSections, s)) {
                response.items.splice(rm, 1);
            }
        }
        youtv.report("sidebar: reordered " + collected.length + " tab(s)");
    }

    var playerFeature = youtv.feature({
        id: "player",
        nameKey: "feature.player.name",
        summaryKey: "feature.player.summary",
        defaultEnabled: true,
        settings: BUTTONS.map(function (b) { return { key: b.key, titleKey: b.titleKey, default: false }; }).concat([
            { key: "related", titleKey: "player.related.title", summaryKey: "player.related.summary", default: false },
            { key: "show_pip", titleKey: "player.show_pip.title", summaryKey: "player.show_pip.summary", default: false },
            { key: "show_boost", titleKey: "player.show_boost.title", summaryKey: "player.show_boost.summary", default: false },
            { key: "show_sleep", titleKey: "player.show_sleep.title", summaryKey: "player.show_sleep.summary", default: false },
            { key: "show_dim_menu", titleKey: "player.show_dim_menu.title", summaryKey: "player.show_dim_menu.summary", default: false },
            { key: "show_dim_btn", titleKey: "player.show_dim_btn.title", summaryKey: "player.show_dim_btn.summary", default: false },
            { key: "show_queue", titleKey: "player.show_queue.title", summaryKey: "player.show_queue.summary", default: false },
            { key: "show_chapters", titleKey: "player.show_chapters.title", summaryKey: "player.show_chapters.summary", default: true },
            { key: "sub_search", titleKey: "subs.search.setting_title", summaryKey: "subs.search.setting_summary", default: true },
            { key: "queue_longpress", titleKey: "player.queue_longpress.title", summaryKey: "player.queue_longpress.summary", default: false },
            { key: "show_top_nav", titleKey: "player.show_top_nav.title", summaryKey: "player.show_top_nav.summary", default: false },
            { key: "hide_endscreen", titleKey: "player.hide_endscreen.title", summaryKey: "player.hide_endscreen.summary", default: false },
            { key: "hide_watermark", titleKey: "player.hide_watermark.title", summaryKey: "player.hide_watermark.summary", default: false }
        ]),
        onResponse: function (response, settings, text) {
            // Capture the exact Library browseId from /guide (FElibrary vs FEyou vs FEmy_youtube)
            if (Array.isArray(response.items)) {
                for (var gi = 0; gi < response.items.length; gi++) {
                    var sec = response.items[gi] && response.items[gi].guideSectionRenderer;
                    if (!sec || !Array.isArray(sec.items)) continue;
                    for (var ge = 0; ge < sec.items.length; ge++) {
                        var rdr = sec.items[ge] && sec.items[ge].guideEntryRenderer;
                        if (!rdr) continue;
                        var nav = rdr.navigationEndpoint || {};
                        var bid = nav.browseEndpoint && nav.browseEndpoint.browseId;
                        var iconType = rdr.icon && rdr.icon.iconType;
                        if (bid && (bid === "FElibrary" || bid === "FEyou" || bid === "FEmy_youtube" ||
                            iconType === "VIDEO_LIBRARY" || iconType === "LIBRARY_OUTLINE" || iconType === "TAB_LIBRARY")) {
                            startupLibraryBrowseId = bid;
                            try { localStorage.setItem("yt.leanback.default::YOUTV_STARTUP_LIBRARY_ID", bid); } catch (e) {}
                        }
                    }
                }
                reorderGuideTabs(response);
            }
            // Always disable YouTube TV's "Video paused. Continue watching?" (youThere) idle prompt
            if (Array.isArray(response.messages)) {
                response.messages = response.messages.filter(function (m) {
                    return !(m && (m.youThereRenderer || m.youThereData));
                });
            }
            if (response.playerConfig && response.playerConfig.youThereConfig) {
                delete response.playerConfig.youThereConfig;
            }
            if (response.playerResponse) {
                if (Array.isArray(response.playerResponse.messages)) {
                    response.playerResponse.messages = response.playerResponse.messages.filter(function (m) {
                        return !(m && (m.youThereRenderer || m.youThereData));
                    });
                }
                if (response.playerResponse.playerConfig && response.playerResponse.playerConfig.youThereConfig) {
                    delete response.playerResponse.playerConfig.youThereConfig;
                }
            }
            if (settings.get("hide_endscreen") && response.endscreen) {
                delete response.endscreen;
            }
            if (settings.get("hide_watermark") && response.annotations) {
                delete response.annotations;
            }
            applyPlayerCss(!!settings.get("related"), !!settings.get("hide_endscreen"), !!settings.get("hide_watermark"));
            extractChaptersFromResponse(response, text);
            processSubscriptionsResponse(response, !!settings.get("sub_search"), text);
            adjustGridColumnsForCardScale(response, text);
            var controls = response.transportControls && response.transportControls.transportControlsRenderer;
            if (!controls) return;
            var removed = filterControls(controls, settings);
            unlockSpeedButton(controls);
            if (settings.get("show_pip")) injectPipButton(controls);
            if (settings.get("show_boost")) injectBoostButton(controls);
            if (settings.get("show_sleep")) injectSleepButton(controls);
            if (settings.get("show_dim_menu")) injectDimMenuItem(controls);
            if (settings.get("show_dim_btn")) injectDimToggleButton(controls);
            if (settings.get("show_queue")) injectQueueButton(controls);
            if (settings.get("show_chapters")) injectChaptersButton(controls);
            if (removed) youtv.report("player: removed " + removed + " button(s)");
        }
    });

    // Runtime loop for Sleep Timer, CSS sync, and active button visual state
    if (typeof setInterval === "function" && typeof document !== "undefined") {
        syncQuickNavBar();
        setInterval(function () {
            if (!playerFeature) return;
            if (!document.hidden) {
                // The UI syncs are isolated: if one throws on an odd DOM state, the "Continue watching?" handling
                // and above all the sleep-timer deadline below must still run on every tick.
                try {
                    var enabled = playerFeature.enabled();
                    applyPlayerCss(
                        enabled && !!playerFeature.settings.get("related"),
                        enabled && !!playerFeature.settings.get("hide_endscreen"),
                        enabled && !!playerFeature.settings.get("hide_watermark")
                    );
                    applyDimOverlay();
                    syncQuickNavBar();
                    // Also runs syncDimInsideSettingsMenu(), so it is not called separately here.
                    syncPlayerButtonStates();
                } catch (eUi) {}
                // Keep YouTube's Last Active Client Time fresh so "Continue watching?" never pauses playback
                var playingVid = document.querySelector ? document.querySelector("video") : null;
                if (playingVid && !playingVid.paused) {
                    try { window._lact = Date.now(); } catch (eLact) {}
                }
                var youThere = document.querySelector ? document.querySelector("ytlr-you-there-renderer") : null;
                if (youThere) {
                    var yesBtn = youThere.querySelector("ytlr-button, [role='button'], button");
                    if (yesBtn && typeof yesBtn.click === "function") {
                        try { yesBtn.click(); } catch (eYt) {}
                    }
                }
            }
            if (sleepDeadline > 0 && Date.now() >= sleepDeadline) {
                sleepDeadline = 0;
                sleepPresetMins = 0;
                saveSleepState();
                var video = document.querySelector ? document.querySelector("video") : null;
                if (video && !video.paused) {
                    try { video.pause(); } catch (e) {}
                }
                showPlayerToast(T("player.sleep_timer.paused", "Sleep Timer: Playback paused"));
                youtv.report("player: sleep timer paused playback");
                syncPlayerButtonStates();
            }
        }, 1000);
    }

    // Background play: reload video at current position when Android recreates the video surface
    window.birdyBackgroundPlayResume = function () {
        try {
            var player = document.getElementById("movie_player") || document.querySelector(".html5-video-player");
            if (!player || typeof player.loadVideoById !== "function" || typeof player.getVideoData !== "function") {
                youtv.report("bgplay: no player to reload");
                return;
            }
            var data = player.getVideoData() || {};
            if (!data.video_id) return;
            var video = document.querySelector("video");
            var paused = !window.__birdyBackgroundActive && !!(video && video.paused);
            var start = typeof player.getCurrentTime === "function" ? player.getCurrentTime() : 0;
            var isLive = !!data.isLive;
            player.loadVideoById(isLive ? { videoId: data.video_id } : { videoId: data.video_id, startSeconds: start });
            if (paused && typeof player.pauseVideo === "function") {
                setTimeout(function () { player.pauseVideo(); }, 500);
            }
            youtv.report("bgplay: reloaded " + data.video_id + " at " + Math.round(start) + "s");
        } catch (e) {
            youtv.report("bgplay: reload failed: " + e);
        }
    };

    // Background play: keep page appearing visible/focused while active in the background
    if (typeof window !== "undefined" && !window.birdyBackgroundPlaySetActive) {
        var docProto = typeof Document !== "undefined" ? Document.prototype : null;
        var origVis = {};
        if (docProto) ["visibilityState", "hidden", "webkitVisibilityState", "webkitHidden"].forEach(function (name) {
            var d = Object.getOwnPropertyDescriptor(docProto, name);
            if (!d || !d.get) return;
            origVis[name] = d.get;
            try {
                Object.defineProperty(document, name, {
                    configurable: true,
                    get: function () {
                        if (window.__birdyBackgroundActive) return /State$/.test(name) ? "visible" : false;
                        return origVis[name].call(document);
                    }
                });
            } catch (e) {}
        });
        ["visibilitychange", "webkitvisibilitychange", "blur", "pagehide", "freeze"].forEach(function (type) {
            // Only the page-level events: a capture listener on window/document also sees the blur of every
            // element, and swallowing those broke the app's own focus handling while background play was on.
            var block = function (e) {
                if (window.__birdyBackgroundActive && (e.target === window || e.target === document)) e.stopImmediatePropagation();
            };
            try {
                document.addEventListener(type, block, true);
                window.addEventListener(type, block, true);
            } catch (e) {}
        });
        window.birdyBackgroundPlaySetActive = function (active) {
            window.__birdyBackgroundActive = !!active;
        };
    }

    var BG_PLAY_KEY = "yt.leanback.default::YOUTV_VIDEO_BACKGROUND_PLAY";
    var SEEK_STEP_KEY = "yt.leanback.default::YOUTV_VIDEO_SEEK_STEP";

    var seekStepRaw = null, seekStepValue = 0;
    function readSeekStepSeconds() {
        try {
            var raw = localStorage.getItem(SEEK_STEP_KEY);
            if (!raw) return 0;
            if (raw === seekStepRaw) return seekStepValue;
            var p = JSON.parse(raw);
            var val = typeof p === "string" ? p : (p && typeof p.data === "string" ? p.data : "");
            var n = (!val || val === "default") ? 0 : parseInt(val, 10);
            seekStepValue = (n > 0 && n <= 120) ? n : 0;
            seekStepRaw = raw;
            return seekStepValue;
        } catch (e) { return 0; }
    }

    function shouldInterceptSeek() {
        if (typeof document === "undefined") return false;
        if (document.querySelector(".birdy-yt-screen.show, .birdy-yt-dropdown-backdrop, .birdy-speed-backdrop, .birdy-dim-backdrop")) return false;
        var hash = (typeof location !== "undefined" && location.hash) ? location.hash : "";
        if (/^#\/(shorts|browse|search|settings)/i.test(hash)) return false;
        var active = document.activeElement;
        if (active && active.closest) {
            if (active.closest("[idomkey='progress-bar'], [idomkey='slider'], ytlr-progress-bar, ytlr-scrubber")) {
                return true;
            }
            if (active.closest(
                "ytlr-transport-controls, ytlr-button, ytlr-toggle-button-renderer, [role='button'], " +
                "[role='menuitem'], [role='dialog'], ytlr-overlay-panel, ytlr-popup-container, " +
                "ytlr-pivot, ytlr-shelf-renderer, ytlr-watch-metadata, ytlr-guide, ytlr-tile-renderer, input, textarea"
            )) {
                return false;
            }
        }
        var tag = active && active.tagName ? active.tagName.toUpperCase() : "";
        if (!active || tag === "BODY" || tag === "HTML" || tag === "VIDEO" ||
            tag === "YTLR-WATCH-DEFAULT" || tag === "YTLR-PLAYER-OVERLAY" ||
            (active.id && active.id === "movie_player")) {
            return true;
        }
        return false;
    }

    if (typeof window !== "undefined" && !window.__birdySeekStepBound && typeof document !== "undefined" && typeof document.addEventListener === "function") {
        window.__birdySeekStepBound = true;
        var lastSeekCode = 0;
        var lastSeekAt = 0;
        var seekKeyReleased = true;
        var seekKeyDownAt = 0;
        var seekBurstTotal = 0;
        var seekBurstResetTimer = null;
        var suppressNextSeekKeyupCode = 0;

        function isFocusedOnSeekbar() {
            var active = document.activeElement;
            return !!(active && active.closest && active.closest("[idomkey='progress-bar'], [idomkey='slider'], ytlr-progress-bar, ytlr-scrubber"));
        }

        document.addEventListener("keydown", function (e) {
            var code = e.keyCode || e.which;
            if (code !== 37 && code !== 39) return;
            var step = readSeekStepSeconds();
            if (!step) return;
            if (!shouldInterceptSeek()) return;
            var video = document.querySelector("video");
            if (!video || !isFinite(video.duration) || video.duration <= 0) return;

            // A keyup that never arrives (focus moved, a dialog opened mid-press) must not turn the feature
            // off until the next keyup: a real hold keeps sending keydowns, so a long silence means "released".
            var keyDownNow = Date.now();
            if (!seekKeyReleased && keyDownNow - seekKeyDownAt > 1200) seekKeyReleased = true;
            seekKeyDownAt = keyDownNow;

            // Long-press (holding Left/Right) must scrub the seekbar natively, never count as a double-tap.
            if (e.repeat || !seekKeyReleased) {
                lastSeekCode = 0;
                lastSeekAt = 0;
                suppressNextSeekKeyupCode = 0;
                return;
            }
            seekKeyReleased = false;

            var now = Date.now();
            var isDoubleTap = (code === lastSeekCode && (now - lastSeekAt) <= 450);
            lastSeekCode = code;
            lastSeekAt = now;

            // When controls are hidden (not on seekbar), swallow the 1st tap too so YouTube TV
            // does not pop open the seekbar / play-pause overlay on double-tap.
            if (!isDoubleTap) {
                if (!isFocusedOnSeekbar()) {
                    suppressNextSeekKeyupCode = code;
                    swallow(e);
                }
                return;
            }

            suppressNextSeekKeyupCode = code;
            var player = document.getElementById("movie_player") || document.querySelector(".html5-video-player");
            var dir = code === 39 ? 1 : -1;
            var current = (player && typeof player.getCurrentTime === "function") ? player.getCurrentTime() : video.currentTime;
            var target = Math.max(0, Math.min(video.duration, current + dir * step));
            swallow(e);
            try {
                if (player && typeof player.seekTo === "function") player.seekTo(target, true);
                else video.currentTime = target;
            } catch (err) {
                try { video.currentTime = target; } catch (e2) {}
            }
            if ((dir > 0 && seekBurstTotal < 0) || (dir < 0 && seekBurstTotal > 0)) {
                seekBurstTotal = 0;
            }
            seekBurstTotal += dir * step;
            clearTimeout(seekBurstResetTimer);
            seekBurstResetTimer = setTimeout(function () { seekBurstTotal = 0; }, 1400);
            showPlayerToast((seekBurstTotal > 0 ? "+" : "") + seekBurstTotal + "s", dir < 0 ? "left" : "right");
        }, true);

        document.addEventListener("keyup", function (e) {
            var code = e.keyCode || e.which;
            if (code === 37 || code === 39) {
                seekKeyReleased = true;
            }
            if (suppressNextSeekKeyupCode && code === suppressNextSeekKeyupCode) {
                suppressNextSeekKeyupCode = 0;
                swallow(e);
            }
        }, true);
    }
    var backgroundPlayReported = null;
    var bgPlayRaw = null, bgPlayValue = false;
    function readBgPlayEnabled() {
        try {
            var raw = localStorage.getItem(BG_PLAY_KEY);
            if (!raw) return false;
            if (raw === bgPlayRaw) return bgPlayValue;
            var p = JSON.parse(raw);
            bgPlayValue = p === true || (p && p.data === true);
            bgPlayRaw = raw;
            return bgPlayValue;
        } catch (e) { return false; }
    }
    function syncBgPlaySetting() {
        var bgOn = readBgPlayEnabled();
        if (bgOn !== backgroundPlayReported) {
            backgroundPlayReported = bgOn;
            youtv.report("@bgplay " + (bgOn ? "1" : "0"));
        }
    }
    if (typeof window !== "undefined" && !window.__birdyBackgroundPlayTimer && typeof setInterval === "function") {
        syncBgPlaySetting();
        window.__birdyBackgroundPlayTimer = setInterval(syncBgPlaySetting, 1000);
    }

    // ---- Appearance: On-screen TV Clock + Video End-Time Clock ---------------------------------
    var CLOCK_KEY = "yt.leanback.default::YOUTV_APPEARANCE_CLOCK";
    var CLOCK_ALWAYS_KEY = "yt.leanback.default::YOUTV_APPEARANCE_CLOCK_ALWAYS";
    var CLOCK_FMT_KEY = "yt.leanback.default::YOUTV_APPEARANCE_CLOCK_FORMAT";
    var CLOCK_END_KEY = "yt.leanback.default::YOUTV_APPEARANCE_CLOCK_END";
    var CLOCK_END_ALWAYS_KEY = "yt.leanback.default::YOUTV_APPEARANCE_CLOCK_END_ALWAYS";
    var birdyClockEl = null;
    var birdyEndClockEl = null;
    var birdyEndClockTextEl = null;
    var lastClockText = "";
    var lastClockVisible = false;
    var lastEndClockText = "";
    var lastEndClockVisible = false;
    var lastEndClockTop = "";
    var clockSettingsDirty = true;
    var cachedClockEnabled = false;
    var cachedClockAlways = false;
    var cachedClockFmt = "12h";
    var cachedClockEndEnabled = false;
    var cachedClockEndAlways = false;

    function refreshClockSettings() {
        clockSettingsDirty = false;
        cachedClockEnabled = false;
        cachedClockAlways = false;
        cachedClockFmt = "12h";
        cachedClockEndEnabled = false;
        cachedClockEndAlways = false;
        try {
            var r1 = localStorage.getItem(CLOCK_KEY);
            if (r1) {
                var p1 = JSON.parse(r1);
                cachedClockEnabled = p1 === true || (p1 && p1.data === true);
            }
            var r2 = localStorage.getItem(CLOCK_ALWAYS_KEY);
            if (r2) {
                var p2 = JSON.parse(r2);
                cachedClockAlways = p2 === true || (p2 && p2.data === true);
            }
            var r3 = localStorage.getItem(CLOCK_FMT_KEY);
            if (r3) {
                var p3 = JSON.parse(r3);
                var val = typeof p3 === "string" ? p3 : (p3 && typeof p3.data === "string" ? p3.data : "12h");
                cachedClockFmt = val === "24h" ? "24h" : "12h";
            }
            var r4 = localStorage.getItem(CLOCK_END_KEY);
            if (r4) {
                var p4 = JSON.parse(r4);
                cachedClockEndEnabled = p4 === true || (p4 && p4.data === true);
            }
            var r5 = localStorage.getItem(CLOCK_END_ALWAYS_KEY);
            if (r5) {
                var p5 = JSON.parse(r5);
                cachedClockEndAlways = p5 === true || (p5 && p5.data === true);
            }
        } catch (e) {}
    }

    function isClockEnabled() {
        if (clockSettingsDirty) refreshClockSettings();
        return cachedClockEnabled;
    }

    function isEndClockEnabled() {
        if (clockSettingsDirty) refreshClockSettings();
        return cachedClockEndEnabled;
    }

    function isEndClockAlwaysOn() {
        if (clockSettingsDirty) refreshClockSettings();
        return cachedClockEndAlways;
    }

    function getClockFormat() {
        if (clockSettingsDirty) refreshClockSettings();
        return cachedClockFmt;
    }

    function formatTimeAt(epochMs) {
        var h, m;
        if (typeof window !== "undefined" && typeof window.__birdyTzOffsetMin === "number" && isFinite(window.__birdyTzOffsetMin)) {
            var shifted = new Date(epochMs + window.__birdyTzOffsetMin * 60000);
            h = shifted.getUTCHours();
            m = shifted.getUTCMinutes();
        } else {
            var dt = new Date(epochMs);
            h = dt.getHours();
            m = dt.getMinutes();
        }
        var mm = m < 10 ? ("0" + m) : String(m);
        if (getClockFormat() === "24h") {
            var hh24 = h < 10 ? ("0" + h) : String(h);
            return hh24 + ":" + mm;
        }
        var ampm = h >= 12 ? "PM" : "AM";
        var h12 = h % 12;
        if (h12 === 0) h12 = 12;
        return h12 + ":" + mm + " " + ampm;
    }

    function formatCurrentTime() {
        return formatTimeAt(Date.now());
    }

    function parseDurationTextToSec(txt) {
        if (!txt) return 0;
        var clean = String(txt).trim();
        var m = clean.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
        if (!m) return 0;
        if (m[3] !== undefined) {
            return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
        }
        return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    }

    function getFocusedTileDurationSec() {
        if (typeof document === "undefined") return 0;
        try {
            var foc = document.activeElement;
            if (!foc || foc === document.body || foc === document.documentElement) {
                foc = document.querySelector("ytlr-tile-renderer[focused], ytlr-tile-renderer.focused, [class*='tile'][class*='focus' i]");
            }
            if (!foc) return 0;
            var tile = (foc.closest && foc.closest("ytlr-tile-renderer, ytlr-grid-video-renderer, ytlr-video-renderer, ytlr-compact-video-renderer, [class*='tile-renderer']")) || foc;
            if (!tile || !tile.querySelectorAll) return 0;
            var badges = tile.querySelectorAll("ytlr-thumbnail-overlay-time-status-renderer, [class*='time-status'], [class*='duration'], [class*='badge'], span, yt-formatted-string");
            for (var i = 0; i < badges.length; i++) {
                var b = badges[i];
                if (b.childElementCount > 1) continue;
                var sec = parseDurationTextToSec(b.textContent);
                if (sec > 0 && sec < 86400) return sec;
            }
        } catch (e) {}
        return 0;
    }

    function getActiveRemainingVideoSec() {
        if (typeof document === "undefined") return 0;
        try {
            var h = String(location.hash || "").toLowerCase();
            var isVideoPage = h.indexOf("watch") !== -1 || h.indexOf("shorts") !== -1;
            if (isVideoPage) {
                var v = document.querySelector("video");
                if (v && isFinite(v.duration) && v.duration > 0 && v.duration < 86400) {
                    var rate = (v.playbackRate && isFinite(v.playbackRate) && v.playbackRate > 0) ? v.playbackRate : 1;
                    var rem = Math.max(0, (v.duration - (v.currentTime || 0)) / rate);
                    return rem;
                }
                return 0;
            }
            return getFocusedTileDurationSec();
        } catch (e) {}
        return 0;
    }

    function isElementTreeVisible(el) {
        if (!el || !el.getBoundingClientRect) return false;
        var vw = window.innerWidth || 1920;
        var vh = window.innerHeight || 1080;
        var r = el.getBoundingClientRect();
        if (r.width <= 20 || r.height <= 20) return false;
        if (r.right <= 10 || r.left >= vw - 10 || r.bottom <= 10 || r.top >= vh - 10) return false;
        var cur = el;
        var hops = 0;
        while (cur && cur !== document.documentElement && hops < 7) {
            if (window.getComputedStyle) {
                var cs = window.getComputedStyle(cur);
                if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.15) return false;
            }
            cur = cur.parentElement;
            hops++;
        }
        return true;
    }

    function isClockAlwaysOn() {
        if (clockSettingsDirty) refreshClockSettings();
        return cachedClockAlways;
    }

    // What both clocks ask on a video page within one pass of syncBirdyClock (the page does not change between the two
    // questions): whether search is on screen, and whether the player controls, the suggested videos or a native
    // panel are. -1 = not asked yet in this pass. Each was worked out once per clock before.
    var clockPassSearch = -1, clockPassSurface = -1;
    function clockSearchVisible() {
        if (clockPassSearch === -1) clockPassSearch = isSearchVisibleNow() ? 1 : 0;
        return clockPassSearch === 1;
    }
    var TC_TAGS = ["ytlr-transport-controls", "ytlr-transport-controls-renderer"];
    var PANEL_TAGS = ["ytlr-overlay-panel", "ytlr-dialog", "ytlr-dialog-renderer", "ytlr-engagement-panel-section-list-renderer", "ytlr-multi-page-menu-renderer"];
    function videoSurfaceShown() {
        if (clockPassSurface !== -1) return clockPassSurface === 1;
        var shown = false;
        var tc = anyTagOnPage(TC_TAGS) ? document.querySelector("ytlr-transport-controls, ytlr-transport-controls-renderer") : null;
        if (tc && isElementTreeVisible(tc)) shown = true;
        if (!shown) {
            var pv = firstPivot();
            if (pv && isElementTreeVisible(pv)) shown = true;
        }
        if (!shown) {
            var panel = anyTagOnPage(PANEL_TAGS) ? document.querySelector("ytlr-overlay-panel, ytlr-dialog, ytlr-dialog-renderer, ytlr-engagement-panel-section-list-renderer, ytlr-multi-page-menu-renderer") : null;
            if (panel && isElementTreeVisible(panel)) shown = true;
        }
        clockPassSurface = shown ? 1 : 0;
        return shown;
    }

    function shouldShowClock() {
        if (!isClockEnabled()) return false;
        if (isClockAlwaysOn()) return true;
        if (typeof document === "undefined") return false;
        try {
            // Always show in BirdyTV Settings Hub, Search, or any open menu/overlay
            var hub = document.getElementById("birdytv-settings-hub");
            if (hub && hub.style.display !== "none" && hub.offsetParent !== null) return true;
            if (document.getElementById("birdy-queue-drawer-backdrop") ||
                document.getElementById("birdy-dim-drawer") ||
                document.getElementById("birdy-chapters-drawer") ||
                document.getElementById("birdy-sub-search-drawer") ||
                document.getElementById("birdy-custom-speed-drawer")) {
                return true;
            }
            var h = String(location.hash || "").toLowerCase();
            var isVideoPage = h.indexOf("watch") !== -1 || h.indexOf("shorts") !== -1;
            if (!isVideoPage) return true; // Home, Subscriptions, Library, Search, Settings menus
            if (clockSearchVisible()) return true;
            if (quickNavFocused) return true;
            // On video playback: show ONLY when player controls or suggested videos or native menu are visible
            if (videoSurfaceShown()) return true;
        } catch (e) {}
        return false;
    }

    function ensureClockElement() {
        if (birdyClockEl && birdyClockEl.parentNode) return birdyClockEl;
        if (typeof document === "undefined") return null;
        var root = document.body || document.documentElement;
        if (!root) return null;
        var el = document.createElement("div");
        el.id = "birdy-tv-clock";
        el.style.cssText =
            "position:fixed;top:30px;right:46px;z-index:2147483644;pointer-events:none;" +
            "padding:7px 20px;border-radius:999px;background:rgba(15,15,15,0.56);" +
            "font-family:Roboto,'YouTube Sans',Arial,sans-serif;font-size:26px;font-weight:600;" +
            "color:rgba(255,255,255,0.94);letter-spacing:0.4px;" +
            "text-shadow:0 1px 4px rgba(0,0,0,0.8);opacity:0;transition:opacity 0.22s ease;";
        root.appendChild(el);
        birdyClockEl = el;
        return el;
    }

    function shouldShowEndClock() {
        if (!isEndClockEnabled()) return false;
        if (typeof document === "undefined") return false;
        try {
            var hub = document.getElementById("birdytv-settings-hub");
            if (hub && hub.style.display !== "none" && hub.offsetParent !== null) return false;
            var h = String(location.hash || "").toLowerCase();
            var isVideoPage = h.indexOf("watch") !== -1 || h.indexOf("shorts") !== -1;
            if (!isVideoPage) return true;
            if (isEndClockAlwaysOn()) return true;
            if (clockSearchVisible() || quickNavFocused) return true;
            if (videoSurfaceShown()) return true;
        } catch (e) {}
        return false;
    }

    function ensureEndClockElement() {
        if (birdyEndClockEl && birdyEndClockEl.parentNode) return birdyEndClockEl;
        if (typeof document === "undefined") return null;
        var root = document.body || document.documentElement;
        if (!root) return null;
        var el = document.createElement("div");
        el.id = "birdy-tv-end-clock";
        el.style.cssText =
            "position:fixed;top:30px;right:46px;z-index:2147483644;pointer-events:none;" +
            "display:inline-flex;align-items:center;gap:8px;" +
            "padding:7px 18px;border-radius:999px;background:rgba(15,15,15,0.56);" +
            "font-family:Roboto,'YouTube Sans',Arial,sans-serif;font-size:26px;font-weight:600;" +
            "color:rgba(255,255,255,0.92);letter-spacing:0.4px;" +
            "text-shadow:0 1px 4px rgba(0,0,0,0.8);opacity:0;transition:opacity 0.22s ease, right 0.18s ease;";
        if (typeof document.createElementNS === "function") {
            var ns = "http://www.w3.org/2000/svg";
            var svg = document.createElementNS(ns, "svg");
            svg.setAttribute("viewBox", "0 0 24 24");
            svg.setAttribute("width", "22");
            svg.setAttribute("height", "22");
            svg.setAttribute("fill", "none");
            svg.setAttribute("stroke", "currentColor");
            svg.setAttribute("stroke-width", "2.1");
            svg.setAttribute("stroke-linecap", "round");
            svg.setAttribute("stroke-linejoin", "round");
            var p1 = document.createElementNS(ns, "path");
            p1.setAttribute("d", "M5 22h14");
            var p2 = document.createElementNS(ns, "path");
            p2.setAttribute("d", "M5 2h14");
            var p3 = document.createElementNS(ns, "path");
            p3.setAttribute("d", "M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22");
            var p4 = document.createElementNS(ns, "path");
            p4.setAttribute("d", "M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2");
            svg.appendChild(p1);
            svg.appendChild(p2);
            svg.appendChild(p3);
            svg.appendChild(p4);
            el.appendChild(svg);
        }
        var span = document.createElement("span");
        el.appendChild(span);
        root.appendChild(el);
        birdyEndClockEl = el;
        birdyEndClockTextEl = span;
        return el;
    }

    function syncBirdyClock(forceRefresh) {
        clockPassSearch = -1; clockPassSurface = -1;
        try { syncBirdyClockPass(forceRefresh); } finally { clockPassSearch = -1; clockPassSurface = -1; }
    }

    function syncBirdyClockPass(forceRefresh) {
        if (forceRefresh) clockSettingsDirty = true;
        if (typeof document !== "undefined" && document.hidden && !forceRefresh) return;
        // The hub covers both clocks; they catch up on the first tick after it is closed.
        if (!forceRefresh && settingsHubOpen()) return;

        var mainVis = false;
        if (!isClockEnabled()) {
            if (birdyClockEl && birdyClockEl.parentNode) {
                try { birdyClockEl.parentNode.removeChild(birdyClockEl); } catch (e) {}
            }
            birdyClockEl = null;
            lastClockText = "";
            lastClockVisible = false;
        } else {
            var el = ensureClockElement();
            if (el) {
                mainVis = shouldShowClock();
                if (mainVis) {
                    var txt = formatCurrentTime();
                    if (txt !== lastClockText) {
                        el.textContent = txt;
                        lastClockText = txt;
                    }
                }
                if (mainVis !== lastClockVisible) {
                    el.style.opacity = mainVis ? "1" : "0";
                    lastClockVisible = mainVis;
                }
            }
        }

        if (!isEndClockEnabled()) {
            if (birdyEndClockEl && birdyEndClockEl.parentNode) {
                try { birdyEndClockEl.parentNode.removeChild(birdyEndClockEl); } catch (e) {}
            }
            birdyEndClockEl = null;
            birdyEndClockTextEl = null;
            lastEndClockText = "";
            lastEndClockVisible = false;
            lastEndClockTop = "";
            return;
        }
        var endEl = ensureEndClockElement();
        if (!endEl) return;
        var remSec = shouldShowEndClock() ? getActiveRemainingVideoSec() : 0;
        var endVis = remSec > 0;
        if (endVis) {
            var endTxt = formatTimeAt(Date.now() + remSec * 1000);
            if (endTxt !== lastEndClockText && birdyEndClockTextEl) {
                birdyEndClockTextEl.textContent = endTxt;
                lastEndClockText = endTxt;
            }
            var targetRight = "46px";
            if (mainVis && birdyClockEl) {
                var cw = birdyClockEl.offsetWidth || (birdyClockEl.getBoundingClientRect ? Math.round(birdyClockEl.getBoundingClientRect().width) : 0) || 140;
                targetRight = Math.round(46 + cw + 14) + "px";
            }
            if (targetRight !== lastEndClockTop) {
                endEl.style.right = targetRight;
                lastEndClockTop = targetRight;
            }
        }
        if (endVis !== lastEndClockVisible) {
            endEl.style.opacity = endVis ? "1" : "0";
            lastEndClockVisible = endVis;
        }
    }

    // ---- Startup Tab Redirect (Native YouTube TV #/zylon-surface?c=<browseId>&resume) ---------
    var STARTUP_TAB_KEY = "yt.leanback.default::YOUTV_STARTUP_TAB";
    var STARTUP_TAB_BROWSE_IDS = {
        subscriptions: "FEsubscriptions",
        library: "FElibrary",
        search: "FEsearch",
        gaming: "FEtopics_gaming",
        music: "FEtopics_music",
        news: "FEtopics_news",
        sports: "FEtopics_sports",
        podcasts: "FEtopics_podcasts",
        movies: "FEtopics_movies"
    };
    var startupLibraryBrowseId = "";
    try { startupLibraryBrowseId = localStorage.getItem("yt.leanback.default::YOUTV_STARTUP_LIBRARY_ID") || ""; } catch (e) {}
    var startupTabDone = false;
    var startupUserNavigated = false;
    var startupBootAt = Date.now();
    var STARTUP_SESSION_KEY = "birdy_startup_tab_applied";
    var PROFILE_HEADING_RE = /who'?s\s+watching|qui[eé]n\s+est[aá]\s+viendo|qui\s+regarde|من\s+يشاهد|кто\s+смотрит|choose\s+an?\s+account|select\s+an?\s+account/i;

    function isProfilePickerVisible() {
        var h = String(location.hash || "");
        if (/who_is_watching|FEwho_is_watching|account_selector|profile_picker/i.test(h)) return true;
        var prof = document.querySelector("ytlr-account-selector, ytlr-who-is-watching, ytlr-account-picker, ytlr-profile-picker, [idomkey*='who-is-watching'], [idomkey*='account-selector']");
        if (prof && isElementTreeVisible(prof)) return true;
        var headings = document.querySelectorAll("h1, h2, yt-formatted-string, ytlr-formatted-string, [idomkey='title'], [idomkey='header']");
        for (var i = 0; i < headings.length; i++) {
            var txt = (headings[i].textContent || "").trim();
            if (txt && txt.length < 60 && PROFILE_HEADING_RE.test(txt) && isElementTreeVisible(headings[i])) {
                return true;
            }
        }
        return false;
    }

    function hasVisibleFeedTiles() {
        var tiles = document.querySelectorAll("ytlr-tile-renderer, ytlr-grid-video-renderer, ytlr-video-renderer");
        for (var i = 0; i < tiles.length && i < 12; i++) {
            if (isElementTreeVisible(tiles[i])) return true;
        }
        return false;
    }

    function getStartupTabSetting() {
        try {
            var raw = localStorage.getItem(STARTUP_TAB_KEY);
            if (!raw) return "default";
            var p = JSON.parse(raw);
            var v = typeof p === "string" ? p : (p && typeof p.data === "string" ? p.data : "default");
            return STARTUP_TAB_BROWSE_IDS[v] ? v : "default";
        } catch (e) {}
        return "default";
    }

    function redirectStartupTabNow(tab) {
        if (!tab || tab === "default" || tab === "search") return false;
        try {
            if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(STARTUP_SESSION_KEY) === "1") {
                startupTabDone = true;
                return false;
            }
        } catch (e) {}
        var href = String(location.href || "");
        var hash = String(location.hash || "");
        if (href.indexOf("v=") !== -1 || href.indexOf("birdy_tab=") !== -1 || hash.indexOf("watch") !== -1 || hash.indexOf("shorts") !== -1) {
            startupTabDone = true;
            return false;
        }
        startupTabDone = true;
        try {
            if (typeof sessionStorage !== "undefined") sessionStorage.setItem(STARTUP_SESSION_KEY, "1");
        } catch (e) {}
        var targetId = tab === "library" ? (startupLibraryBrowseId || "FElibrary") : STARTUP_TAB_BROWSE_IDS[tab];
        var targetUrl = "https://www.youtube.com/tv?birdy_tab=" + encodeURIComponent(targetId) + "#/zylon-surface?c=" + encodeURIComponent(targetId) + "&resume";
        youtv.report("startup-tab: instant deep-link to " + targetUrl);
        location.replace(targetUrl);
        return true;
    }

    function triggerStartupTabWatcher() {
        var tab = getStartupTabSetting();
        if (tab === "default") { startupTabDone = true; return; }
        if (tab !== "search") {
            redirectStartupTabNow(tab);
            return;
        }
        try {
            if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(STARTUP_SESSION_KEY) === "1") {
                startupTabDone = true;
                return;
            }
        } catch (e) {}
        var href = String(location.href || "");
        var hash = String(location.hash || "");
        if (href.indexOf("v=") !== -1 || hash.indexOf("watch") !== -1 || hash.indexOf("shorts") !== -1) {
            startupTabDone = true;
            return;
        }
        var startedAt = Date.now();
        var timer = setInterval(function () {
            if (startupTabDone || startupUserNavigated || Date.now() - startedAt > 25000) { clearInterval(timer); return; }
            var h = String(location.hash || "");
            if (h.indexOf("watch") !== -1 || h.indexOf("shorts") !== -1) { startupTabDone = true; clearInterval(timer); return; }
            var hub = document.getElementById("birdytv-settings-hub");
            if (hub && hub.style && hub.style.display !== "none") return;
            if (isProfilePickerVisible()) {
                startedAt = Date.now();
                return;
            }
            if (!hasVisibleFeedTiles()) return;

            startupTabDone = true;
            clearInterval(timer);
            try {
                if (typeof sessionStorage !== "undefined") sessionStorage.setItem(STARTUP_SESSION_KEY, "1");
            } catch (e) {}
            youtv.report("startup-tab: opening search");
            youtv.report("@search");
        }, 300);
    }

    // Track real user navigation keys so we never hijack after the user moves around
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("keydown", function (e) {
            if (!e || e.isTrusted === false) return;
            // Once the watcher is done or the user has moved, there is nothing left to record (a warm relaunch resets
            // both flags together), and the cheap tests come before the page-wide look for the profile picker, which
            // used to run on every key press.
            if (startupTabDone || startupUserNavigated) return;
            if (Date.now() - startupBootAt <= 1200) return;
            var code = e.keyCode || e.which;
            if (code !== 37 && code !== 38 && code !== 39 && code !== 40) return;
            if (isProfilePickerVisible()) return;
            startupUserNavigated = true;
        }, true);
    }

    if (typeof window !== "undefined") {
        var initTab = getStartupTabSetting();
        var initHref = String(location.href || "");
        var initHash = String(location.hash || "");
        var isDeepLink = initHref.indexOf("v=") !== -1 || initHash.indexOf("watch") !== -1 || initHash.indexOf("shorts") !== -1;

        if (!isDeepLink && initTab !== "default") {
            if (initTab !== "search") {
                // Redirect IMMEDIATELY at t=0ms while splash screen is up (zero 2-second double-load!)
                redirectStartupTabNow(initTab);
            } else if (typeof setTimeout === "function") {
                setTimeout(triggerStartupTabWatcher, 700);
            }
        }
        // Re-run on warm relaunch from Android TV launcher (process kept alive in background)
        if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
            var hiddenAt = 0;
            document.addEventListener("visibilitychange", function () {
                if (document.hidden) {
                    hiddenAt = Date.now();
                } else if (hiddenAt && (Date.now() - hiddenAt) > 2000) {
                    hiddenAt = 0;
                    var h = String(location.hash || "").toLowerCase();
                    if (h.indexOf("watch") === -1 && h.indexOf("shorts") === -1 && h.indexOf("search") === -1 && h.indexOf("settings") === -1) {
                        var tab = getStartupTabSetting();
                        if (tab !== "default") {
                            try { if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(STARTUP_SESSION_KEY); } catch (e) {}
                            startupTabDone = false;
                            startupUserNavigated = false;
                            startupBootAt = Date.now();
                            if (tab !== "search") {
                                redirectStartupTabNow(tab);
                            } else {
                                setTimeout(triggerStartupTabWatcher, 600);
                            }
                        }
                    }
                }
            });
        }
    }

    if (typeof window !== "undefined") {
        window.birdySyncClock = function () { syncBirdyClock(true); };
        if (!window.__birdyClockTimer && typeof setInterval === "function") {
            syncBirdyClock(true);
            window.__birdyClockTimer = setInterval(function () {
                if (typeof document !== "undefined" && document.hidden) return;
                syncBirdyClock(false);
            }, 350);
            if (typeof window.addEventListener === "function") {
                var clockAfterHash = coalesce(function () { syncBirdyClock(false); }, 120);
                var clockAfterKey = coalesce(function () { syncBirdyClock(false); }, 90);
                window.addEventListener("hashchange", clockAfterHash);
                window.addEventListener("keydown", clockAfterKey, true);
            }
        }
    }

    // ---- Appearance: Dark Gradient App Themes (Presets + Custom Color) ------------------------
    var THEME_KEY = "yt.leanback.default::YOUTV_APPEARANCE_THEME";
    var THEME_HSL_KEY = "yt.leanback.default::YOUTV_APPEARANCE_THEME_HSL";
    var THEME_STYLE_ID = "birdy-appearance-theme-style";
    var THEME_PRESETS = {
        midnight: [220, 78, 42],
        purple: [272, 72, 42],
        forest: [152, 68, 36]
    };

    function readThemeString(key, def) {
        try {
            var raw = localStorage.getItem(key);
            if (!raw) return def;
            var p = JSON.parse(raw);
            if (typeof p === "string") return p;
            if (p && typeof p.data === "string") return p.data;
        } catch (e) {}
        return def;
    }

    function parseThemeHsl(raw) {
        var parts = String(raw || "220,75,45").split(",");
        var h = parseInt(parts[0], 10);
        var s = parseInt(parts[1], 10);
        var l = parseInt(parts[2], 10);
        if (!isFinite(h)) h = 220;
        if (!isFinite(s)) s = 75;
        if (!isFinite(l)) l = 45;
        h = ((h % 360) + 360) % 360;
        s = Math.max(0, Math.min(100, s));
        l = Math.max(15, Math.min(85, l));
        return [h, s, l];
    }

    function clampNum(v, lo, hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function buildThemeColors(theme, hsl) {
        if (theme === "amoled") {
            return { top: "#121216", mid: "#050507", base: "#000000" };
        }
        var h = hsl[0];
        var s = hsl[1];
        var l = hsl[2];
        var dTopL = clampNum(Math.round(l * 0.62), 16, 42);
        var dMidS = clampNum(Math.round(s * 0.72), 12, 82);
        var dMidL = clampNum(Math.round(l * 0.30), 10, 24);
        var dBaseS = clampNum(Math.round(s * 0.38), 6, 45);
        return {
            top: "hsl(" + h + "," + s + "%," + dTopL + "%)",
            mid: "hsl(" + h + "," + dMidS + "%," + dMidL + "%)",
            base: "hsl(" + h + "," + dBaseS + "%,6%)"
        };
    }

    function buildThemeGradient(theme, hsl) {
        var c = buildThemeColors(theme, hsl);
        return "linear-gradient(135deg, " + c.top + " 0%, " + c.mid + " 46%, " + c.base + " 100%)";
    }

    function isVideoPlaybackRoute() {
        try {
            var h = String(location.hash || "").toLowerCase();
            if (h.indexOf("watch") !== -1 || h.indexOf("shorts") !== -1 || h.indexOf("reel") !== -1) return true;
            if (typeof window.birdyIsShortsPlayerActive === "function" && window.birdyIsShortsPlayerActive()) return true;
            // Only treat <video> as fullscreen playback if it covers the viewport (ignore small Home/Subs preview tiles)
            if (typeof document !== "undefined" && typeof document.querySelector === "function") {
                var vw = window.innerWidth || 1920;
                var vh = window.innerHeight || 1080;
                var v = document.querySelector("video");
                if (v && !v.paused && v.readyState >= 2) {
                    var r = v.getBoundingClientRect ? v.getBoundingClientRect() : null;
                    if (r && r.width >= vw * 0.85 && r.height >= vh * 0.85) return true;
                }
            }
        } catch (e) {}
        return false;
    }

    var clearedThemeSurfaces = [];

    function restoreClearedThemeSurfaces() {
        for (var i = 0; i < clearedThemeSurfaces.length; i++) {
            var el = clearedThemeSurfaces[i];
            if (el && el.style) {
                el.style.removeProperty("background-color");
                el.style.removeProperty("background-image");
            }
        }
        clearedThemeSurfaces = [];
    }

    function isOpaqueYtSurfaceBg(bg) {
        if (!bg || bg === "transparent" || bg === "rgba(0, 0, 0, 0)") return false;
        var m = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)/.exec(bg);
        if (!m) return false;
        var r = parseInt(m[1], 10);
        var g = parseInt(m[2], 10);
        var b = parseInt(m[3], 10);
        var a = m[4] !== undefined ? parseFloat(m[4]) : 1;
        if (a < 0.7) return false;
        return r <= 42 && g <= 42 && b <= 42;
    }

    // Dialogs, pop-up menus and overlay panels keep their own (opaque) background: clearing it would show the page behind them.
    var MODAL_SURFACE_SELECTOR =
        "ytlr-overlay-panel, ytlr-overlay-two-column-renderer, ytlr-modal-overlay, ytlr-dialog, ytlr-dialog-renderer, " +
        "ytlr-popup-container, ytlr-menu-renderer, ytlr-multi-page-menu-renderer, ytlr-engagement-panel-section-list-renderer, " +
        "[role='dialog'], [aria-modal='true']";

    function clearYtOpaqueSurfaces() {
        if (typeof document === "undefined" || typeof window.getComputedStyle !== "function") return;
        if (isVideoPlaybackRoute()) return;
        var vw = window.innerWidth || 1920;
        var vh = window.innerHeight || 1080;

        var seen = [];
        var samplePts = [
            [Math.round(vw * 0.08), Math.round(vh * 0.88)],
            [Math.round(vw * 0.92), Math.round(vh * 0.88)],
            [Math.round(vw * 0.24), Math.round(vh * 0.50)],
            [Math.round(vw * 0.50), Math.round(vh * 0.12)],
            [Math.round(vw * 0.50), Math.round(vh * 0.50)]
        ];
        if (typeof document.elementsFromPoint === "function") {
            for (var p = 0; p < samplePts.length; p++) {
                try {
                    var stack = document.elementsFromPoint(samplePts[p][0], samplePts[p][1]);
                    if (!stack) continue;
                    for (var s = 0; s < stack.length; s++) {
                        if (seen.indexOf(stack[s]) === -1) seen.push(stack[s]);
                    }
                } catch (e) {}
            }
        }

        for (var i = 0; i < seen.length; i++) {
            var el = seen[i];
            if (!el || el.nodeType !== 1) continue;
            var tag = el.tagName ? String(el.tagName).toLowerCase() : "";
            if (tag === "html" || tag === "body" || tag === "ytlr-app" || tag === "video" ||
                tag === "ytlr-watch-default" || tag === "ytlr-shorts-page" ||
                tag === "ytlr-transport-controls" || tag === "ytlr-player-overlay") {
                continue;
            }
            if (el.id && el.id.indexOf("birdy") === 0) continue;
            if (el.classList && el.classList.contains("birdy-yt-screen")) continue;
            if (el.closest && el.closest(".birdy-yt-screen, ytlr-watch-default, ytlr-shorts-page, " + MODAL_SURFACE_SELECTOR)) continue;

            if (!el.getBoundingClientRect) continue;
            var rect = el.getBoundingClientRect();
            // Full-screen surfaces, and tall side columns (channel list / sub-menu panels) that start in the left
            // part of the screen: a tall panel further right (a list in a dialog) is not a side column.
            var isFullArea = rect.width >= vw * 0.55 && rect.height >= vh * 0.55;
            var isSideColumn = rect.width >= vw * 0.12 && rect.height >= vh * 0.65 &&
                rect.left <= vw * 0.30 && rect.right <= vw * 0.75;
            if (!isFullArea && !isSideColumn) continue;

            var cs = window.getComputedStyle(el);
            if (!cs) continue;
            var hasDarkBg = isOpaqueYtSurfaceBg(cs.backgroundColor);
            var hasGradBg = cs.backgroundImage && cs.backgroundImage !== "none" &&
                (cs.backgroundImage.indexOf("gradient") !== -1);
            if (hasDarkBg || hasGradBg) {
                el.style.setProperty("background-color", "transparent", "important");
                el.style.setProperty("background-image", "none", "important");
                if (clearedThemeSurfaces.indexOf(el) === -1) {
                    // Nodes the app has since discarded would otherwise stay referenced for a whole session.
                    if (clearedThemeSurfaces.length >= 40) {
                        clearedThemeSurfaces = clearedThemeSurfaces.filter(function (n) { return n && n.isConnected !== false; });
                    }
                    clearedThemeSurfaces.push(el);
                }
            }
        }
    }

    function clearPageThemeStyles(targets) {
        for (var r = 0; r < targets.length; r++) {
            if (targets[r] && targets[r].style) {
                targets[r].style.removeProperty("background");
                targets[r].style.removeProperty("background-image");
                targets[r].style.removeProperty("background-color");
            }
        }
    }

    var lastThemeStateKey = "";
    var lastSurfaceClearAt = 0;
    // The theme, colour and route the page was last painted for ("" when it is not painted, or was painted for a preview).
    var pagePaintedFor = "";

    function syncBirdyTheme(previewOverride) {
        if (typeof document === "undefined" || typeof document.createElement !== "function") return;
        if (document.hidden && !previewOverride) return;
        var root = document.head || document.documentElement;
        if (!root || typeof root.appendChild !== "function") return;

        var theme = previewOverride && previewOverride.theme !== undefined
            ? previewOverride.theme
            : readThemeString(THEME_KEY, "default");
        var hsl = previewOverride && previewOverride.hsl
            ? previewOverride.hsl
            : (THEME_PRESETS[theme] || parseThemeHsl(readThemeString(THEME_HSL_KEY, "220,75,45")));
        var inVideo = isVideoPlaybackRoute();
        var hubScreen = typeof document.querySelector === "function"
            ? document.querySelector(".birdy-yt-screen")
            : null;
        var hubVisible = !!(hubScreen && hubScreen.classList && hubScreen.classList.contains("show"));
        var paintKey = theme + "|" + hsl.join(",") + "|" + (inVideo ? "1" : "0");
        var stateKey = paintKey + "|" + (hubVisible ? "1" : "0");

        if (!previewOverride && stateKey === lastThemeStateKey) {
            if (theme !== "default" && !inVideo) {
                var nowTs = Date.now();
                if (nowTs - lastSurfaceClearAt >= 3000) {
                    lastSurfaceClearAt = nowTs;
                    try { clearYtOpaqueSurfaces(); } catch (e) {}
                }
            }
            return;
        }
        lastThemeStateKey = previewOverride ? "" : stateKey;

        var styleEl = typeof document.getElementById === "function"
            ? document.getElementById(THEME_STYLE_ID)
            : null;
        var ytApp = typeof document.querySelector === "function"
            ? document.querySelector("ytlr-app")
            : null;

        // Default theme = zero CSS / zero overhead
        if (theme === "default") {
            pagePaintedFor = "";
            if (styleEl) styleEl.textContent = "";
            if (currentThemeCss) {
                currentThemeCss = "";
                flushPlayerSheet();
            }
            restoreClearedThemeSurfaces();
            clearPageThemeStyles([hubScreen, document.body, document.documentElement, ytApp]);
            return;
        }

        var colors = buildThemeColors(theme, hsl);
        var grad = "linear-gradient(135deg, " + colors.top + " 0%, " + colors.mid + " 46%, " + colors.base + " 100%)";

        // Always style BirdyTV Settings Hub
        if (hubScreen && hubScreen.style) {
            hubScreen.style.setProperty("background", grad, "important");
            hubScreen.style.setProperty("background-color", colors.base, "important");
            hubScreen.style.setProperty("background-image", grad, "important");
        }

        // CRITICAL for Cobalt: hardware <video> renders BEHIND the webview via punch-through transparency!
        // Never paint an opaque background on html/body/ytlr-app while fullscreen video/Shorts playback is active.
        if (inVideo) {
            pagePaintedFor = "";
            if (styleEl) styleEl.textContent = "";
            if (currentThemeCss) {
                currentThemeCss = "";
                flushPlayerSheet();
            }
            restoreClearedThemeSurfaces();
            clearPageThemeStyles([document.body, document.documentElement, ytApp]);
            return;
        }

        // Only the hub came or went: the page behind it is painted as it should be (the clear-up of the app's own
        // panels, which asks the page what lies at five points of the screen, runs every 3 s anyway), so just the
        // hub, styled above, had to be done. Opening the hub no longer waits for that.
        if (!previewOverride && pagePaintedFor === paintKey && styleEl && styleEl.parentNode) return;

        if (!styleEl) {
            styleEl = document.createElement("style");
            styleEl.id = THEME_STYLE_ID;
            root.appendChild(styleEl);
        }

        var pageTargets = [document.documentElement, document.body, ytApp];
        for (var tIdx = 0; tIdx < pageTargets.length; tIdx++) {
            if (pageTargets[tIdx] && pageTargets[tIdx].style) {
                pageTargets[tIdx].style.setProperty("background", grad, "important");
                pageTargets[tIdx].style.setProperty("background-color", colors.base, "important");
                pageTargets[tIdx].style.setProperty("background-image", grad, "important");
            }
        }
        lastSurfaceClearAt = Date.now();
        try { clearYtOpaqueSurfaces(); } catch (e) {}

        var css =
            ":root, html, body, ytlr-app {" +
            "  --yt-spec-base-background: transparent !important;" +
            "  --ytlr-background-color: transparent !important;" +
            "}" +
            "html, body, ytlr-app, html body .birdy-yt-screen {" +
            "  background-color: " + colors.base + " !important;" +
            "  background-image: " + grad + " !important;" +
            "}" +
            "ytlr-app [class*='background'], ytlr-browse-page, ytlr-tv-browse-renderer, " +
            "ytlr-tv-surface-content-renderer, ytlr-section-list-renderer, ytlr-shelf-renderer, " +
            "ytlr-grid-renderer, ytlr-browse-response-renderer, ytlr-two-column-browse-results-renderer, " +
            "ytlr-feed-nudge-renderer, ytlr-guide-renderer, ytlr-guide-section-renderer, " +
            "ytlr-channel-list-sub-menu-renderer, ytlr-channel-list-sub-menu-renderer > div, ytlr-channel-list-sub-menu-renderer::before, " +
            "ytlr-sub-menu-renderer, ytlr-sub-menu-renderer > div, " +
            "ytlr-browse-page [class*='channel-list'], ytlr-browse-page [class*='channel-list'] > div, " +
            "ytlr-browse-page [class*='sub-menu'], " +
            "ytlr-search-page, ytlr-search-container, ytlr-page-manager {" +
            "  background-color: transparent !important;" +
            "  background-image: none !important;" +
            "}";

        styleEl.textContent = css;
        if (css !== currentThemeCss) {
            currentThemeCss = css;
            flushPlayerSheet();
        }
        pagePaintedFor = previewOverride ? "" : paintKey;
    }

    // ---- Transport Controls Pill Carousel (fixed-width glass window for right action buttons) --
    var tcCarouselPill = null;
    var tcCarouselItems = [];
    var tcCarouselOffset = 0;
    var tcArrowLeft = null;
    var tcArrowRight = null;
    var tcCarouselRaf = null;
    var tcCarouselLogged = false;

    function createChevronSvg(dir) {
        var ns = "http://www.w3.org/2000/svg";
        var svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("width", "24");
        svg.setAttribute("height", "24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "2.4");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        var poly = document.createElementNS(ns, "polyline");
        poly.setAttribute("points", dir === "left" ? "15 18 9 12 15 6" : "9 18 15 12 9 6");
        svg.appendChild(poly);
        return svg;
    }

    function ensureTcArrows(pillBg, pillBackdrop, pillH) {
        if (typeof document === "undefined" || !document.body) return;
        var bg = (pillBg && pillBg !== "rgba(0, 0, 0, 0)" && pillBg !== "transparent")
            ? pillBg : "rgba(255, 255, 255, 0.20)";
        var size = Math.max(36, Math.min(54, Math.round((pillH || 54) * 0.78)));
        if (!tcArrowLeft) {
            tcArrowLeft = document.createElement("div");
            tcArrowLeft.id = "birdy-tc-arrow-left";
            tcArrowLeft.appendChild(createChevronSvg("left"));
            tcArrowLeft.style.cssText =
                "position:fixed;z-index:2147483000;border-radius:9999px;overflow:hidden;border:none;outline:none;box-shadow:none;" +
                "display:flex;align-items:center;justify-content:center;" +
                "color:rgba(255,255,255,0.92);pointer-events:none;" +
                "opacity:0;transition:opacity 160ms ease;transform:translateY(-50%);";
            document.body.appendChild(tcArrowLeft);
        }
        if (!tcArrowRight) {
            tcArrowRight = document.createElement("div");
            tcArrowRight.id = "birdy-tc-arrow-right";
            tcArrowRight.appendChild(createChevronSvg("right"));
            tcArrowRight.style.cssText =
                "position:fixed;z-index:2147483000;border-radius:9999px;overflow:hidden;border:none;outline:none;box-shadow:none;" +
                "display:flex;align-items:center;justify-content:center;" +
                "color:rgba(255,255,255,0.92);pointer-events:none;" +
                "opacity:0;transition:opacity 160ms ease;transform:translateY(-50%);";
            document.body.appendChild(tcArrowRight);
        }
        [tcArrowLeft, tcArrowRight].forEach(function (el) {
            el.style.width = size + "px";
            el.style.height = size + "px";
            el.style.background = bg;
            el.style.backdropFilter = "none";
            el.style.webkitBackdropFilter = "none";
        });
    }

    // How far below the carousel capsule the captions of the focused button and the sleep badge may reach.
    var TC_CLIP_BELOW = 80;

    function hideTcArrows() {
        if (tcArrowLeft && tcArrowLeft.style) tcArrowLeft.style.opacity = "0";
        if (tcArrowRight && tcArrowRight.style) tcArrowRight.style.opacity = "0";
    }

    function resetTcCarousel() {
        if (tcCarouselPill && tcCarouselPill.style) {
            if (tcCarouselPill._birdySavedPill) {
                tcCarouselPill.style.width = tcCarouselPill._birdyOrigWidth || "";
                tcCarouselPill.style.maxWidth = tcCarouselPill._birdyOrigMaxWidth || "";
                tcCarouselPill.style.marginLeft = tcCarouselPill._birdyOrigMarginLeft || "";
                tcCarouselPill.style.borderRadius = tcCarouselPill._birdyOrigBorderRadius || "";
                tcCarouselPill.style.overflow = tcCarouselPill._birdyOrigOverflow || "";
                tcCarouselPill.style.overflowX = tcCarouselPill._birdyOrigOverflowX || "";
                tcCarouselPill.style.overflowY = tcCarouselPill._birdyOrigOverflowY || "";
                tcCarouselPill.style.clipPath = "";
                tcCarouselPill.style.webkitClipPath = "";
                tcCarouselPill.style.flexShrink = tcCarouselPill._birdyOrigFlexShrink || "";
                tcCarouselPill._birdySavedPill = false;
                tcCarouselPill._birdyAppliedMarginShift = 0;
            }
        }
        for (var i = 0; i < tcCarouselItems.length; i++) {
            var it = tcCarouselItems[i];
            if (it && it.style && it._birdyHadItemLeft) {
                it.style.left = it._birdyOrigLeft || "";
                it.style.flexShrink = it._birdyOrigItemShrink || "";
                it._birdyHadItemLeft = false;
            }
        }
        tcCarouselPill = null;
        tcCarouselItems = [];
        tcCarouselOffset = 0;
        hideTcArrows();
    }

    function isNodeFocusedInTc(el) {
        if (!el) return false;
        if (document.activeElement && (el === document.activeElement || el.contains(document.activeElement))) return true;
        if (el.hasAttribute && el.hasAttribute("focused")) return true;
        var cls = typeof el.className === "string" ? el.className : "";
        if (cls && /focus/i.test(cls) && cls.indexOf("unfocused") === -1) return true;
        if (el.querySelector) {
            var inner = el.querySelector("[focused], [class*='focused' i], [class*='Focused']");
            if (inner) return true;
        }
        return false;
    }

    // The buttons of a row share their parents, so within one pass (gen) the verdict on each element is kept on it
    // and the style of a shared parent is read once, not once per button. The reads are the same, in the same order.
    function isVisibleElement(el) {
        if (!el || !window.getComputedStyle) return false;
        var cur = el;
        var steps = 0;
        while (cur && cur !== document.body && steps < 6) {
            if (cur._birdyVisGen !== tcVisGen) {
                var cs = window.getComputedStyle(cur);
                cur._birdyVisPass = !(cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.08);
                cur._birdyVisGen = tcVisGen;
            }
            if (!cur._birdyVisPass) return false;
            cur = cur.parentElement;
            steps++;
        }
        return true;
    }
    var tcVisGen = 0;

    var TC_BUTTON_TAGS = ["ytlr-button", "ytlr-button-renderer", "ytlr-toggle-button-renderer",
        "ytlr-subscribe-button-renderer", "ytlr-like-button-renderer", "ytlr-channel-button-renderer"];
    var TC_BUTTON_SELECTOR = TC_BUTTON_TAGS.join(", ");
    var TC_EXCLUDE_SELECTOR = "#birdytv-settings-hub, #birdy-queue-drawer-backdrop, #birdy-browse-overlay-backdrop, #birdy-quick-nav-bar, #birdy-dim-drawer, #birdy-chapters-drawer, #birdy-sub-search-drawer, #birdy-sub-search-pill, #birdy-custom-speed-drawer, ytlr-pivot, ytlr-guide-renderer, ytlr-search-page, ytlr-overlay-panel, ytlr-menu-renderer, ytlr-progress-bar, ytlr-multi-markers-player-bar";

    // The buttons that can belong to the transport row: on the lower half of the screen, button sized, visible, not
    // inside one of our own panels, and not inside another candidate. null when there are fewer than 5 (no row).
    // This runs every 350 ms and on every key press, so the cheap tests come first: fewer than 5 buttons in the
    // page (live collections, no walk of the document) ends it at once, and the position test comes before the
    // selector match and the style walk.
    // The elements of the lists by tag name, in the order of the page: the answer of querySelectorAll(the tags), from the
    // lists the browser keeps (a few dozen elements to put in order) instead of a walk of the whole document.
    // null when the page cannot order them (then the selector is used).
    function buttonsInDocumentOrder(lists) {
        var all = null;
        for (var i = 0; i < lists.length; i++) {
            var cur = Array.prototype.slice.call(lists[i]);
            if (!all) { all = cur; continue; }
            if (!cur[0] || typeof cur[0].compareDocumentPosition !== "function") return null;
            var merged = [];
            var a = 0, b = 0;
            while (a < all.length && b < cur.length) {
                // 4 = DOCUMENT_POSITION_FOLLOWING: cur[b] comes after all[a]
                if (all[a].compareDocumentPosition(cur[b]) & 4) merged.push(all[a++]);
                else merged.push(cur[b++]);
            }
            while (a < all.length) merged.push(all[a++]);
            while (b < cur.length) merged.push(cur[b++]);
            all = merged;
        }
        return all;
    }

    function collectTransportCandidates(vh) {
        var total = 0;
        var tagLists = [];
        for (var t = 0; t < TC_BUTTON_TAGS.length; t++) {
            var tagList = document.getElementsByTagName(TC_BUTTON_TAGS[t]);
            total += tagList.length;
            if (tagList.length) tagLists.push(tagList);
        }
        if (total < 5) return null;
        tcVisGen++;
        var rawBtns = buttonsInDocumentOrder(tagLists) || document.querySelectorAll(TC_BUTTON_SELECTOR);
        var candidates = [];
        for (var i = 0; i < rawBtns.length; i++) {
            var b = rawBtns[i];
            var r = b.getBoundingClientRect ? b.getBoundingClientRect() : null;
            if (!r || r.width < 24 || r.height < 24 || r.height > 120 || r.width > 360) continue;
            if (r.top < vh * 0.48 || r.bottom > vh + 40) continue;
            if (b.closest && b.closest(TC_EXCLUDE_SELECTOR)) continue;
            if (!isVisibleElement(b)) continue;
            var nested = false;
            for (var j = 0; j < candidates.length; j++) {
                if (candidates[j].el.contains(b)) { nested = true; break; }
            }
            if (nested) continue;
            candidates.push({ el: b, rect: r, midY: r.top + r.height / 2 });
        }
        return candidates.length < 5 ? null : candidates;
    }

    function findTransportPill() {
        var vh = window.innerHeight || 1080;
        var candidates = collectTransportCandidates(vh);
        if (!candidates) return null;

        // Pick the horizontal band with the most buttons (the transport controls row)
        var bestBand = [];
        for (var a = 0; a < candidates.length; a++) {
            var refY = candidates[a].midY;
            var band = [];
            for (var c = 0; c < candidates.length; c++) {
                if (Math.abs(candidates[c].midY - refY) <= 26) band.push(candidates[c]);
            }
            if (band.length > bestBand.length) bestBand = band;
        }
        if (bestBand.length < 5) return null;

        var btns = [];
        for (var m = 0; m < bestBand.length; m++) {
            var el = bestBand[m].el;
            var skip = false;
            for (var n = 0; n < bestBand.length; n++) {
                if (m !== n && bestBand[n].el.contains(el)) { skip = true; break; }
            }
            if (!skip) btns.push(el);
        }
        if (btns.length < 5) return null;

        // Find the full horizontal row container (highest ancestor of all band buttons with height <= 175px)
        var row = btns[0].parentElement;
        while (row && row !== document.body && row !== document.documentElement) {
            var allIn = true;
            for (var k = 1; k < btns.length; k++) {
                if (!row.contains(btns[k])) { allIn = false; break; }
            }
            if (allIn) break;
            row = row.parentElement;
        }
        if (!row) return null;

        // Find an anchor button from the right/action pill (BirdyTV buttons or Like button)
        var anchorBtn = null;
        for (var bIdx = 0; bIdx < btns.length; bIdx++) {
            var al = (btns[bIdx].getAttribute && btns[bIdx].getAttribute("aria-label")) || "";
            if (al === "Volume Boost" || al === "Sleep Timer" || al === "Screen Dimming Toggle" ||
                al === "Video Queue" || al === "Video Chapters" || al === "Picture-in-Picture" ||
                (btns[bIdx].querySelector && btns[bIdx].querySelector("[aria-label='Volume Boost'], [aria-label='Sleep Timer'], [aria-label='Video Queue'], [aria-label='Video Chapters'], [aria-label='Screen Dimming Toggle']"))) {
                anchorBtn = btns[bIdx];
                break;
            }
        }
        if (!anchorBtn) anchorBtn = btns[Math.floor(btns.length * 0.6)];

        // Walk up from anchorBtn to find the pill container that holds the right-side action buttons
        // WITHOUT swallowing the entire row (stop before row itself if row has multiple groups).
        var pill = null;
        var cur = anchorBtn.parentElement;
        while (cur && cur !== row && cur !== document.body) {
            var countInside = 0;
            for (var ci = 0; ci < btns.length; ci++) {
                if (cur.contains(btns[ci])) countInside++;
            }
            var cr = cur.getBoundingClientRect ? cur.getBoundingClientRect() : null;
            if (countInside >= 4 && cr && cr.height <= 140) {
                pill = cur;
            }
            // If cur's parent is the full row and cur already holds a subset of buttons (e.g. right pill), stop here!
            if (cur.parentElement === row && countInside >= 4 && countInside < btns.length) {
                pill = cur;
                break;
            }
            cur = cur.parentElement;
        }

        // If all buttons are directly inside one pill with no left/right split, use the pill that holds them
        if (!pill) pill = row;

        // Collect the buttons strictly inside pill
        var pillBtns = [];
        for (var pb = 0; pb < btns.length; pb++) {
            if (pill.contains(btns[pb])) pillBtns.push(btns[pb]);
        }
        if (pillBtns.length < 4) return null;

        // Find the direct swipeable children inside pill (if pill has a single inner flex wrapper, use its children)
        var trackHost = pill;
        while (trackHost.children && trackHost.children.length === 1 && trackHost.children[0].contains(pillBtns[0])) {
            var onlyChild = trackHost.children[0];
            if (onlyChild === pillBtns[0]) break;
            trackHost = onlyChild;
        }
        var items = [];
        if (trackHost !== pill) {
            // Single inner track wrapper — sliding this one wrapper slides all buttons cleanly!
            items = [trackHost];
        } else {
            for (var ch = 0; ch < pill.children.length; ch++) {
                items.push(pill.children[ch]);
            }
        }

        // Measure any sibling groups to the RIGHT of pill inside row (e.g. Captions/Settings pill)
        var rightSiblingW = 0;
        var pillRect = pill.getBoundingClientRect();
        if (pill.parentElement) {
            var sibs = pill.parentElement.children;
            for (var s = 0; s < sibs.length; s++) {
                if (sibs[s] === pill) continue;
                var sr = sibs[s].getBoundingClientRect ? sibs[s].getBoundingClientRect() : null;
                if (!sr || sr.width < 20 || sr.height < 20) continue;
                if (sr.left >= pillRect.left + 20) {
                    rightSiblingW += sr.width + 18;
                }
            }
        }

        return { pill: pill, btns: pillBtns, items: items, rightSiblingW: rightSiblingW };
    }

    function syncTransportCarousel() {
        try {
            if (typeof document === "undefined" || typeof window === "undefined" || document.hidden) return;
            var hash = String(location.hash || "").toLowerCase();
            if (hash && hash.indexOf("watch") === -1) {
                if (tcCarouselPill) resetTcCarousel();
                return;
            }
            var vh = window.innerHeight || 1080;
            var vw = window.innerWidth || 1920;

            var found = findTransportPill();
            if (!found) {
                if (tcCarouselPill) resetTcCarousel();
                else hideTcArrows();
                return;
            }
            var pill = found.pill;
            var btns = found.btns;
            var items = found.items;
            if (tcCarouselPill && tcCarouselPill !== pill) {
                resetTcCarousel();
            }
            tcCarouselPill = pill;
            tcCarouselItems = items;

            // Measure live applied offset from first swipeable item (immune to CSS transition mid-flight)
            var liveOffset = 0;
            var firstItem = items[0];
            if (firstItem && firstItem._birdyHadItemLeft) {
                var liveLeft = parseFloat(window.getComputedStyle(firstItem).left);
                if (!isNaN(liveLeft)) liveOffset = liveLeft - firstItem._birdyBaseLeft;
            }

            var pillRect = pill.getBoundingClientRect();
            var pillCs = window.getComputedStyle(pill);
            var padL = parseFloat(pillCs.paddingLeft) || 12;
            var padR = parseFloat(pillCs.paddingRight) || 12;

            var minBtnL = Infinity;
            var maxBtnR = -Infinity;
            var avgBtnW = 0;
            var focBtn = null;
            for (var i = 0; i < btns.length; i++) {
                var br = btns[i].getBoundingClientRect();
                var rawL = br.left - liveOffset;
                var rawR = br.right - liveOffset;
                if (rawL < minBtnL) minBtnL = rawL;
                if (rawR > maxBtnR) maxBtnR = rawR;
                avgBtnW += br.width;
                if (!focBtn && isNodeFocusedInTc(btns[i])) focBtn = btns[i];
            }
            avgBtnW = Math.max(56, Math.round(avgBtnW / btns.length));

            var screenMargin = Math.round(vw * 0.045);
            var arrowSize = Math.max(36, Math.min(54, Math.round((pillRect.height || 54) * 0.78)));
            var leftArrowShift = arrowSize + 22;
            var rightArrowReserve = arrowSize + 14;
            var appliedShift = pill._birdyAppliedMarginShift || 0;
            var origPillLeft = pillRect.left - appliedShift;
            var newPillLeft = origPillLeft + leftArrowShift;
            var availRight = vw - screenMargin - found.rightSiblingW - rightArrowReserve;
            var viewportW = Math.max(avgBtnW * 4, Math.floor(availRight - newPillLeft));
            var naturalContentW = (maxBtnR - minBtnL) + padL + padR;

            if (naturalContentW <= (vw - screenMargin - found.rightSiblingW - origPillLeft) + 4) {
                if (pill._birdySavedPill || tcCarouselOffset !== 0) resetTcCarousel();
                else hideTcArrows();
                return;
            }

            // Lock the pill into a fixed-size rounded glass viewport shifted right to give the left arrow clean space
            if (!pill._birdySavedPill) {
                pill._birdyOrigWidth = pill.style.width || "";
                pill._birdyOrigMaxWidth = pill.style.maxWidth || "";
                pill._birdyOrigMarginLeft = pill.style.marginLeft || "";
                pill._birdyOrigBorderRadius = pill.style.borderRadius || "";
                pill._birdyOrigOverflow = pill.style.overflow || "";
                pill._birdyOrigOverflowX = pill.style.overflowX || "";
                pill._birdyOrigOverflowY = pill.style.overflowY || "";
                pill._birdyOrigFlexShrink = pill.style.flexShrink || "";
                pill._birdyBaseMarginLeft = parseFloat(pillCs.marginLeft) || 0;
                pill._birdySavedPill = true;
            }
            pill._birdyAppliedMarginShift = leftArrowShift;
            pill.style.marginLeft = Math.round(pill._birdyBaseMarginLeft + leftArrowShift) + "px";
            pill.style.width = viewportW + "px";
            pill.style.maxWidth = viewportW + "px";
            pill.style.borderRadius = "9999px";
            // overflow:hidden cut off everything below the capsule: the caption YouTube shows under a focused
            // button and the sleep timer badge. The sides and the top are still cut to the rounded capsule (so the
            // buttons scrolled out of the window stay hidden), the bottom is left open for the captions.
            var clipRadius = Math.round((pillRect.height || 54) / 2);
            var clip = "inset(0px 0px -" + TC_CLIP_BELOW + "px 0px round " + clipRadius + "px " + clipRadius + "px 0px 0px)";
            pill.style.overflow = "visible";
            pill.style.clipPath = clip;
            pill.style.webkitClipPath = clip;
            pill.style.flexShrink = "0";

            // Re-read pillRect after marginLeft shift so coordinates are exact
            pillRect = pill.getBoundingClientRect();

            if (!tcCarouselLogged) {
                tcCarouselLogged = true;
                youtv.report("tc-carousel: pill=" + pill.tagName + " btns=" + btns.length + " items=" + items.length + " viewportW=" + viewportW + " contentW=" + Math.round(naturalContentW));
            }

            // Re-measure button bounds after marginLeft shift
            minBtnL = Infinity;
            maxBtnR = -Infinity;
            for (var ri = 0; ri < btns.length; ri++) {
                var rbr = btns[ri].getBoundingClientRect();
                var rRawL = rbr.left - liveOffset;
                var rRawR = rbr.right - liveOffset;
                if (rRawL < minBtnL) minBtnL = rRawL;
                if (rRawR > maxBtnR) maxBtnR = rRawR;
            }

            var viewLeft = pillRect.left + padL;
            var viewRight = pillRect.left + viewportW - padR;
            var lookahead = Math.round(avgBtnW * 0.9);
            var maxOffset = Math.max(0, viewLeft - minBtnL);
            var minOffset = Math.min(0, viewRight - maxBtnR);
            var target = tcCarouselOffset;

            if (focBtn) {
                var fr = focBtn.getBoundingClientRect();
                var fRawL = fr.left - liveOffset;
                var fRawR = fr.right - liveOffset;
                var visL = fRawL + tcCarouselOffset;
                var visR = fRawR + tcCarouselOffset;
                if (visR > viewRight - lookahead) {
                    target = (viewRight - lookahead) - fRawR;
                } else if (visL < viewLeft + lookahead) {
                    target = (viewLeft + lookahead) - fRawL;
                }
            }
            if (target < minOffset) target = minOffset;
            if (target > maxOffset) target = maxOffset;

            for (var itIdx = 0; itIdx < items.length; itIdx++) {
                var it = items[itIdx];
                if (!it._birdyHadItemLeft) {
                    var ics = window.getComputedStyle(it);
                    it._birdyOrigLeft = it.style.left || "";
                    it._birdyOrigItemShrink = it.style.flexShrink || "";
                    it._birdyBaseLeft = (ics.position !== "static" && ics.left && ics.left !== "auto") ? (parseFloat(ics.left) || 0) : 0;
                    if (ics.position === "static") it.style.position = "relative";
                    it.style.flexShrink = "0";
                    it._birdyHadItemLeft = true;
                }
                if (it.style.transition.indexOf("left") === -1) {
                    it.style.transition = (it.style.transition ? it.style.transition + ", " : "") + "left 180ms cubic-bezier(0.22, 1, 0.36, 1)";
                }
            }

            if (Math.abs(target - tcCarouselOffset) >= 1) {
                tcCarouselOffset = target;
                for (var sIdx = 0; sIdx < items.length; sIdx++) {
                    var sIt = items[sIdx];
                    sIt.style.left = Math.round(sIt._birdyBaseLeft + tcCarouselOffset) + "px";
                }
            }

            // Position glass arrows matching the pill's look, docked cleanly in the left & right pockets
            ensureTcArrows(pillCs.backgroundColor, pillCs.backdropFilter || pillCs.webkitBackdropFilter, pillRect.height);
            if (tcArrowLeft && tcArrowRight) {
                var midY = Math.max(40, Math.min(vh - 40, Math.round(pillRect.top + pillRect.height / 2))) + "px";
                tcArrowLeft.style.top = midY;
                tcArrowRight.style.top = midY;
                tcArrowLeft.style.left = Math.max(8, Math.round(pillRect.left - arrowSize - 10)) + "px";
                tcArrowRight.style.left = Math.min(vw - arrowSize - 8, Math.round(pillRect.left + viewportW + 10)) + "px";
                tcArrowRight.style.right = "auto";
                tcArrowLeft.style.opacity = (tcCarouselOffset < maxOffset - 6) ? "1" : "0";
                tcArrowRight.style.opacity = (tcCarouselOffset > minOffset + 6) ? "1" : "0";
            }
        } catch (e) {}
    }

    function scheduleTcCarousel() {
        if (tcCarouselRaf) return;
        tcCarouselRaf = setTimeout(function () {
            tcCarouselRaf = null;
            syncTransportCarousel();
        }, 28);
    }

    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        var tcKeyDelayedTimer = null;
        document.addEventListener("keydown", function (e) {
            if (document.hidden) return;
            var h = String(location.hash || "").toLowerCase();
            if (h && h.indexOf("watch") === -1 && !tcCarouselPill) return;
            var code = e.keyCode || e.which;
            if (code === 37 || code === 39 || code === 38 || code === 40 || code === 13) {
                scheduleTcCarousel();
                if (!tcKeyDelayedTimer) {
                    tcKeyDelayedTimer = setTimeout(function () {
                        tcKeyDelayedTimer = null;
                        syncTransportCarousel();
                    }, 110);
                }
            }
        }, true);
        document.addEventListener("focusin", function () {
            if (document.hidden) return;
            var h = String(location.hash || "").toLowerCase();
            if (h && h.indexOf("watch") === -1 && !tcCarouselPill) return;
            scheduleTcCarousel();
        }, true);
    }
    if (typeof setInterval === "function") {
        setInterval(syncTransportCarousel, 350);
    }

    // ---- Appearance: Card Size & Card Title Size Scaling ---------------------------------------
    var CARD_SIZE_KEY = "yt.leanback.default::YOUTV_APPEARANCE_CARD_SIZE";
    var TITLE_SIZE_KEY = "yt.leanback.default::YOUTV_APPEARANCE_TITLE_SIZE";
    var cardScaleSheet = null;
    var lastCardScaleCss = "";

    // Read on every response and every 600 ms: the stored text is decoded again only when it has changed.
    var scalePctCache = {};
    function readScalePct(key) {
        try {
            var raw = localStorage.getItem(key);
            if (!raw) return 100;
            var hit = scalePctCache[key];
            if (hit && hit.raw === raw) return hit.pct;
            var pct = 100;
            var p = JSON.parse(raw);
            var val = typeof p === "string" ? p : (p && typeof p.data === "string" ? p.data : "100");
            var n = parseInt(val, 10);
            if (n >= 60 && n <= 160) pct = n;
            scalePctCache[key] = { raw: raw, pct: pct };
            return pct;
        } catch (e) {}
        return 100;
    }

    function syncBirdyCardScale() {
        if (typeof document === "undefined" || typeof CSSStyleSheet !== "function" || !document.adoptedStyleSheets) return;
        var cardPct = readScalePct(CARD_SIZE_KEY);
        var titlePct = readScalePct(TITLE_SIZE_KEY);
        var parts = [];
        if (cardPct !== 100) {
            var z = cardPct / 100;
            var zStr = z.toFixed(2);
            var invW = (10000 / cardPct).toFixed(2) + "%";
            var leftPadRule = cardPct < 100
                ? "  border-left: " + Math.round(((1 - z) * 120) / z) + "px solid transparent !important; box-sizing: border-box !important;"
                : "  box-sizing: border-box !important;";
            var minHeightRule = cardPct < 100
                ? "  min-height: " + invW + " !important;"
                : "";
            var gridRule =
                "ytlr-section-list-renderer ytlr-grid-renderer, ytlr-browse-section-list-renderer ytlr-grid-renderer {" +
                "  zoom: 1 !important;" +
                "  width: 100% !important;" +
                "  min-height: 0 !important;" +
                "  border-left: 0 !important;" +
                "  max-width: none !important;" +
                "  overflow: visible !important;" +
                "}";
            parts.push(
                "ytlr-tv-surface-content-renderer {" +
                "  overflow: visible !important;" +
                "}" +
                "ytlr-section-list-renderer, ytlr-browse-section-list-renderer {" +
                "  zoom: " + zStr + " !important;" +
                "  width: " + invW + " !important;" +
                minHeightRule +
                leftPadRule +
                "  max-width: none !important;" +
                "  overflow: visible !important;" +
                "}" +
                "ytlr-shelf-renderer, ytlr-grid-renderer, ytlr-pivot ytlr-horizontal-list-renderer {" +
                "  zoom: " + zStr + " !important;" +
                "  width: " + invW + " !important;" +
                "  max-width: none !important;" +
                "  overflow: visible !important;" +
                "}" +
                "ytlr-section-list-renderer ytlr-browse-section-list-renderer," +
                " ytlr-browse-section-list-renderer ytlr-section-list-renderer," +
                " ytlr-section-list-renderer ytlr-shelf-renderer," +
                " ytlr-browse-section-list-renderer ytlr-shelf-renderer {" +
                "  zoom: 1 !important;" +
                "  width: 100% !important;" +
                "  min-height: 0 !important;" +
                "  border-left: 0 !important;" +
                "  max-width: none !important;" +
                "  overflow: visible !important;" +
                "}" +
                gridRule +
                // Safely unclip ONLY list/virtual-list containers (never wildcard card internals like Library category boxes!)
                "ytlr-section-list-renderer yt-virtual-list," +
                " ytlr-browse-section-list-renderer yt-virtual-list," +
                " ytlr-shelf-renderer yt-virtual-list," +
                " ytlr-shelf-renderer ytlr-horizontal-list-renderer," +
                " ytlr-grid-renderer yt-virtual-list," +
                " ytlr-grid-renderer > div," +
                " ytlr-grid-renderer > div > div," +
                " ytlr-shelf-renderer [idomkey='items']," +
                " ytlr-grid-renderer [idomkey='items'] {" +
                "  width: 100% !important;" +
                "  max-width: none !important;" +
                "  overflow: visible !important;" +
                "}" +
                (cardPct <= 75
                    ? "ytlr-shelf-renderer yt-virtual-list > *," +
                      " ytlr-shelf-renderer yt-virtual-list > * > *," +
                      " ytlr-shelf-renderer ytlr-horizontal-list-renderer > *," +
                      " ytlr-shelf-renderer ytlr-horizontal-list-renderer > * > * {" +
                      "  opacity: 1 !important;" +
                      "}"
                    : "")
            );
        }
        var titleRatio = titlePct / cardPct;
        if (Math.abs(titleRatio - 1) > 0.005 || titlePct !== 100) {
            parts.push(
                "[data-birdy-title-wrap] {" +
                "  height: auto !important;" +
                "  max-height: none !important;" +
                "  min-height: 0 !important;" +
                "  overflow: visible !important;" +
                "}" +
                "[data-birdy-title-scaled] {" +
                "  height: auto !important;" +
                "  max-height: none !important;" +
                "  display: -webkit-box !important;" +
                "  -webkit-box-orient: vertical !important;" +
                "  -webkit-line-clamp: 2 !important;" +
                "  overflow: hidden !important;" +
                "  text-overflow: ellipsis !important;" +
                "  margin-bottom: 4px !important;" +
                "}" +
                "[data-birdy-title-scaled] * {" +
                "  font-size: inherit !important;" +
                "  line-height: inherit !important;" +
                "}"
            );
        }
        var css = parts.join("\n");
        if (css !== lastCardScaleCss) {
            try {
                if (!cardScaleSheet) {
                    cardScaleSheet = new CSSStyleSheet();
                    document.adoptedStyleSheets = document.adoptedStyleSheets.concat([cardScaleSheet]);
                }
                cardScaleSheet.replaceSync(css);
                lastCardScaleCss = css;
            } catch (e) {}
        }
        applyBirdyTitleSizes(cardPct, titlePct);
    }

    function findTileTitleEl(tile) {
        if (!tile || !tile.querySelector) return null;
        // Skip Library/Explore colored category shortcut cards (History, Watch later, Playlists, Music, TV)
        // which do not have standard video metadata / duration badges.
        var meta = tile.querySelector("ytlr-tile-metadata-renderer, ytlr-lockup-metadata-view-model");
        if (!meta) return null;
        var hasVideoInfo = !!(
            tile.querySelector("ytlr-thumbnail-overlay-time-status-renderer, [class*='time-status' i], ytlr-line-renderer, [class*='metadata-line' i]") ||
            (meta.querySelectorAll && meta.querySelectorAll("yt-formatted-string, ytlr-formatted-string").length >= 2)
        );
        if (!hasVideoInfo) return null;
        var candidates = meta.querySelectorAll(
            "[idomkey='title'], [class*='title' i], h3, yt-formatted-string, ytlr-formatted-string, yt-core-attributed-string"
        );
        for (var i = 0; i < candidates.length; i++) {
            var el = candidates[i];
            var txt = (el.textContent || "").trim();
            if (txt.length > 0) return el;
        }
        return null;
    }

    function applyBirdyTitleSizes(cardPct, titlePct) {
        if (typeof document === "undefined" || !document.querySelectorAll) return;
        if (typeof cardPct !== "number") cardPct = readScalePct(CARD_SIZE_KEY);
        if (typeof titlePct !== "number") titlePct = readScalePct(TITLE_SIZE_KEY);
        var defaultMode = (cardPct === 100 && titlePct === 100);
        if (defaultMode) {
            var prev = document.querySelectorAll("[data-birdy-title-scaled]");
            for (var p = 0; p < prev.length; p++) {
                var pe = prev[p];
                pe.style.removeProperty("font-size");
                pe.style.removeProperty("line-height");
                pe.style.removeProperty("max-height");
                pe.removeAttribute("data-birdy-title-scaled");
                delete pe.dataset.birdyTitleRatio;
            }
            var prevWraps = document.querySelectorAll("[data-birdy-title-wrap]");
            for (var pw = 0; pw < prevWraps.length; pw++) {
                prevWraps[pw].removeAttribute("data-birdy-title-wrap");
            }
            return;
        }
        var checkKey = cardPct + ":" + titlePct;
        var tiles = document.querySelectorAll(
            "ytlr-tile-renderer, ytlr-grid-video-renderer, ytlr-video-renderer, ytlr-compact-video-renderer, ytlr-lockup-view-model, ytlr-reel-item-renderer"
        );
        for (var i = 0; i < tiles.length; i++) {
            var tile = tiles[i];
            if (tile._birdyTitleCheckKey === checkKey) continue;
            var titleEl = findTileTitleEl(tile);
            if (!titleEl) continue;
            var inZoomed = !!(tile.closest && tile.closest("ytlr-section-list-renderer, ytlr-browse-section-list-renderer, ytlr-shelf-renderer, ytlr-grid-renderer, ytlr-pivot ytlr-horizontal-list-renderer"));
            var ratio = inZoomed ? (titlePct / cardPct) : (titlePct / 100);
            var ratioStr = ratio.toFixed(3);
            tile._birdyTitleCheckKey = checkKey;
            if (titleEl.dataset.birdyTitleRatio === ratioStr) continue;
            var baseFs = parseFloat(titleEl.dataset.birdyBaseFs);
            var baseLh = parseFloat(titleEl.dataset.birdyBaseLh);
            if (!(baseFs > 0)) {
                try {
                    var cs = window.getComputedStyle(titleEl);
                    baseFs = parseFloat(cs.fontSize) || 22;
                    baseLh = parseFloat(cs.lineHeight);
                    if (!(baseLh > 0)) baseLh = baseFs * 1.24;
                    titleEl.dataset.birdyBaseFs = String(baseFs);
                    titleEl.dataset.birdyBaseLh = String(baseLh);
                } catch (e) {
                    baseFs = 22;
                    baseLh = 27.3;
                }
            }
            if (Math.abs(ratio - 1) <= 0.005) {
                titleEl.style.removeProperty("font-size");
                titleEl.style.removeProperty("line-height");
                titleEl.style.removeProperty("max-height");
                titleEl.removeAttribute("data-birdy-title-scaled");
                var wUp0 = titleEl.parentElement;
                while (wUp0 && wUp0 !== tile) {
                    wUp0.removeAttribute("data-birdy-title-wrap");
                    var tag0 = (wUp0.tagName || "").toLowerCase();
                    if (tag0 === "ytlr-tile-metadata-renderer" || tag0 === "ytlr-lockup-metadata-view-model") break;
                    wUp0 = wUp0.parentElement;
                }
            } else {
                titleEl.setAttribute("data-birdy-title-scaled", "1");
                titleEl.style.setProperty("font-size", (baseFs * ratio).toFixed(1) + "px", "important");
                titleEl.style.setProperty("line-height", (baseLh * ratio).toFixed(1) + "px", "important");
                titleEl.style.setProperty("max-height", "none", "important");
                var wUp = titleEl.parentElement;
                while (wUp && wUp !== tile) {
                    wUp.setAttribute("data-birdy-title-wrap", "1");
                    var tag1 = (wUp.tagName || "").toLowerCase();
                    if (tag1 === "ytlr-tile-metadata-renderer" || tag1 === "ytlr-lockup-metadata-view-model") break;
                    wUp = wUp.parentElement;
                }
            }
            titleEl.dataset.birdyTitleRatio = ratioStr;
        }
    }

    function getShelfItemsList(entry) {
        if (!entry || !entry.shelfRenderer || !entry.shelfRenderer.content) return null;
        var c = entry.shelfRenderer.content;
        if (c.horizontalListRenderer && Array.isArray(c.horizontalListRenderer.items)) return c.horizontalListRenderer.items;
        if (c.gridRenderer && Array.isArray(c.gridRenderer.items)) return c.gridRenderer.items;
        return null;
    }

    function setShelfItemsList(entry, newItems) {
        if (!entry || !entry.shelfRenderer || !entry.shelfRenderer.content) return;
        var c = entry.shelfRenderer.content;
        if (c.horizontalListRenderer && Array.isArray(c.horizontalListRenderer.items)) {
            c.horizontalListRenderer.items = newItems;
        } else if (c.gridRenderer && Array.isArray(c.gridRenderer.items)) {
            c.gridRenderer.items = newItems;
        }
    }

    function hasShelfTitle(entry) {
        if (!entry || !entry.shelfRenderer) return false;
        var sr = entry.shelfRenderer;
        var t = extractChapterText(sr.title || (sr.headerRenderer && sr.headerRenderer.shelfHeaderRenderer && sr.headerRenderer.shelfHeaderRenderer.title));
        return !!(t && t.length > 0);
    }

    function repackConsecutiveThreeItemShelves(arr, perRow) {
        if (!Array.isArray(arr) || arr.length < 2) return;
        var i = 0;
        while (i < arr.length - 1) {
            var list0 = getShelfItemsList(arr[i]);
            var list1 = getShelfItemsList(arr[i + 1]);
            // Detect consecutive 1..3-item grid shelves (handles AdBlock-trimmed rows too; following rows are untitled)
            if (list0 && list0.length >= 1 && list0.length <= 3 &&
                list1 && list1.length >= 1 && list1.length <= 3 && !hasShelfTitle(arr[i + 1])) {
                var end = i + 1;
                while (end + 1 < arr.length) {
                    var nxt = getShelfItemsList(arr[end + 1]);
                    if (nxt && nxt.length >= 1 && nxt.length <= 3 && !hasShelfTitle(arr[end + 1])) {
                        end++;
                    } else {
                        break;
                    }
                }
                var pool = [];
                var continuations = [];
                for (var r = i; r <= end; r++) {
                    var rItems = getShelfItemsList(arr[r]) || [];
                    for (var k = 0; k < rItems.length; k++) {
                        var it = rItems[k];
                        if (it && it.continuationItemRenderer) continuations.push(it);
                        else pool.push(it);
                    }
                }
                if (pool.length > perRow) {
                    var newShelves = [];
                    var firstTemplate = arr[i];
                    var rowTemplate = arr[i + 1];
                    for (var p = 0; p < pool.length; p += perRow) {
                        var chunk = pool.slice(p, p + perRow);
                        if (p + perRow >= pool.length && continuations.length) {
                            chunk = chunk.concat(continuations);
                        }
                        var shelfObj = p === 0 ? firstTemplate : JSON.parse(JSON.stringify(rowTemplate));
                        setShelfItemsList(shelfObj, chunk);
                        newShelves.push(shelfObj);
                    }
                    arr.splice.apply(arr, [i, end - i + 1].concat(newShelves));
                    i += newShelves.length;
                    continue;
                }
            }
            i++;
        }
    }

    var GRID_MARKERS = ["gridRenderer", "shelfRenderer"];
    function adjustGridColumnsForCardScale(response, text) {
        if (!response || typeof response !== "object") return;
        var cardPct = readScalePct(CARD_SIZE_KEY);
        if (cardPct > 85) return;
        // Only grids and shelves are changed: a response that names neither holds nothing to do.
        if (!youtv.mentions(text, GRID_MARKERS)) return;
        var wantCols = 4;
        var walk = function (node, depth) {
            if (!node || typeof node !== "object" || depth > 22) return;
            if (Array.isArray(node)) {
                repackConsecutiveThreeItemShelves(node, wantCols);
                for (var i = 0; i < node.length; i++) walk(node[i], depth + 1);
                return;
            }
            if (node.gridRenderer && typeof node.gridRenderer === "object") {
                var g = node.gridRenderer;
                if (typeof g.columnCount === "number" && g.columnCount === 3) g.columnCount = wantCols;
                if (typeof g.visibleColumnCount === "number" && g.visibleColumnCount === 3) g.visibleColumnCount = wantCols;
                if (typeof g.numColumns === "number" && g.numColumns === 3) g.numColumns = wantCols;
                if (typeof g.itemsPerRow === "number" && g.itemsPerRow === 3) g.itemsPerRow = wantCols;
                if (typeof g.columnCount !== "number" && typeof g.visibleColumnCount !== "number" &&
                    typeof g.numColumns !== "number" && typeof g.itemsPerRow !== "number") {
                    g.columnCount = wantCols;
                    g.visibleColumnCount = wantCols;
                }
            }
            var keys = Object.keys(node);
            for (var k = 0; k < keys.length; k++) {
                var key = keys[k];
                if (key === "streamingData" || key === "formats" || key === "adaptiveFormats" ||
                    key === "responseContext" || key === "trackingParams" || key === "loggingDirectives") continue;
                var v = node[key];
                if (v && typeof v === "object") walk(v, depth + 1);
            }
        };
        if (response.contents) walk(response.contents, 0);
        if (response.continuationContents) walk(response.continuationContents, 0);
        if (response.onResponseReceivedActions) walk(response.onResponseReceivedActions, 0);
        if (response.onResponseReceivedEndpoints) walk(response.onResponseReceivedEndpoints, 0);
    }

    if (typeof window !== "undefined") {
        window.birdySyncCardScale = syncBirdyCardScale;
        syncBirdyCardScale();
    }

    if (typeof window !== "undefined") {
        window.birdySyncTheme = syncBirdyTheme;
        window.birdyBuildThemeGradient = buildThemeGradient;
        syncBirdyTheme();
        if (typeof window.addEventListener === "function") {
            window.addEventListener("hashchange", function () {
                if (readThemeString(THEME_KEY, "default") !== "default") {
                    syncBirdyTheme();
                    // The page draws its panels a little after the route changes; clear them again.
                    setTimeout(function () {
                        syncBirdyTheme();
                        try { clearYtOpaqueSurfaces(); } catch (e) {}
                    }, 250);
                    setTimeout(function () {
                        try { clearYtOpaqueSurfaces(); } catch (e) {}
                    }, 550);
                    setTimeout(function () {
                        try { clearYtOpaqueSurfaces(); } catch (e) {}
                    }, 950);
                }
                var cp = readScalePct(CARD_SIZE_KEY);
                var tp = readScalePct(TITLE_SIZE_KEY);
                if (cp !== 100 || tp !== 100) {
                    applyBirdyTitleSizes(cp, tp);
                    setTimeout(function () { applyBirdyTitleSizes(); }, 250);
                }
            });
        }
        if (typeof setInterval === "function") {
            setInterval(function () {
                if (typeof document !== "undefined" && document.hidden) return;
                if (readThemeString(THEME_KEY, "default") !== "default") {
                    syncBirdyTheme();
                }
                var h = (typeof location !== "undefined" && location.hash) ? String(location.hash).toLowerCase() : "";
                if (h && h.indexOf("watch") !== -1) return;
                var cp = readScalePct(CARD_SIZE_KEY);
                var tp = readScalePct(TITLE_SIZE_KEY);
                if (cp !== 100 || tp !== 100) {
                    applyBirdyTitleSizes(cp, tp);
                }
            }, 600);
        }
    }
})();
