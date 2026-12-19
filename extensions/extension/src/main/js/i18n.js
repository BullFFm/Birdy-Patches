// Shared offline catalogs are embedded by Gradle from src/main/locales/*.json.
(function () {
    if (window.farotvI18n) return;
    var catalogs = window.__farotvTranslations || {};
    var has = Object.prototype.hasOwnProperty;
    var LANGUAGE_KEY = "yt.leanback.default::YOUTV_LANGUAGE";
    var TOKEN_RE = /\{([A-Za-z0-9_]+)\}/g;
    var EMPTY = {};
    var listener = null;
    var lastLanguage = null;

    // The storage is read on every call (a change made elsewhere must show at once); what is decoded from it,
    // and the catalog language a requested language resolves to, are kept for as long as the text is the same.
    var lastSaved = null, lastSavedValue;
    var lastRequested = null, lastResolved = "en";

    function configuredLanguage() {
        // User preference in Birdy Settings overrides YouTube/system language
        try {
            var saved = localStorage.getItem(LANGUAGE_KEY);
            if (saved !== null) {
                if (saved !== lastSaved) {
                    var parsed = JSON.parse(saved);
                    lastSavedValue = typeof parsed === "string" ? parsed : (parsed && parsed.data);
                    lastSaved = saved;
                }
                if (lastSavedValue && lastSavedValue !== "auto") return lastSavedValue;
            }
        } catch (ignored) {}

        // YouTube's explicit UI language takes precedence over the device/browser language.
        try {
            if (window.ytcfg && typeof window.ytcfg.get === "function") {
                var hl = window.ytcfg.get("HL");
                var context = window.ytcfg.get("INNERTUBE_CONTEXT");
                if (hl) return hl;
                if (context && context.client && context.client.hl) return context.client.hl;
            }
        } catch (ignored) {}
        var html = document.documentElement;
        return (html && html.lang) || navigator.language || "en";
    }

    function resolveLanguage(requested) {
        var wanted = String(requested).toLowerCase().replace(/_/g, "-");
        var language = has.call(catalogs, wanted) ? wanted : wanted.split("-")[0];
        return has.call(catalogs, language) ? language : "en";
    }

    function locale() {
        var requested = configuredLanguage();
        var language;
        if (typeof requested === "string" && requested === lastRequested) {
            language = lastResolved;
        } else {
            language = resolveLanguage(requested);
            if (typeof requested === "string") {
                lastRequested = requested;
                lastResolved = language;
            }
        }
        if (lastLanguage !== language) {
            lastLanguage = language;
            if (listener) listener(language);
        }
        return language;
    }

    function t(key, values) {
        var selected = catalogs[locale()] || EMPTY;
        var value = has.call(selected, key) ? selected[key] : (catalogs.en || EMPTY)[key];
        if (typeof value !== "string") return key;
        if (value.indexOf("{") === -1) return value;
        return value.replace(TOKEN_RE, function (token, name) {
            return values && has.call(values, name) ? String(values[name]) : token;
        });
    }

    window.farotvI18n = {
        t: t,
        locale: locale,
        direction: function () { return locale() === "ar" ? "rtl" : "ltr"; },
        onChange: function (callback) { listener = callback; lastLanguage = null; locale(); },
        setLanguage: function (lang) {
            try {
                localStorage.setItem(LANGUAGE_KEY, JSON.stringify(String(lang)));
            } catch (e) {}
            lastLanguage = null;
            locale();
        }
    };
})();
