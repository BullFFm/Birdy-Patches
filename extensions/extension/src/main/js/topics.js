// Hide topic tabs (Gaming, Podcasts, News, Music, Sports, Movies & TV) in the main menu.
// Based on utv-runtime's "navigation" patch (MIT License, Copyright (c) 2026 Dylan Duff).
// The guide response is items[].guideSectionRenderer.items[] of guideEntryRenderer; topic tabs
// browse to "FEtopics_<topic>" (Home is plain "FEtopics" and stays). Applies after a restart.
(function () {
    if (!window.youtv) return;

    var TOPIC_KEYS = ["gaming", "music", "news", "sports", "podcasts", "movies"];
    var PREFIX = "FEtopics_";
    var PREFIX_RE = /^FEtopics_./;

    var topicEntries = [];
    var topicSettings = [];
    for (var i = 0; i < TOPIC_KEYS.length; i++) {
        var key = TOPIC_KEYS[i];
        var settingKey = "hide_" + key;
        topicEntries.push({ key: key, settingKey: settingKey });
        topicSettings.push({
            key: settingKey,
            titleKey: "topics." + key + ".title",
            default: true,
            restart: true
        });
    }

    var feature = null;

    function shouldHideTopicTab(entry) {
        var renderer = entry && entry.guideEntryRenderer;
        var browse = renderer && renderer.navigationEndpoint && renderer.navigationEndpoint.browseEndpoint;
        var browseId = browse && browse.browseId;
        if (!browseId || !PREFIX_RE.test(browseId)) return false;

        var suffix = browseId.slice(PREFIX.length).toLowerCase();
        for (var j = 0; j < topicEntries.length; j++) {
            var item = topicEntries[j];
            if (suffix === item.key || suffix.indexOf(item.key) === 0) {
                return feature && feature.settings ? feature.settings.get(item.settingKey) !== false : true;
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
            if (!Array.isArray(response.items)) return;
            var removed = 0;
            for (var i = 0; i < response.items.length; i++) {
                var item = response.items[i];
                var section = item && item.guideSectionRenderer;
                if (!section || !Array.isArray(section.items)) continue;
                var src = section.items;
                var kept = [];
                for (var j = 0; j < src.length; j++) {
                    var entry = src[j];
                    if (shouldHideTopicTab(entry)) {
                        removed++;
                    } else {
                        kept.push(entry);
                    }
                }
                if (kept.length !== src.length) section.items = kept;
            }
            if (removed) youtv.report("topics: removed " + removed + " tab(s)");
        }
    });
})();
