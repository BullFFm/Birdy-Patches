// Shared synchronous pass for response filters. Mutate before YouTube consumes the result.
(function () {
    if (!window.youtv || youtv.applyTreeFilters) return;
    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;
    // Service branches that never hold list items, video cards, ads or promos. Their contents are not
    // walked (key rules still see the key itself, so nothing that was removed before is kept).
    var SKIP_BRANCHES = Object.create(null);
    ["trackingParams", "loggingDirectives", "clickTrackingParams", "thumbnail", "thumbnails", "richThumbnail",
        "movingThumbnailDetails", "channelThumbnail", "accessibility", "accessibilityData", "playbackTracking",
        "playerConfig", "storyboards", "heartbeatParams", "attestation", "responseContext"
    ].forEach(function (name) { SKIP_BRANCHES[name] = true; });
    // Shared with the features that walk a response themselves (ryd.js).
    youtv.treeSkipBranches = SKIP_BRANCHES;

    // State of the pass in progress: the rules that remove list items / object fields, the filter entries
    // that count them, and the number of visited nodes. Module level, so no closures are made per response.
    var itemFilters = [], itemRules = [], keyFilters = [], keyRules = [], visited = 0;

    // The first item rule that matches, as its index in itemFilters (-1: none). A rule that throws on an odd
    // item keeps that item: an exception here would leave the array half compacted (kept items shifted,
    // length not trimmed).
    function matchingItemRule(item) {
        for (var f = 0; f < itemRules.length; f++) {
            try { if (itemRules[f].item(item)) return f; } catch (e) {}
        }
        return -1;
    }

    // The first key rule that matches, as its index in keyFilters (-1: none). A throwing rule counts as no match,
    // for the same reason as above: the exception would leave the arrays on the way down half compacted.
    function matchingKeyRule(key) {
        for (var f = 0; f < keyRules.length; f++) {
            try { if (keyRules[f].key(key)) return f; } catch (e) {}
        }
        return -1;
    }

    function walk(node, depth) {
        if (!node || typeof node !== "object" || depth > 30) return;
        visited++;
        if (isArray(node)) {
            var write = 0;
            for (var read = 0; read < node.length; read++) {
                var item = node[read];
                var hit = matchingItemRule(item);
                if (hit !== -1) { itemFilters[hit].removed++; continue; }
                if (item && typeof item === "object") walk(item, depth + 1);
                if (write !== read) {
                    if (read in node) node[write] = item;
                    else delete node[write];
                }
                write++;
            }
            if (write !== node.length) node.length = write;
            return;
        }
        for (var key in node) {
            if (!hasOwn.call(node, key)) continue;
            var hitKey = keyRules.length ? matchingKeyRule(key) : -1;
            if (hitKey !== -1) {
                delete node[key]; keyFilters[hitKey].removed++;
            } else if (SKIP_BRANCHES[key] !== true) {
                var child = node[key];
                if (child && typeof child === "object") walk(child, depth + 1);
            }
        }
    }

    youtv.applyTreeFilters = function (response, filters) {
        itemFilters = []; itemRules = []; keyFilters = []; keyRules = []; visited = 0;
        for (var i = 0; i < filters.length; i++) {
            var rule = filters[i].rule;
            if (rule.item) { itemFilters.push(filters[i]); itemRules.push(rule); }
            if (rule.key) { keyFilters.push(filters[i]); keyRules.push(rule); }
        }
        try {
            walk(response, 0);
        } finally {
            var count = visited;
            itemFilters = itemRules = keyFilters = keyRules = [];
            visited = 0;
        }
        return count;
    };
})();
