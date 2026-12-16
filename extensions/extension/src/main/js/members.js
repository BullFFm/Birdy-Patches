// Hide YouTube Channel Memberships (sponsorships): "Join" buttons in channel headers and player,
// Membership tabs, Members-only shelves, Members-only video/Shorts cards, and sponsorship pop-ups.
// Matched by renderer / command names and badge styles (language independent) with localized fallbacks.
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;

    function toSet(list) {
        var set = Object.create(null);
        for (var i = 0; i < list.length; i++) set[list[i]] = true;
        return set;
    }

    // Renderer prefixes for sponsorship UI blocks, buttons, offers, and badges.
    var PREFIXES = [
        "sponsorships",
        "sponsorButton",
        "membership",
        "membersOnly",
        "ypcGetOffers",
        "ypcOffer"
    ];
    var MEMBER_RENDERER = new RegExp("^(" + PREFIXES.join("|") + ")\\w*(Renderer|ViewModel|Endpoint|Command)$");

    // Standalone keys that directly represent a membership action or button.
    var MEMBER_KEYS = toSet([
        "sponsorButton",
        "sponsorshipsEndpoint",
        "showSponsorshipsEngagementsPanelCommand",
        "ypcGetOffersEndpoint"
    ]);

    // Strict identifiers and badges for video cards and shelves (safe from generic words like "Join").
    var MEMBERS_BADGE_STRINGS = toSet([
        "BADGE_STYLE_TYPE_MEMBERS_ONLY",
        "sponsorships-engagement-panel",
        "Members only", "Members-only", "Members only videos", "Members-only videos", "Members-only content",
        "Только для спонсоров",
        "Solo para miembros",
        "Réservé aux membres",
        "Nur für Mitglieder",
        "Somente para membros",
        "للأعضاء فقط"
    ]);

    // Localized labels used strictly for buttons and channel tabs.
    var BUTTON_AND_TAB_STRINGS = toSet([
        "sponsorships-engagement-panel",
        "Join", "Membership", "Memberships",
        "Стать спонсором", "Спонсорство",
        "Unirse", "Membresía",
        "Rejoindre",
        "Mitglied werden", "Mitgliedschaft",
        "Seja membro",
        "الانتساب"
    ]);

    var MAX_STRING_LENGTH = 36;

    // Fast pre-check markers for raw JSON text before traversing objects.
    var MARKERS = [
        "MEMBERS_ONLY", "ponsorship", "ponsorButton", "ypcGetOffers", "ypcOffer",
        "embers", "embres", "iembros", "embros", "itglied",
        "понсор", "Стать спонсором", "أعضاء", "الانتساب"
    ];

    // Containers for individual videos and Shorts.
    var VIDEO_CARD_KEYS = toSet([
        "tileRenderer",
        "gridVideoRenderer",
        "compactVideoRenderer",
        "videoRenderer",
        "richItemRenderer",
        "playlistVideoRenderer",
        "reelItemRenderer",
        "shortsLockupViewModel"
    ]);

    // Containers for buttons and menu items (including channel header action buttons).
    var BUTTON_KEYS = toSet([
        "buttonRenderer",
        "buttonViewModel",
        "actionButtonRenderer",
        "menuServiceItemRenderer",
        "menuNavigationItemRenderer"
    ]);

    // Branches that never hold badges or visible labels.
    var SKIP_BRANCHES = toSet([
        "trackingParams", "thumbnail", "channelThumbnail", "navigationEndpoint",
        "onTap", "menu", "accessibility", "accessibilityData", "inlinePlaybackEndpoint", "icon"
    ]);

    // Branches inside buttons/tabs that never hold commands or labels.
    var KEY_SKIP_BRANCHES = toSet([
        "trackingParams", "thumbnail", "channelThumbnail", "accessibility", "accessibilityData", "icon"
    ]);

    // Bounded cache for key regex checks.
    var rendererMatches = Object.create(null);
    var rendererMatchCount = 0;
    function isMemberKey(key) {
        if (MEMBER_KEYS[key] === true) return true;
        if (
            key.indexOf("Renderer") === -1 &&
            key.indexOf("ViewModel") === -1 &&
            key.indexOf("Endpoint") === -1 &&
            key.indexOf("Command") === -1
        ) {
            return false;
        }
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

    // Search for exact string matches (badges, labels) in an object subtree.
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

    // Search for sponsorship keys, panel IDs, or localized button/tab labels (up to depth 6).
    function hasMemberSignal(node, depth) {
        if (!node || depth > 6) return false;
        if (typeof node === "string") {
            return node.length <= MAX_STRING_LENGTH && BUTTON_AND_TAB_STRINGS[node] === true;
        }
        if (typeof node !== "object") return false;
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                if (hasMemberSignal(node[i], depth + 1)) return true;
            }
            return false;
        }
        for (var key in node) {
            if (!hasOwn.call(node, key)) continue;
            if (isMemberKey(key)) return true;
            if (!KEY_SKIP_BRANCHES[key] && hasMemberSignal(node[key], depth + 1)) return true;
        }
        return false;
    }

    // Check if an item has any navigation/action endpoint (to avoid hiding unrelated "Join" buttons).
    function hasAnyEndpoint(node, depth) {
        if (!node || typeof node !== "object" || depth > 4) return false;
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) {
                if (hasAnyEndpoint(node[i], depth + 1)) return true;
            }
            return false;
        }
        for (var key in node) {
            if (!hasOwn.call(node, key)) continue;
            if (key === "navigationEndpoint" || key === "serviceEndpoint" || key === "onTap" || key === "command") {
                return true;
            }
            if (!KEY_SKIP_BRANCHES[key] && hasAnyEndpoint(node[key], depth + 1)) return true;
        }
        return false;
    }

    function isMembersOnly(item) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return false;

        // 1. Direct membership renderer/command or popup opening one
        if (memberKey(item)) return true;
        var popup = item.openPopupAction && item.openPopupAction.popup;
        if (memberKey(popup)) return true;

        for (var key in item) {
            if (!hasOwn.call(item, key)) continue;

            // 2. "Join" / "Стать спонсором" buttons in channel header, player, and menus
            if (BUTTON_KEYS[key]) {
                var btn = item[key];
                if (!btn || typeof btn !== "object") return false;
                // First check for explicit membership keys; fallback to text only if button is an action button
                return hasMemberSignal(btn, 0);
            }

            // 3. "Membership" / "Спонсорство" tab on channel pages
            if (key === "tabRenderer") {
                var tab = item.tabRenderer;
                return !!tab && typeof tab === "object" && hasMemberSignal(tab, 0);
            }

            // 4. Dedicated "Members-only" shelves/sections on channel homepages
            if (key === "shelfRenderer" || key === "richSectionRenderer") {
                var shelf = item[key];
                return !!shelf && typeof shelf === "object" &&
                    hasString(shelf.header || shelf.headerRenderer || shelf.title, MEMBERS_BADGE_STRINGS, 0);
            }

            // 5. Individual Members-only videos and Shorts in feeds/search
            if (VIDEO_CARD_KEYS[key]) {
                return hasString(item[key], MEMBERS_BADGE_STRINGS, 0);
            }
        }

        return false;
    }

    youtv.feature({
        id: "members-only",
        nameKey: "feature.members-only.name",
        summaryKey: "feature.members-only.summary",
        defaultEnabled: false,
        treeFilter: {
            markers: MARKERS,
            item: isMembersOnly,
            key: isMemberKey,
            report: function (removed) {
                youtv.report("members-only: removed " + removed + " members-only item(s)");
            }
        }
    });
})();
