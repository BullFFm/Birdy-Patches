// Shared offline catalogs are embedded by Gradle from src/main/locales/*.json.
(function () {
    if (window.farotvI18n) return;
    var hasOwn = Object.prototype.hasOwnProperty;
    var RTL_RE = /^(ar|he|iw|fa|ur)(-|$)/;
    var TOKEN_RE = /\{([A-Za-z0-9_]+)\}/g;

    var sourceCatalogs = null;
    var normalizedCatalogs = Object.create(null);
    var baseCatalogs = Object.create(null);
    var fallbackCatalog = {};

    var listeners = [];
    var lastLanguage = null;
    var cachedLocale = null;
    var cachedIsAuthoritative = false;
    var cachedDir = "ltr";
    var lastProbeAt = 0;

    function ensureCatalogsIndexed() {
        var current = window.__farotvTranslations;
        if (!current || current === sourceCatalogs) return;
        sourceCatalogs = current;
        cachedLocale = null;
        cachedIsAuthoritative = false;
        normalizedCatalogs = Object.create(null);
        baseCatalogs = Object.create(null);

        for (var rawKey in current) {
            if (!hasOwn.call(current, rawKey)) continue;
            var normKey = String(rawKey).toLowerCase().replace(/_/g, "-");
            normalizedCatalogs[normKey] = current[rawKey];
            var dashIdx = normKey.indexOf("-");
            var baseKey = dashIdx !== -1 ? normKey.slice(0, dashIdx) : normKey;
            if (!baseCatalogs[baseKey]) {
                baseCatalogs[baseKey] = { key: normKey, dict: current[rawKey] };
            }
        }
        fallbackCatalog = normalizedCatalogs.en || {};
    }
    ensureCatalogsIndexed();

    function configuredLanguage() {
        // User preference in Birdy Settings overrides YouTube/system language
        try {
            var saved = localStorage.getItem("yt.leanback.default::YOUTV_LANGUAGE");
            if (saved !== null && saved !== "") {
                var l = null;
                try {
                    var parsed = JSON.parse(saved);
                    l = (typeof parsed === "string" ? parsed : (parsed && parsed.data));
                } catch (parseErr) {
                    // Fallback if stored as a plain unquoted string
                    l = String(saved).replace(/^["']+|["']+$/g, "").trim();
                }
                if (l && l !== "auto") return { lang: l, authoritative: true };
            }
        } catch (ignored) {}

        // YouTube's explicit UI language takes precedence over the device/browser language.
        try {
            if (window.ytcfg && typeof window.ytcfg.get === "function") {
                var hl = window.ytcfg.get("HL");
                if (hl) return { lang: hl, authoritative: true };
                var context = window.ytcfg.get("INNERTUBE_CONTEXT");
                if (context && context.client && context.client.hl) {
                    return { lang: context.client.hl, authoritative: true };
                }
            }
        } catch (ignored) {}

        var html = typeof document !== "undefined" ? document.documentElement : null;
        if (html && html.lang) return { lang: html.lang, authoritative: true };

        var navLang = (typeof navigator !== "undefined" && navigator.language) || "en";
        return { lang: navLang, authoritative: false };
    }

    function resolveCatalogLocale(requested) {
        if (normalizedCatalogs[requested]) return requested;
        var dashIdx = requested.indexOf("-");
        var base = dashIdx !== -1 ? requested.slice(0, dashIdx) : requested;
        if (normalizedCatalogs[base]) return base;
        if (baseCatalogs[base]) return baseCatalogs[base].key;
        return "en";
    }

    function locale(forceRefresh) {
        ensureCatalogsIndexed();
        var now = Date.now();
        if (!forceRefresh && cachedLocale !== null && (cachedIsAuthoritative || now - lastProbeAt < 250)) {
            return cachedLocale;
        }
        lastProbeAt = now;

        var detected = configuredLanguage();
        var requested = String(detected.lang).toLowerCase().replace(/_/g, "-");
        var language = resolveCatalogLocale(requested);

        cachedLocale = language;
        cachedIsAuthoritative = detected.authoritative;
        cachedDir = RTL_RE.test(language) ? "rtl" : "ltr";

        if (lastLanguage !== language) {
            lastLanguage = language;
            for (var i = 0; i < listeners.length; i++) {
                try { listeners[i](language); } catch (e) {}
            }
        }
        return language;
    }

    function t(key, values) {
        var lang = locale(false);
        var selected = normalizedCatalogs[lang] || fallbackCatalog;
        var value = hasOwn.call(selected, key) ? selected[key] : fallbackCatalog[key];
        if (typeof value !== "string") return key;
        if (!values || value.indexOf("{") === -1) return value;
        return value.replace(TOKEN_RE, function (token, name) {
            if (!hasOwn.call(values, name)) return token;
            var val = values[name];
            return (val !== undefined && val !== null) ? String(val) : token;
        });
    }

    window.farotvI18n = {
        t: t,
        locale: function () { return locale(false); },
        refresh: function () {
            cachedLocale = null;
            cachedIsAuthoritative = false;
            return locale(true);
        },
        direction: function () {
            locale(false);
            return cachedDir;
        },
        onChange: function (callback) {
            if (typeof callback === "function" && listeners.indexOf(callback) === -1) {
                listeners.push(callback);
            }
            var current = locale(false);
            if (typeof callback === "function") {
                try { callback(current); } catch (e) {}
            }
        },
        setLanguage: function (lang) {
            try {
                localStorage.setItem("yt.leanback.default::YOUTV_LANGUAGE", JSON.stringify(String(lang)));
            } catch (e) {}
            lastLanguage = null;
            cachedLocale = null;
            cachedIsAuthoritative = false;
            locale(true);
        }
    };
})();
