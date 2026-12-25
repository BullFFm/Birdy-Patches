// YouTV runtime: loaded first into https://www.youtube.com/tv, on every page load.
// Feature scripts (the other .js files) register themselves with youtv.feature().
//
// Based on the runtime core of DylanDuff/utv-runtime (MIT License, Copyright (c) 2026 Dylan Duff):
// JSON.parse hook for InnerTube responses and settings registered as YouTube client settings.
//
// youtv.feature({
//     id: "shorts",                     // [a-z0-9-]+, unique; becomes the client setting YOUTV_SHORTS
//     name: "Ocultar Shorts",           // switch title in Ajustes > YouTV
//     summary: "...",                   // switch description
//     defaultEnabled: true,             // true if omitted
//     restart: false,                   // true: changing it shows the "restart needed" dialog
//     settings: [{ key: "x", title: "...", summary: "...", default: false }],  // optional extra switches
//     onResponse: function (response, settings, text) { ... }  // every parsed InnerTube response, only while
// });                                                    // enabled; settings.get("x") reads an extra
// A feature that has a treeFilter (see response-tree.js) is served by the shared tree pass and gets no onResponse:
// the two are alternatives.
(function () {
    if (location.hostname !== "www.youtube.com" || window.youtv) return;

    var parse = JSON.parse;
    var t = window.farotvI18n.t;

    // ---- log ----------------------------------------------------------------------------------
    // Console output of injected code never reaches logcat. report() briefly sets document.title to
    // "tvp:<message>"; the patched navigation observer (titleWasSet) logs it under the tag TvPatches.
    var reportQueue = [];
    var savedTitle = null;
    function report(message) {
        reportQueue.push(message);
        if (reportQueue.length === 1 && savedTitle === null) setTimeout(flushReports, 0);
    }
    function flushReports() {
        if (savedTitle === null) savedTitle = document.title;
        if (reportQueue.length === 0) {
            // Only put the title back if it is still ours: when the app set a new one meanwhile (navigation),
            // restoring the old value would overwrite it.
            if (String(document.title).indexOf("tvp:") === 0) document.title = savedTitle;
            savedTitle = null;
            return;
        }
        document.title = "tvp:" + reportQueue.shift();
        setTimeout(flushReports, 0);
    }

    // ---- settings -----------------------------------------------------------------------------
    // Registered as YouTube client settings, so the app draws, toggles and stores them itself:
    // localStorage "yt.leanback.default::<key>" = {"data": <bool>}.
    var STORAGE_PREFIX = "yt.leanback.default::";
    var CATEGORY_ID = "SETTING_CAT_YOUTV";
    var RESTART_SETTING = { key: "YOUTV_RESTART_REQUEST", defaultValue: false };  // see restart dialog
    var OPEN_HUB_SETTING = { key: "BIRDY_OPEN_HUB_REQUEST", defaultValue: false };
    var ENTER_PIP_SETTING = { key: "BIRDY_ENTER_PIP_REQUEST", defaultValue: false };
    var settings = [];          // { key, title, summary, defaultValue } in display order
    var registry = null;        // YouTube's known client settings ({ KEY: true })
    var defaults = null;        // YouTube's client setting defaults (Map)

    // Decoding is cached, the storage is read on every call: native switches must take effect immediately.
    // The one exception is a single hooked JSON.parse call (parseEpoch is its number, 0 outside of one): nothing
    // can change a switch while it runs, and it asks for the same few switches several times (the tree filters
    // check each feature again), so within it a switch is read once.
    var decodedSettings = Object.create(null);
    var parseEpoch = 0, epochCounter = 0;
    function readSetting(setting) {
        try {
            var cached = decodedSettings[setting.key];
            if (!parseEpoch || !cached || cached.epoch !== parseEpoch) {
                var raw = localStorage.getItem(STORAGE_PREFIX + setting.key);
                if (!cached || cached.raw !== raw) {
                    var value;
                    try {
                        var stored = raw === null ? null : parse(raw);
                        if (stored && typeof stored.data === "boolean") value = stored.data;
                    } catch (e) {}
                    cached = decodedSettings[setting.key] = { raw: raw, value: value, epoch: 0 };
                }
                cached.epoch = parseEpoch;
            }
            if (typeof cached.value === "boolean") return cached.value;
        } catch (e) {}
        return setting.defaultValue;
    }

    function registerSetting(setting) {
        registry[setting.key] = true;
        defaults.set(setting.key, setting.defaultValue);
    }

    // Both objects are minified, so find them by content: the registry is the plain object holding
    // ENABLE_PREVIEWS_WITH_SOUND: true, the defaults are the Map with that key.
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
        settings.forEach(registerSetting);
        registerSetting(RESTART_SETTING);
        registerSetting(OPEN_HUB_SETTING);
        registerSetting(ENTER_PIP_SETTING);
        report("settings: registered " + settings.length + " setting(s)");
        return true;
    }

    // ---- restart request ----------------------------------------------------------------------
    // A write of the hidden client setting YOUTV_RESTART_REQUEST (a dialog's "restart" button) is seen by
    // the storage hook below, which reloads youtube.com/tv, so the menu (guide) is fetched again.
    var RESTART_KEY = STORAGE_PREFIX + RESTART_SETTING.key;
    var OPEN_HUB_KEY = STORAGE_PREFIX + OPEN_HUB_SETTING.key;
    var ENTER_PIP_KEY = STORAGE_PREFIX + ENTER_PIP_SETTING.key;

    var restarting = false;
    function restartApp() {
        if (restarting) return;
        restarting = true;
        report("restart requested");
        try { localStorage.removeItem(RESTART_KEY); } catch (e) {}
        setTimeout(function () { location.reload(); }, 300);
    }

    try {
        var setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            var result = setItem.apply(this, arguments);
            // Every write of the page goes through here; only our three request keys need more than a compare.
            if (key === RESTART_KEY || key === OPEN_HUB_KEY || key === ENTER_PIP_KEY) {
                try {
                    if (this === localStorage && String(value).indexOf("true") !== -1) {
                        if (key === RESTART_KEY) {
                            restartApp();
                        } else if (key === OPEN_HUB_KEY) {
                            try { localStorage.removeItem(OPEN_HUB_KEY); } catch (e) {}
                            if (window.birdyTvSettingsHub && typeof window.birdyTvSettingsHub.open === "function") {
                                setTimeout(function () { window.birdyTvSettingsHub.open(); }, 0);
                            }
                        } else {
                            try { localStorage.removeItem(ENTER_PIP_KEY); } catch (e) {}
                            report("@enterpip");
                        }
                    }
                } catch (e) {}
            }
            return result;
        };
        // A leftover request (for example the app was closed before the reload) is dropped.
        localStorage.removeItem(RESTART_KEY);
        localStorage.removeItem(OPEN_HUB_KEY);
        localStorage.removeItem(ENTER_PIP_KEY);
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

    // The Settings response is items[] of settingCategoryCollectionRenderer. Ours goes right after
    // the first category, and only once the registry is patched (so every switch can be stored).
    // Title of our settings section: "<app name> Patches" ("BirdyTV Patches").
    function sectionTitle() {
        return t("section.title", { brand: window.__youtvBranding || "BirdyTV" });
    }

    // Changes to YouTube's own first settings category (sent by the server):
    // - "Compras y membresias" (itemId MANAGE_PURCHASES_AND_MEMBERSHIPS*) is removed;
    // - the "Obtener YouTube Premium" card (itemId PREMIUM_LANDING_PAGE*) is removed.
    // "Acerca de": "Ayuda" (ABOUT_HELP) and "Enviar comentarios" (the action item whose command
    // is a feedback one) are removed. Nothing is added to this category: items of the bundle (FAROTV_*, BIRDY_*) that
    // an earlier build put there are taken out again.
    var GSTATIC_PICTURE = "https://www.gstatic.com/ytlr/img/autoplay.png?birdy=";

    function adjustAbout(category) {
        var items = category.items;
        for (var i = items.length - 1; i >= 0; i--) {
            var item = items[i] || {};
            var readOnly = item.settingReadOnlyItemRenderer;
            var action = item.settingActionRenderer;
            if ((readOnly && readOnly.itemId === "ABOUT_HELP") ||
                (action && !action.itemId && /feedback/i.test(JSON.stringify(action.serviceEndpoint || action)))) {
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
                // Signed out these are settingActionRenderer; signed in, "Compras y membresias"
                // is a settingsPaneRenderer (QR code). The itemId is the same in both.
                var item = category.items[j];
                var card = item && item[Object.keys(item)[0]];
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

    function injectSettingsCategory(response) {
        var items = response.items;
        if (Array.isArray(items)) adjustYouTubeCategories(items);
        if (!registry || !settings.length || !Array.isArray(items)) return;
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
            title: runs(t("hub.title")),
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

        var categoryItems = [hubItem];

        items.splice(1, 0, { settingCategoryCollectionRenderer: {
            title: runs(sectionTitle()),
            categoryId: CATEGORY_ID,
            focused: false,
            items: categoryItems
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
            summary: definition.summary,
            defaultValue: definition.defaultEnabled !== false,
            restart: !!definition.restart
        };
        var extras = {};
        var own = [master];
        (definition.settings || []).forEach(function (extra) {
            var setting = {
                feature: id,
                extra: extra.key,
                key: settingKey(id, extra.key),
                title: extra.title || extra.key,
                summary: extra.summary,
                defaultValue: !!extra.default,
                restart: !!extra.restart
            };
            extras[extra.key] = setting;
            own.push(setting);
        });
        own.forEach(function (setting) {
            settings.push(setting);
            if (registry) registerSetting(setting);
        });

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
    // The page's Content Security Policy blocks requests to other sites, so the app's Java side
    // makes them (TvScripts.onTitle sees "@req <id> <url>", only for an allow-list of hosts) and
    // hands the answer back through youtv.deliver(id, status, body).
    var pending = {};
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
        entry.callbacks.forEach(function (callback) {
            try { callback(status, body); }
            catch (e) { report("request " + id + " callback failed: " + e); }
        });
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
        // response-tree.js defines applyTreeFilters; without it (failed to load) the filters are skipped quietly
        var visited = active.length && typeof youtv.applyTreeFilters === "function" ? youtv.applyTreeFilters(response, active) : 0;
        for (var k = 0; k < active.length; k++) {
            if (active[k].removed && active[k].rule.report) active[k].rule.report(active[k].removed);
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
        // The raw text is passed on so features can skip responses without their markers
        // (youtv.mentions): searching the text is much cheaper than walking the parsed tree.
        var text = typeof arguments[0] === "string" ? arguments[0] : "";
        // YouTube also parses many tiny values (stored settings such as {"data":true}). Those hold no
        // renderers or lists, so skip the per-feature checks, each of which reads localStorage.
        // (Not while the optional diagnostics patch is on: its counters should keep seeing every parse.)
        if (!profiling && isTinyFlatJson(result, text)) return result;
        var outerEpoch = parseEpoch;
        parseEpoch = ++epochCounter;
        try {
            processResponse(result, text, started, parsedAt);
        } finally {
            parseEpoch = outerEpoch;
        }
        return result;
    };

    function processResponse(result, text, started, parsedAt) {
        try {
            injectSettingsCategory(result);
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
    }

    window.youtv = {
        report: report,
        t: t,
        locale: window.farotvI18n.locale,
        rawParse: parse,
        feature: defineFeature,
        request: request,
        translate: translate,
        // true if the response text contains any of the markers (or the text is unknown).
        // `markers` is a list of strings, or one RegExp (without the g flag): a single pass over
        // a long text is several times faster than one indexOf per marker when there are many.
        mentions: function (text, markers) {
            if (!text) return true;
            if (typeof markers.test === "function") {
                markers.lastIndex = 0;      // a g or y flag would carry the position of the previous text over
                return markers.test(text);
            }
            for (var i = 0; i < markers.length; i++) {
                if (text.indexOf(markers[i]) !== -1) return true;
            }
            return false;
        },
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
