// Hide topic tabs (Gaming, Podcasts, News, Music, Sports, Movies & TV) in the main menu.
// Based on utv-runtime's "navigation" patch (MIT License, Copyright (c) 2026 Dylan Duff).
// The guide response is items[].guideSectionRenderer.items[] of guideEntryRenderer; topic tabs
// browse to "FEtopics_<topic>" (Home is plain "FEtopics" and stays). Applies after a restart.
(function () {
    if (!window.youtv) return;

    var TOPIC_KEYS = ["gaming", "music", "news", "sports", "podcasts", "movies"];
    var PREFIX = "FEtopics_";
    var PREFIX_LEN = PREFIX.length;

    var topicSettings = TOPIC_KEYS.map(function (key) {
        return {
            key: "hide_" + key,
            titleKey: "topics." + key + ".title",
            default: true,
            restart: true
        };
    });

    function readHideMap(settings) {
        var map = Object.create(null);
        for (var i = 0; i < TOPIC_KEYS.length; i++) {
            var key = TOPIC_KEYS[i];
            map[key] = settings ? settings.get("hide_" + key) !== false : true;
        }
        return map;
    }

    function shouldHideBrowseId(browseId, hideMap) {
        if (typeof browseId !== "string" || browseId.length <= PREFIX_LEN || browseId.indexOf(PREFIX) !== 0) {
            return false;
        }
        var suffix = browseId.slice(PREFIX_LEN).toLowerCase();
        for (var i = 0; i < TOPIC_KEYS.length; i++) {
            var key = TOPIC_KEYS[i];
            if (suffix === key || suffix.indexOf(key) === 0) {
                return hideMap[key];
            }
        }
        return true;
    }

    youtv.feature({
        id: "topics",
        nameKey: "feature.topics.name",
        summaryKey: "feature.topics.summary",
        defaultEnabled: false,
        restart: true,
        settings: topicSettings,
        onResponse: function (response, settings, text) {
            if (!response || !Array.isArray(response.items) || !response.items.length) return;
            if (typeof text === "string" && typeof youtv.mentions === "function" && !youtv.mentions(text, [PREFIX])) {
                return;
            }

            var hideMap = readHideMap(settings);
            var removed = 0;
            var items = response.items;

            for (var i = 0; i < items.length; i++) {
                var item = items[i];
                var section = item && item.guideSectionRenderer;
                var entries = section && section.items;
                if (!Array.isArray(entries) || !entries.length) continue;

                var kept = null;
                for (var j = 0; j < entries.length; j++) {
                    var entry = entries[j];
                    var renderer = entry && entry.guideEntryRenderer;
                    var browse = renderer && renderer.navigationEndpoint && renderer.navigationEndpoint.browseEndpoint;
                    var browseId = browse && browse.browseId;

                    if (shouldHideBrowseId(browseId, hideMap)) {
                        if (!kept) {
                            kept = entries.slice(0, j);
                        }
                        removed++;
                    } else if (kept) {
                        kept.push(entry);
                    }
                }

                if (kept) {
                    section.items = kept;
                }
            }

            if (removed) youtv.report("topics: removed " + removed + " tab(s)");
        }
    });
})();
