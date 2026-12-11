// Optional aggregate diagnostics. No observers or periodic reports in normal builds.
(function () {
    if (!window.__farotvDiagnostics || !window.youtv || window.__farotvDiagnosticsStarted) return;
    window.__farotvDiagnosticsStarted = true;

    var resources = Object.create(null);
    var longTasks = { count: 0, ms: 0, maxMs: 0 };
    var supported = { resource: false, longtask: false };
    var observers = [];
    var YT_API_METHODS = { player: true, browse: true, next: true, get_watch: true, search: true };
    var INIT_TYPES = { img: true, script: true, css: true, video: true, audio: true, fetch: true, xmlhttprequest: true };

    function resource(entry) {
        if (!entry) return;
        var group = "other";
        var name = entry.name || "";
        var ytIdx = name.indexOf("/youtubei/");

        // Fast path without allocating URL objects or intermediate substrings
        if (ytIdx !== -1) {
            var endIdx = name.indexOf("?", ytIdx);
            if (endIdx === -1) endIdx = name.length;
            if (endIdx > ytIdx && name.charCodeAt(endIdx - 1) === 47) endIdx--; // '/'
            var slashIdx = name.lastIndexOf("/", endIdx - 1);
            var method = slashIdx >= ytIdx ? name.slice(slashIdx + 1, endIdx) : "";
            group = YT_API_METHODS[method] ? method : "other_api";
        } else if (entry.initiatorType && INIT_TYPES[entry.initiatorType]) {
            group = entry.initiatorType;
        }

        var item = resources[group];
        if (!item) {
            item = { count: 0, ms: 0, maxMs: 0, slow: 0, ttfbCount: 0, ttfbMs: 0 };
            resources[group] = item;
        }
        var duration = Number(entry.duration);
        if (!(duration >= 0)) duration = 0;
        item.count++;
        item.ms += duration;
        if (duration > item.maxMs) item.maxMs = duration;
        if (duration >= 1000) item.slow++;
        if (entry.responseStart > entry.startTime) {
            var ttfb = entry.responseStart - entry.startTime;
            if (duration > 0 && ttfb > duration) ttfb = duration;
            item.ttfbCount++;
            item.ttfbMs += ttfb;
        }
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

    function flushSystemBuffer() {
        try {
            if (typeof performance !== "undefined" && typeof performance.clearResourceTimings === "function") {
                performance.clearResourceTimings();
            }
        } catch (ignored) {}
    }

    try {
        if (typeof performance !== "undefined") {
            if (typeof performance.getEntriesByType === "function") {
                var initial = performance.getEntriesByType("resource");
                for (var i = 0; i < initial.length; i++) resource(initial[i]);
            }
            flushSystemBuffer();
            if (typeof performance.addEventListener === "function") {
                performance.addEventListener("resourcetimingbufferfull", flushSystemBuffer);
            } else {
                performance.onresourcetimingbufferfull = flushSystemBuffer;
            }
        }
    } catch (ignored) {}

    observe("resource", resource);
    observe("longtask", function (entry) {
        var d = Number(entry && entry.duration);
        if (!(d >= 0)) d = 0;
        longTasks.count++;
        longTasks.ms += d;
        if (d > longTasks.maxMs) longTasks.maxMs = d;
    });

    setInterval(function () {
        if (typeof document !== "undefined" && document.hidden) {
            resources = Object.create(null);
            longTasks = { count: 0, ms: 0, maxMs: 0 };
            flushSystemBuffer();
            return;
        }

        for (var g in resources) {
            var r = resources[g];
            r.ms = Math.round(r.ms * 100) / 100;
            r.maxMs = Math.round(r.maxMs * 100) / 100;
            r.ttfbMs = Math.round(r.ttfbMs * 100) / 100;
        }
        longTasks.ms = Math.round(longTasks.ms * 100) / 100;
        longTasks.maxMs = Math.round(longTasks.maxMs * 100) / 100;

        var runtimeSnap = (typeof youtv.performanceSnapshot === "function")
            ? youtv.performanceSnapshot()
            : null;

        var snapshot = {
            supported: supported,
            runtime: runtimeSnap,
            resources: resources,
            longTasks: longTasks,
            styles: {}
        };

        try {
            if (typeof document !== "undefined") {
                var sheets = document.adoptedStyleSheets;
                if (sheets && typeof sheets.length === "number") {
                    var icons = 0;
                    for (var i = 0; i < sheets.length; i++) {
                        var rule = sheets[i].cssRules && sheets[i].cssRules[0];
                        if (rule && rule.selectorText && rule.selectorText.indexOf("farotv=ads") !== -1) icons++;
                    }
                    snapshot.styles.adopted = sheets.length;
                    snapshot.styles.icons = icons;
                }
                if (typeof document.getElementsByTagName === "function") {
                    var styleTags = document.getElementsByTagName("style");
                    var birdyTags = 0;
                    for (var j = 0; j < styleTags.length; j++) {
                        var tagId = styleTags[j].id;
                        if (tagId && tagId.indexOf("birdy-") === 0) {
                            birdyTags++;
                            if (tagId === "birdy-icons-style" && snapshot.styles.icons === undefined) {
                                snapshot.styles.icons = 1;
                            }
                        }
                    }
                    snapshot.styles.styleTags = styleTags.length;
                    snapshot.styles.birdyTags = birdyTags;
                }
            }
        } catch (ignored) {}

        if (window.__farotvBrandingPerformance) {
            var branding = window.__farotvBrandingPerformance;
            snapshot.branding = {
                passes: branding.passes,
                slices: branding.slices,
                rules: branding.rules,
                ms: Math.round(branding.ms * 100) / 100,
                maxSliceMs: Math.round(branding.maxSliceMs * 100) / 100
            };
        }

        resources = Object.create(null);
        longTasks = { count: 0, ms: 0, maxMs: 0 };
        flushSystemBuffer();

        youtv.report("perf " + JSON.stringify(snapshot));
    }, 15000);
})();
