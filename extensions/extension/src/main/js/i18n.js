// Shared offline catalogs are embedded by Gradle from src/main/locales/*.json.
(function () {
    if (window.farotvI18n) return;

    var STORAGE_KEY = "yt.leanback.default::YOUTV_LANGUAGE";
    var hasOwn = Object.prototype.hasOwnProperty;
    var PLACEHOLDER_RE = /\{([A-Za-z0-9_]+)\}/g;
    var catalogs = window.__farotvTranslations || {};
    var listener = null;
    var lastLanguage = null;

    var cachedLocale = null;
    var cachedCatalog = null;
    var cachedDirection = "ltr";
    var localeResolvedFromYt = false;
    var savedLangChecked = false;
    var savedLang = "auto";
    var plainCache = Object.create(null);

    function readSavedLanguage() {
        if (savedLangChecked) return savedLang;
        savedLangChecked = true;
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            if (raw !== null) {
                var parsed = JSON.parse(raw);
                var l = typeof parsed === "string" ? parsed : (parsed && parsed.data);
                savedLang = l || "auto";
            }
        } catch (ignored) {}
        return savedLang;
    }

    function configuredLanguage() {
        // User preference in Birdy Settings overrides YouTube/system language
        var pref = readSavedLanguage();
        if (pref && pref !== "auto") {
            localeResolvedFromYt = true;
            return pref;
        }

        // YouTube's explicit UI language takes precedence over the device/browser language.
        try {
            if (window.ytcfg && typeof window.ytcfg.get === "function") {
                var hl = window.ytcfg.get("HL");
                if (hl) {
                    localeResolvedFromYt = true;
                    return hl;
                }
                var context = window.ytcfg.get("INNERTUBE_CONTEXT");
                if (context && context.client && context.client.hl) {
                    localeResolvedFromYt = true;
                    return context.client.hl;
                }
            }
        } catch (ignored) {}

        var html = typeof document !== "undefined" ? document.documentElement : null;
        if (html && html.lang) {
            localeResolvedFromYt = true;
            return html.lang;
        }
        return (typeof navigator !== "undefined" && navigator.language) || "en";
    }

    function locale() {
        if (cachedLocale && localeResolvedFromYt) return cachedLocale;
        var requested = String(configuredLanguage()).toLowerCase().replace(/_/g, "-");
        var language = hasOwn.call(catalogs, requested) ? requested : requested.split("-")[0];
        if (!hasOwn.call(catalogs, language)) language = "en";

        if (cachedLocale !== language) {
            cachedLocale = language;
            cachedCatalog = catalogs[language] || catalogs.en || {};
            cachedDirection = language === "ar" ? "rtl" : "ltr";
            plainCache = Object.create(null);
        }
        if (lastLanguage !== language) {
            lastLanguage = language;
            if (listener) listener(language);
        }
        return language;
    }

    function t(key, values) {
        if (!values && cachedLocale && localeResolvedFromYt) {
            var hit = plainCache[key];
            if (hit !== undefined) return hit;
        }
        var lang = locale();
        var selected = cachedCatalog || catalogs[lang] || {};
        var fallback = catalogs.en || {};
        var value = hasOwn.call(selected, key) ? selected[key] : fallback[key];
        if (typeof value !== "string") return key;
        if (!values) {
            if (localeResolvedFromYt) plainCache[key] = value;
            return value;
        }
        if (value.indexOf("{") === -1) return value;
        return value.replace(PLACEHOLDER_RE, function (token, name) {
            return hasOwn.call(values, name) ? String(values[name]) : token;
        });
    }

    function resetLocaleCache() {
        lastLanguage = null;
        cachedLocale = null;
        cachedCatalog = null;
        localeResolvedFromYt = false;
        plainCache = Object.create(null);
    }

    window.farotvI18n = {
        t: t,
        locale: locale,
        direction: function () {
            if (!cachedLocale || !localeResolvedFromYt) locale();
            return cachedDirection;
        },
        onChange: function (callback) {
            listener = callback;
            resetLocaleCache();
            locale();
        },
        setLanguage: function (lang) {
            var str = String(lang);
            savedLang = str;
            savedLangChecked = true;
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(str));
            } catch (e) {}
            resetLocaleCache();
            locale();
        }
    };
})();
