// Hide topic tabs (Gaming, Podcasts, News, Music, Sports, Movies & TV) in the main menu.
// Based on utv-runtime's "navigation" patch (MIT License, Copyright (c) 2026 Dylan Duff).
// The guide response is items[].guideSectionRenderer.items[] of guideEntryRenderer; topic tabs
// browse to "FEtopics_<topic>" (Home is plain "FEtopics" and stays). Applies after a restart.
(function () {
    if (!window.youtv) return;

    var TOPIC_KEYS = ["gaming", "music", "news", "sports", "podcasts", "movies"];
    var PREFIX = "FEtopics_";
    var PREFIX_LEN = PREFIX.length;

    var topicSettings = [];
    for (var i = 0; i < TOPIC_KEYS.length; i++) {
        var k = TOPIC_KEYS[i];
        topicSettings.push({
            key: "hide_" + k,
            titleKey: "topics." + k + ".title",
            default: true,
            restart: true
        });
    }

    var feature = null;

    function shouldHideTopicTab(entry) {
        var renderer = entry && entry.guideEntryRenderer;
        var ep = renderer && renderer.navigationEndpoint;
        var browse = ep && ep.browseEndpoint;
        var browseId = browse && browse.browseId;
        if (typeof browseId !== "string" || browseId.length <= PREFIX_LEN || browseId.indexOf(PREFIX) !== 0) {
            return false;
        }
        var suffix = browseId.slice(PREFIX_LEN).toLowerCase();
        for (var i = 0; i < TOPIC_KEYS.length; i++) {
            var key = TOPIC_KEYS[i];
            if (suffix === key || suffix.indexOf(key) === 0) {
                return feature && feature.settings ? feature.settings.get("hide_" + key) !== false : true;
            }
        }
        return true;
    }

    feature = youtv.feature({
        id: "topics",
        nameKey: "feature.topics.name",
        summaryKey: "feature.topics.summary",
        defaultEnabled: false,
        restart: true,
        settings: topicSettings,
        onResponse: function (response) {
            var items = response && response.items;
            if (!Array.isArray(items) || items.length === 0) return;
            var removed = 0;
            for (var i = 0; i < items.length; i++) {
                var item = items[i];
                var section = item && item.guideSectionRenderer;
                var secItems = section && section.items;
                if (!Array.isArray(secItems) || secItems.length === 0) continue;
                var write = 0;
                for (var read = 0; read < secItems.length; read++) {
                    var entry = secItems[read];
                    if (shouldHideTopicTab(entry)) {
                        removed++;
                        continue;
                    }
                    if (write !== read) secItems[write] = entry;
                    write++;
                }
                if (write !== secItems.length) secItems.length = write;
            }
            if (removed) youtv.report("topics: removed " + removed + " tab(s)");
        }
    });
})();
