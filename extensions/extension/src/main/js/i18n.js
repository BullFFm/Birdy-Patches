// Shared offline catalogs are embedded by Gradle from src/main/locales/*.json.
(function () {
    if (window.farotvI18n) return;
    var catalogs = window.__farotvTranslations || {};
    var listener = null;
    var lastLanguage = null;
    var lastRawSetting = undefined;
    var lastResolvedSettingLang = "";
    var hasResolvedSettingLang = false;

    var PLACEHOLDER_RE = /\{([A-Za-z0-9_]+)\}/g;

    function configuredLanguage() {
        // User preference in Birdy Settings overrides YouTube/system language
        try {
            var saved = localStorage.getItem("yt.leanback.default::YOUTV_LANGUAGE");
            if (saved !== null) {
                if (saved === lastRawSetting && hasResolvedSettingLang) {
                    if (lastResolvedSettingLang) return lastResolvedSettingLang;
                } else {
                    var resolved = "";
                    try {
                        var parsed = JSON.parse(saved);
                        var l = (typeof parsed === "string" ? parsed : (parsed && parsed.data));
                        if (l && l !== "auto") resolved = l;
                    } catch (ignored) {}
                    lastRawSetting = saved;
                    lastResolvedSettingLang = resolved;
                    hasResolvedSettingLang = true;
                    if (resolved) return resolved;
                }
            } else if (lastRawSetting !== null) {
                lastRawSetting = null;
                lastResolvedSettingLang = "";
                hasResolvedSettingLang = true;
            }
        } catch (ignored) {}

        // YouTube's explicit UI language takes precedence over the device/browser language.
        try {
            if (window.ytcfg && typeof window.ytcfg.get === "function") {
                var hl = window.ytcfg.get("HL");
                if (hl) return hl;
                var context = window.ytcfg.get("INNERTUBE_CONTEXT");
                if (context && context.client && context.client.hl) return context.client.hl;
            }
        } catch (ignored) {}
        var html = document.documentElement;
        return (html && html.lang) || (typeof navigator !== "undefined" && navigator.language) || "en";
    }

    function locale() {
        var requested = String(configuredLanguage()).toLowerCase().replace(/_/g, "-");
        var language = Object.prototype.hasOwnProperty.call(catalogs, requested) ? requested : requested.split("-")[0];
        if (!Object.prototype.hasOwnProperty.call(catalogs, language)) language = "en";
        if (lastLanguage !== language) {
            lastLanguage = language;
            if (listener) listener(language);
        }
        return language;
    }

    function t(key, values) {
        var loc = locale();
        var selected = catalogs[loc] || {};
        var fallback = catalogs.en || {};
        var value = Object.prototype.hasOwnProperty.call(selected, key) ? selected[key] : fallback[key];
        if (typeof value !== "string") return key;
        if (!values || value.indexOf("{") === -1) return value;
        PLACEHOLDER_RE.lastIndex = 0;
        return value.replace(PLACEHOLDER_RE, function (token, name) {
            return Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : token;
        });
    }

    window.farotvI18n = {
        t: t,
        locale: locale,
        direction: function () { return locale() === "ar" ? "rtl" : "ltr"; },
        onChange: function (callback) { listener = callback; lastLanguage = null; locale(); },
        setLanguage: function (lang) {
            try {
                localStorage.setItem("yt.leanback.default::YOUTV_LANGUAGE", JSON.stringify(String(lang)));
            } catch (e) {}
            lastRawSetting = undefined;
            hasResolvedSettingLang = false;
            lastLanguage = null;
            locale();
        }
    };
})();
