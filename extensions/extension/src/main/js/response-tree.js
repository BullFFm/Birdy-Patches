// Shared synchronous pass for response filters. Mutate before YouTube consumes the result.
(function () {
    if (!window.youtv || youtv.applyTreeFilters) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var activeItemFilters = null;
    var activeKeyFilters = null;
    var visitedNodes = 0;

    function walkArray(node, depth) {
        var len = node.length;
        var write = 0;
        var nextDepth = depth + 1;
        var itemFilters = activeItemFilters;
        var itemCount = itemFilters.length;

        for (var read = 0; read < len; read++) {
            var item = node[read];
            var remove = false;
            for (var f = 0; f < itemCount; f++) {
                var entry = itemFilters[f];
                if (entry.rule.item(item)) {
                    entry.removed++;
                    remove = true;
                    break;
                }
            }
            if (remove) continue;
            if (item && typeof item === "object") {
                walkNode(item, nextDepth);
            }
            if (write !== read) {
                if (read in node) node[write] = item;
                else delete node[write];
            }
            write++;
        }
        if (write !== len) node.length = write;
    }

    function walkObject(node, depth) {
        var nextDepth = depth + 1;
        var keyFilters = activeKeyFilters;
        var keyCount = keyFilters.length;

        for (var key in node) {
            if (!hasOwn.call(node, key)) continue;
            var remove = false;
            for (var f = 0; f < keyCount; f++) {
                var entry = keyFilters[f];
                if (entry.rule.key(key)) {
                    delete node[key];
                    entry.removed++;
                    remove = true;
                    break;
                }
            }
            if (!remove) {
                var child = node[key];
                if (child && typeof child === "object") {
                    walkNode(child, nextDepth);
                }
            }
        }
    }

    function walkNode(node, depth) {
        if (!node || typeof node !== "object" || depth > 30) return;
        visitedNodes++;
        if (Array.isArray(node)) {
            walkArray(node, depth);
        } else {
            walkObject(node, depth);
        }
    }

    youtv.applyTreeFilters = function (response, filters) {
        var itemFilters = [];
        var keyFilters = [];
        for (var i = 0; i < filters.length; i++) {
            var entry = filters[i];
            var rule = entry && entry.rule;
            if (!rule) continue;
            if (rule.item) itemFilters.push(entry);
            if (rule.key) keyFilters.push(entry);
        }

        visitedNodes = 0;
        activeItemFilters = itemFilters;
        activeKeyFilters = keyFilters;
        try {
            walkNode(response, 0);
            return visitedNodes;
        } finally {
            activeItemFilters = null;
            activeKeyFilters = null;
        }
    };
})();
