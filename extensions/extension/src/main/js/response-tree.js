// Shared synchronous pass for response filters. Mutate before YouTube consumes the result.
(function () {
    if (!window.youtv || youtv.applyTreeFilters) return;

    var hasOwn = Object.prototype.hasOwnProperty;

    function safeMatchItem(fn, item) {
        try {
            return !!fn(item);
        } catch (e) {
            return false;
        }
    }

    youtv.applyTreeFilters = function (response, filters) {
        var visited = 0;
        var itemEntries = [];
        var keyEntries = [];

        for (var i = 0; i < filters.length; i++) {
            var entry = filters[i];
            if (entry.rule.item) itemEntries.push(entry);
            if (entry.rule.key) keyEntries.push(entry);
        }

        var iLen = itemEntries.length;
        var kLen = keyEntries.length;

        if (iLen === 3 && kLen === 3) {
            var ie0 = itemEntries[0], ie1 = itemEntries[1], ie2 = itemEntries[2];
            var ir0 = ie0.rule.item, ir1 = ie1.rule.item, ir2 = ie2.rule.item;
            var ke0 = keyEntries[0], ke1 = keyEntries[1], ke2 = keyEntries[2];
            var kr0 = ke0.rule.key, kr1 = ke1.rule.key, kr2 = ke2.rule.key;

            function walk3(node, depth) {
                if (!node || typeof node !== "object" || depth > 30) return;
                visited++;
                if (Array.isArray(node)) {
                    var len = node.length;
                    var write = 0;
                    for (var read = 0; read < len; read++) {
                        var item = node[read];
                        if (safeMatchItem(ir0, item)) { ie0.removed++; continue; }
                        if (safeMatchItem(ir1, item)) { ie1.removed++; continue; }
                        if (safeMatchItem(ir2, item)) { ie2.removed++; continue; }

                        if (item && typeof item === "object") walk3(item, depth + 1);
                        if (write !== read) {
                            if (read in node) node[write] = item;
                            else delete node[write];
                        }
                        write++;
                    }
                    if (write !== len) node.length = write;
                    return;
                }
                for (var key in node) {
                    if (!hasOwn.call(node, key)) continue;
                    if (kr0(key)) { delete node[key]; ke0.removed++; continue; }
                    if (kr1(key)) { delete node[key]; ke1.removed++; continue; }
                    if (kr2(key)) { delete node[key]; ke2.removed++; continue; }

                    var child = node[key];
                    if (child && typeof child === "object") walk3(child, depth + 1);
                }
            }

            walk3(response, 0);
            return visited;
        }

        function walkGeneral(node, depth) {
            if (!node || typeof node !== "object" || depth > 30) return;
            visited++;
            if (Array.isArray(node)) {
                var len = node.length;
                var write = 0;
                for (var read = 0; read < len; read++) {
                    var item = node[read];
                    var remove = false;
                    for (var f = 0; f < iLen; f++) {
                        if (safeMatchItem(itemEntries[f].rule.item, item)) {
                            itemEntries[f].removed++;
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
                if (write !== len) node.length = write;
                return;
            }
            for (var key in node) {
                if (!hasOwn.call(node, key)) continue;
                var remove = false;
                for (var f = 0; f < kLen; f++) {
                    if (keyEntries[f].rule.key(key)) {
                        delete node[key];
                        keyEntries[f].removed++;
                        remove = true;
                        break;
                    }
                }
                if (!remove) {
                    var child = node[key];
                    if (child && typeof child === "object") walkGeneral(child, depth + 1);
                }
            }
        }

        walkGeneral(response, 0);
        return visited;
    };
})();
