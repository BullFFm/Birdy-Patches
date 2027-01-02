// SponsorBlock: skips sponsored parts, self-promotion, "subscribe" reminders and other segments
// marked by the SponsorBlock community (https://sponsor.ajay.app, data under CC BY-NC-SA 4.0).
// Supports three modes per category: automatically skip, prompt to skip (with OK on TV remote), or off.
// Also supports custom seekbar segment colors for each category.
(function () {
    if (!window.youtv || !youtv.request) return;

    var CATEGORIES = [
        { key: "sponsor", titleKey: "sponsor.sponsor.title", labelKey: "sponsor.sponsor.label", actionKey: "sponsor.sponsor.action", default: true },
        { key: "selfpromo", titleKey: "sponsor.selfpromo.title", labelKey: "sponsor.selfpromo.label", actionKey: "sponsor.selfpromo.action", default: true },
        { key: "interaction", titleKey: "sponsor.interaction.title", labelKey: "sponsor.interaction.label", actionKey: "sponsor.interaction.action", default: true },
        { key: "intro", titleKey: "sponsor.intro.title", labelKey: "sponsor.intro.label", actionKey: "sponsor.intro.action", default: false },
        { key: "outro", titleKey: "sponsor.outro.title", labelKey: "sponsor.outro.label", actionKey: "sponsor.outro.action", default: false },
        { key: "preview", titleKey: "sponsor.preview.title", labelKey: "sponsor.preview.label", actionKey: "sponsor.preview.action", default: false },
        { key: "hook", titleKey: "sponsor.hook.title", labelKey: "sponsor.hook.label", actionKey: "sponsor.hook.action", default: false },
        { key: "music_offtopic", titleKey: "sponsor.music_offtopic.title", labelKey: "sponsor.music_offtopic.label", actionKey: "sponsor.music_offtopic.action", default: false },
        { key: "filler", titleKey: "sponsor.filler.title", labelKey: "sponsor.filler.label", actionKey: "sponsor.filler.action", default: false },
        // A point, not a range (actionType "poi", start = end): skipping goes to it from the start of the video.
        { key: "poi_highlight", titleKey: "sponsor.poi_highlight.title", labelKey: "sponsor.poi_highlight.label", actionKey: "sponsor.poi_highlight.action", default: false },
        // Only ever a label for the whole video (actionType "full"): nothing to skip, nothing on the seekbar, one switch.
        { key: "exclusive_access", titleKey: "sponsor.exclusive_access.title", labelKey: "sponsor.exclusive_access.label", fullOnly: true, default: false },
        // The titles of the chapters the community made (actionType "chapter"): the title is shown when a chapter starts.
        { key: "chapter", titleKey: "sponsor.chapter.title", chapters: true, default: false }
    ];
    var CHAPTER_CATEGORY = "chapter";
    var CHAPTER_TITLE_MAX = 60;
    // The dividers between chapters on the progress bar: a dark stripe this wide (percent of the bar) at every boundary.
    var CHAPTER_DIVIDER_PCT = 0.2;
    var CHAPTER_DIVIDER_COLOR = "rgba(0, 0, 0, 0.85)";
    var POI_CATEGORY = "poi_highlight";
    // The highlight is offered, or jumped to, only at the start of the video: the first 10 s, and only when it is at
    // least 5 s further on (a highlight that close is where playback is anyway).
    var POI_WINDOW = 10;
    var POI_MIN_AHEAD = 5;
    function poiEnd(s) { return Math.min(POI_WINDOW, s.start - POI_MIN_AHEAD); }

    var CATEGORY_COLORS = {
        sponsor: "#00D400",       // Green
        selfpromo: "#FFD600",     // Yellow
        interaction: "#CC00FF",   // Magenta
        intro: "#00E5FF",         // Cyan
        outro: "#304FFE",         // Blue
        preview: "#00B0FF",       // Light Blue
        hook: "#A1887F",          // Brown
        music_offtopic: "#FF6D00",// Orange
        filler: "#9C27B0",        // Purple
        poi_highlight: "#FF1684"  // Pink (the colour SponsorBlock itself uses for the highlight)
    };

    var CATEGORY_KEYS = [];
    var CAT_INDEX = Object.create(null);   // category key -> bit number, for the seekbar mask
    var LABELS = Object.create(null);
    var FULL_ONLY = Object.create(null);   // categories that exist only as a whole-video label
    var ACTIONS = Object.create(null);
    var MODE_KEYS = Object.create(null);   // category key -> localStorage key of its mode
    var STORAGE_PREFIX = "yt.leanback.default::YOUTV_SPONSORBLOCK_";
    CATEGORIES.forEach(function (c, i) {
        CATEGORY_KEYS.push(c.key);
        CAT_INDEX[c.key] = i;
        LABELS[c.key] = c.labelKey;
        ACTIONS[c.key] = c.actionKey;
        if (c.fullOnly) FULL_ONLY[c.key] = true;
        MODE_KEYS[c.key] = STORAGE_PREFIX + c.key.toUpperCase() + "_MODE";
    });

    // 1. Feature: SponsorBlock skipping (1 setting per category in list, 3 options on its page: On, Prompt to skip, Off)
    var featureSettings = [
        { key: "prompt_all", titleKey: "sponsor.prompt_all.title", summaryKey: "sponsor.prompt_all.summary", default: false },
        { key: "hide_notice", titleKey: "sponsor.hide_notice.title", summaryKey: "sponsor.hide_notice.summary", default: false },
        { key: "mute_segments", titleKey: "sponsor.mute_segments.title", summaryKey: "sponsor.mute_segments.summary", default: true },
        { key: "full_labels", titleKey: "sponsor.full_labels.title", summaryKey: "sponsor.full_labels.summary", default: true },
        { key: "undo_skip", titleKey: "sponsor.undo_skip.title", summaryKey: "sponsor.undo_skip.summary", default: false }
    ];
    CATEGORIES.forEach(function (c) {
        featureSettings.push({ key: c.key, titleKey: c.titleKey, default: c.default });
    });

    var feature = youtv.feature({
        id: "sponsorblock",
        nameKey: "feature.sponsorblock.name",
        summaryKey: "feature.sponsorblock.summary",
        defaultEnabled: true,
        settings: featureSettings
    });
    if (!feature) return;

    // 2. Feature: SponsorBlock seekbar colors (Dedicated setting entry with per-category toggles)
    var seekbarSettings = [];
    CATEGORIES.forEach(function (c) {
        if (c.fullOnly) return;   // no segments to draw
        seekbarSettings.push({
            key: c.key + "_seekbar",
            titleKey: "sponsor." + c.key + ".seekbar.title",
            summaryKey: "sponsor." + c.key + ".seekbar.summary",
            default: c.default
        });
    });

    var seekbarFeature = youtv.feature({
        id: "sponsorblock-colors",
        nameKey: "feature.sponsorblock_colors.name",
        summaryKey: "feature.sponsorblock_colors.summary",
        defaultEnabled: true,
        settings: seekbarSettings
    });

    var videoId = null;
    var segments = [];      // { start, end, category, label, actionKey, skipped, prompted }
    var segVersion = 0;     // bumped whenever `segments` is replaced: the seekbar redraws only when it changes
    var fullCats = [];      // categories that label the whole video (the notice at the start of it)
    var fullShownId = null; // the video the notice was shown for
    var chapters = [];      // { start, end, title } by start, for the chapter titles
    var chapterIdx = -1;    // the chapter whose title was shown last (-1: none)
    var undoState = null;   // { seg, from, until, id }: an automatic skip that OK can still take back
    var UNDO_WINDOW_MS = 5000;
    var chapterHoldUntil = 0;   // the whole-video note was just shown: a chapter title waits until it is gone
    var hasMute = false;    // some segment of the list has to be muted, not skipped
    function setSegments(list) {
        releaseMute();      // another list (or none): a sound muted for the old one comes back
        segments = list;
        segVersion++;
        hasMute = false;
        for (var m = 0; m < list.length; m++) if (list[m].mute) { hasMute = true; break; }
    }

    // The tick asks every 400 ms; the address changes a few times per session.
    var VIDEO_ID_RE = /[?&#]v=([A-Za-z0-9_-]{11})/;
    var lastLocation = null, lastLocationId = null;
    function currentVideoId() {
        var loc = location.hash || location.search || "";
        if (loc !== lastLocation) {
            var match = VIDEO_ID_RE.exec(loc);
            lastLocation = loc;
            lastLocationId = match ? match[1] : null;
        }
        return lastLocationId;
    }

    // The stored mode, decoded once per distinct stored text (the storage itself is read on every call, a change
    // made in the settings hub takes effect on the next tick).
    var modeCache = Object.create(null);
    function storedMode(key) {
        try {
            var raw = localStorage.getItem(MODE_KEYS[key] || (STORAGE_PREFIX + key.toUpperCase() + "_MODE"));
            if (!raw) return null;
            var c = modeCache[key];
            if (!c || c.raw !== raw) {
                var mode = null;
                try {
                    mode = JSON.parse(raw);
                    // the storage of the app wraps strings as {"data": "..."}, the settings hub writes them bare
                    if (mode && typeof mode === "object" && typeof mode.data === "string") mode = mode.data;
                } catch (eParse) {}   // a damaged value is remembered too, not parsed every tick
                c = modeCache[key] = { raw: raw, mode: mode };
            }
            return c.mode;
        } catch (e) {}
        return null;
    }

    // 3 options per category: "skip" (automatic), "prompt" (manual overlay), "off" (disabled)
    function getCategoryMode(key) {
        if (!feature.enabled()) return "off";
        var globalPrompt = feature.settings.get("prompt_all");
        var rawMode = storedMode(key);
        if (rawMode === "off") return "off";
        if (rawMode === "prompt") return "prompt";
        if (rawMode === "skip") return globalPrompt ? "prompt" : "skip";
        if (!feature.settings.get(key)) return "off";
        return globalPrompt ? "prompt" : "skip";
    }

    // Keys of the categories that are skipped, prompted or drawn on the seekbar.
    function enabledKeys() {
        var keys = [];
        var barOn = !!(seekbarFeature && seekbarFeature.enabled());
        for (var i = 0; i < CATEGORY_KEYS.length; i++) {
            var key = CATEGORY_KEYS[i];
            if (FULL_ONLY[key]) {
                // only ever answers with a whole-video label: asked for when those labels are wanted
                if (fullOn() && getCategoryMode(key) !== "off") keys.push(key);
            } else if (getCategoryMode(key) !== "off" || (barOn && seekbarFeature.settings.get(key + "_seekbar"))) keys.push(key);
        }
        return keys;
    }

    // Short-lived, bounded cache, including 404s. Never share mutable skipped flags.
    var segmentCache = new Map();
    var CACHE_TTL = 5 * 60 * 1000;
    var MAX_CACHE = 50;
    function requestSegments(url, callback) {
        var cached = segmentCache.get(url);
        if (cached && Date.now() - cached.time < CACHE_TTL) {
            callback(cached.status, cached.body);
            return;
        }
        if (cached) segmentCache.delete(url);
        youtv.request(url, function (status, body) {
            if (status === 200 || status === 404) {
                if (!segmentCache.has(url) && segmentCache.size >= MAX_CACHE) {
                    segmentCache.delete(segmentCache.keys().next().value);
                }
                segmentCache.set(url, { time: Date.now(), status: status, body: body });
            }
            callback(status, body);
        });
    }

    // What the segments currently shown were requested for, so a change of the category settings (or a failed
    // request) can be noticed: the categories used to be read once per video and a failure was never retried.
    var loadedKey = "";
    var loadFailedAt = 0;
    var loadRetries = 0;
    var lastKeyCheckAt = 0;
    // What a request is for: the categories, and whether mute segments are asked for too.
    function requestKey(keys) {
        return keys.join(",") + (muteOn() ? "+mute" : "") + (fullOn() ? "+full" : "");
    }
    function categoriesKey() {
        return requestKey(enabledKeys());
    }

    var loadSeq = 0;
    function load(id) {
        var mySeq = ++loadSeq;
        setSegments([]);
        var keys = enabledKeys();
        var newKey = requestKey(keys);
        // Another set of categories is a new request with its own retries (the count belongs to what was asked).
        if (newKey !== loadedKey) loadRetries = 0;
        loadedKey = newKey;
        loadFailedAt = 0;
        fullCats = [];
        chapters = [];
        chapterIdx = -1;
        if (!keys.length) return;
        var url = "https://sponsor.ajay.app/api/skipSegments?videoID=" + id +
            "&categories=" + encodeURIComponent(JSON.stringify(keys));
        // Only a type other than "skip" is named: a mute segment (if wanted), a highlight (a "poi" segment).
        var types = ["skip"];
        if (muteOn()) types.push("mute");
        if (fullOn()) types.push("full");
        if (keys.indexOf(POI_CATEGORY) !== -1) types.push("poi");
        if (keys.indexOf(CHAPTER_CATEGORY) !== -1) types.push("chapter");
        if (types.length > 1) url += "&actionTypes=" + encodeURIComponent(JSON.stringify(types));
        requestSegments(url, function (status, body) {
            if (id !== videoId || mySeq !== loadSeq) return; // other video, or superseded by a newer load
            if (status !== 200) {
                if (status !== 404) {
                    youtv.report("sponsorblock: HTTP " + status + " for " + id);
                    loadFailedAt = Date.now(); // timeout / 5xx / 429: asked again below, at most twice
                }
                return;
            }
            var list;
            try { list = youtv.rawParse(body); } catch (e) { return; }
            if (!Array.isArray(list)) return;
            var found = [];
            var wantMute = muteOn();   // read once for the list; with the switch off a mute segment is no segment at all
            var wantFull = fullOn();
            var foundFull = [];
            var foundChapters = [];
            for (var i = 0; i < list.length; i++) {
                var s = list[i];
                if (!(s && Array.isArray(s.segment))) continue;
                var type = s.actionType || "skip";
                // A label for the whole video ("full"): no segment to skip, only a note that the video is that category.
                if (type === "full") {
                    if (wantFull && LABELS[s.category] && s.category !== POI_CATEGORY) foundFull.push(s.category);
                    continue;
                }
                // A chapter: only its title and range, never a segment to skip.
                if (s.category === CHAPTER_CATEGORY) {
                    var ch = type === "chapter" ? chapterOf(s) : null;
                    if (ch) foundChapters.push(ch);
                    continue;
                }
                if (FULL_ONLY[s.category]) continue;   // not a category with segments
                var isPoi = type === "poi" && s.category === POI_CATEGORY && typeof s.segment[0] === "number" && isFinite(s.segment[0]) && s.segment[0] > 0;
                var isMute = type === "mute" && wantMute && typeof s.segment[0] === "number" && typeof s.segment[1] === "number" && s.segment[1] > s.segment[0];
                if (!isPoi && !isMute && !(type === "skip" && s.segment[1] > s.segment[0])) continue;
                found.push({
                    start: s.segment[0],
                    end: isPoi ? s.segment[0] : s.segment[1],
                    poi: isPoi,
                    mute: isMute,
                    category: s.category,
                    label: LABELS[s.category] || s.category,
                    actionKey: ACTIONS[s.category] || "sponsor.prompt.action",
                    skipped: false,
                    prompted: false
                });
            }
            setSegments(found);
            fullCats = foundFull;
            foundChapters.sort(function (a, b) { return a.start - b.start; });
            chapters = foundChapters;
            youtv.report("sponsorblock: " + segments.length + " segment(s) for " + id);
            updateSeekbarMarkers(feature.enabled(), !!(seekbarFeature && seekbarFeature.enabled()));
        });
    }

    // ---- notices, prompts and seekbar styles --------------------------------------------------
    try {
        var sheet = new CSSStyleSheet();
        sheet.replaceSync(
            ".birdy-skip-notice, .farotv-skip-notice," +
            ".birdy-skip-prompt, .farotv-skip-prompt {" +
            " position: fixed; right: 4.5rem; bottom: 9.5rem; z-index: 2147483647;" +
            " display: inline-flex; align-items: center; justify-content: center;" +
            " padding: 0.7rem 1.6rem; border-radius: 9999px;" +
            " background: rgba(15, 15, 15, 0.84);" +  // no backdrop blur: it forces a re-blur of the playing video every frame
            " border: 1px solid rgba(255, 255, 255, 0.18); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);" +
            " color: #ffffff; font: 500 1.4rem Roboto, 'YouTube Sans', Arial, sans-serif;" +
            " opacity: 0; transform: translateY(0.8rem); transition: opacity 250ms ease, transform 250ms ease;" +
            " pointer-events: none; cursor: pointer; }" +
            ".birdy-skip-notice.show, .farotv-skip-notice.show," +
            ".birdy-skip-prompt.show, .farotv-skip-prompt.show { opacity: 1; transform: translateY(0); pointer-events: auto; }" +
            ".birdy-in-player { position: absolute !important; z-index: 60 !important; right: 3.5% !important; bottom: 18% !important; left: auto !important; }" +
            "[dir='rtl'].birdy-in-player { right: auto !important; left: 3.5% !important; }" +
            "[dir='rtl'] .birdy-skip-notice, [dir='rtl'] .farotv-skip-notice," +
            "[dir='rtl'] .birdy-skip-prompt, [dir='rtl'] .farotv-skip-prompt { right: auto; left: 4.5rem; }" +
            ".birdy-skip-notice b, .farotv-skip-notice b { color: #ffffff; font-weight: 500; margin-left: 0.3rem; }" +
            ".birdy-skip-notice i, .farotv-skip-notice i { font-style: normal; opacity: 0.7; margin-left: 0.8rem; }" +
            "[dir='rtl'] .birdy-skip-notice i, [dir='rtl'] .farotv-skip-notice i { margin-left: 0; margin-right: 0.8rem; }" +
            ".birdy-skip-icon { width: 1.4rem; height: 1.4rem; fill: #ffffff; margin-left: 0.6rem; vertical-align: middle; flex-shrink: 0; }" +
            "[dir='rtl'] .birdy-skip-icon { margin-left: 0; margin-right: 0.6rem; transform: scaleX(-1); }");
        document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
    } catch (e) {}

    var sbBarSheet = null;
    try {
        if (typeof CSSStyleSheet === "function" && document && document.adoptedStyleSheets) {
            sbBarSheet = new CSSStyleSheet();
            document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sbBarSheet]);
        }
    } catch (e) {}

    function createSkipIcon() {
        if (!document) return null;
        if (typeof document.createElementNS === "function") {
            try {
                var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                if (svg && svg.setAttribute) {
                    svg.setAttribute("viewBox", "0 0 24 24");
                    svg.setAttribute("class", "birdy-skip-icon");
                }
                var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
                if (path && path.setAttribute) {
                    path.setAttribute("d", "M5 4v16l12-8zm13 0v16h2V4z");
                }
                if (svg && svg.appendChild && path) svg.appendChild(path);
                return svg;
            } catch (e) {}
        }
        if (typeof document.createElement === "function") {
            try {
                var span = document.createElement("span");
                span.className = "birdy-skip-icon";
                return span;
            } catch (e) {}
        }
        return null;
    }

    function getPlayerMount() {
        if (!document) return null;
        try {
            if (typeof document.getElementById === "function") {
                var mp = document.getElementById("movie_player");
                if (mp && typeof mp.appendChild === "function") return mp;
            }
            if (typeof document.querySelector === "function") {
                var hp = document.querySelector(".html5-video-player");
                if (hp && typeof hp.appendChild === "function") return hp;
                var v = document.querySelector("video");
                if (v && v.parentElement && typeof v.parentElement.appendChild === "function") return v.parentElement;
            }
        } catch (e) {}
        return document.body || null;
    }

    function mountOverlay(el) {
        var mount = getPlayerMount();
        if (!mount) return false;
        var inPlayer = mount !== document.body;
        if (el.parentNode !== mount) {
            mount.appendChild(el);
        }
        if (el.classList) {
            el.classList.toggle("birdy-in-player", inPlayer);
        }
        return inPlayer;
    }

    // Feedback notice: identical sleek dark pill design
    var notice = null;
    var noticeTimer = null;
    function textDirection() {
        var i18n = window.farotvI18n;
        return i18n && typeof i18n.direction === "function" ? i18n.direction() : "ltr";
    }

    // undoHint: "OK - undo" is offered (the pill stays a little longer, see armUndo).
    // rawLabel: the text is not a key of the texts (a chapter title from the community): shown as it is.
    function showNotice(label, prefixKey, undoHint, rawLabel) {
        if (!undoHint) clearUndo();   // another note replaces the one with the hint: nothing invisible stays armed
        if (!document.body) return;
        // "Hide the skip notice": the jump itself is unchanged, only the pill is left out (one already up goes away).
        if (feature.settings.get("hide_notice")) {
            if (notice) {
                clearTimeout(noticeTimer);
                notice.className = "birdy-skip-notice farotv-skip-notice";
            }
            return;
        }
        if (!notice) {
            notice = document.createElement("div");
            notice.className = "birdy-skip-notice farotv-skip-notice";
        }
        var inPlayer = mountOverlay(notice);
        notice.dir = textDirection();
        notice.textContent = "";

        var prefixSpan = document.createElement("span");
        prefixSpan.textContent = youtv.t(prefixKey || "sponsor.skipped");
        notice.appendChild(prefixSpan);

        var labelSpan = document.createElement("b");
        labelSpan.textContent = rawLabel ? label : youtv.t(label);
        notice.appendChild(labelSpan);

        if (undoHint) {
            var hintSpan = document.createElement("i");
            hintSpan.textContent = youtv.t("sponsor.undo.hint");
            notice.appendChild(hintSpan);
        }

        var icon = createSkipIcon();
        if (icon && notice.appendChild) notice.appendChild(icon);

        notice.className = "birdy-skip-notice farotv-skip-notice show" + (inPlayer ? " birdy-in-player" : "");
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(function () {
            notice.className = "birdy-skip-notice farotv-skip-notice";
        }, undoHint ? UNDO_WINDOW_MS : 2500);
    }

    // ---- mute: the sound is off while the playhead is inside a segment of type "mute" ----------------
    var muteActive = false;     // the sound is off because of a segment
    var mutedByUs = false;      // ... and it was on before: only then it is turned on again (never override the viewer)
    var muteVideoEl = null;
    function muteOn() { return feature.settings.get("mute_segments") !== false; }
    function fullOn() { return feature.settings.get("full_labels") !== false; }
    function releaseMute() {
        if (!muteActive) return;
        var v = muteVideoEl;
        muteActive = false;
        muteVideoEl = null;
        try { if (mutedByUs && v && v.muted) v.muted = false; } catch (e) {}
        mutedByUs = false;
    }
    // The segment to be muted at time t: a category in "skip" mode mutes by itself, one in "prompt" mode after OK.
    function updateMute(video, t) {
        var want = null;
        if (muteOn()) {
            for (var i = 0; i < segments.length; i++) {
                var s = segments[i];
                if (!s.mute || t < s.start || t >= s.end) continue;
                var mode = modeOf(s.category);
                if (mode === "skip" || (mode === "prompt" && s.muteAccepted)) { want = s; break; }
            }
        }
        if (!want) { releaseMute(); return; }
        if (muteActive) {
            // the viewer turned the sound on inside the segment: what is off afterwards is their doing, not ours
            if (mutedByUs && !video.muted) mutedByUs = false;
            return;
        }
        muteActive = true;
        muteVideoEl = video;
        mutedByUs = !video.muted;
        if (mutedByUs) video.muted = true;
        if (!undoState) showNotice(want.label, "sponsor.muted");   // not over the undo hint: the sound is off all the same
        youtv.report("sponsorblock: muted " + want.label + " " + want.start.toFixed(1) + "-" + want.end.toFixed(1));
    }

    // { start, end, title } of a "chapter" item of the list, or null when it is no usable chapter.
    function chapterOf(s) {
        var a = s.segment[0], b = s.segment[1];
        if (typeof a !== "number" || typeof b !== "number" || !isFinite(a) || !isFinite(b) || a < 0 || !(b > a)) return null;
        var title = typeof s.description === "string" ? s.description.replace(/\s+/g, " ").trim() : "";
        if (!title) return null;
        if (title.length > CHAPTER_TITLE_MAX) {
            title = title.slice(0, CHAPTER_TITLE_MAX - 1);
            var lastUnit = title.charCodeAt(title.length - 1);
            if (lastUnit >= 0xD800 && lastUnit <= 0xDBFF) title = title.slice(0, -1);   // not half of an emoji
            title += "\u2026";
        }
        return { start: a, end: b, title: title };
    }

    // The player still shows the video that was on before the address changed?
    function playerIsOtherVideo() {
        var player = typeof document.getElementById === "function" ? document.getElementById("movie_player") : null;
        var data = player && typeof player.getVideoData === "function" ? player.getVideoData() : null;
        return !!(data && data.video_id && data.video_id !== videoId);
    }

    // The title of the chapter that playback is in, once each time a chapter is entered (playing a chapter, or a jump into one).
    function showChapterTitle() {
        var v = findVideo();
        if (!v || v.paused || !isFinite(v.duration)) return;
        if (undoState || Date.now() < chapterHoldUntil) return;   // the undo hint / the whole-video note is up: later
        if (modeOf(CHAPTER_CATEGORY) === "off" || playerIsOtherVideo()) return;
        var t = v.currentTime, idx = -1;
        for (var i = 0; i < chapters.length; i++) {
            if (chapters[i].start <= t && t < chapters[i].end) { idx = i; break; }
        }
        if (idx === chapterIdx) return;
        chapterIdx = idx;
        if (idx < 0) return;
        showNotice(chapters[idx].title, "sponsor.chapter", false, true);
        youtv.report("sponsorblock: chapter " + (idx + 1) + "/" + chapters.length + " for " + videoId);
    }

    // The note for a video that is labelled as a whole ("Whole video: sponsor"): once per video, when it plays, for the
    // first category that is not switched off.
    function showFullLabel() {
        var v = findVideo();
        if (!v || v.paused || !isFinite(v.duration)) return;
        if (undoState || playerIsOtherVideo()) return;   // the undo hint is up / still the previous video: later
        for (var i = 0; i < fullCats.length; i++) {
            if (modeOf(fullCats[i]) === "off") continue;
            fullShownId = videoId;
            chapterHoldUntil = Date.now() + 2600;
            showNotice(LABELS[fullCats[i]], "sponsor.full");
            youtv.report("sponsorblock: full-video label " + fullCats[i] + " for " + videoId);
            return;
        }
    }

    // Undo: after an automatic skip, OK within UNDO_WINDOW_MS jumps back to where the skip started; that segment is not
    // skipped again. Only with the setting on and the notice (which carries the hint) not hidden. A prompt on screen
    // owns OK, and a player control that has the focus keeps it.
    function undoOn() { return !!feature.settings.get("undo_skip") && !feature.settings.get("hide_notice"); }

    function clearUndo() {
        if (!undoState) return;
        undoState = null;
        window.removeEventListener("keydown", onUndoKeyDown, true);
    }

    function armUndo(seg, from) {
        clearUndo();
        undoState = { seg: seg, from: from, until: Date.now() + UNDO_WINDOW_MS, id: videoId };
        window.addEventListener("keydown", onUndoKeyDown, true);
    }

    function onUndoKeyDown(e) {
        if (!undoState) return;
        if (Date.now() >= undoState.until || undoState.id !== currentVideoId() || !undoOn()) { clearUndo(); return; }   // the address, not the last tick's video: the tick may not have seen a change yet
        if (isPromptShowing() || !isVideoPlayerFocused()) return;
        var code = e.keyCode || e.which;
        if (!(code === 13 || code === 23 || e.key === "Enter" || e.key === "Select")) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        var u = undoState;
        clearUndo();
        var video = findVideo();
        if (!video || !isFinite(video.duration)) return;
        u.seg.skipped = true;   // inside the segment now: it stays as it is
        u.seg.undone = true;    // and the viewer said no: not jumped over again in this video, whatever is rewound
        video.currentTime = u.from;
        showNotice(u.seg.label, "sponsor.undone");
        youtv.report("sponsorblock: undid the skip of " + u.seg.label + " " + u.seg.start.toFixed(1) + "-" + u.seg.end.toFixed(1));
    }

    // Manual Skip Prompt: sleek dark pill with "Skip sponsor |>" shown for the entire segment
    var prompt = null;
    var activePromptSegment = null;

    function isPromptShowing() {
        return prompt && prompt.className.indexOf("show") !== -1;
    }

    function hidePrompt() {
        if (!prompt) return;
        prompt.className = "birdy-skip-prompt farotv-skip-prompt";
        activePromptSegment = null;
        window.removeEventListener("keydown", onPromptKeyDown, true);
    }

    function isVideoPlayerFocused() {
        if (typeof document === "undefined") return true;
        try {
            var hub = document.getElementById("birdytv-settings-hub");
            if (hub && hub.style && hub.style.display !== "none") return false;
            // The settings screen of today is .birdy-yt-screen, it has no such id.
            if (window.birdyTvSettingsHub && typeof window.birdyTvSettingsHub.isOpen === "function" && window.birdyTvSettingsHub.isOpen()) return false;
            var speedDrawer = document.getElementById("birdy-custom-speed-drawer");
            if (speedDrawer && speedDrawer.style && speedDrawer.style.display !== "none") return false;

            var active = document.activeElement;
            if (active && active !== document.body && active !== document.documentElement) {
                if (active.closest) {
                    if (active.closest("#birdytv-settings-hub, #birdy-custom-speed-drawer, ytlr-popup-container, [role='dialog'], [role='menu'], [role='menuitem'], ytlr-transport-controls-renderer, ytlr-progress-bar, .ytlr-progress-bar, ytlr-button-renderer, [role='button'], [role='slider'], button")) {
                        return false;
                    }
                }
                var tag = (active.tagName || "").toUpperCase();
                if (tag === "BUTTON" || tag === "INPUT" || tag === "A") return false;
            }

            var bar = findProgressBar();
            if (bar && getBarVisibilityAndOpacity(bar) > 0.15) return false;
        } catch (e) {}
        return true;
    }

    // Jumps to the end of a segment chosen from the prompt (OK on the remote, or a click).
    function skipPromptTarget(target, logIt) {
        var video = findVideo();
        if (target.mute) {
            // OK on a mute prompt: the sound goes off until the segment ends
            if (video) {
                target.skipped = true;
                target.muteAccepted = true;
                updateMute(video, video.currentTime);
                if (logIt) youtv.report("sponsorblock: prompt-muted " + target.label + " " + target.start.toFixed(1) + "-" + target.end.toFixed(1));
            }
            return;
        }
        if (video && isFinite(video.duration)) {
            target.skipped = true;
            video.currentTime = Math.min(target.end, video.duration - 0.1);
            showNotice(target.label);
            if (logIt) youtv.report("sponsorblock: prompt-skipped " + target.label + " " + target.start.toFixed(1) + "-" + target.end.toFixed(1));
        }
    }

    function onPromptKeyDown(e) {
        if (!isPromptShowing() || !activePromptSegment) return;
        if (!isVideoPlayerFocused()) return;
        var code = e.keyCode || e.which;
        if (code === 13 || code === 23 || e.key === "Enter" || e.key === "Select") {
            e.preventDefault();
            e.stopPropagation();
            if (e.stopImmediatePropagation) e.stopImmediatePropagation();
            var target = activePromptSegment;
            hidePrompt();
            skipPromptTarget(target, true);
        }
    }

    function updatePromptView() {
        if (!prompt || !activePromptSegment) return;
        prompt.textContent = "";

        var actionText = youtv.t(activePromptSegment.actionKey);
        if (activePromptSegment.mute) {
            actionText = youtv.t("sponsor.mute.action") + youtv.t(activePromptSegment.label);
        } else if (!actionText || actionText === activePromptSegment.actionKey) {
            actionText = youtv.t("sponsor.prompt.action") + youtv.t(activePromptSegment.label);
        }

        var textSpan = document.createElement("span");
        textSpan.textContent = actionText;
        prompt.appendChild(textSpan);

        var icon = createSkipIcon();
        if (icon && prompt.appendChild) prompt.appendChild(icon);
    }

    function syncPromptPosition() {
        if (!prompt || !isPromptShowing()) return;
        try {
            var inPlayer = mountOverlay(prompt);
            if (inPlayer) {
                prompt.style.left = "";
                prompt.style.right = "";
                prompt.style.bottom = "";
                prompt.style.zIndex = "";
                return;
            }
            var focused = isVideoPlayerFocused();
            prompt.style.zIndex = focused ? "2147483647" : "1";
        } catch (e) {}
    }

    function showPrompt(s) {
        if (!document.body) return;
        if (!prompt) {
            prompt = document.createElement("div");
            prompt.className = "birdy-skip-prompt farotv-skip-prompt";
            prompt.onclick = function () {
                if (!activePromptSegment) return;
                var target = activePromptSegment;
                hidePrompt();
                skipPromptTarget(target, false);
            };
        }
        var inPlayer = mountOverlay(prompt);

        activePromptSegment = s;
        if (s) {
            s.promptShownAt = Date.now();
            s.promptTimedOut = false;
        }
        prompt.dir = textDirection();

        updatePromptView();
        prompt.className = "birdy-skip-prompt farotv-skip-prompt show" + (inPlayer ? " birdy-in-player" : "");
        syncPromptPosition();

        window.removeEventListener("keydown", onPromptKeyDown, true);
        window.addEventListener("keydown", onPromptKeyDown, true);
    }

    // ---- seekbar colored markers (attached directly to native timeline via CSS) ----------------
    // Uses a CSS pseudo-element + :root CSS variable (--birdy-sb-gradient) on the native progress
    // bar track itself, so Incremental DOM never deletes it on 1-second playhead ticks (zero
    // flashing) and it tracks focus/unfocus/fade/scrub animations at 60fps in the GPU.
    var lastMarkersKey = "";
    var lastBarSelector = "";
    var lastBarTop = 0, lastBarBottom = 0;
    var barGaps = [], barGapsKey = "";     // dividers between chapters, percent of the bar: the gradient is cut there
    // What the gradient on the seekbar was built for (video, rounded duration, segments, categories drawn): while
    // it is the same, the tick does not rebuild the key and the gradient.
    var drawnVideoId = null, drawnDuration = -1, drawnVersion = -1, drawnMask = -1;
    var gradientSet = false;

    // The bar is looked up with attribute selectors that scan the whole page. A bar that is there is trusted for
    // BAR_RECHECK_MS (until it leaves the page); a missing one (controls hidden, the usual state) is looked for
    // every BAR_MISS_MS, or right away after a key press or a focus change, which is what shows the controls.
    var BAR_RECHECK_MS = 2000;
    var BAR_MISS_MS = 1000;
    var cachedBar = null, barCheckedAt = 0, nextBarSearchAt = 0, remeasureAt = 0;
    function currentBar(now) {
        if (cachedBar && cachedBar.isConnected !== false && now - barCheckedAt < BAR_RECHECK_MS) return cachedBar;
        if (!cachedBar && now < nextBarSearchAt) return null;
        cachedBar = findProgressBar();
        barCheckedAt = now;
        nextBarSearchAt = cachedBar ? 0 : now + BAR_MISS_MS;
        return cachedBar;
    }

    // The bar grows when it is focused or scrubbed (the carousel of previews opens above it). A track is never
    // thicker than this: anything taller is a container (the player bar with its carousel), and the strip drawn on
    // it covered the whole carousel as one green square instead of lying on the bar.
    var MAX_BAR_HEIGHT = 40;

    // Where the visible line lies inside the element the strip is attached to. The element is not always the line:
    // on a chapter track its box was taller than the white line on top and ended a little above it at the bottom, so
    // the strip (top: 0, bottom: 0) stuck out above and left the bottom of the line, and the dark chapter divider,
    // uncovered. The line is the thinnest wide element inside the bar (the chapter pieces, the fill), the same one
    // the eye follows; the strip is moved by the difference. Without such an element, or when it is the bar itself,
    // both are 0 and nothing changes. One measurement per rule check (BAR_RECHECK_MS and after a key press), not per tick.
    var MAX_LINE_SHIFT_PX = 10;
    function round2(n) { return Math.round(n * 2) / 2; }

    // The dividers between the chapters of the track, as [from, to] in percent of the bar's width: the holes between
    // the chapter pieces (wide-enough elements of the thickness of a track). The strip is cut there, so a segment
    // never paints over a divider and hides it. A piece as wide as the whole bar is a background, not a chapter; a
    // hole is a divider only when it is a few pixels wide.
    // The cut is a little wider than the hole on both sides: the edge of a colour that ends exactly at the edge of a
    // divider is blurred by the screen and showed as a thin coloured line on the divider.
    var MIN_DIVIDER_PX = 1, MAX_DIVIDER_PX = 24, MIN_PIECE_PX = 6, DIVIDER_MARGIN_PX = 1;
    function chapterGaps(kids, br) {
        var out = [];
        if (!isFinite(br.left) || !isFinite(br.right) || !(br.right - br.left > 50)) return out;
        var w = br.right - br.left, spans = [];
        for (var i = 0; i < kids.length; i++) {
            var r = kids[i].getBoundingClientRect();
            if (!r || !(r.height >= 2) || r.height > MAX_BAR_HEIGHT || !isFinite(r.left) || !isFinite(r.right)) continue;
            if (r.right - r.left < MIN_PIECE_PX || r.right - r.left > w * 0.97) continue;
            spans.push(r.left < r.right ? [r.left, r.right] : null);
        }
        spans = spans.filter(Boolean).sort(function (a, b) { return a[0] - b[0]; });
        if (spans.length < 2) return out;
        var end = spans[0][1];
        for (var j = 1; j < spans.length; j++) {
            var sp = spans[j];
            var hole = sp[0] - end;
            if (hole >= MIN_DIVIDER_PX && hole <= MAX_DIVIDER_PX) {
                out.push([Math.round((end - DIVIDER_MARGIN_PX - br.left) / w * 10000) / 100,
                    Math.round((sp[0] + DIVIDER_MARGIN_PX - br.left) / w * 10000) / 100]);
            }
            if (sp[1] > end) end = sp[1];
        }
        return out;
    }
    function measureLineInset(bar) {
        try {
            if (!bar || typeof bar.getBoundingClientRect !== "function" || typeof bar.querySelectorAll !== "function") return null;
            var br = bar.getBoundingClientRect();
            if (!br || !(br.height >= 2) || !isFinite(br.top) || !isFinite(br.bottom)) return null;
            var kids = bar.querySelectorAll("*");
            var best = null;
            for (var i = 0; i < kids.length; i++) {
                var r = kids[i].getBoundingClientRect();
                if (!r || !(r.height >= 2) || r.height > MAX_BAR_HEIGHT || r.width < r.height * 2) continue;
                if (!best || r.height < best.height) best = r;
            }
            var gaps = chapterGaps(kids, br);
            if (!best) return { top: 0, bottom: 0, gaps: gaps };
            var t = round2(best.top - br.top), b = round2(br.bottom - best.bottom);
            if (Math.abs(t) > MAX_LINE_SHIFT_PX || Math.abs(b) > MAX_LINE_SHIFT_PX) return { top: 0, bottom: 0, gaps: gaps };
            return { top: t, bottom: b, gaps: gaps };
        } catch (e) {}
        return null;
    }

    // The thin track found last time: the app grows the bar and opens the carousel above it, it does not replace it.
    var lastThinBar = null;
    function isThinTrack(el, width) {
        if (!el || typeof el.getBoundingClientRect !== "function") return false;
        var r = el.getBoundingClientRect();
        return !!r && r.width >= width * 0.85 && r.height >= 2 && r.height <= MAX_BAR_HEIGHT;
    }
    // Not of a track's thickness: hidden (the carousel while closed), or a container (the carousel open).
    function tallElement(el) {
        if (!el || typeof el.getBoundingClientRect !== "function") return false;
        var r = el.getBoundingClientRect();
        return !!r && (r.height < 2 || r.height > MAX_BAR_HEIGHT);
    }
    // The track inside the tall player bar (previews open): the one found before while the bar was thin; else the
    // lowest thin element that has no text in it (the carousel's hint line is thin and wide as well, and lies above).
    function trackInTallBar(multi, mRect) {
        if (lastThinBar && lastThinBar.isConnected !== false && typeof multi.contains === "function" &&
            multi.contains(lastThinBar) && isThinTrack(lastThinBar, mRect.width)) return lastThinBar;
        if (typeof multi.querySelectorAll !== "function") return null;
        var inside = multi.querySelectorAll("*"), best = null, bestBottom = -1;
        for (var q = 0; q < inside.length; q++) {
            var qe = inside[q];
            if (!isThinTrack(qe, mRect.width) || /\S/.test(qe.textContent || "")) continue;
            var bottom = qe.getBoundingClientRect().bottom;
            if (bottom >= bestBottom - 0.5) { best = qe; bestBottom = bottom; }
        }
        return best;
    }

    // A track has no words in it (the time labels are digits and colons). The carousel's hint line "press up for
    // episodes" is a thin, wide element with words, and the strip lay on it when the lookup took it for the track.
    var WORD_RE = /[^\s\d:.,\/\-]/;
    function hasWords(el) { return !!el && WORD_RE.test(el.textContent || ""); }
    function thinNow(el) {
        if (!el || typeof el.getBoundingClientRect !== "function") return false;
        var r = el.getBoundingClientRect();
        return !!r && r.width > 10 && r.height >= 2 && r.height <= MAX_BAR_HEIGHT;
    }
    function findProgressBar() {
        var found = findProgressBarNow();
        var ok = thinNow(found) && !hasWords(found);
        if (ok) { lastThinBar = found; return found; }
        // What was found is not a track (a line of text, a container, something hidden): the thin track seen before
        // is still on the page while the carousel is open, the app does not replace it.
        if (found !== lastThinBar && lastThinBar && lastThinBar.isConnected !== false && thinNow(lastThinBar) &&
            !hasWords(lastThinBar)) return lastThinBar;
        return found;
    }

    function findProgressBarNow() {
        if (!document || typeof document.querySelector !== "function") return null;
        // 1. Prefer the inner visual bar track (avoids outer wrapper padding offset)
        var inner = document.querySelector(".ytlr-multi-markers-player-bar-renderer-bar") ||
                    document.querySelector(".progress-bar-line") ||
                    document.querySelector(".ytp-progress-bar");
        if (inner && inner.tagName !== "VIDEO" && typeof inner.querySelector === "function") return inner;

        var multi = document.querySelector("ytlr-multi-markers-player-bar-renderer") ||
                    document.querySelector("[idomkey='multi-markers-player-bar']") ||
                    document.querySelector("[idomkey='player-bar']") ||
                    document.querySelector(".ytp-progress-bar-container");
        if (multi && multi.tagName !== "VIDEO" && typeof multi.getBoundingClientRect === "function") {
            var mRect = multi.getBoundingClientRect();
            if (multi.children && mRect && mRect.width > 0) {
                if (mRect.height > MAX_BAR_HEIGHT) {
                    // Tall (the carousel is open): the track is somewhere inside it.
                    var inTall = trackInTallBar(multi, mRect);
                    if (inTall) return inTall;
                } else {
                    for (var m = 0; m < multi.children.length; m++) {
                        var mc = multi.children[m];
                        if (!mc || typeof mc.getBoundingClientRect !== "function") continue;
                        if (hasWords(mc)) continue;
                        var mcRect = mc.getBoundingClientRect();
                        if (mcRect && mcRect.width >= mRect.width * 0.85 && mcRect.height >= 2 && mcRect.height <= MAX_BAR_HEIGHT) {
                            return mc;
                        }
                    }
                }
            }
            if (!multi.getBoundingClientRect || multi.getBoundingClientRect().height <= MAX_BAR_HEIGHT) return multi;
        }

        // 2. Look inside ytlr-progress-bar for the middle child (between current time and duration labels)
        var pb = document.querySelector("ytlr-progress-bar, .ytlr-progress-bar");
        if (pb && pb.children && pb.children.length >= 2) {
            for (var i = 0; i < pb.children.length; i++) {
                var child = pb.children[i];
                if (child.className && String(child.className).indexOf("birdy-sb") !== -1) continue;
                var text = (child.textContent || "").trim();
                if (text.indexOf(":") === -1 && !hasWords(child)) {
                    var track = child.querySelector ? (child.querySelector("[idomkey='progress-bar'], [idomkey='slider'], [class*='bar'], [class*='marker']") || child) : child;
                    if (track && track.tagName !== "VIDEO" && !tallElement(track)) return track;
                }
            }
        }

        var allPb = document.querySelectorAll ? document.querySelectorAll("[idomkey='progress-bar']") : null;
        if (allPb && allPb.length) {
            // Prefer the innermost thin bar track (not the tall outer ytlr-progress-bar wrapper)
            var best = null;
            for (var p = allPb.length - 1; p >= 0; p--) {
                var cand = allPb[p];
                if (!cand || cand.tagName === "VIDEO" || hasWords(cand)) continue;
                var cr = typeof cand.getBoundingClientRect === "function" ? cand.getBoundingClientRect() : null;
                if (cr && cr.width > 10 && cr.height >= 2 && cr.height <= MAX_BAR_HEIGHT) return cand;
                if (!best) best = cand;
            }
            if (best) return best;
        }
        return null;
    }

    function clearSeekbarMarkers() {
        lastMarkersKey = "";
        drawnVersion = -1;
        if (!gradientSet) return;
        gradientSet = false;
        try {
            if (document && document.documentElement && document.documentElement.style) {
                document.documentElement.style.removeProperty("--birdy-sb-gradient");
            }
        } catch (e) {}
    }

    function getBarVisibilityAndOpacity(bar) {
        if (!bar || (bar.isConnected === false)) return 0;
        var opacity = 1;
        var cur = bar;
        try {
            for (var i = 0; i < 8 && cur && cur !== document.body && cur !== document.documentElement; i++) {
                if (window.getComputedStyle) {
                    var cs = window.getComputedStyle(cur);
                    if (cs) {
                        if (cs.display === "none" || cs.visibility === "hidden") return 0;
                        var op = parseFloat(cs.opacity);
                        if (!isNaN(op)) {
                            opacity *= op;
                            if (opacity <= 0.02) return 0;
                        }
                    }
                }
                cur = cur.parentElement;
            }
        } catch (e) {}
        return opacity;
    }

    var KNOWN_BAR_SELECTORS = [
        ".ytlr-multi-markers-player-bar-renderer-bar",
        ".progress-bar-line",
        ".ytp-progress-bar",
        "ytlr-multi-markers-player-bar-renderer",
        "[idomkey='multi-markers-player-bar']",
        "[idomkey='player-bar']",
        "[idomkey='progress-bar']"
    ];

    function getNativeBarSelector(bar) {
        if (!bar) return "";
        try {
            var tag = (bar.tagName || "div").toLowerCase();
            var sel = "";
            if (typeof bar.matches === "function") {
                for (var i = 0; i < KNOWN_BAR_SELECTORS.length; i++) {
                    if (bar.matches(KNOWN_BAR_SELECTORS[i])) {
                        sel = KNOWN_BAR_SELECTORS[i];
                        break;
                    }
                }
            }
            if (!sel) {
                var idom = typeof bar.getAttribute === "function" ? bar.getAttribute("idomkey") : "";
                sel = tag;
                if (idom && /^[A-Za-z0-9_-]+$/.test(idom)) {
                    sel = tag + "[idomkey='" + idom + "']";
                } else if (bar.classList && bar.classList.length) {
                    for (var c = 0; c < bar.classList.length; c++) {
                        var cls = bar.classList[c];
                        if (cls && !/^birdy-/.test(cls) && !/focus|active|hover|scrub/i.test(cls) && /^[A-Za-z0-9_-]+$/.test(cls)) {
                            sel += "." + cls;
                            break;
                        }
                    }
                }
            }
            // If selector matches multiple nested elements (e.g. 2 or 3 nested [idomkey='progress-bar']),
            // keep qualifying with ancestor selectors until it matches ONLY the innermost bar track.
            if (sel && document && typeof document.querySelectorAll === "function") {
                var baseSel = sel;
                var curNode = bar;
                var guard = 0;
                while (guard++ < 5 && document.querySelectorAll(sel).length > 1) {
                    var anc = curNode && curNode.parentElement && curNode.parentElement.closest
                        ? curNode.parentElement.closest(baseSel)
                        : null;
                    if (anc && anc !== curNode) {
                        sel = baseSel + " " + sel;
                        curNode = anc;
                    } else if (sel.charAt(0) === "[" || sel.charAt(0) === ".") {
                        sel = tag + sel;
                        break;
                    } else {
                        break;
                    }
                }
            }
            return sel;
        } catch (e) {}
        return "";
    }

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        // The bar grows when it gets the focus: the line is measured again once it has grown.
        var onBarFocus = function () {
            nextBarSearchAt = 0;
            remeasureAt = Date.now() + 300;
        };
        window.addEventListener("focusin", onBarFocus, true);
        window.addEventListener("focusout", onBarFocus, true);
        window.addEventListener("keydown", function () {
            nextBarSearchAt = 0;
            remeasureAt = Date.now() + 300;
        }, true);
    }

    // The selector is worked out with a page-wide query; for the same bar it is checked every BAR_RECHECK_MS.
    var ruleBar = null, ruleCheckedAt = 0;
    function ensureBarRule(bar, now) {
        if (!sbBarSheet || !bar) return;
        if (bar === ruleBar && now - ruleCheckedAt < BAR_RECHECK_MS && !(remeasureAt && now >= remeasureAt)) return;
        remeasureAt = 0;
        ruleBar = bar;
        ruleCheckedAt = now;
        var sel = getNativeBarSelector(bar);
        var inset = measureLineInset(bar);
        if (!sel) return;
        if (!inset) {
            // not measurable now (hidden): keep what was written, or the whole element at the first rule
            if (sel === lastBarSelector) return;
            inset = { top: lastBarTop, bottom: lastBarBottom, gaps: null };
        }
        var gapsKey = inset.gaps ? inset.gaps.join(";") : barGapsKey;
        if (gapsKey !== barGapsKey) {
            barGapsKey = gapsKey;
            barGaps = inset.gaps || barGaps;
            drawnVersion = -1;       // the gradient is cut at other places now
        }
        if (sel === lastBarSelector && inset.top === lastBarTop && inset.bottom === lastBarBottom) return;
        var pseudo = "::after";
        try {
            if (window.getComputedStyle) {
                var afterContent = window.getComputedStyle(bar, "::after").content;
                if (afterContent && afterContent !== "none" && afterContent !== "normal" && afterContent !== "\"\"" && afterContent !== "''") {
                    pseudo = "::before";
                }
            }
        } catch (e) {}
        try {
            // The strip covers the whole thickness of the track (it used to be a 6 px line below the middle until the
            // bar was focused, which left the track's edge showing above and below it). A track is never thicker than
            // MAX_BAR_HEIGHT (see findProgressBar), so this cannot become a block over the carousel.
            // The strip is laid out against the bar, so a static bar is made positioned; one the app positions itself
            // (absolute, as the track can be) keeps its own position: relative would move it out of its place.
            var barPos = "static";
            try { barPos = (window.getComputedStyle && window.getComputedStyle(bar).position) || "static"; } catch (eP) {}
            sbBarSheet.replaceSync(
                (barPos === "static" ? sel + " { position: relative !important; }\n" : "") +
                sel + pseudo + " { content: '' !important; position: absolute !important; left: 0 !important; right: 0 !important;" +
                " top: " + inset.top + "px !important; bottom: " + inset.bottom + "px !important; height: auto !important;" +
                " background-image: var(--birdy-sb-gradient, none) !important; background-size: 100% 100% !important; background-repeat: no-repeat !important;" +
                " pointer-events: none !important; border-radius: inherit !important; z-index: 1 !important; }\n" +
                "ytlr-progress-bar [idomkey*='playhead'], ytlr-progress-bar [idomkey*='scrubber'], ytlr-progress-bar [idomkey*='thumb']," +
                " ytlr-progress-bar [class*='playhead'], ytlr-progress-bar [class*='scrubber'], ytlr-progress-bar [class*='thumb'] { z-index: 10 !important; }"
            );
            lastBarSelector = sel;
            lastBarTop = inset.top;
            lastBarBottom = inset.bottom;
            youtv.report("sponsorblock: attached timeline CSS to " + sel + pseudo + " (top " + inset.top + ", bottom " + inset.bottom + ")");
        } catch (e) {}
    }

    // Cuts [from, to] (percent) out of the coloured pieces: dividers between chapters stay uncovered.
    function cutPieces(pieces, gaps) {
        var out = [];
        for (var i = 0; i < pieces.length; i++) {
            var from = pieces[i][0], to = pieces[i][1], color = pieces[i][2];
            for (var g = 0; g < gaps.length && from < to; g++) {
                var gs = gaps[g][0], ge = gaps[g][1];
                if (ge <= from || gs >= to) continue;
                if (gs > from && gs - from > 0.05) out.push([from, gs, color]);
                from = Math.max(from, ge);
            }
            if (from < to && to - from > 0.05) out.push([from, to, color]);
        }
        return out;
    }

    // Where the chapters meet, in percent of the bar (not at the very ends, and not twice at one place).
    function chapterDividers(duration) {
        var all = [];
        for (var i = 0; i < chapters.length; i++) {
            all.push(chapters[i].start / duration * 100, chapters[i].end / duration * 100);
        }
        all.sort(function (a, b) { return a - b; });
        var out = [];
        for (var j = 0; j < all.length; j++) {
            if (all[j] <= 0.3 || all[j] >= 99.7) continue;
            if (out.length && all[j] - out[out.length - 1] < CHAPTER_DIVIDER_PCT * 1.5) continue;   // two stripes never touch
            out.push(Math.round(all[j] * 100) / 100);
        }
        return out;
    }

    function dividerLayer(dividers) {
        var half = CHAPTER_DIVIDER_PCT / 2;
        var stops = ["transparent 0%"];
        for (var i = 0; i < dividers.length; i++) {
            var a = (dividers[i] - half).toFixed(2) + "%", b = (dividers[i] + half).toFixed(2) + "%";
            stops.push("transparent " + a, CHAPTER_DIVIDER_COLOR + " " + a, CHAPTER_DIVIDER_COLOR + " " + b, "transparent " + b);
        }
        stops.push("transparent 100%");
        return "linear-gradient(to right, " + stops.join(", ") + ")";
    }

    // dividers: percent positions of the chapter dividers (a second layer on top of the coloured pieces), or none.
    function buildGradient(activeSegs, duration, dividers) {
        var sorted = activeSegs.slice().sort(function (a, b) { return a.start - b.start; });
        var pieces = [];
        var cursor = 0;
        for (var j = 0; j < sorted.length; j++) {
            var seg = sorted[j];
            var color = CATEGORY_COLORS[seg.category];
            if (!color) continue;
            var startPct = Math.max(cursor, Math.max(0, Math.min(100, (seg.start / duration) * 100)));
            // A highlight is one moment: drawn as a marker 0.4 % of the video wide.
            var endPct = Math.max(startPct, Math.max(0, Math.min(100, ((seg.poi ? seg.start + duration * 0.004 : seg.end) / duration) * 100)));
            if (endPct - startPct <= 0.05) continue;
            pieces.push([startPct, endPct, color]);
            cursor = endPct;
        }
        if (barGaps.length) pieces = cutPieces(pieces, barGaps);
        var top = dividers && dividers.length ? dividerLayer(dividers) : "";
        if (!pieces.length) return top || "none";
        var stops = ["transparent 0%"];
        for (var k = 0; k < pieces.length; k++) {
            var sStr = pieces[k][0].toFixed(2) + "%";
            var eStr = pieces[k][1].toFixed(2) + "%";
            stops.push("transparent " + sStr);
            stops.push(pieces[k][2] + " " + sStr);
            stops.push(pieces[k][2] + " " + eStr);
            stops.push("transparent " + eStr);
        }
        stops.push("transparent 100%");
        return (top ? top + ", " : "") + "linear-gradient(to right, " + stops.join(", ") + ")";
    }

    // The first <video> of the page (what querySelector("video") finds); the tag collection is kept by the engine.
    function findVideo() {
        if (typeof document.getElementsByTagName === "function") return document.getElementsByTagName("video")[0] || null;
        return typeof document.querySelector === "function" ? document.querySelector("video") : null;
    }

    var SEEKBAR_KEYS = CATEGORY_KEYS.map(function (k) { return k + "_seekbar"; });

    function updateSeekbarMarkers(sbOn, barOn) {
        // Most videos have no segments: do not search for the progress bar every tick for nothing. The dividers between
        // chapters (their own switch) are drawn on the same strip.
        var chapterBar = barOn && chapters.length > 0 && !!seekbarFeature.settings.get("chapter_seekbar");
        if (!sbOn || !barOn || (!segments.length && !chapterBar)) {
            clearSeekbarMarkers();
            return;
        }
        var now = Date.now();
        var bar = currentBar(now);
        if (!bar) return;

        var video = findVideo();
        if (!video || !isFinite(video.duration) || video.duration <= 0) {
            clearSeekbarMarkers();
            return;
        }
        var duration = video.duration;

        // Categories drawn: one switch read per category present, bit i = CATEGORIES[i].
        var seen = 0, mask = 0;
        for (var i = 0; i < segments.length; i++) {
            var bit = CAT_INDEX[segments[i].category];
            if (bit === undefined || (seen & (1 << bit))) continue;
            seen |= 1 << bit;
            if (seekbarFeature.settings.get(SEEKBAR_KEYS[bit]) !== false) mask |= 1 << bit;
        }
        if (!mask && !chapterBar) {
            clearSeekbarMarkers();
            return;
        }

        ensureBarRule(bar, now);

        // A video that has chapters of its own already shows its dividers (they are what barGaps are): not drawn twice.
        var dividers = chapterBar && !barGaps.length ? chapterDividers(duration) : [];
        if (!mask && !dividers.length) {
            clearSeekbarMarkers();
            return;
        }
        if (dividers.length) mask |= 1 << CAT_INDEX[CHAPTER_CATEGORY];

        var rounded = Math.round(duration);
        if (drawnVideoId === videoId && drawnDuration === rounded && drawnVersion === segVersion && drawnMask === mask) return;
        drawnVideoId = videoId;
        drawnDuration = rounded;
        drawnVersion = segVersion;
        drawnMask = mask;

        var activeSegs = [];
        for (var j = 0; j < segments.length; j++) {
            var cb = CAT_INDEX[segments[j].category];
            if (cb !== undefined && (mask & (1 << cb))) activeSegs.push(segments[j]);
        }
        var markersKey = (videoId || "") + ":" + rounded + ":" + barGapsKey + ":" + activeSegs.map(function (a) {
            return a.category + ":" + a.start.toFixed(1) + "-" + a.end.toFixed(1);
        }).join(",") + "|" + dividers.join(",");

        if (markersKey !== lastMarkersKey) {
            var grad = buildGradient(activeSegs, duration, dividers);
            try {
                if (document && document.documentElement && document.documentElement.style) {
                    document.documentElement.style.setProperty("--birdy-sb-gradient", grad);
                    gradientSet = true;
                }
            } catch (e) {}
            lastMarkersKey = markersKey;
        }
    }

    // ---- main playback tick -------------------------------------------------------------------
    // A category's mode costs several storage reads; within one tick it is read once.
    var tickModes = null;
    function modeOf(category) {
        if (!tickModes) tickModes = Object.create(null);
        var m = tickModes[category];
        if (m === undefined) m = tickModes[category] = getCategoryMode(category);
        return m;
    }

    function getPromptTimeoutSec() {
        try {
            var raw = localStorage.getItem("yt.leanback.default::YOUTV_SPONSORBLOCK_PROMPT_TIMEOUT");
            if (!raw) return 0;
            var p = youtv.rawParse ? youtv.rawParse(raw) : JSON.parse(raw);
            var val = typeof p === "string" ? p : (p && typeof p.data === "string" ? p.data : "always");
            var n = parseInt(val, 10);
            return (n === 5 || n === 7 || n === 10 || n === 15) ? n : 0;
        } catch (e) {}
        return 0;
    }

    // ---- main playback tick -------------------------------------------------------------------
    // A video opened again: what belongs to the old one goes, the segments of the new one are asked for.
    function followVideoId(sbOn, barOn) {
        var id = (sbOn || barOn) ? currentVideoId() : null;
        if (id !== videoId) {
            videoId = id;
            clearUndo();
            fullCats = []; fullShownId = null; chapters = []; chapterIdx = -1; chapterHoldUntil = 0;   // a video opened again is labelled again
            setSegments([]);
            loadRetries = 0;
            hidePrompt();
            clearSeekbarMarkers();
            if (id) load(id);
        }
    }

    // The address changes when a video is picked; the request for its segments does not wait for the next tick
    // (up to 400 ms), the video is often still loading by then and a segment at its very start is in time.
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        window.addEventListener("hashchange", function () {
            try {
                if (typeof document !== "undefined" && document.hidden) return;
                tickModes = null;
                followVideoId(feature.enabled(), !!(seekbarFeature && seekbarFeature.enabled()));
            } catch (e) {}
        });
    }

    setInterval(function () {
        if (typeof document !== "undefined" && document.hidden) return;
        tickModes = null;
        var sbOn = feature.enabled();
        var barOn = !!(seekbarFeature && seekbarFeature.enabled());
        followVideoId(sbOn, barOn);

        if (!videoId) return;
        if (undoState && Date.now() >= undoState.until) clearUndo();
        var tickNow = Date.now();
        if (loadFailedAt && loadRetries < 2 && tickNow - loadFailedAt >= 5000) {
            loadRetries++;
            load(videoId);
        } else if (tickNow - lastKeyCheckAt >= 4000) {
            lastKeyCheckAt = tickNow;
            if (categoriesKey() !== loadedKey) load(videoId);
        }
        updateSeekbarMarkers(sbOn, barOn);
        if (isPromptShowing()) syncPromptPosition();

        if (fullCats.length && sbOn && fullShownId !== videoId) showFullLabel();
        if (chapters.length && sbOn) showChapterTitle();

        if (!segments.length || !sbOn) {
            // switched off (or the list emptied) while a prompt is up: the prompt and its OK handler must go too
            if (isPromptShowing()) hidePrompt();
            releaseMute();
            return;
        }
        var video = findVideo();
        if (!video || video.paused || !isFinite(video.duration)) {
            if (isPromptShowing()) hidePrompt();
            return;
        }
        // The id comes from the URL, which changes before the player switches videos: for a moment <video> still
        // plays the previous one, and its time could fall inside a segment of the new one.
        var tickPlayer = typeof document.getElementById === "function" ? document.getElementById("movie_player") : null;
        var tickData = tickPlayer && typeof tickPlayer.getVideoData === "function" ? tickPlayer.getVideoData() : null;
        if (tickData && tickData.video_id && tickData.video_id !== videoId) return;
        var t = video.currentTime;
        var promptTimeoutSec = 0; // read from the storage only while a prompt is up
        var muteEnabled = hasMute && muteOn();
        if (hasMute) updateMute(video, t);

        // Dismiss prompt if playback moves outside the active segment range or exceeds auto-hide timeout
        if (activePromptSegment && (activePromptSegment.poi ? t >= poiEnd(activePromptSegment) : (t < activePromptSegment.start || t >= activePromptSegment.end))) {
            hidePrompt();
        } else if (activePromptSegment && activePromptSegment.promptShownAt && isPromptShowing() && (promptTimeoutSec = getPromptTimeoutSec()) > 0 && (Date.now() - activePromptSegment.promptShownAt) >= promptTimeoutSec * 1000) {
            activePromptSegment.promptTimedOut = true;
            hidePrompt();
        }

        for (var i = 0; i < segments.length; i++) {
            var s = segments[i];
            if (s.mute && !muteEnabled) continue;
            // the last 0.5 s of a segment are left alone (the jump lands there), a shorter segment keeps a quarter of itself
            var tail = s.end - s.start < 2 ? (s.end - s.start) * 0.25 : 0.5;
            // A highlight is in range at the start of the video, before the point itself.
            var inRange = s.poi ? t < poiEnd(s) : (t >= s.start && t < s.end - tail);
            if (!inRange && !s.skipped && !s.promptTimedOut) continue;
            var mode = modeOf(s.category);
            if (mode === "prompt" && (s.skipped || s.promptTimedOut) && (s.poi ? t >= poiEnd(s) : (t < s.start - 0.5 || t >= s.end))) {
                s.skipped = false;
                s.promptTimedOut = false;
                s.muteAccepted = false;
            }
            // Replay or rewind to before an already skipped segment: skip it again (prompt mode re-arms above).
            // The highlight is jumped to once: rewinding to the start to watch it from there is left alone.
            if (mode === "skip" && s.skipped && !s.poi && t < s.start - 0.5) {
                s.skipped = false;
            }
            if (inRange) {
                if (mode === "off") continue;

                if (mode === "skip") {
                    if (s.mute) continue;   // muted by updateMute(), not jumped over
                    if (s.skipped || s.undone) continue;
                    s.skipped = true;
                    if (activePromptSegment === s) hidePrompt();
                    video.currentTime = Math.min(s.end, video.duration - 0.1);
                    var canUndo = undoOn();
                    showNotice(s.label, null, canUndo);
                    if (canUndo) armUndo(s, t);
                    youtv.report("sponsorblock: skipped " + s.label + " " + s.start.toFixed(1) + "-" + s.end.toFixed(1));
                    return;
                }

                if (mode === "prompt") {
                    if (s.skipped || s.promptTimedOut) continue;
                    if (activePromptSegment !== s || !isPromptShowing()) {
                        showPrompt(s);
                        if (!s.prompted) {
                            s.prompted = true;
                            youtv.report("sponsorblock: prompt shown for " + s.label + " " + s.start.toFixed(1) + "-" + s.end.toFixed(1));
                        }
                    }
                    return;
                }
            }
        }
    }, 400);
})();
