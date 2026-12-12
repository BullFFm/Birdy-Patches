// Shared offline catalogs are embedded by Gradle from src/main/locales/*.json.
(function () {
    if (window.farotvI18n) return;
    var catalogs = window.__farotvTranslations || {};
    var listener = null;
    var lastLanguage = null;
    var cachedRawLang = undefined;
    var cachedParsedLang = null;
    var PLACEHOLDER_RE = /\{([A-Za-z0-9_]+)\}/g;
    var hasOwn = Object.prototype.hasOwnProperty;

    function resolveSavedLanguage() {
        var saved = localStorage.getItem("yt.leanback.default::YOUTV_LANGUAGE");
        if (saved === null) {
            cachedRawLang = null;
            cachedParsedLang = null;
            return null;
        }
        if (saved === cachedRawLang) {
            return cachedParsedLang;
        }
        var resolved = null;
        try {
            var parsed = JSON.parse(saved);
            var candidate = typeof parsed === "string" ? parsed : (parsed && parsed.data);
            if (candidate && candidate !== "auto") resolved = candidate;
        } catch (ignored) {}
        cachedRawLang = saved;
        cachedParsedLang = resolved;
        return resolved;
    }

    function configuredLanguage() {
        // User preference in Birdy Settings overrides YouTube/system language
        try {
            var fromStorage = resolveSavedLanguage();
            if (fromStorage) return fromStorage;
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
        return (html && html.lang) || navigator.language || "en";
    }

    function locale() {
        var requested = String(configuredLanguage()).toLowerCase().replace(/_/g, "-");
        var language = hasOwn.call(catalogs, requested) ? requested : requested.split("-")[0];
        if (!hasOwn.call(catalogs, language)) language = "en";
        if (lastLanguage !== language) {
            lastLanguage = language;
            if (listener) listener(language);
        }
        return language;
    }

    function t(key, values) {
        var currentLocale = locale();
        var selected = hasOwn.call(catalogs, currentLocale) ? catalogs[currentLocale] : null;
        var fallback = hasOwn.call(catalogs, "en") ? catalogs.en : null;

        var value;
        if (selected && hasOwn.call(selected, key)) {
            value = selected[key];
        } else if (fallback && hasOwn.call(fallback, key)) {
            value = fallback[key];
        }
        if (typeof value !== "string") return key;
        if (!values || value.indexOf("{") === -1) return value;

        PLACEHOLDER_RE.lastIndex = 0;
        return value.replace(PLACEHOLDER_RE, function (token, name) {
            return hasOwn.call(values, name) ? String(values[name]) : token;
        });
    }

    window.farotvI18n = {
        t: t,
        locale: locale,
        direction: function () { return locale() === "ar" ? "rtl" : "ltr"; },
        onChange: function (callback) {
            listener = callback;
            lastLanguage = null;
            locale();
        },
        setLanguage: function (lang) {
            try {
                localStorage.setItem("yt.leanback.default::YOUTV_LANGUAGE", JSON.stringify(String(lang)));
            } catch (e) {}
            cachedRawLang = undefined;
            cachedParsedLang = null;
            lastLanguage = null;
            locale();
        }
    };
})();
