// AiSList Integration (https://github.com/Override92/AiSList):
// Filters or labels videos from community-flagged AI-generated YouTube channels
// across Home, Subscriptions, Search, and Watch Next recommendations.
(function () {
    if (!window.youtv) return;
    if (window._birdyAisListInstalled) return;
    window._birdyAisListInstalled = true;

    var STORAGE_PREFIX = "yt.leanback.default::";
    var MODE_KEY = STORAGE_PREFIX + "YOUTV_AISLIST_MODE";
    var WARNLIST_KEY = STORAGE_PREFIX + "YOUTV_AISLIST_WARNLIST";

    var BLOCKLIST_URL = "https://raw.githubusercontent.com/Override92/AiSList/main/AiSList/aislist_blocklist_channelids.txt";
    var WARNLIST_URL = "https://raw.githubusercontent.com/Override92/AiSList/main/AiSList/aislist_warnlist.txt";

    var blockIds = new Set();
    var warnIds = new Set();
    var warnHandles = new Set();

    var blockState = "idle"; // idle | loading | ready
    var warnState = "idle";
    // A failed download (GitHub unreachable, a moved file) is tried again after this pause, not with every
    // response YouTube sends; switching the mode in the settings tries at once.
    var RETRY_MS = 60 * 1000;
    var blockRetryAt = 0, warnRetryAt = 0;
    var cachedMode = "off";
    var cachedWarnlist = false;
    var prefsCheckedAt = 0;

    function refreshPrefs(force) {
        var now = Date.now();
        if (!force && prefsCheckedAt && (now - prefsCheckedAt) < 2000) return;
        prefsCheckedAt = now;
        try {
            var rawMode = localStorage.getItem(MODE_KEY);
            if (!rawMode) {
                cachedMode = "off";
            } else {
                var pm = youtv.rawParse ? youtv.rawParse(rawMode) : JSON.parse(rawMode);
                var m = typeof pm === "string" ? pm : (pm && typeof pm.data === "string" ? pm.data : "off");
                cachedMode = (m === "hide" || m === "warn") ? m : "off";
            }
        } catch (e) {
            cachedMode = "off";
        }
        try {
            var rawWarn = localStorage.getItem(WARNLIST_KEY);
            if (!rawWarn) {
                cachedWarnlist = false;
            } else {
                var pw = youtv.rawParse ? youtv.rawParse(rawWarn) : JSON.parse(rawWarn);
                cachedWarnlist = pw === true || (pw && pw.data === true);
            }
        } catch (e) {
            cachedWarnlist = false;
        }
    }

    function parseChannelList(text, idSet, handleSet) {
        if (!text || typeof text !== "string") return 0;
        var count = 0;
        var start = 0;
        var len = text.length;
        while (start < len) {
            var end = text.indexOf("\n", start);
            if (end === -1) end = len;
            var line = text.slice(start, end).trim();
            start = end + 1;
            if (!line || line.charAt(0) === "!") continue;
            if (line.indexOf("UC") === 0 && line.length >= 20) {
                idSet.add(line);
                count++;
            } else if (handleSet && line.charAt(0) === "@") {
                handleSet.add(line.toLowerCase());
                count++;
            }
        }
        return count;
    }

    // The callers (the player step, the settings sync, the start-up timer) have just refreshed the prefs.
    function ensureListsLoaded(retryNow) {
        if (cachedMode === "off") return;
        if (typeof youtv.request !== "function") return;
        if (retryNow) blockRetryAt = warnRetryAt = 0;
        var now = Date.now();

        if (blockState === "idle" && now >= blockRetryAt) {
            blockState = "loading";
            youtv.report("aislist: fetching blocklist");
            youtv.request(BLOCKLIST_URL, function (status, body) {
                if (status === 200 && body) {
                    var n = parseChannelList(body, blockIds, null);
                    blockState = "ready";
                    youtv.report("aislist: loaded blocklist (" + n + " channel IDs)");
                } else {
                    blockState = "idle";
                    blockRetryAt = Date.now() + RETRY_MS;
                    youtv.report("aislist: blocklist fetch failed (status=" + status + ")");
                }
            });
        }
        if (cachedWarnlist && warnState === "idle" && now >= warnRetryAt) {
            warnState = "loading";
            youtv.request(WARNLIST_URL, function (status, body) {
                if (status === 200 && body) {
                    var n = parseChannelList(body, warnIds, warnHandles);
                    warnState = "ready";
                    youtv.report("aislist: loaded warnlist (" + n + " entries)");
                } else {
                    warnState = "idle";
                    warnRetryAt = Date.now() + RETRY_MS;
                }
            });
        }
    }

    function matchChannelId(cid) {
        if (typeof cid !== "string" || cid.indexOf("UC") !== 0 || cid.length < 20) return null;
        if (blockIds.has(cid)) return "block";
        if (cachedWarnlist && warnIds.has(cid)) return "warn";
        return null;
    }

    // "@handle" of a channel URL ("/@handle", "https://www.youtube.com/@handle/videos", "/@handle?x"), lower-cased.
    var HANDLE_IN_URL_RE = /\/(@[^\/?#]+)/;
    function handleOf(url) {
        var m = typeof url === "string" ? HANDLE_IN_URL_RE.exec(url) : null;
        return m ? m[1].toLowerCase() : "";
    }

    var TILE_KEYS = ["tileRenderer", "gridVideoRenderer", "videoRenderer", "compactVideoRenderer", "lockupViewModel", "reelItemRenderer"];
    function tileOf(item) {
        for (var i = 0; i < TILE_KEYS.length; i++) {
            var tile = item[TILE_KEYS[i]];
            if (tile) return tile;
        }
        return null;
    }

    // State of the scan of one card, at module level so that no closure or result object is made per card:
    // 0 nothing found, 1 a warnlist channel, 2 a blocklist channel (the scan stops there).
    var found = 0, scanBlock = false, scanWarn = false;

    function checkId(id) {
        if (scanBlock && blockIds.has(id)) { found = 2; return; }
        if (scanWarn && found === 0 && warnIds.has(id)) found = 1;
    }

    // The channel ids (and, for the warnlist, the @handles) a card links to. The blocklist holds only valid
    // ids, so membership alone says it; a block ends the scan, a warn waits for a possible block.
    function scanCard(node, depth) {
        if (!node || typeof node !== "object" || depth > 16) return;
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                scanCard(node[i], depth + 1);
                if (found === 2) return;
            }
            return;
        }
        var be = node.browseEndpoint;
        if (be && typeof be === "object") {
            if (typeof be.browseId === "string") checkId(be.browseId);
            var cbu = be.canonicalBaseUrl;
            // "/@handle" as well as "/@handle/videos", "/@handle/" and "/@handle?...": the handle ends at / ? or #.
            if (scanWarn && found === 0 && typeof cbu === "string" && cbu.indexOf("/@") === 0 && warnHandles.has(handleOf(cbu))) found = 1;
        }
        if (typeof node.channelId === "string") checkId(node.channelId);
        if (typeof node.externalChannelId === "string") checkId(node.externalChannelId);
        if (found === 2) return;
        for (var k in node) {
            if (!Object.prototype.hasOwnProperty.call(node, k)) continue;
            if (k === "thumbnail" || k === "thumbnails" || k === "trackingParams" || k === "loggingDirectives") continue;
            var v = node[k];
            if (v && typeof v === "object") {
                scanCard(v, depth + 1);
                if (found === 2) return;
            }
        }
    }

    // "block", "warn" or null for one list item.
    function matchTileStatus(item) {
        if (!item || typeof item !== "object") return null;
        var tile = tileOf(item);
        if (!tile || typeof tile !== "object") return null;
        found = 0;
        scanBlock = blockIds.size > 0;
        scanWarn = cachedWarnlist && (warnIds.size > 0 || warnHandles.size > 0);
        if (!scanBlock && !scanWarn) return null;
        scanCard(tile, 0);
        return found === 2 ? "block" : (found === 1 ? "warn" : null);
    }

    function prefixTextObj(obj, tag) {
        if (!obj || typeof obj !== "object") return false;
        if (typeof obj.simpleText === "string") {
            if (obj.simpleText.indexOf(tag) !== 0) obj.simpleText = tag + obj.simpleText;
            return true;
        }
        if (typeof obj.content === "string") {
            if (obj.content.indexOf(tag) !== 0) obj.content = tag + obj.content;
            return true;
        }
        if (Array.isArray(obj.runs) && obj.runs.length && obj.runs[0] && typeof obj.runs[0].text === "string") {
            if (obj.runs[0].text.indexOf(tag) !== 0) obj.runs[0].text = tag + obj.runs[0].text;
            return true;
        }
        return false;
    }

    function applyWarningBadge(item) {
        var tile = tileOf(item);
        if (!tile) return;
        var tag = "\u26A0 [AI] ";
        if (tile.metadata) {
            if (tile.metadata.tileMetadataRenderer && tile.metadata.tileMetadataRenderer.title) {
                if (prefixTextObj(tile.metadata.tileMetadataRenderer.title, tag)) return;
            }
            if (tile.metadata.lockupMetadataViewModel && tile.metadata.lockupMetadataViewModel.title) {
                if (prefixTextObj(tile.metadata.lockupMetadataViewModel.title, tag)) return;
            }
        }
        if (tile.title && prefixTextObj(tile.title, tag)) return;
        if (tile.headline && prefixTextObj(tile.headline, tag)) return;
    }

    // ---- Player floating warning pill (DOM-only, zero innerHTML) ------------------------------
    var warningEl = null;
    var warningTimer = null;

    function hidePlayerWarning() {
        if (warningTimer) {
            clearTimeout(warningTimer);
            warningTimer = null;
        }
        if (warningEl && warningEl.parentNode) {
            warningEl.parentNode.removeChild(warningEl);
        }
        warningEl = null;
    }

    function showPlayerWarning(author) {
        if (typeof document === "undefined" || !document.body) return;
        hidePlayerWarning();
        try {
            var el = document.createElement("div");
            el.id = "birdy-aislist-warning";
            el.style.cssText =
                "position:fixed;top:3.2rem;left:3.6rem;z-index:2147483000;" +
                "display:flex;align-items:center;gap:0.75rem;" +
                "padding:0.75rem 1.35rem;border-radius:999px;" +
                "background:rgba(28,16,8,0.88);border:2px solid #f59e0b;" +
                "color:#fef3c7;font-family:Roboto,Arial,sans-serif;font-size:1.2rem;font-weight:700;" +
                "box-shadow:0 8px 28px rgba(0,0,0,0.65);pointer-events:none;" +
                "transition:opacity 0.25s ease;opacity:1;";

            var badge = document.createElement("span");
            badge.textContent = "\u26A0 AI";
            badge.style.cssText =
                "background:#f59e0b;color:#111;padding:0.15rem 0.55rem;" +
                "border-radius:999px;font-weight:800;font-size:1.05rem;letter-spacing:0.03em;";
            el.appendChild(badge);

            var label = document.createElement("span");
            var msg = (youtv.t && youtv.t("aislist.player_warning")) || "AI-Generated Channel (AiSList)";
            label.textContent = author ? (msg + " \u2022 " + author) : msg;
            el.appendChild(label);

            document.body.appendChild(el);
            warningEl = el;
            warningTimer = setTimeout(function () {
                if (warningEl) {
                    warningEl.style.opacity = "0";
                    // Kept in warningTimer: a pill shown in these 300 ms clears it instead of being removed by it.
                    warningTimer = setTimeout(hidePlayerWarning, 300);
                }
            }, 8000);
        } catch (e) {}
    }

    function listsHaveEntries() {
        return blockIds.size > 0 || warnIds.size > 0 || warnHandles.size > 0;
    }

    // The owner named by the player's microformat: its channel id, or (a warnlist channel listed by @handle only)
    // the handle in the profile URL.
    function matchPlayerOwner(microformat) {
        var mf = microformat && microformat.playerMicroformatRenderer;
        if (!mf || typeof mf !== "object") return null;
        var status = matchChannelId(mf.externalChannelId);
        if (status) return status;
        if (!cachedWarnlist || !warnHandles.size) return null;
        var handle = handleOf(mf.ownerProfileUrl);
        return handle && warnHandles.has(handle) ? "warn" : null;
    }

    // The player response: watching an AI channel always shows a clear warning.
    function beforeTree(response) {
        refreshPrefs(false);
        if (cachedMode === "off") return;
        ensureListsLoaded();
        if (!listsHaveEntries()) return;
        if (!response || typeof response !== "object") return;
        if (response.videoDetails && typeof response.videoDetails === "object") {
            var vd = response.videoDetails;
            var pStatus = matchChannelId(vd.channelId) || matchPlayerOwner(response.microformat);
            if (pStatus) {
                var pTag = "\u26A0 [AI] ";
                if (typeof vd.title === "string" && vd.title.indexOf(pTag) !== 0) {
                    vd.title = pTag + vd.title;
                }
                youtv.report("aislist: player matched AI channel " + vd.channelId);
                if (typeof setTimeout === "function") {
                    var authorName = typeof vd.author === "string" ? vd.author : "";
                    setTimeout(function () { showPlayerWarning(authorName); }, 250);
                }
            } else {
                if (typeof setTimeout === "function") {
                    setTimeout(hidePlayerWarning, 0);
                }
            }
        }
    }

    // The cards are filtered in the shared pass over the response (no walk of its own). A card of a listed
    // channel is removed in "hide" mode and gets the [AI] mark in "warn" mode.
    var warnedNow = 0, warnedReportDue = false;
    function filterItem(item) {
        var status = matchTileStatus(item);
        if (!status) return false;
        if (cachedMode === "hide") return true;
        applyWarningBadge(item);
        warnedNow++;
        if (!warnedReportDue && typeof setTimeout === "function") {
            warnedReportDue = true;
            setTimeout(function () {
                youtv.report("aislist: warned=" + warnedNow);
                warnedNow = 0;
                warnedReportDue = false;
            }, 0);
        }
        return false;
    }

    youtv.feature({
        id: "aislist",
        nameKey: "aislist.title",
        summaryKey: "aislist.summary",
        defaultEnabled: true,
        beforeTree: beforeTree,
        treeFilter: {
            // Responses that name no channel hold nothing to match: a channel id is a whole string value ("UC" and
            // 22 more characters; the lists hold nothing shorter than 20), a handle is a "/@" path. A bare "UC"
            // is in nearly every response (base64 tracking and continuation tokens).
            markers: /"UC[0-9A-Za-z_-]{18,}"|\/@/,
            eligible: function (response) {
                return cachedMode !== "off" && listsHaveEntries() && !!response && typeof response === "object";
            },
            item: filterItem,
            report: function (removed) { youtv.report("aislist: hid=" + removed); }
        }
    });

    window.birdySyncAisList = function () {
        refreshPrefs(true);
        ensureListsLoaded(true);
    };

    // Pre-load lists quietly at startup if already enabled
    if (typeof setTimeout === "function") {
        setTimeout(function () {
            refreshPrefs(true);
            ensureListsLoaded();
        }, 1800);
    }
})();
