// Localized interface strings for BirdyTV / FaroTV settings, notices and dialogs.
(function () {
    if (window.farotvI18n) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var RTL_RE = /^(ar|fa|he|iw|ps|sd|ug|ur|yi)(-|$)/i;
    var TOKEN_RE = /\{([A-Za-z0-9_]+)\}/g;

    var sourceCatalogs = null;
    var normalizedCatalogs = Object.create(null);
    var baseCatalogs = Object.create(null);
    var fallbackCatalog = {};

    var listeners = [];
    var lastLanguage = null;

    function ensureCatalogsIndexed() {
        var current = window.__farotvTranslations;
        if (!current || current === sourceCatalogs) return;
        sourceCatalogs = current;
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
        try {
            var saved = localStorage.getItem("yt.leanback.default::YOUTV_LANGUAGE");
            if (saved !== null && saved !== "") {
                var l = null;
                try {
                    var parsed = JSON.parse(saved);
                    l = (typeof parsed === "string" ? parsed : (parsed && parsed.data));
                } catch (parseErr) {
                    l = String(saved).replace(/^["']+|["']+$/g, "").trim();
                }
                if (l && l !== "auto") return l;
            }
        } catch (ignored) {}

        try {
            if (window.ytcfg && typeof window.ytcfg.get === "function") {
                var hl = window.ytcfg.get("HL");
                if (hl) return hl;
                var context = window.ytcfg.get("INNERTUBE_CONTEXT");
                if (context && context.client && context.client.hl) {
                    return context.client.hl;
                }
            }
        } catch (ignored) {}

        var html = typeof document !== "undefined" ? document.documentElement : null;
        if (html && html.lang) return html.lang;

        return (typeof navigator !== "undefined" && navigator.language) || "en";
    }

    function resolveCatalogLocale(requested) {
        if (normalizedCatalogs[requested]) return requested;
        var dashIdx = requested.indexOf("-");
        var base = dashIdx !== -1 ? requested.slice(0, dashIdx) : requested;
        if (normalizedCatalogs[base]) return base;
        if (baseCatalogs[base]) return baseCatalogs[base].key;
        return "en";
    }

    function locale() {
        ensureCatalogsIndexed();
        var requested = String(configuredLanguage()).toLowerCase().replace(/_/g, "-");
        var language = resolveCatalogLocale(requested);

        if (lastLanguage !== language) {
            lastLanguage = language;
            for (var i = 0; i < listeners.length; i++) {
                try { listeners[i](language); } catch (e) {}
            }
        }
        return language;
    }

    function t(key, values) {
        var lang = locale();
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

    function direction(language) {
        var current = language || locale();
        return RTL_RE.test(current) ? "rtl" : "ltr";
    }

    function setLanguage(language) {
        try {
            if (!language || language === "auto") {
                localStorage.setItem("yt.leanback.default::YOUTV_LANGUAGE", JSON.stringify({ data: "auto" }));
            } else {
                localStorage.setItem("yt.leanback.default::YOUTV_LANGUAGE", JSON.stringify({ data: String(language) }));
            }
        } catch (ignored) {}
        return locale();
    }

    window.farotvI18n = {
        t: t,
        locale: locale,
        direction: direction,
        setLanguage: setLanguage,
        refresh: locale,
        onChange: function (callback) {
            if (typeof callback === "function" && listeners.indexOf(callback) === -1) {
                listeners.push(callback);
            }
        }
    };
})();
