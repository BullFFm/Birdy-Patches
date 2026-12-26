// Hide topic tabs (Gaming, Podcasts, News, Music, Sports, Movies & TV) in the main menu.
// Based on utv-runtime's "navigation" patch (MIT License, Copyright (c) 2026 Dylan Duff).
// The guide response is items[].guideSectionRenderer.items[] of guideEntryRenderer; topic tabs
// browse to "FEtopics_<topic>" (Home is plain "FEtopics" and stays). Applies after a restart.
(function () {
    if (!window.youtv) return;

    var TOPIC_KEYS = ["gaming", "music", "news", "sports", "podcasts", "movies"];
    var HIDE_KEYS = TOPIC_KEYS.map(function (key) { return "hide_" + key; });
    var TOPIC_PREFIX = "FEtopics_";
    var PREFIX_LEN = TOPIC_PREFIX.length;

    var topicSettings = TOPIC_KEYS.map(function (key, i) {
        return {
            key: HIDE_KEYS[i],
            titleKey: "topics." + key + ".title",
            default: true,
            restart: true
        };
    });

    var feature = youtv.feature({
        id: "topics",
        nameKey: "feature.topics.name",
        summaryKey: "feature.topics.summary",
        defaultEnabled: false,
        restart: true,
        settings: topicSettings,
        onResponse: function (response) {
            var items = response.items;
            if (!Array.isArray(items)) return;
            var removed = 0;
            for (var i = 0; i < items.length; i++) {
                var item = items[i];
                var section = item && item.guideSectionRenderer;
                var entries = section && section.items;
                if (!Array.isArray(entries)) continue;
                // The list is only rebuilt when it has a tab to drop; most sections have none.
                var kept = null;
                for (var j = 0; j < entries.length; j++) {
                    if (shouldHideTopicTab(entries[j])) {
                        if (!kept) kept = entries.slice(0, j);
                    } else if (kept) {
                        kept.push(entries[j]);
                    }
                }
                if (kept) {
                    removed += entries.length - kept.length;
                    section.items = kept;
                }
            }
            if (removed) youtv.report("topics: removed " + removed + " tab(s)");
        }
    });

    function shouldHideTopicTab(entry) {
        var renderer = entry && entry.guideEntryRenderer;
        var browse = renderer && renderer.navigationEndpoint && renderer.navigationEndpoint.browseEndpoint;
        var browseId = browse && browse.browseId;
        // "FEtopics_" and at least one character after it (a line terminator does not count).
        if (typeof browseId !== "string" || browseId.length <= PREFIX_LEN || browseId.indexOf(TOPIC_PREFIX) !== 0) return false;
        var c = browseId.charCodeAt(PREFIX_LEN);
        if (c === 10 || c === 13 || c === 0x2028 || c === 0x2029) return false;
        var suffix = browseId.slice(PREFIX_LEN).toLowerCase();
        for (var i = 0; i < TOPIC_KEYS.length; i++) {
            if (suffix.indexOf(TOPIC_KEYS[i]) === 0) {
                return feature && feature.settings ? feature.settings.get(HIDE_KEYS[i]) !== false : true;
            }
        }
        return true;
    }
})();
