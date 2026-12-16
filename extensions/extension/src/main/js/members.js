// Hide Members-only content: videos and Shorts marked "Members only", the shelves that hold them, the
// "Join" buttons and the Membership tab of channels. Matching is done by renderer / command names and
// badge style values (language independent) first, with a few localized labels as a fallback:
// - list items that are a membership renderer or command (sponsorshipsOfferButtonRenderer, sponsorButtonRenderer,
//   sponsorshipsEndpoint, ...), buttons and menu items that carry one, Membership tabs, Members-only shelves
//   and video cards carrying a Members-only badge;
// - the same renderers / commands when they are plain fields of an object (key rule, like premium.js).
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;

    function toSet(list) {
        var set = Object.create(null);
        for (var i = 0; i < list.length; i++) set[list[i]] = true;
        return set;
    }

    // Renderer names: <prefix>...Renderer.
    var PREFIXES = ["sponsorships", "sponsorButton", "membership", "membersOnly"];
    var MEMBER_RENDERER = new RegExp("^(" + PREFIXES.join("|") + ")\\w*Renderer$");
    // Fields that are a membership button or command on their own.
    var MEMBER_KEYS = toSet(["sponsorButton", "sponsorshipsEndpoint", "showSponsorshipsEngagementsPanelCommand"]);

    // Badge style value (language independent) and localized labels of Members-only videos and shelves.
    var MEMBERS_STRINGS = toSet([
        "BADGE_STYLE_TYPE_MEMBERS_ONLY",
        "Members only", "Members-only", "Members only videos", "Members-only videos", "Members-only content",
        "Только для спонсоров", "Solo para miembros", "Réservé aux membres", "Nur für Mitglieder", "Somente para membros", "للأعضاء فقط"
    ]);
    // Titles of the Membership tab on a channel page.
    var TAB_STRINGS = toSet([
        "Membership", "Memberships", "Спонсорство", "Membresía", "Mitgliedschaft"
    ]);
    // Longest label above: longer strings (titles, descriptions, links) are skipped without a lookup.
    var MAX_STRING_LENGTH = 36;

    // Every rule above contains one of these (checked on the raw text first: cheap).
    var MARKERS = ["MEMBERS_ONLY", "ponsorship", "ponsorButton", "embers", "embres", "iembros", "embros",
        "itglied", "понсор", "أعضاء"];

    // Video and Shorts cards, removed one by one.
    var VIDEO_CARD_KEYS = toSet(["tileRenderer", "gridVideoRenderer", "compactVideoRenderer", "videoRenderer",
        "richItemRenderer", "playlistVideoRenderer", "reelItemRenderer", "shortsLockupViewModel"]);
    // Buttons and menu entries that may hold a Join command a few levels down.
    var BUTTON_KEYS = toSet(["buttonRenderer", "buttonViewModel", "menuServiceItemRenderer", "menuNavigationItemRenderer"]);
    // Branches of a card that never hold a badge or a label.
    var SKIP_BRANCHES = toSet(["trackingParams", "thumbnail", "channelThumbnail", "navigationEndpoint", "onTap",
        "menu", "accessibility", "accessibilityData", "inlinePlaybackEndpoint", "icon"]);
    // Branches of a button or tab that never hold a Join command (its command is in onTap / endpoint fields).
    var KEY_SKIP_BRANCHES = toSet(["trackingParams", "thumbnail", "channelThumbnail", "accessibility",
        "accessibilityData", "icon"]);

    // Most response fields cannot be renderers. Cache repeated renderer names only,
    // bounded so server-provided field names cannot accumulate indefinitely.
    var rendererMatches = Object.create(null);
    var rendererMatchCount = 0;
    function isMemberKey(key) {
        if (MEMBER_KEYS[key] === true) return true;
        if (key.indexOf("Renderer") === -1) return false;
        var cached = rendererMatches[key];
        if (cached !== undefined) return cached;
        if (rendererMatchCount >= 256) {
            rendererMatches = Object.create(null);
            rendererMatchCount = 0;
        }
        rendererMatchCount++;
        return rendererMatches[key] = MEMBER_RENDERER.test(key);
    }

    function memberKey(object) {
        if (!object || typeof object !== "object" || Array.isArray(object)) return null;
        for (var key in object) {
            if (hasOwn.call(object, key) && isMemberKey(key)) return key;
        }
        return null;
    }

    // One of the strings in `set` anywhere in the tree (strings only, no JSON.stringify or RegExp).
    function hasString(node, set, depth) {
        if (!node || depth > 10) return false;
        if (typeof node === "string") return node.length <= MAX_STRING_LENGTH && set[node] === true;
        if (typeof node !== "object") return false;
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                if (hasString(node[i], set, depth + 1)) return true;
            }
            return false;
        }
        for (var key in node) {
            if (!hasOwn.call(node, key) || SKIP_BRANCHES[key]) continue;
            if (hasString(node[key], set, depth + 1)) return true;
        }
        return false;
    }

    // A membership renderer or command anywhere in the tree (a few levels, for buttons and tabs).
    function hasMemberKey(node, depth) {
        if (!node || typeof node !== "object" || depth > 5) return false;
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                if (hasMemberKey(node[i], depth + 1)) return true;
            }
            return false;
        }
        for (var key in node) {
            if (!hasOwn.call(node, key)) continue;
            if (isMemberKey(key)) return true;
            if (!KEY_SKIP_BRANCHES[key] && hasMemberKey(node[key], depth + 1)) return true;
        }
        return false;
    }

    function isMembersOnly(item) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;
        // A membership renderer or command as the list item itself.
        if (memberKey(item)) return true;
        for (var key in item) {
            if (!hasOwn.call(item, key)) continue;
            // Join buttons and menu entries.
            if (BUTTON_KEYS[key]) return hasMemberKey(item[key], 0);
            // The Membership tab of a channel.
            if (key === "tabRenderer") {
                var tab = item.tabRenderer;
                return !!tab && typeof tab === "object" &&
                    (hasString(tab.title, TAB_STRINGS, 0) || hasMemberKey(tab.endpoint, 0));
            }
            // A shelf of Members-only videos.
            if (key === "shelfRenderer" || key === "richSectionRenderer") {
                var shelf = item[key];
                return !!shelf && typeof shelf === "object" &&
                    hasString(shelf.header || shelf.headerRenderer || shelf.title, MEMBERS_STRINGS, 0);
            }
            // A single Members-only video or Short.
            if (VIDEO_CARD_KEYS[key]) return hasString(item[key], MEMBERS_STRINGS, 0);
        }
        return false;
    }

    youtv.feature({
        id: "members-only",
        nameKey: "feature.members-only.name",
        summaryKey: "feature.members-only.summary",
        // Off by default: it hides content the user may want (their own memberships), so it is opt-in.
        defaultEnabled: false,
        treeFilter: {
            markers: MARKERS,
            item: isMembersOnly,
            key: isMemberKey,
            report: function (removed) { youtv.report("members-only: removed " + removed + " members-only item(s)"); }
        }
    });
})();
