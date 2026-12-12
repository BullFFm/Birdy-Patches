// Optional aggregate diagnostics. No observers or periodic reports in normal builds.
(function () {
    if (!window.__farotvDiagnostics || !window.youtv || window.__farotvDiagnosticsStarted) return;
    window.__farotvDiagnosticsStarted = true;

    var YOUTUBEI_PREFIX = "/youtubei/";
    var API_METHODS = /^(player|browse|next|get_watch|search)$/;
    var MEDIA_INITIATORS = /^(img|script|css|video|audio)$/;

    var resources = Object.create(null);
    var longTasks = { count: 0, ms: 0, maxMs: 0 };
    var supported = { resource: false, longtask: false };
    var observers = [];

    function classifyResource(entry) {
        var rawUrl = entry && entry.name;
        if (typeof rawUrl === "string") {
            if (rawUrl.indexOf(YOUTUBEI_PREFIX) !== -1) {
                try {
                    var parsed = new URL(rawUrl, location.href);
                    if (parsed.hostname === "www.youtube.com" && parsed.pathname.indexOf(YOUTUBEI_PREFIX) === 0) {
                        var parts = parsed.pathname.split("/");
                        var method = parts[parts.length - 1];
                        return API_METHODS.test(method) ? method : "other_api";
                    }
                } catch (ignored) {}
            }
            var initiator = entry.initiatorType;
            if (typeof initiator === "string" && MEDIA_INITIATORS.test(initiator)) {
                return initiator;
            }
        }
        return "other";
    }

    function recordResource(entry) {
        var group = classifyResource(entry);
        var item = resources[group];
        if (!item) {
            item = { count: 0, ms: 0, maxMs: 0, slow: 0, ttfbCount: 0, ttfbMs: 0 };
            resources[group] = item;
        }
        var duration = Number(entry.duration) || 0;
        item.count++;
        item.ms += duration;
        if (duration > item.maxMs) item.maxMs = duration;
        if (duration >= 1000) item.slow++;
        if (entry.responseStart > entry.startTime) {
            item.ttfbCount++;
            item.ttfbMs += entry.responseStart - entry.startTime;
        }
    }

    function consumeEntries(list, handler) {
        if (!list || typeof list.getEntries !== "function") return;
        var entries = list.getEntries();
        if (!entries) return;
        for (var i = 0; i < entries.length; i++) {
            handler(entries[i]);
        }
    }

    function observe(type, consume) {
        if (typeof window.PerformanceObserver !== "function") return;
        var types = window.PerformanceObserver.supportedEntryTypes;
        if (types && types.indexOf(type) === -1) return;
        try {
            var observer = new PerformanceObserver(function (list) {
                consumeEntries(list, consume);
            });
            observer.observe({ entryTypes: [type] });
            observers.push(observer);
            supported[type] = true;
        } catch (ignored) {}
    }

    observe("resource", recordResource);
    observe("longtask", function (entry) {
        var duration = Number(entry && entry.duration) || 0;
        longTasks.count++;
        longTasks.ms += duration;
        if (duration > longTasks.maxMs) longTasks.maxMs = duration;
    });

    try {
        if (window.performance && typeof window.performance.getEntriesByType === "function") {
            var initialEntries = window.performance.getEntriesByType("resource");
            if (initialEntries) {
                for (var i = 0; i < initialEntries.length; i++) {
                    recordResource(initialEntries[i]);
                }
            }
        }
    } catch (ignored) {}

    function roundNumber(key, value) {
        return typeof value === "number" ? Math.round(value * 100) / 100 : value;
    }

    setInterval(function () {
        var currentResources = resources;
        var currentLongTasks = longTasks;
        resources = Object.create(null);
        longTasks = { count: 0, ms: 0, maxMs: 0 };

        var snapshot = {
            supported: { resource: supported.resource, longtask: supported.longtask },
            runtime: youtv.performanceSnapshot(),
            resources: currentResources,
            longTasks: currentLongTasks
        };

        try {
            var sheets = document.adoptedStyleSheets;
            if (sheets && typeof sheets.length === "number") {
                var icons = 0;
                for (var i = 0; i < sheets.length; i++) {
                    var sheet = sheets[i];
                    var rule = sheet && sheet.cssRules && sheet.cssRules[0];
                    if (rule && rule.selectorText && rule.selectorText.indexOf("farotv=ads") !== -1) {
                        icons++;
                    }
                }
                snapshot.styles = { adopted: sheets.length, icons: icons };
            }
        } catch (ignored) {}

        var branding = window.__farotvBrandingPerformance;
        if (branding) {
            snapshot.branding = {
                passes: branding.passes,
                slices: branding.slices,
                rules: branding.rules,
                ms: branding.ms,
                maxSliceMs: branding.maxSliceMs
            };
        }

        youtv.report("perf " + JSON.stringify(snapshot, roundNumber));
    }, 15000);
})();
