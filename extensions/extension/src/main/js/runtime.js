// YouTV runtime: loaded first into https://youtube.com, on every page load.
// Feature scripts (the other .js) register themselves with youtv.feature().
//
// Based on the runtime core of DylanDuff/utv-runtime (MIT License, Copyright (c) 2026 Dylan Duff):
// JSON.parse hook for InnerTube responses and settings registered as YouTube client settings.
(function () {
    if (!/(^|\.)youtube\.com$/i.test(location.hostname) || window.youtv) return;

    var parse = JSON.parse;
    var hasOwn = Object.prototype.hasOwnProperty;

    function t(key, values) {
        if (window.farotvI18n && typeof window.farotvI18n.t === "function") {
            return window.farotvI18n.t(key, values);
        }
        return key;
    }

    // ---- log ----------------------------------------------------------------------------------
    var reportQueue = [];
    var savedTitle = null;
    var lastInjectedTitle = null;

    function report(message) {
        reportQueue.push(message);
        if (reportQueue.length === 1 && savedTitle === null) setTimeout(flushReports, 0);
    }

    function flushReports() {
        if (savedTitle === null) {
            savedTitle = document.title;
        } else if (document.title !== lastInjectedTitle) {
            savedTitle = document.title;
        }

        if (reportQueue.length === 0) {
            if (document.title === lastInjectedTitle && savedTitle !== null) {
                document.title = savedTitle;
            }
            savedTitle = null;
            lastInjectedTitle = null;
            return;
        }

        lastInjectedTitle = "tvp:" + reportQueue.shift();
        document.title = lastInjectedTitle;
        setTimeout(flushReports, reportQueue.length > 0 ? 16 : 0);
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

    function decodeSettingRaw(raw) {
        if (raw === null || raw === undefined) return undefined;
        try {
            var stored = parse(raw);
            if (stored && typeof stored.data === "boolean") return stored.data;
            if (typeof stored === "boolean") return stored;
        } catch (e) {
            if (raw === "true") return true;
            if (raw === "false") return false;
        }
        return undefined;
    }

    function readSetting(setting) {
        var cached = decodedSettings[setting.key];
        if (cached !== undefined) {
            return typeof cached === "boolean" ? cached : setting.defaultValue;
        }
        try {
            var raw = localStorage.getItem(STORAGE_PREFIX + setting.key);
            var val = decodeSettingRaw(raw);
            decodedSettings[setting.key] = (typeof val === "boolean") ? val : null;
            if (typeof val === "boolean") return val;
        } catch (e) {}
        return setting.defaultValue;
    }

    function invalidateSettingCache(fullKey) {
        if (typeof fullKey === "string" && fullKey.indexOf(STORAGE_PREFIX) === 0) {
            var shortKey = fullKey.slice(STORAGE_PREFIX.length);
            delete decodedSettings[shortKey];
        }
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
            if (typeof value.has === "function" && typeof value.set === "function") {
                if (!defaults && value.has("ENABLE_PREVIEWS_WITH_SOUND")) defaults = value;
            } else if (!registry && !Array.isArray(value) && value.ENABLE_PREVIEWS_WITH_SOUND === true) {
                registry = value;
            }
        }
        if (!registry || !defaults) {
            registry = defaults = null;
            return false;
        }
        for (var j = 0; j < settings.length; j++) {
            registerSetting(settings[j]);
        }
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

    function isRestartRequest(key, value) {
        return key === STORAGE_PREFIX + RESTART_SETTING.key && String(value).indexOf("true") !== -1;
    }

    function isOpenHubRequest(key, value) {
        return key === STORAGE_PREFIX + OPEN_HUB_SETTING.key && String(value).indexOf("true") !== -1;
    }

    function isEnterPipRequest(key, value) {
        return key === STORAGE_PREFIX + ENTER_PIP_SETTING.key && String(value).indexOf("true") !== -1;
    }

    var restarting = false;
    function restartApp() {
        if (restarting) return;
        restarting = true;
        report("restart requested");
        try { localStorage.removeItem(STORAGE_PREFIX + RESTART_SETTING.key); } catch (e) {}
        setTimeout(function () { location.reload(); }, 300);
    }

    try {
        var origSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            var result = origSetItem.apply(this, arguments);
            try {
                if (this === localStorage) {
                    invalidateSettingCache(key);
                    if (isRestartRequest(key, value)) restartApp();
                    if (isOpenHubRequest(key, value)) {
                        try { localStorage.removeItem(STORAGE_PREFIX + OPEN_HUB_SETTING.key); } catch (e) {}
                        if (window.birdyTvSettingsHub && typeof window.birdyTvSettingsHub.open === "function") {
                            setTimeout(function () { window.birdyTvSettingsHub.open(); }, 0);
                        }
                    }
                    if (isEnterPipRequest(key, value)) {
                        try { localStorage.removeItem(STORAGE_PREFIX + ENTER_PIP_SETTING.key); } catch (e) {}
                        report("@enterpip");
                    }
                }
            } catch (e) {}
            return result;
        };

        var origRemoveItem = Storage.prototype.removeItem;
        Storage.prototype.removeItem = function (key) {
            var result = origRemoveItem.apply(this, arguments);
            try {
                if (this === localStorage) invalidateSettingCache(key);
            } catch (e) {}
            return result;
        };

        var origClear = Storage.prototype.clear;
        if (typeof origClear === "function") {
            Storage.prototype.clear = function () {
                var result = origClear.apply(this, arguments);
                try {
                    if (this === localStorage) decodedSettings = Object.create(null);
                } catch (e) {}
                return result;
            };
        }

        localStorage.removeItem(STORAGE_PREFIX + RESTART_SETTING.key);
        localStorage.removeItem(STORAGE_PREFIX + OPEN_HUB_SETTING.key);
        localStorage.removeItem(STORAGE_PREFIX + ENTER_PIP_SETTING.key);
    } catch (e) {
        report("restart hook failed: " + e);
    }

    (function pollRegistry(attempt) {
        if (findRegistry()) return;
        if (attempt >= 600) {
            report("settings: client setting registry not found, YouTV menu disabled");
            return;
        }
        var isHidden = typeof document !== "undefined" && document.hidden;
        setTimeout(function () { pollRegistry(isHidden ? attempt : attempt + 1); }, isHidden ? 250 : 100);
    })(0);

    function runs(text) { return { runs: [{ text: text }] }; }
    function clientSettingEndpoint(key, value) {
        return { setClientSettingEndpoint: { settingDatas: [{ clientSettingEnum: { item: key }, boolValue: value }] } };
    }

    function sectionTitle() {
        return t("section.title", { brand: window.__youtvBranding || "BirdyTV" });
    }

    var GSTATIC_PICTURE = "https://www.gstatic.com/ytlr/img/logo.png?farotv=";

    var FEATURE_LABELS = [
        ["ads", "about.ads"], ["shorts", "about.shorts"], ["sponsorblock", "about.sponsorblock"],
        ["ryd", "about.ryd"], ["premium-promos", "about.premium-promos"]
    ];

    function aboutSummary() {
        var on = FEATURE_LABELS.filter(function (pair) {
            for (var i = 0; i < features.length; i++) {
                if (features[i].id === pair[0]) return features[i].enabled();
            }
            return false;
        }).map(function (pair) { return t(pair[1]); });
        var list = on.length > 1 ? on.slice(0, -1).join(", ") + t("list.and") + on[on.length - 1] : (on[0] || "");
        var youtube = window.__youtubeVersion ? "YouTube " + window.__youtubeVersion : "YouTube";
        return t("about.summary", { youtube: youtube, features: list ? ": " + list + "." : "." });
    }

    function isFeedbackAction(action) {
        if (!action || action.itemId) return false;
        var ep = action.serviceEndpoint || action.navigationEndpoint || action.command;
        if (!ep) return false;
        if (ep.feedbackEndpoint || ep.userFeedbackEndpoint ||
            (ep.openPopupAction && ep.openPopupAction.popup && ep.openPopupAction.popup.feedbackDialogRenderer)) {
            return true;
        }
        var exec = ep.commandExecutorCommand;
        if (exec && Array.isArray(exec.commands)) {
            for (var i = 0; i < exec.commands.length; i++) {
                var cmd = exec.commands[i];
                if (cmd && (cmd.feedbackEndpoint || cmd.userFeedbackEndpoint)) return true;
            }
        }
        return false;
    }

    function adjustAbout(category) {
        var items = category.items;
        for (var i = items.length - 1; i >= 0; i--) {
            var item = items[i] || {};
            var readOnly = item.settingReadOnlyItemRenderer;
            var action = item.settingActionRenderer;
            if ((readOnly && readOnly.itemId === "ABOUT_HELP") || isFeedbackAction(action)) {
                items.splice(i, 1);
            }
        }
        for (var k = items.length - 1; k >= 0; k--) {
            var own = items[k] && items[k].settingActionRenderer;
            if (own && /^(FAROTV|BIRDY)_/.test(own.itemId || "")) items.splice(k, 1);
        }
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
                var item = category.items[j];
                if (!item || typeof item !== "object") continue;
                var keys = Object.keys(item);
                var card = keys.length ? item[keys[0]] : null;
                if (!card || typeof card !== "object") continue;
                var itemId = card.itemId || "";
                if (/^MANAGE_PURCHASES_AND_MEMBERSHIPS/.test(itemId)) {
                    category.items.splice(j, 1);
                    report("settings: purchases and memberships hidden");
                    continue;
                }
                if (/^PREMIUM_/.test(itemId)) {
                    category.items.splice(j, 1);
                    report("settings: premium card hidden");
                }
            }
        }
    }

    var icons = {};
    var thumbnailCache = Object.create(null);
    function setIcons(map) {
        icons = map || {};
        thumbnailCache = Object.create(null);
    }
    function settingThumbnail(setting) {
        var icon = (setting.extra && icons[setting.feature + "." + setting.extra]) || icons[setting.feature];
        if (!icon) return undefined;
        if (!thumbnailCache[icon]) {
            thumbnailCache[icon] = { thumbnails: [{ url: GSTATIC_PICTURE + icon }] };
        }
        return thumbnailCache[icon];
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

        items.splice(1, 0, { settingCategoryCollectionRenderer: {
            title: runs(sectionTitle()),
            categoryId: CATEGORY_ID,
            focused: false,
            items: [hubItem]
        } });
    }

    // ---- features -----------------------------------------------------------------------------
    var features = [];

    function settingKey(id, key) {
        return ("YOUTV_" + id + (key ? "_" + key : "")).toUpperCase().replace(/[^A-Z0-9]/g, "_");
    }

    function defineFeature(definition) {
        var id = definition && definition.id;
        if (!/^[a-z0-9-]+$/.test(id || "")) return report("feature rejected: invalid id " + id);
        for (var i = 0; i < features.length; i++) {
            if (features[i].id === id) return;
        }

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
        (definition.settings || []).forEach(function (extra) {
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
        });
        for (var j = 0; j < own.length; j++) {
            settings.push(own[j]);
            if (registry) registerSetting(own[j]);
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
        return feature;
    }

    // ---- network ------------------------------------------------------------------------------
    var pending = Object.create(null);
    var pendingUrls = Object.create(null);
    var nextRequest = 1;

    function request(url, callback) {
        var cb = typeof callback === "function" ? callback : null;
        var existing = pendingUrls[url];
        if (existing && pending[existing]) {
            if (cb) pending[existing].callbacks.push(cb);
            return existing;
        }
        var id = nextRequest++;
        var entry = { url: url, callbacks: cb ? [cb] : [], timer: null };
        pending[id] = entry;
        pendingUrls[url] = id;
        entry.timer = setTimeout(function () { deliver(id, 0, ""); }, 60000);
        report("@req " + id + " " + url);
        return id;
    }

    function translate(lang, text, callback) {
        var cb = typeof callback === "function" ? callback : null;
        var id = nextRequest++;
        var entry = { url: "", callbacks: cb ? [cb] : [], timer: null };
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
        for (var i = 0; i < entry.callbacks.length; i++) {
            try { entry.callbacks[i](status, body); }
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
                    active.push({ feature: feature, rule: rule, removed: 0 });
                }
            } catch (e) { report(feature.id + ": prepare failed: " + e); }
        }
        var visited = (active.length && typeof youtv.applyTreeFilters === "function")
            ? youtv.applyTreeFilters(response, active)
            : 0;

        for (var j = 0; j < active.length; j++) {
            var entry = active[j];
            if (entry.removed > 0 && entry.rule.report) {
                try { entry.rule.report(entry.removed); } catch (e) {}
            }
            if (typeof entry.feature.definition.afterTree === "function") {
                try { entry.feature.definition.afterTree(response, entry.removed); }
                catch (e) { report(entry.feature.id + ": afterTree failed: " + e); }
            }
        }

        if (profiling) {
            var stats = profiling.treeFilters;
            var elapsed = clock() - started;
            stats.responses++; stats.walks += active.length ? 1 : 0;
            stats.rules += active.length; stats.nodes += visited;
            stats.ms += elapsed; stats.maxMs = Math.max(stats.maxMs, elapsed);
        }
    }

    // ---- response hook ------------------------------------------------------------------------
    function emptyPerformance() {
        return { responses: 0, chars: 0, parseMs: 0, scriptsMs: 0, maxScriptsMs: 0, features: {}, treeFilters: { responses: 0, walks: 0, rules: 0, nodes: 0, ms: 0, maxMs: 0 } };
    }
    var profiling = window.__farotvDiagnostics && window.performance &&
        typeof window.performance.now === "function" ? emptyPerformance() : null;
    function clock() { return window.performance.now(); }

    JSON.parse = function () {
        var started = profiling ? clock() : 0;
        var result = parse.apply(this, arguments);
        if (!result || typeof result !== "object") return result;

        var rawArg = arguments[0];
        var text = typeof rawArg === "string" ? rawArg : "";
        if (!profiling && text && text.length < 40) return result;
        if (!features.length && text && text.indexOf("settingCategoryCollectionRenderer") === -1) return result;

        var parsedAt = profiling ? clock() : 0;
        if (!text || text.indexOf("settingCategoryCollectionRenderer") !== -1) {
            try {
                injectSettingsCategory(result);
            } catch (e) {
                report("settings: inject failed: " + e);
            }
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
        locale: function () {
            return (window.farotvI18n && typeof window.farotvI18n.locale === "function")
                ? window.farotvI18n.locale()
                : "en";
        },
        rawParse: parse,
        feature: defineFeature,
        request: request,
        translate: translate,
        mentions: function (text, markers) {
            if (!text || !Array.isArray(markers)) return true;
            for (var i = 0; i < markers.length; i++) {
                if (text.indexOf(markers[i]) !== -1) return true;
            }
            return false;
        },
        setIcons: setIcons,
        settingThumbnail: settingThumbnail,
        aboutSummary: aboutSummary,
        settingCommand: settingCommand,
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
    if (window.farotvI18n && typeof window.farotvI18n.onChange === "function") {
        window.farotvI18n.onChange(function (language) { report("@locale " + language); });
    }
})();
