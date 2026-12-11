// Shared synchronous pass for response filters. Mutate before YouTube consumes the result.
(function () {
    if (!window.youtv || youtv.applyTreeFilters) return;

    // Heavy metadata branches that never contain feed items or promo renderers
    var SKIP_BRANCHES = {
        trackingParams: true,
        loggingDirectives: true,
        serviceTrackingParams: true,
        thumbnails: true,
        accessibility: true,
        responseContext: true
    };

    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;
    var isSealed = Object.isSealed;

    youtv.applyTreeFilters = function (response, filters) {
        if (!response || typeof response !== "object" || !filters || !filters.length) return 0;

        var itemFilters = [];
        var keyFilters = [];
        for (var i = 0; i < filters.length; i++) {
            var f = filters[i];
            if (!f || !f.rule) continue;
            if (typeof f.rule.item === "function") itemFilters.push(f);
            if (typeof f.rule.key === "function") keyFilters.push(f);
        }

        var itemLen = itemFilters.length;
        var keyLen = keyFilters.length;
        if (itemLen === 0 && keyLen === 0) return 0;

        var singleItemFilter = itemLen === 1 ? itemFilters[0] : null;
        var singleItemRule = singleItemFilter ? singleItemFilter.rule.item : null;
        var visited = 0;

        function walk(node, depth) {
            if (!node || typeof node !== "object" || depth > 30) return;
            visited++;

            if (isArray(node)) {
                var len = node.length;
                if (len === 0) return;

                var write = 0;
                for (var read = 0; read < len; read++) {
                    var item = node[read];

                    // Fast path for primitives/nulls inside arrays
                    if (item && typeof item === "object") {
                        if (singleItemRule) {
                            if (singleItemRule(item)) {
                                singleItemFilter.removed++;
                                continue;
                            }
                        } else if (itemLen > 0) {
                            var removeItem = false;
                            for (var f = 0; f < itemLen; f++) {
                                if (itemFilters[f].rule.item(item)) {
                                    itemFilters[f].removed++;
                                    removeItem = true;
                                    break;
                                }
                            }
                            if (removeItem) continue;
                        }
                        walk(item, depth + 1);
                    }

                    if (write !== read) {
                        if (read in node) node[write] = item;
                        else delete node[write];
                    }
                    write++;
                }

                // Use splice() instead of .length = write for Cobalt Proxy compatibility
                if (write !== len && (!isSealed || !isSealed(node))) {
                    node.splice(write, len - write);
                }
                return;
            }

            if (keyLen > 0) {
                var nodeSealed = isSealed ? isSealed(node) : false;
                for (var key in node) {
                    if (SKIP_BRANCHES[key] || !hasOwn.call(node, key)) continue;
                    var removeKey = false;
                    for (var kf = 0; kf < keyLen; kf++) {
                        if (keyFilters[kf].rule.key(key)) {
                            if (!nodeSealed) {
                                try {
                                    delete node[key];
                                    keyFilters[kf].removed++;
                                } catch (e) {
                                    try {
                                        node[key] = undefined;
                                        keyFilters[kf].removed++;
                                    } catch (e2) {}
                                }
                            }
                            removeKey = true;
                            break;
                        }
                    }
                    if (!removeKey) {
                        var child = node[key];
                        if (child && typeof child === "object") walk(child, depth + 1);
                    }
                }
            } else {
                for (var prop in node) {
                    if (SKIP_BRANCHES[prop] || !hasOwn.call(node, prop)) continue;
                    var val = node[prop];
                    if (val && typeof val === "object") walk(val, depth + 1);
                }
            }
        }

        walk(response, 0);
        return visited;
    };
})();
