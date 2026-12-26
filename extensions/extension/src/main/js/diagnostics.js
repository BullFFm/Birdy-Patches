// Optional aggregate diagnostics. No observers or periodic reports in normal builds.
(function () {
    if (!window.__farotvDiagnostics || !window.youtv || window.__farotvDiagnosticsStarted) return;
    window.__farotvDiagnosticsStarted = true;
    var resources = {};
    var longTasks = { count: 0, ms: 0, maxMs: 0 };
    var supported = { resource: false, longtask: false };
    var observers = []; // kept: an observer nobody holds may be collected by some engines
    var API_METHOD_RE = /^(player|browse|next|get_watch|search)$/;
    var ASSET_TYPE_RE = /^(img|script|css|video|audio)$/;

    // The group of a request. Only the calls of the app's own API need the URL taken apart; a page loads
    // hundreds of images and scripts, and each of them was parsed as a URL just to be told it is not one.
    function groupOf(entry) {
        var name = entry.name;
        if (typeof name === "string" && name.indexOf("youtubei/") === -1) {
            return ASSET_TYPE_RE.test(entry.initiatorType) ? entry.initiatorType : "other";
        }
        try {
            var url = new URL(name, location.href);
            var path = url.pathname;
            if (url.hostname === "www.youtube.com" && path.indexOf("/youtubei/") === 0) {
                var method = path.slice(path.lastIndexOf("/") + 1);
                return API_METHOD_RE.test(method) ? method : "other_api";
            }
            if (ASSET_TYPE_RE.test(entry.initiatorType)) return entry.initiatorType;
        } catch (ignored) {}
        return "other";
    }

    function resource(entry) {
        var group = groupOf(entry);
        var item = resources[group] || { count: 0, ms: 0, maxMs: 0, slow: 0, ttfbCount: 0, ttfbMs: 0 };
        var duration = Number(entry.duration) || 0;
        item.count++; item.ms += duration; item.maxMs = Math.max(item.maxMs, duration);
        if (duration >= 1000) item.slow++;
        if (entry.responseStart > entry.startTime) {
            item.ttfbCount++; item.ttfbMs += entry.responseStart - entry.startTime;
        }
        resources[group] = item;
    }

    function observe(type, consume) {
        if (typeof window.PerformanceObserver !== "function") return;
        var types = window.PerformanceObserver.supportedEntryTypes;
        if (types && types.indexOf(type) === -1) return;
        try {
            var observer = new PerformanceObserver(function (list) { list.getEntries().forEach(consume); });
            observer.observe({ entryTypes: [type] });
            observers.push(observer);
            supported[type] = true;
        } catch (ignored) {}
    }
    observe("resource", resource);
    observe("longtask", function (entry) {
        var duration = Number(entry.duration) || 0; // a missing duration must not turn the totals into NaN
        longTasks.count++; longTasks.ms += duration;
        longTasks.maxMs = Math.max(longTasks.maxMs, duration);
    });
    try {
        if (performance.getEntriesByType) performance.getEntriesByType("resource").forEach(resource);
    } catch (ignored) {}

    setInterval(function () {
        var text;
        try {
            var snapshot = { supported: supported, runtime: typeof youtv.performanceSnapshot === "function" ? youtv.performanceSnapshot() : undefined,
                resources: resources, longTasks: longTasks };
            try {
                var sheets = document.adoptedStyleSheets;
                snapshot.styles = { adopted: sheets.length };
            } catch (ignored) {}
            if (window.__farotvBrandingPerformance) {
                var branding = window.__farotvBrandingPerformance;
                snapshot.branding = { passes: branding.passes, slices: branding.slices,
                    rules: branding.rules, ms: branding.ms, maxSliceMs: branding.maxSliceMs };
            }
            text = JSON.stringify(snapshot, function (key, value) {
                return typeof value === "number" ? Math.round(value * 100) / 100 : value;
            });
        } catch (ignored) {
            return; // what was collected stays for the next report
        }
        resources = {}; longTasks = { count: 0, ms: 0, maxMs: 0 };
        youtv.report("perf " + text);
    }, 15000);
})();
