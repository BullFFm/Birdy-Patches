// YouTV runtime: loaded first into https://www.youtube.com/tv, on every page load.
// Feature scripts (the other .js files) register themselves with youtv.feature().
//
// Based on the runtime core of DylanDuff/utv-runtime (MIT License, Copyright (c) 2026 Dylan Duff):
// JSON.parse hook for InnerTube responses and settings registered as YouTube client settings.
(function () {
    if (location.hostname !== "www.youtube.com" || window.youtv) return;

    var parse = JSON.parse;
    var isArray = Array.isArray;
    var hasOwn = Object.prototype.hasOwnProperty;
    var t = window.farotvI18n.t;

    // ---- log ----------------------------------------------------------------------------------
    var reportQueue = [];
    var flushScheduled = false;

    function report(message) {
        reportQueue.push(message);
        if (!flushScheduled) {
            flushScheduled = true;
            setTimeout(flushReports, 0);
        }
    }

    function flushReports() {
        flushScheduled = false;
        if (!reportQueue.length) return;
        var savedTitle = document.title;
        for (var i = 0; i < reportQueue.length; i++) {
            document.title = "tvp:" + reportQueue[i];
        }
        reportQueue.length = 0;
        if (String(document.title).indexOf("tvp:") === 0) {
            document.title = savedTitle;
        }
    }

    // ---- settings -----------------------------------------------------------------------------
    var STORAGE_PREFIX = "yt.leanback.default::";
    var STORAGE_PREFIX_LEN = STORAGE_PREFIX.length;
    var CATEGORY_ID = "SETTING_CAT_YOUTV";
    var RESTART_SETTING = { key: "YOUTV_RESTART_REQUEST", defaultValue: false };
    var OPEN_HUB_SETTING = { key: "BIRDY_OPEN_HUB_REQUEST", defaultValue: false };
    var ENTER_PIP_SETTING = { key: "BIRDY_ENTER_PIP_REQUEST", defaultValue: false };

    var settings = [];
    var registry = null;
    var defaults = null;

    var decodedSettings = Object.create(null);

    function invalidateSettingKey(storageKey) {
        if (typeof storageKey === "string" && storageKey.indexOf(STORAGE_PREFIX) === 0) {
            delete decodedSettings[storageKey.slice(STORAGE_PREFIX_LEN)];
        }
    }

    function readSetting(setting) {
        var key = setting.key;
        if (key in decodedSettings) {
            var val = decodedSettings[key];
            return typeof val === "boolean" ? val : setting.defaultValue;
        }
        var parsedVal;
        try {
            var raw = localStorage.getItem(STORAGE_PREFIX + key);
            if (raw !== null) {
                var stored = parse(raw);
                if (stored && typeof stored.data === "boolean") parsedVal = stored.data;
            }
        } catch (e) {}
        decodedSettings[key] = parsedVal;
        return typeof parsedVal === "boolean" ? parsedVal : setting.defaultValue;
    }

    function registerSetting(setting) {
        registry[setting.key] = true;
        defaults.set(setting.key, setting.defaultValue);
    }

    var checkedObjects = typeof WeakSet === "function" ? new WeakSet() : null;
    var lastYttvKeyCount = -1;

    function findRegistry() {
        var namespace = window._yttv;
        if (!namespace) return false;
        var names = Object.keys(namespace);
        if (checkedObjects && names.length === lastYttvKeyCount) return false;
        lastYttvKeyCount = names.length;
        for (var i = 0; i < names.length && !(registry && defaults); i++) {
            var value;
            try { value = namespace[names[i]]; } catch (e) { continue; }
            if (!value || typeof value !== "object") continue;
            if (checkedObjects) {
                if (checkedObjects.has(value)) continue;
                checkedObjects.add(value);
            }
            if (value instanceof Map) {
                if (!defaults && value.has("ENABLE_PREVIEWS_WITH_SOUND")) defaults = value;
            } else if (!registry && !isArray(value) && value.ENABLE_PREVIEWS_WITH_SOUND === true) {
                registry = value;
            }
        }
        if (!registry || !defaults) {
            registry = defaults = null;
            return false;
        }
        checkedObjects = null;
        for (var s = 0; s < settings.length; s++) registerSetting(settings[s]);
        registerSetting(RESTART_SETTING);
        registerSetting(OPEN_HUB_SETTING);
        registerSetting(ENTER_PIP_SETTING);
        report("settings: registered " + settings.length + " setting(s)");
        return true;
    }

    // ---- restart & action hooks ---------------------------------------------------------------
    var RESTART_FULL_KEY = STORAGE_PREFIX + RESTART_SETTING.key;
    var OPEN_HUB_FULL_KEY = STORAGE_PREFIX + OPEN_HUB_SETTING.key;
    var ENTER_PIP_FULL_KEY = STORAGE_PREFIX + ENTER_PIP_SETTING.key;

    var restarting = false;
    function restartApp() {
        if (restarting) return;
        restarting = true;
        report("restart requested");
        try { localStorage.removeItem(RESTART_FULL_KEY); } catch (e) {}
        setTimeout(function () { location.reload(); }, 300);
    }

    try {
        var origSetItem = Storage.prototype.setItem;
        var origRemoveItem = Storage.prototype.removeItem;
        var origClear = Storage.prototype.clear;

        Storage.prototype.setItem = function (key, value) {
            var result = origSetItem.apply(this, arguments);
            if (this === localStorage) {
                invalidateSettingKey(key);
                try {
                    if (key === RESTART_FULL_KEY && String(value).indexOf("true") !== -1) {
                        restartApp();
                    } else if (key === OPEN_HUB_FULL_KEY && String(value).indexOf("true") !== -1) {
                        try { origRemoveItem.call(localStorage, OPEN_HUB_FULL_KEY); } catch (e) {}
                        if (window.birdyTvSettingsHub && typeof window.birdyTvSettingsHub.open === "function") {
                            setTimeout(function () { window.birdyTvSettingsHub.open(); }, 0);
                        }
                    } else if (key === ENTER_PIP_FULL_KEY && String(value).indexOf("true") !== -1) {
                        try { origRemoveItem.call(localStorage, ENTER_PIP_FULL_KEY); } catch (e) {}
                        report("@enterpip");
                    }
                } catch (e) {}
            }
            return result;
        };

        Storage.prototype.removeItem = function (key) {
            if (this === localStorage) invalidateSettingKey(key);
            return origRemoveItem.apply(this, arguments);
        };

        Storage.prototype.clear = function () {
            if (this === localStorage) decodedSettings = Object.create(null);
            return origClear.apply(this, arguments);
        };

        localStorage.removeItem(RESTART_FULL_KEY);
        localStorage.removeItem(OPEN_HUB_FULL_KEY);
        localStorage.removeItem(ENTER_PIP_FULL_KEY);
    } catch (e) {
        report("restart hook failed: " + e);
    }

    (function pollRegistry(attempt) {
        if (findRegistry()) return;
        if (attempt >= 600) {
            report("settings: client setting registry not found, YouTV menu disabled");
            return;
        }
        setTimeout(function () { pollRegistry(attempt + 1); }, 100);
    })(0);

    function runs(text) { return { runs: [{ text: text }] }; }
    function clientSettingEndpoint(key, value) {
        return { setClientSettingEndpoint: { settingDatas: [{ clientSettingEnum: { item: key }, boolValue: value }] } };
    }

    function sectionTitle() {
        return t("section.title", { brand: window.__youtvBranding || "BirdyTV" });
    }

    var GSTATIC_PICTURE = "https://www.gstatic.com/ytlr/img/autoplay.png?birdy=";
    var OWN_ABOUT_RE = /^(FAROTV|BIRDY)_/;
    var PURCHASES_RE = /^MANAGE_PURCHASES_AND_MEMBERSHIPS/;
    var PREMIUM_LANDING_RE = /^PREMIUM_LANDING_PAGE/;

    function adjustAbout(category) {
        var items = category.items;
        for (var i = items.length - 1; i >= 0; i--) {
            var item = items[i];
            if (!item) continue;
            var readOnly = item.settingReadOnlyItemRenderer;
            var action = item.settingActionRenderer;
            if (readOnly && readOnly.itemId === "ABOUT_HELP") {
                items.splice(i, 1);
                continue;
            }
            if (action) {
                var aid = action.itemId || "";
                if (OWN_ABOUT_RE.test(aid)) {
                    items.splice(i, 1);
                    continue;
                }
                if (!aid && /feedback/i.test(JSON.stringify(action.serviceEndpoint || action))) {
                    items.splice(i, 1);
                }
            }
        }
    }

    function adjustYouTubeCategories(items) {
        var hidePremium = !featuresById["premium-promos"] || featuresById["premium-promos"].enabled();
        for (var i = 0; i < items.length; i++) {
            var category = items[i] && items[i].settingCategoryCollectionRenderer;
            if (!category || !isArray(category.items)) continue;
            if (category.categoryId === "SETTING_CAT_TVHTML5_ABOUT") {
                adjustAbout(category);
                continue;
            }
            for (var j = category.items.length - 1; j >= 0; j--) {
                var item = category.items[j];
                if (!item || typeof item !== "object") continue;
                var card = item.settingActionRenderer || item.settingsPaneRenderer || item.settingReadOnlyItemRenderer;
                if (!card) {
                    for (var k in item) {
                        if (hasOwn.call(item, k)) { card = item[k]; break; }
                    }
                }
                if (!card || typeof card !== "object") continue;
                var itemId = card.itemId || "";
                if (PURCHASES_RE.test(itemId)) {
                    category.items.splice(j, 1);
                    report("settings: purchases and memberships hidden");
                    continue;
                }
                if (hidePremium && PREMIUM_LANDING_RE.test(itemId)) {
                    category.items.splice(j, 1);
                    report("settings: premium card hidden");
                }
            }
        }
    }

    var icons = {};
    function setIcons(map) { icons = map || {}; }

    function injectSettingsCategory(response) {
        var items = response.items;
        if (!isArray(items)) return;
        adjustYouTubeCategories(items);
        if (!registry || !settings.length) return;
        var isSettings = false;
        for (var i = 0; i < items.length; i++) {
            var category = items[i] && items[i].settingCategoryCollectionRenderer;
            if (!category) continue;
            if (category.categoryId === CATEGORY_ID) return;
            isSettings = true;
        }
        if (!isSettings) return;
        var hubAction = clientSettingEndpoint(OPEN_HUB_SETTING.key, true);
        var hubItem = { settingActionRenderer: {
            itemId: "BIRDY_SETTINGS_HUB",
            title: runs(t("hub.open")),
            summary: runs(t("hub.open.summary")),
            thumbnail: { thumbnails: [{ url: GSTATIC_PICTURE + "brand" }] },
            serviceEndpoint: hubAction,
            actionButton: { buttonRenderer: {
                style: "STYLE_PRIMARY",
                text: runs(t("hub.open")),
                serviceEndpoint: hubAction,
                command: hubAction
            } }
        } };

        items.splice(1, 0, { settingCategoryCollectionRenderer: {
            title: runs(sectionTitle()),
            categoryId: CATEGORY_ID,
            focused: false,
            items: [hubItem]
        } });
    }

    // ---- features -----------------------------------------------------------------------------
    var features = [];
    var featuresById = Object.create(null);
    var treeFeatures = [];
    var responseFeatures = [];

    function settingKey(id, key) {
        return ("YOUTV_" + id + (key ? "_" + key : "")).toUpperCase().replace(/[^A-Z0-9]/g, "_");
    }

    function defineFeature(definition) {
        var id = definition && definition.id;
        if (!/^[a-z0-9-]+$/.test(id || "")) return report("feature rejected: invalid id " + id);
        if (featuresById[id]) return;

        var master = {
            feature: id,
            key: settingKey(id),
            title: definition.name || id,
            titleKey: definition.nameKey,
            summaryKey: definition.summaryKey,
            summary: definition.summary,
            defaultValue: definition.defaultEnabled !== false,
            restart: !!definition.restart
        };
        var extras = Object.create(null);
        settings.push(master);
        if (registry) registerSetting(master);

        var extraList = definition.settings;
        if (isArray(extraList)) {
            for (var e = 0; e < extraList.length; e++) {
                var extra = extraList[e];
                var setting = {
                    feature: id,
                    extra: extra.key,
                    key: settingKey(id, extra.key),
                    title: extra.title || extra.key,
                    titleKey: extra.titleKey,
                    summaryKey: extra.summaryKey,
                    summary: extra.summary,
                    defaultValue: !!extra.default,
                    restart: !!extra.restart
                };
                extras[extra.key] = setting;
                settings.push(setting);
                if (registry) registerSetting(setting);
            }
        }

        var feature = {
            id: id,
            definition: definition,
            enabled: function () { return readSetting(master); },
            settings: {
                get: function (key) { return extras[key] ? readSetting(extras[key]) : undefined; }
            }
        };
        features.push(feature);
        featuresById[id] = feature;
        if (definition.treeFilter) {
            treeFeatures.push(feature);
        } else if (typeof definition.onResponse === "function") {
            responseFeatures.push(feature);
        }
        return feature;
    }

    // ---- network ------------------------------------------------------------------------------
    var pending = Object.create(null);
    var pendingUrls = Object.create(null);
    var nextRequest = 1;

    function request(url, callback) {
        var existing = pendingUrls[url];
        if (existing && pending[existing]) {
            pending[existing].callbacks.push(callback);
            return existing;
        }
        var id = nextRequest++;
        var entry = { url: url, callbacks: [callback], timer: null };
        pending[id] = entry;
        pendingUrls[url] = id;
        entry.timer = setTimeout(function () { deliver(id, 0, ""); }, 60000);
        report("@req " + id + " " + url);
        return id;
    }

    function translate(lang, text, callback) {
        var id = nextRequest++;
        var entry = { url: "", callbacks: [callback], timer: null };
        pending[id] = entry;
        entry.timer = setTimeout(function () { deliver(id, 0, ""); }, 30000);
        report("@tx " + id + " " + lang + " " + JSON.stringify(text));
        return id;
    }

    function deliver(id, status, body) {
        var entry = pending[id];
        if (!entry) return;
        delete pending[id];
        if (entry.url) delete pendingUrls[entry.url];
        clearTimeout(entry.timer);
        var cbs = entry.callbacks;
        for (var i = 0; i < cbs.length; i++) {
            try { cbs[i](status, body); }
            catch (e) { report("request " + id + " callback failed: " + e); }
        }
    }

    // ---- shared tree filters ------------------------------------------------------------------
    function filterResponseTree(response, text) {
        var started = profiling ? clock() : 0;
        var active = [];
        for (var i = 0; i < treeFeatures.length; i++) {
            var feature = treeFeatures[i];
            if (!feature.enabled()) continue;
            var definition = feature.definition;
            var rule = definition.treeFilter;
            try {
                if (definition.beforeTree) definition.beforeTree(response);
                if ((!rule.eligible || rule.eligible(response)) && mentions(text, rule.markers)) {
                    active.push({ rule: rule, removed: 0 });
                }
            } catch (e) { report(feature.id + ": prepare failed: " + e); }
        }
        var visited = active.length ? youtv.applyTreeFilters(response, active) : 0;
        for (var j = 0; j < active.length; j++) {
            if (active[j].removed && active[j].rule.report) active[j].rule.report(active[j].removed);
        }
        if (profiling) {
            var stats = profiling.treeFilters;
            var elapsed = clock() - started;
            stats.responses++; stats.walks += active.length ? 1 : 0;
            stats.rules += active.length; stats.nodes += visited;
            stats.ms += elapsed; stats.maxMs = Math.max(stats.maxMs, elapsed);
        }
    }

    function mentions(text, markers) {
        if (!text) return true;
        var len = markers.length;
        if (len === 1) return text.indexOf(markers[0]) !== -1;
        for (var i = 0; i < len; i++) {
            if (text.indexOf(markers[i]) !== -1) return true;
        }
        return false;
    }

    // ---- response hook ------------------------------------------------------------------------
    function emptyPerformance() {
        return { responses: 0, chars: 0, parseMs: 0, scriptsMs: 0, maxScriptsMs: 0, features: {}, treeFilters: { responses: 0, walks: 0, rules: 0, nodes: 0, ms: 0, maxMs: 0 } };
    }
    var profiling = window.__farotvDiagnostics && window.performance &&
        typeof window.performance.now === "function" ? emptyPerformance() : null;
    function clock() { return window.performance.now(); }

    function isTinyFlatJson(result, text) {
        if (!text || text.length >= 64) return false;
        for (var key in result) {
            var value = result[key];
            if (value && typeof value === "object") return false;
        }
        return true;
    }

    JSON.parse = function () {
        var started = profiling ? clock() : 0;
        var result = parse.apply(this, arguments);
        if (!result || typeof result !== "object") return result;
        var parsedAt = profiling ? clock() : 0;
        var text = typeof arguments[0] === "string" ? arguments[0] : "";
        if (!profiling && isTinyFlatJson(result, text)) return result;

        if (isArray(result.items)) {
            try {
                injectSettingsCategory(result);
            } catch (e) {
                report("settings: inject failed: " + e);
            }
        }

        if (treeFeatures.length) {
            try { filterResponseTree(result, text); }
            catch (e) { report("tree filters failed: " + e); }
        }

        for (var i = 0; i < responseFeatures.length; i++) {
            var feature = responseFeatures[i];
            if (!feature.enabled()) continue;
            var featureStart = profiling ? clock() : 0;
            try {
                feature.definition.onResponse(result, feature.settings, text);
            } catch (e) {
                report(feature.id + ": failed: " + e);
            }
            if (profiling) {
                var own = profiling.features[feature.id] || { calls: 0, ms: 0, maxMs: 0 };
                var elapsed = clock() - featureStart;
                own.calls++; own.ms += elapsed; own.maxMs = Math.max(own.maxMs, elapsed);
                profiling.features[feature.id] = own;
            }
        }
        if (profiling) {
            var scriptsMs = clock() - parsedAt;
            profiling.responses++; profiling.chars += text.length;
            profiling.parseMs += parsedAt - started;
            profiling.scriptsMs += scriptsMs;
            profiling.maxScriptsMs = Math.max(profiling.maxScriptsMs, scriptsMs);
        }
        return result;
    };

    window.youtv = {
        report: report,
        t: t,
        locale: window.farotvI18n.locale,
        rawParse: parse,
        feature: defineFeature,
        request: request,
        translate: translate,
        mentions: mentions,
        setIcons: setIcons,
        deliver: deliver,
        performanceSnapshot: function () {
            var snapshot = profiling;
            if (snapshot) profiling = emptyPerformance();
            return snapshot;
        },
        status: function () {
            return {
                registry: !!registry,
                features: features.map(function (f) { return f.id + (f.enabled() ? " (on)" : " (off)"); })
            };
        }
    };
    report("runtime loaded on " + location.href);
    window.farotvI18n.onChange(function (language) { report("@locale " + language); });
})();
