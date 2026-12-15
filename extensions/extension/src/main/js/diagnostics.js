// Optional aggregate diagnostics. No observers or periodic reports in normal builds.
(function () {
    if (!window.__farotvDiagnostics || !window.youtv || window.__farotvDiagnosticsStarted) return;
    window.__farotvDiagnosticsStarted = true;

    var API_HOST_PATH = "www.youtube.com/youtubei/";
    var API_METHOD_RE = /^(player|browse|next|get_watch|search)$/;
    var INITIATOR_RE = /^(img|script|css|video|audio)$/;

    var resources = Object.create(null);
    var longTasks = { count: 0, ms: 0, maxMs: 0 };
    var supported = { resource: false, longtask: false };
    var observers = [];

    function resource(entry) {
        var group = "other";
        var name = entry.name || "";
        var apiPos = name.indexOf(API_HOST_PATH);
        if (apiPos !== -1) {
            var qPos = name.indexOf("?", apiPos);
            var end = qPos === -1 ? name.length : qPos;
            var slash = name.lastIndexOf("/", end - 1);
            var method = slash !== -1 ? name.slice(slash + 1, end) : "";
            group = API_METHOD_RE.test(method) ? method : "other_api";
        } else if (INITIATOR_RE.test(entry.initiatorType)) {
            group = entry.initiatorType;
        }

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

    function onLongTask(entry) {
        var d = Number(entry.duration) || 0;
        longTasks.count++;
        longTasks.ms += d;
        if (d > longTasks.maxMs) longTasks.maxMs = d;
    }

    function observe(type, consume) {
        if (typeof window.PerformanceObserver !== "function") return;
        var types = window.PerformanceObserver.supportedEntryTypes;
        if (types && types.indexOf(type) === -1) return;
        try {
            var observer = new PerformanceObserver(function (list) {
                var entries = list.getEntries();
                for (var i = 0; i < entries.length; i++) consume(entries[i]);
            });
            observer.observe({ entryTypes: [type] });
            observers.push(observer);
            supported[type] = true;
        } catch (ignored) {}
    }

    observe("resource", resource);
    observe("longtask", onLongTask);

    try {
        if (typeof performance !== "undefined" && performance.getEntriesByType) {
            var initial = performance.getEntriesByType("resource");
            for (var j = 0; j < initial.length; j++) resource(initial[j]);
        }
    } catch (ignored) {}

    if (!supported.resource && !supported.longtask && !window.__farotvBrandingPerformance) return;

    function roundReplacer(key, value) {
        return typeof value === "number" ? Math.round(value * 100) / 100 : value;
    }

    setInterval(function () {
        if (typeof document !== "undefined" && document.hidden) return;
        var snapshot = {
            supported: supported,
            runtime: youtv.performanceSnapshot(),
            resources: resources,
            longTasks: longTasks
        };
        try {
            var sheets = document.adoptedStyleSheets;
            if (sheets) {
                var icons = 0;
                for (var i = 0; i < sheets.length; i++) {
                    var rule = sheets[i].cssRules && sheets[i].cssRules[0];
                    if (rule && rule.selectorText && rule.selectorText.indexOf("farotv=ads") !== -1) icons++;
                }
                snapshot.styles = { adopted: sheets.length, icons: icons };
            }
        } catch (ignored) {}
        if (window.__farotvBrandingPerformance) {
            var branding = window.__farotvBrandingPerformance;
            snapshot.branding = {
                passes: branding.passes,
                slices: branding.slices,
                rules: branding.rules,
                ms: branding.ms,
                maxSliceMs: branding.maxSliceMs
            };
        }
        resources = Object.create(null);
        longTasks.count = 0;
        longTasks.ms = 0;
        longTasks.maxMs = 0;
        youtv.report("perf " + JSON.stringify(snapshot, roundReplacer));
    }, 15000);
})();
