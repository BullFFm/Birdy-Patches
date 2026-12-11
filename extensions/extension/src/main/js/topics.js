// Hide topic tabs (Gaming, Podcasts, News, Music, Sports, Movies & TV) in the main menu.
// Based on utv-runtime's "navigation" patch (MIT License, Copyright (c) 2026 Dylan Duff).
// The guide response is items[].guideSectionRenderer.items[] of guideEntryRenderer; topic tabs
// browse to "FEtopics_<topic>" (Home is plain "FEtopics" and stays). Applies after a restart.
(function () {
    if (!window.youtv) return;

    var TOPIC_KEYS = ["gaming", "music", "news", "sports", "podcasts", "movies"];
    var TOPIC_MAP = {
        gaming: "hide_gaming",
        game: "hide_gaming",
        music: "hide_music",
        news: "hide_news",
        sports: "hide_sports",
        sport: "hide_sports",
        podcasts: "hide_podcasts",
        podcast: "hide_podcasts",
        movies: "hide_movies",
        film: "hide_movies"
    };

    var topicSettings = TOPIC_KEYS.map(function (key) {
        return {
            key: "hide_" + key,
            titleKey: "topics." + key + ".title",
            default: true,
            restart: true
        };
    });

    function extractBrowseId(nav) {
        if (!nav || typeof nav !== "object") return "";
        if (nav.browseEndpoint && typeof nav.browseEndpoint.browseId === "string") {
            return nav.browseEndpoint.browseId;
        }
        var exec = nav.commandExecutorCommand;
        if (exec && Array.isArray(exec.commands)) {
            for (var i = 0; i < exec.commands.length; i++) {
                var cmd = exec.commands[i];
                if (cmd && cmd.browseEndpoint && typeof cmd.browseEndpoint.browseId === "string") {
                    return cmd.browseEndpoint.browseId;
                }
            }
        }
        return "";
    }

    var feature = youtv.feature({
        id: "topics",
        nameKey: "feature.topics.name",
        summaryKey: "feature.topics.summary",
        defaultEnabled: false,
        restart: true,
        settings: topicSettings,
        onResponse: function (response, settings, text) {
            if (!youtv.mentions(text, ["FEtopics_"])) return;
            var removed = 0;
            if (Array.isArray(response.items)) {
                removed += pruneSections(response.items, settings);
            }
            if (Array.isArray(response.onResponseReceivedActions)) {
                for (var i = 0; i < response.onResponseReceivedActions.length; i++) {
                    var act = response.onResponseReceivedActions[i];
                    if (!act) continue;
                    var append = act.appendContinuationItemsAction;
                    if (append && Array.isArray(append.continuationItems)) {
                        removed += pruneSections(append.continuationItems, settings);
                    }
                    var replace = act.replaceEnclosingAction;
                    if (replace && replace.item) {
                        removed += pruneSections([replace.item], settings);
                    }
                }
            }
            if (removed) youtv.report("topics: removed " + removed + " tab(s)");
        }
    });

    function shouldHideTopicTab(entry, settings) {
        var renderer = entry && entry.guideEntryRenderer;
        if (!renderer) return false;
        var browseId = extractBrowseId(renderer.navigationEndpoint);
        if (browseId.length <= 9 || browseId.slice(0, 9).toLowerCase() !== "fetopics_") return false;

        var suffix = browseId.slice(9).toLowerCase();
        var settingKey = TOPIC_MAP[suffix];
        if (!settingKey) {
            var underIdx = suffix.indexOf("_");
            if (underIdx !== -1) {
                settingKey = TOPIC_MAP[suffix.slice(0, underIdx)];
            }
        }
        if (!settingKey) return false;
        var activeSettings = settings || (feature && feature.settings);
        return activeSettings ? activeSettings.get(settingKey) !== false : true;
    }

    function pruneEntries(list, settings) {
        if (!Array.isArray(list) || !list.length) return 0;
        var removed = 0;
        var write = 0;
        for (var read = 0; read < list.length; read++) {
            var entry = list[read];
            var collapsible = entry && entry.guideCollapsibleSectionRenderer;
            if (collapsible && Array.isArray(collapsible.sectionItems)) {
                var hadSectionItems = collapsible.sectionItems.length > 0;
                removed += pruneEntries(collapsible.sectionItems, settings);
                if (hadSectionItems && collapsible.sectionItems.length === 0) continue;
            }
            var collapsibleEntry = entry && entry.guideCollapsibleEntryRenderer;
            if (collapsibleEntry && Array.isArray(collapsibleEntry.expandableItems)) {
                var hadExpandable = collapsibleEntry.expandableItems.length > 0;
                removed += pruneEntries(collapsibleEntry.expandableItems, settings);
                if (hadExpandable && collapsibleEntry.expandableItems.length === 0) continue;
            }
            if (shouldHideTopicTab(entry, settings)) {
                removed++;
                continue;
            }
            if (write !== read) list[write] = entry;
            write++;
        }
        if (write !== list.length) list.splice(write, list.length - write);
        return removed;
    }

    function pruneSections(sections, settings) {
        if (!Array.isArray(sections) || !sections.length) return 0;
        var removed = 0;
        var write = 0;
        for (var read = 0; read < sections.length; read++) {
            var item = sections[read];
            var section = item && item.guideSectionRenderer;
            if (section && Array.isArray(section.items)) {
                var hadItems = section.items.length > 0;
                removed += pruneEntries(section.items, settings);
                if (hadItems && section.items.length === 0) continue;
            }
            if (write !== read) sections[write] = item;
            write++;
        }
        if (write !== sections.length) sections.splice(write, sections.length - write);
        return removed;
    }
})();
