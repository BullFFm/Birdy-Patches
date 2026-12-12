// YouTV runtime: loaded first into https://www.youtube.com/tv, on every page load.
// Feature scripts (the other .js files) register themselves with youtv.feature().
//
// Based on the runtime core of DylanDuff/utv-runtime (MIT License, Copyright (c) 2026 Dylan Duff):
// JSON.parse hook for InnerTube responses and settings registered as YouTube client settings.
(function () {
    if (location.hostname !== "www.youtube.com" || window.youtv) return;

    var parse = JSON.parse;
    var t = window.farotvI18n.t;
    var hasOwn = Object.prototype.hasOwnProperty;

    // ---- log ----------------------------------------------------------------------------------
    var reportQueue = [];
    var reportHead = 0;
    var savedTitle = null;
    var flushScheduled = false;

    function scheduleFlush() {
        if (flushScheduled) return;
        flushScheduled = true;
        setTimeout(flushReports, 0);
    }

    function report(message) {
        reportQueue.push(message);
        if (!flushScheduled) scheduleFlush();
    }

    function flushReports() {
        flushScheduled = false;
        if (savedTitle === null) savedTitle = document.title;
        if (reportHead >= reportQueue.length) {
            reportQueue.length = 0;
            reportHead = 0;
            document.title = savedTitle;
            savedTitle = null;
            return;
        }
        document.title = "tvp:" + reportQueue[reportHead++];
        scheduleFlush();
    }

    // ---- settings -----------------------------------------------------------------------------
    var STORAGE_PREFIX = "yt.leanback.default::";
    var CATEGORY_ID = "SETTING_CAT_YOUTV";
    var RESTART_SETTING = { key: "YOUTV_RESTART_REQUEST", defaultValue: false };
    var OPEN_HUB_SETTING = { key: "BIRDY_OPEN_HUB_REQUEST", defaultValue: false };
    var ENTER_PIP_SETTING = { key: "BIRDY_ENTER_PIP_REQUEST", defaultValue: false };
    var settings = [];
    var registry = null;
    var defaults = null;

    var decodedSettings = Object.create(null);
    function readSetting(setting) {
        try {
            var raw = localStorage.getItem(STORAGE_PREFIX + setting.key);
            var cached = decodedSettings[setting.key];
            if (!cached || cached.raw !== raw) {
                var value;
                try {
                    var stored = raw === null ? null : parse(raw);
                    if (stored && typeof stored.data === "boolean") value = stored.data;
                } catch (e) {}
                cached = decodedSettings[setting.key] = { raw: raw, value: value };
            }
            if (typeof cached.value === "boolean") return cached.value;
        } catch (e) {}
        return setting.defaultValue;
    }

    function registerSetting(setting) {
        registry[setting.key] = true;
        defaults.set(setting.key, setting.defaultValue);
    }

    function findRegistry() {
        var namespace = window._yttv;
        if (!namespace) return false;
        var names = Object.keys(namespace);
        for (var i = 0; i < names.length && !(registry && defaults); i++) {
            var value;
            try { value = namespace[names[i]]; } catch (e) { continue; }
            if (!value || typeof value !== "object") continue;
            if (value instanceof Map) {
                if (!defaults && value.has("ENABLE_PREVIEWS_WITH_SOUND")) defaults = value;
            } else if (!registry && !Array.isArray(value) && value.ENABLE_PREVIEWS_WITH_SOUND === true) {
                registry = value;
            }
        }
        if (!registry || !defaults) {
            registry = defaults = null;
            return false;
        }
        for (var j = 0; j < settings.length; j++) registerSetting(settings[j]);
        registerSetting(RESTART_SETTING);
        registerSetting(OPEN_HUB_SETTING);
        registerSetting(ENTER_PIP_SETTING);
        report("settings: registered " + settings.length + " setting(s)");
        return true;
    }

    // ---- restart dialog -----------------------------------------------------------------------
    var CLOSE_POPUP = { signalAction: { signal: "CLOSE_POPUP" } };

    function restartDialogCommand() {
        var restart = { commandExecutorCommand: { commands: [CLOSE_POPUP, clientSettingEndpoint(RESTART_SETTING.key, true)] } };
        return { confirmDialogEndpoint: { content: { confirmDialogRenderer: {
            title: runs(t("restart.title")),
            dialogMessages: [runs(t("restart.message"))],
            confirmButton: { buttonRenderer: {
                style: "STYLE_PRIMARY",
                text: runs(t("restart.confirm")),
                serviceEndpoint: restart,
                command: restart
            } },
            cancelButton: { buttonRenderer: {
                style: "STYLE_DEFAULT",
                text: runs(t("restart.later")),
                serviceEndpoint: CLOSE_POPUP,
                command: CLOSE_POPUP
            } },
            primaryIsCancel: false
        } } } };
    }

    function settingCommand(setting, value) {
        var save = clientSettingEndpoint(setting.key, value);
        if (!setting.restart) return save;
        save.commandExecutorCommand = { commands: [clientSettingEndpoint(setting.key, value), restartDialogCommand()] };
        return save;
    }

    function hasTrueFlag(value) {
        if (typeof value === "string") return value.indexOf("true") !== -1;
        if (value === true) return true;
        return false;
    }

    function isRestartRequest(key, value) {
        return key === STORAGE_PREFIX + RESTART_SETTING.key && hasTrueFlag(value);
    }

    function isOpenHubRequest(key, value) {
        return key === STORAGE_PREFIX + OPEN_HUB_SETTING.key && hasTrueFlag(value);
    }

    function isEnterPipRequest(key, value) {
        return key === STORAGE_PREFIX + ENTER_PIP_SETTING.key && hasTrueFlag(value);
    }

    function safeRemoveItem(key) {
        try { localStorage.removeItem(key); } catch (e) {}
    }

    var restarting = false;
    function restartApp() {
        if (restarting) return;
        restarting = true;
        report("restart requested");
        safeRemoveItem(STORAGE_PREFIX + RESTART_SETTING.key);
        setTimeout(function () { location.reload(); }, 300);
    }

    try {
        var setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            var result = setItem.call(this, key, value);
            try {
                if (this === localStorage) {
                    if (isRestartRequest(key, value)) {
                        restartApp();
                    } else if (isOpenHubRequest(key, value)) {
                        safeRemoveItem(STORAGE_PREFIX + OPEN_HUB_SETTING.key);
                        if (window.birdyTvSettingsHub && typeof window.birdyTvSettingsHub.open === "function") {
                            setTimeout(function () { window.birdyTvSettingsHub.open(); }, 0);
                        }
                    } else if (isEnterPipRequest(key, value)) {
                        safeRemoveItem(STORAGE_PREFIX + ENTER_PIP_SETTING.key);
                        report("@enterpip");
                    }
                }
            } catch (e) {}
            return result;
        };
        safeRemoveItem(STORAGE_PREFIX + RESTART_SETTING.key);
        safeRemoveItem(STORAGE_PREFIX + OPEN_HUB_SETTING.key);
        safeRemoveItem(STORAGE_PREFIX + ENTER_PIP_SETTING.key);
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

    var FEATURE_LABELS = [
        ["ads", "about.ads"], ["shorts", "about.shorts"], ["sponsorblock", "about.sponsorblock"],
        ["ryd", "about.ryd"], ["premium-promos", "about.premium-promos"]
    ];

    var features = [];
    var featuresById = Object.create(null);

    function isFeatureEnabledById(id) {
        var feature = featuresById[id];
        return feature ? feature.enabled() : false;
    }

    function aboutSummary() {
        var on = [];
        for (var i = 0; i < FEATURE_LABELS.length; i++) {
            var pair = FEATURE_LABELS[i];
            if (isFeatureEnabledById(pair[0])) on.push(t(pair[1]));
        }
        var list = on.length > 1 ? on.slice(0, -1).join(", ") + t("list.and") + on[on.length - 1] : (on[0] || "");
        var youtube = window.__youtubeVersion ? "YouTube " + window.__youtubeVersion : "YouTube";
        return t("about.summary", { youtube: youtube, features: list ? ": " + list + "." : "." });
    }

    function hasFeedbackKey(obj, depth) {
        if (!obj || typeof obj !== "object" || depth > 4) return false;
        if (obj.feedbackEndpoint || obj.getReportFormEndpoint) return true;
        for (var k in obj) {
            if (!hasOwn.call(obj, k)) continue;
            if (/feedback/i.test(k)) return true;
            var v = obj[k];
            if (typeof v === "string" && /feedback/i.test(v)) return true;
            if (v && typeof v === "object" && hasFeedbackKey(v, depth + 1)) return true;
        }
        return false;
    }

    function isFeedbackAction(action) {
        if (!action || action.itemId) return false;
        var target = action.serviceEndpoint || action;
        return hasFeedbackKey(target, 0);
    }

    function adjustAbout(category) {
        var items = category.items;
        for (var i = items.length - 1; i >= 0; i--) {
            var item = items[i] || {};
            var readOnly = item.settingReadOnlyItemRenderer;
            var action = item.settingActionRenderer;
            if ((readOnly && readOnly.itemId === "ABOUT_HELP") || isFeedbackAction(action)) {
                items.splice(i, 1);
                continue;
            }
            if (action && /^(FAROTV|BIRDY)_/.test(action.itemId || "")) {
                items.splice(i, 1);
            }
        }
    }

    function firstRenderer(item) {
        if (!item || typeof item !== "object") return null;
        for (var key in item) {
            if (hasOwn.call(item, key)) return item[key];
        }
        return null;
    }

    function adjustYouTubeCategories(items) {
        for (var i = 0; i < items.length; i++) {
            var category = items[i] && items[i].settingCategoryCollectionRenderer;
            if (!category || !Array.isArray(category.items)) continue;
            if (category.categoryId === "SETTING_CAT_TVHTML5_ABOUT") {
                adjustAbout(category);
                continue;
            }
            for (var j = category.items.length - 1; j >= 0; j--) {
                var card = firstRenderer(category.items[j]);
                if (!card || typeof card !== "object") continue;
                var itemId = card.itemId || "";
                if (itemId.indexOf("MANAGE_PURCHASES_AND_MEMBERSHIPS") === 0) {
                    category.items.splice(j, 1);
                    report("settings: purchases and memberships hidden");
                    continue;
                }
                if (itemId.indexOf("PREMIUM_") === 0) {
                    category.items.splice(j, 1);
                    report("settings: premium card hidden");
                }
            }
        }
    }

    var icons = {};
    function setIcons(map) { icons = map || {}; }
    function settingThumbnail(setting) {
        var icon = (setting.extra && icons[setting.feature + "." + setting.extra]) || icons[setting.feature];
        if (!icon) return undefined;
        return { thumbnails: [{ url: GSTATIC_PICTURE + icon }] };
    }

    function injectSettingsCategory(response) {
        var items = response.items;
        if (!Array.isArray(items)) return;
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

        var insertAt = items.length > 1 ? 1 : items.length;
        items.splice(insertAt, 0, { settingCategoryCollectionRenderer: {
            title: runs(sectionTitle()),
            categoryId: CATEGORY_ID,
            focused: false,
            items: [hubItem]
        } });
    }

    // ---- features -----------------------------------------------------------------------------
    function settingKey(id, key) {
        return ("YOUTV_" + id + (key ? "_" + key : "")).toUpperCase().replace(/[^A-Z0-9]/g, "_");
    }

    function defineFeature(definition) {
        var id = definition && definition.id;
        if (!/^[a-z0-9-]+$/.test(id || "")) return report("feature rejected: invalid id " + id);
        if (featuresById[id]) return featuresById[id];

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
        var own = [master];
        var extraDefs = definition.settings || [];
        for (var j = 0; j < extraDefs.length; j++) {
            var extra = extraDefs[j];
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
            own.push(setting);
        }
        for (var k = 0; k < own.length; k++) {
            var item = own[k];
            settings.push(item);
            if (registry) registerSetting(item);
        }

        var feature = {
            id: id,
            definition: definition,
            enabled: function () { return readSetting(master); },
            settings: {
                get: function (key) { return hasOwn.call(extras, key) ? readSetting(extras[key]) : undefined; }
            }
        };
        features.push(feature);
        featuresById[id] = feature;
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
        var callbacks = entry.callbacks;
        for (var i = 0; i < callbacks.length; i++) {
            try { callbacks[i](status, body); }
            catch (e) { report("request " + id + " callback failed: " + e); }
        }
    }

    // ---- shared tree filters ------------------------------------------------------------------
    function filterResponseTree(response, text) {
        var started = profiling ? clock() : 0;
        var active = [];
        for (var i = 0; i < features.length; i++) {
            var feature = features[i];
            var definition = feature.definition;
            var rule = definition.treeFilter;
            if (!rule || !feature.enabled()) continue;
            try {
                if (definition.beforeTree) definition.beforeTree(response);
                if ((!rule.eligible || rule.eligible(response)) && youtv.mentions(text, rule.markers)) {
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
            stats.responses++;
            stats.walks += active.length ? 1 : 0;
            stats.rules += active.length;
            stats.nodes += visited;
            stats.ms += elapsed;
            if (elapsed > stats.maxMs) stats.maxMs = elapsed;
        }
    }

    // ---- response hook ------------------------------------------------------------------------
    function emptyPerformance() {
        return {
            responses: 0, chars: 0, parseMs: 0, scriptsMs: 0, maxScriptsMs: 0,
            features: Object.create(null),
            treeFilters: { responses: 0, walks: 0, rules: 0, nodes: 0, ms: 0, maxMs: 0 }
        };
    }
    var profiling = window.__farotvDiagnostics && window.performance &&
        typeof window.performance.now === "function" ? emptyPerformance() : null;
    function clock() { return window.performance.now(); }

    JSON.parse = function (rawText, reviver) {
        var started = profiling ? clock() : 0;
        var result = reviver !== undefined
            ? parse.call(this, rawText, reviver)
            : parse.call(this, rawText);
        if (!result || typeof result !== "object") return result;
        var parsedAt = profiling ? clock() : 0;
        var text = typeof rawText === "string" ? rawText : "";

        try {
            if (!text || text.indexOf("settingCategoryCollectionRenderer") !== -1) {
                injectSettingsCategory(result);
            }
        } catch (e) {
            report("settings: inject failed: " + e);
        }

        var treeDone = false;
        for (var i = 0; i < features.length; i++) {
            var feature = features[i];
            if (feature.definition.treeFilter) {
                if (!treeDone && feature.enabled()) {
                    treeDone = true;
                    try { filterResponseTree(result, text); }
                    catch (e) { report("tree filters failed: " + e); }
                }
                continue;
            }
            if (typeof feature.definition.onResponse !== "function" || !feature.enabled()) continue;
            var featureStart = profiling ? clock() : 0;
            try {
                feature.definition.onResponse(result, feature.settings, text);
            } catch (e) {
                report(feature.id + ": failed: " + e);
            }
            if (profiling) {
                var own = profiling.features[feature.id] || { calls: 0, ms: 0, maxMs: 0 };
                var elapsed = clock() - featureStart;
                own.calls++;
                own.ms += elapsed;
                if (elapsed > own.maxMs) own.maxMs = elapsed;
                profiling.features[feature.id] = own;
            }
        }
        if (profiling) {
            var scriptsMs = clock() - parsedAt;
            profiling.responses++;
            profiling.chars += text.length;
            profiling.parseMs += parsedAt - started;
            profiling.scriptsMs += scriptsMs;
            if (scriptsMs > profiling.maxScriptsMs) profiling.maxScriptsMs = scriptsMs;
        }
        return result;
    };

    window.youtv = {
        report: report,
        t: t,
        locale: function () { return window.farotvI18n.locale(); },
        rawParse: parse,
        feature: defineFeature,
        request: request,
        translate: translate,
        mentions: function (text, markers) {
            if (!text) return true;
            for (var i = 0; i < markers.length; i++) {
                if (text.indexOf(markers[i]) !== -1) return true;
            }
            return false;
        },
        setIcons: setIcons,
        deliver: deliver,
        performanceSnapshot: function () {
            var snapshot = profiling;
            if (snapshot) profiling = emptyPerformance();
            return snapshot;
        },
        status: function () {
            var list = [];
            for (var i = 0; i < features.length; i++) {
                var f = features[i];
                list.push(f.id + (f.enabled() ? " (on)" : " (off)"));
            }
            return { registry: !!registry, features: list };
        }
    };
    report("runtime loaded on " + location.href);
    window.farotvI18n.onChange(function (language) { report("@locale " + language); });
})();
