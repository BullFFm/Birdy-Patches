// Hide Members-only content: videos and Shorts marked "Members only", the shelves that hold them, the
// "Join" buttons and the Membership tab of channels, plus the membership offers of paid content (ypc). Matching is done
// by renderer / command names and badge style values (language independent) first, with a few localized labels as a fallback:
// - list items that are a membership renderer, view model or command (sponsorshipsOfferButtonRenderer,
//   sponsorButtonRenderer, sponsorshipsEndpoint, ...), actions that open one in a popup, buttons and menu items
//   that carry one, Membership tabs, Members-only shelves and video cards carrying a Members-only badge;
// - the same renderers / commands when they are plain fields of an object (key rule, like premium.js).
(function () {
    if (!window.youtv) return;

    var hasOwn = Object.prototype.hasOwnProperty;
    var isArray = Array.isArray;

    function toSet(list) {
        var set = Object.create(null);
        for (var i = 0; i < list.length; i++) set[list[i]] = true;
        return set;
    }

    // Renderer, view model and command names: <prefix>...<suffix>. ypc is YouTube
    // Paid Content: only its membership names count (ypcMembershipOfferRenderer), never the rent / buy
    // offers (ypcOfferModuleRenderer, ypcTrailerRenderer, ...). All member names (these and the fields
    // below) start with "s", "m" or "y".
    var PREFIXES = ["sponsorships", "sponsorButton", "membership", "membersOnly", "ypc\\w*?(?:Membership|Sponsorship)"];
    var MEMBER_RENDERER = new RegExp("^(" + PREFIXES.join("|") + ")\\w*(Renderer|ViewModel|Endpoint|Command)$");
    // Fields that are a membership button or command on their own.
    var MEMBER_KEYS = toSet(["sponsorButton", "sponsorshipsEndpoint", "showSponsorshipsEngagementsPanelCommand"]);

    // Badge style value (language independent) and localized labels of Members-only videos and shelves.
    var MEMBERS_STRINGS = toSet([
        "BADGE_STYLE_TYPE_MEMBERS_ONLY",
        "Members only", "Members-only", "Members only videos", "Members-only videos", "Members-only content",
        "Только для спонсоров", "Тільки для спонсорів",
        "Solo para miembros", "Réservé aux membres", "Nur für Mitglieder", "Somente para membros", "للأعضاء فقط"
    ]);
    // Titles of the Membership tab on a channel page.
    var TAB_STRINGS = toSet([
        "Membership", "Memberships", "Спонсорство", "Спонсорство на каналі", "Membresía", "Mitgliedschaft"
    ]);
    // Labels of the Join button (whole label of a button, never part of a longer text). The button of a channel
    // header does not always carry a membership name in its commands (it can be a generic offers command), the
    // label is what every variant has.
    var JOIN_LABELS = toSet([
        "join", "become a member", "become a sponsor", "become member", "become sponsor",
        "стать спонсором", "стать участником", "присоединиться", "стати спонсором", "стати учасником", "приєднатися",
        "unirte", "unirse", "hacerse miembro", "devenir membre", "rejoindre", "mitglied werden", "beitreten",
        "seja membro", "seja um membro", "junte-se", "انضمام", "انضم"
    ]);
    // Longest label above: longer strings (titles, descriptions, links) are skipped without a lookup.
    var MAX_STRING_LENGTH = 36;

    // Every rule above contains one of these. One regular expression scans the raw response text once, several
    // times faster than one indexOf per marker (youtv.mentions accepts it in place of a list of strings).
    // The alternatives after the Arabic one cover the Join labels above (the first letter in either case: the
    // labels are compared lower-cased); they end at the closing quote, so a longer text that merely contains
    // "Join" does not make a response worth walking.
    var MARKERS = /MEMBERS_ONLY|ponsor(?:ship|Button)|embers|embres|iembros|embros|itglied|понсор|أعضاء|[Jj]oin"|JOIN"|[Bb]ecome (?:a )?(?:[Mm]ember|[Ss]ponsor)"|[Сс]тать участником"|[Пп]рисоединиться"|[Сс]тати учасником"|[Пп]риєднатися"|[Uu]nir(?:te|se)"|[Hh]acerse miembro"|[Dd]evenir membre"|[Rr]ejoindre"|[Bb]eitreten"|[Ss]eja (?:um )?membro"|[Jj]unte-se"|انضم(?:ام)?"/;

    // What an item of a list is, by its first known field.
    var KIND_BUTTON = 1, KIND_TAB = 2, KIND_SHELF = 3, KIND_CARD = 4, KIND_POPUP = 5;
    var ITEM_KINDS = Object.create(null);
    ["buttonRenderer", "buttonViewModel", "actionButtonRenderer", "menuServiceItemRenderer", "menuNavigationItemRenderer"]
        .forEach(function (key) { ITEM_KINDS[key] = KIND_BUTTON; });
    ITEM_KINDS.tabRenderer = KIND_TAB;
    ITEM_KINDS.openPopupAction = KIND_POPUP;
    ITEM_KINDS.shelfRenderer = ITEM_KINDS.richSectionRenderer = KIND_SHELF;
    ["tileRenderer", "gridVideoRenderer", "compactVideoRenderer", "videoRenderer", "richItemRenderer",
        "playlistVideoRenderer", "reelItemRenderer", "shortsLockupViewModel"]
        .forEach(function (key) { ITEM_KINDS[key] = KIND_CARD; });

    // Branches of a card that never hold a badge or a label (commands and menus are the largest ones).
    var SKIP_BRANCHES = toSet(["trackingParams", "thumbnail", "channelThumbnail", "navigationEndpoint", "onTap",
        "onSelectCommand", "onLongPressCommand", "menu", "accessibility", "accessibilityData",
        "inlinePlaybackEndpoint", "icon"]);
    // Branches of a button or tab that never hold a Join command (its command is in onTap / endpoint fields).
    var KEY_SKIP_BRANCHES = toSet(["trackingParams", "thumbnail", "channelThumbnail", "accessibility",
        "accessibilityData", "icon"]);

    // Most response fields are not member names: the first letter rules them out. Repeated renderer
    // names are cached, bounded so server-provided field names cannot accumulate indefinitely.
    var rendererMatches = Object.create(null);
    var rendererMatchCount = 0;
    function isMemberKey(key) {
        var first = key.charCodeAt(0);
        if (first !== 115 && first !== 109 && first !== 121) return false;       // "s", "m" or "y"
        if (MEMBER_KEYS[key] === true) return true;
        var cached = rendererMatches[key];
        if (cached !== undefined) return cached;
        if (rendererMatchCount >= 512) {
            rendererMatches = Object.create(null);
            rendererMatchCount = 0;
        }
        rendererMatchCount++;
        return rendererMatches[key] = MEMBER_RENDERER.test(key);
    }

    // The text of a label: a plain string, { simpleText }, { content } or { runs: [{ text }, ...] }.
    function labelText(x) {
        if (typeof x === "string") return x;
        if (!x || typeof x !== "object") return "";
        if (typeof x.simpleText === "string") return x.simpleText;
        if (typeof x.content === "string") return x.content;
        var runs = x.runs;
        if (!isArray(runs) || runs.length > 3) return "";
        var text = "";
        for (var i = 0; i < runs.length; i++) text += (runs[i] && typeof runs[i].text === "string") ? runs[i].text : "";
        return text;
    }
    function isJoinLabel(x) {
        var text = labelText(x);
        return text.length >= 4 && text.length <= 24 && JOIN_LABELS[text.trim().toLowerCase()] === true;
    }
    // A button (renderer or view model) that is labelled "Join" / "Become a sponsor" / "Стать спонсором".
    function hasJoinLabel(button) {
        return isJoinLabel(button.text) || isJoinLabel(button.title) || isJoinLabel(button.titleFormatted) ||
            isJoinLabel(button.label) || isJoinLabel(button.buttonText);
    }

    // One of the strings in `set` anywhere in the tree (strings only, no JSON.stringify or RegExp).
    function hasString(node, set, depth) {
        if (!node || depth > 10) return false;
        if (typeof node === "string") return node.length <= MAX_STRING_LENGTH && set[node] === true;
        if (typeof node !== "object") return false;
        if (isArray(node)) {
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
        if (isArray(node)) {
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

    // A membership renderer or command among the fields of an object (a popup is shown from this field).
    function hasOwnMemberKey(object) {
        if (!object || typeof object !== "object" || isArray(object)) return false;
        for (var key in object) {
            if (hasOwn.call(object, key) && isMemberKey(key)) return true;
        }
        return false;
    }

    function isMembersOnly(item) {
        if (!item || typeof item !== "object" || isArray(item)) return false;
        var kind = 0, kindKey = "";
        for (var key in item) {
            if (!hasOwn.call(item, key)) continue;
            // A membership renderer or command as the list item itself.
            if (isMemberKey(key)) return true;
            if (!kind) {
                if (ITEM_KINDS[key]) { kind = ITEM_KINDS[key]; kindKey = key; }
                else if (key.indexOf("utton") !== -1) { kind = KIND_BUTTON; kindKey = key; }   // any other button renderer / view model
            }
        }
        if (!kind) return false;
        var value = item[kindKey];
        if (!value || typeof value !== "object") return false;
        switch (kind) {
            case KIND_BUTTON:   // Join buttons and menu entries.
                return hasMemberKey(value, 0) || hasJoinLabel(value);
            case KIND_POPUP:    // An action that opens a membership popup (removing only the popup would leave it empty).
                return hasOwnMemberKey(value.popup);
            case KIND_TAB:      // The Membership tab of a channel.
                return hasString(value.title, TAB_STRINGS, 0) || hasMemberKey(value.endpoint, 0);
            case KIND_SHELF:    // A shelf of Members-only videos.
                // Each field on its own: a shelf with an empty or service header can still carry the title.
                return hasString(value.header, MEMBERS_STRINGS, 0) || hasString(value.headerRenderer, MEMBERS_STRINGS, 0) ||
                    hasString(value.title, MEMBERS_STRINGS, 0);
            default:            // A single Members-only video or Short.
                return hasString(value, MEMBERS_STRINGS, 0);
        }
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
