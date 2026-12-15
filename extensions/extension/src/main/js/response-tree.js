// Shared synchronous pass for response filters. Mutate before YouTube consumes the result.
(function () {
    if (!window.youtv || youtv.applyTreeFilters) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;

    function safeMatch(fn, arg) {
        try {
            return !!fn(arg);
        } catch (e) {
            return false;
        }
    }

    youtv.applyTreeFilters = function (response, filters) {
        if (!response || typeof response !== "object" || !filters || !filters.length) return 0;

        var visited = 0;
        var itemFilters = [];
        var keyFilters = [];
        for (var i = 0; i < filters.length; i++) {
            var entry = filters[i];
            if (!entry || !entry.rule) continue;
            if (entry.rule.item) itemFilters.push(entry);
            if (entry.rule.key) keyFilters.push(entry);
        }

        var iLen = itemFilters.length;
        var kLen = keyFilters.length;
        if (!iLen && !kLen) return 0;

        // Specialized fast path when only item filters are active (1 to 3 rules).
        if (kLen === 0 && iLen <= 3) {
            var ie0 = itemFilters[0], ir0 = ie0.rule.item;
            var ie1 = iLen > 1 ? itemFilters[1] : null, ir1 = ie1 ? ie1.rule.item : null;
            var ie2 = iLen > 2 ? itemFilters[2] : null, ir2 = ie2 ? ie2.rule.item : null;

            var walkFast = function (node, depth) {
                if (!node || typeof node !== "object" || depth > 30) return;
                visited++;
                if (isArray(node)) {
                    var write = 0;
                    for (var read = 0, len = node.length; read < len; read++) {
                        var item = node[read];
                        if (safeMatch(ir0, item)) { ie0.removed++; continue; }
                        if (ir1 && safeMatch(ir1, item)) { ie1.removed++; continue; }
                        if (ir2 && safeMatch(ir2, item)) { ie2.removed++; continue; }

                        if (item && typeof item === "object") walkFast(item, depth + 1);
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
                    var child = node[key];
                    if (child && typeof child === "object") walkFast(child, depth + 1);
                }
            };

            walkFast(response, 0);
            return visited;
        }

        function walkGeneral(node, depth) {
            if (!node || typeof node !== "object" || depth > 30) return;
            visited++;
            if (isArray(node)) {
                var write = 0;
                for (var read = 0, len = node.length; read < len; read++) {
                    var item = node[read];
                    var remove = false;
                    for (var f = 0; f < iLen; f++) {
                        if (safeMatch(itemFilters[f].rule.item, item)) {
                            itemFilters[f].removed++;
                            remove = true;
                            break;
                        }
                    }
                    if (remove) continue;
                    if (item && typeof item === "object") walkGeneral(item, depth + 1);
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
                var removeKey = false;
                for (var f = 0; f < kLen; f++) {
                    if (safeMatch(keyFilters[f].rule.key, key)) {
                        delete node[key];
                        keyFilters[f].removed++;
                        removeKey = true;
                        break;
                    }
                }
                if (!removeKey) {
                    var child = node[key];
                    if (child && typeof child === "object") walkGeneral(child, depth + 1);
                }
            }
        }

        walkGeneral(response, 0);
        return visited;
    };
})();
