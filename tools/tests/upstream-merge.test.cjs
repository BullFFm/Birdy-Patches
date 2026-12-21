// Guards the places where our changes and the author's 2.9.0 code had to be combined by hand.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const J = 'extensions/extension/src/main/js/';
const rd = n => fs.readFileSync(J + n, 'utf8');
const between = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i + a.length); assert.ok(j > i, b); return s.slice(i, j); };

test('no conflict markers are left in the sources', () => {
    for (const f of [...fs.readdirSync(J).map(n => J + n), ...fs.readdirSync('extensions/extension/src/main/locales').map(n => 'extensions/extension/src/main/locales/' + n),
        'extensions/extension/src/main/java/app/tvpatches/extension/youtubetv/NetBridge.java']) {
        assert.ok(!/^(<<<<<<<|=======$|>>>>>>>)/m.test(fs.readFileSync(f, 'utf8')), f);
    }
});

test('locales: the keys of both sides are there, in every language', () => {
    const L = 'extensions/extension/src/main/locales/';
    const en = JSON.parse(fs.readFileSync(L + 'en.json', 'utf8'));
    for (const k of ['feature.members-only.name', 'aislist.title', 'sponsor.prompt_timeout.title', 'player.chapters.title']) assert.ok(k in en, k);
    for (const f of fs.readdirSync(L)) {
        const o = JSON.parse(fs.readFileSync(L + f, 'utf8'));
        assert.deepEqual(Object.keys(en).filter(k => !(k in o)), [], f);
    }
});

test('sponsorblock: the auto-hide timeout is read only while a prompt is up, and a timed-out prompt is re-armed', () => {
    const s = rd('sponsorblock.js');
    assert.ok(/var promptTimeoutSec = 0;/.test(s) && !/var promptTimeoutSec = getPromptTimeoutSec\(\)/.test(s));
    assert.ok(/activePromptSegment\.promptShownAt && isPromptShowing\(\) && \(promptTimeoutSec = getPromptTimeoutSec\(\)\) > 0/.test(s));
    assert.ok(/if \(!inRange && !s\.skipped && !s\.promptTimedOut\) continue;/.test(s), 'a timed-out segment is not skipped by the early continue');
    assert.ok(/mode === "prompt" && \(s\.skipped \|\| s\.promptTimedOut\) && \(t < s\.start - 0\.5 \|\| t >= s\.end\)/.test(s));
    assert.ok(/if \(s\.skipped \|\| s\.promptTimedOut\) continue;/.test(s));
});

test('quality: after a pick the speed is re-asserted without force (force drops the picked rate), a hidden Shorts element is no Short', () => {
    const s = rd('quality.js');
    const pick = between(s, 'function onSelectRate', 'var itemsList = [];');
    assert.ok(/enforceSpeed\(sp, isCurrentShort\(sp\), getVideoId\(sp\), false\)/.test(pick) && !/getVideoId\(sp\), true\)/.test(pick));
    assert.ok(/if \(forceNow\) \{\s*currentVideoOverrideRate = null;/.test(s), 'the author\'s rule that forced passes reset the override');
    const cur = between(s, 'function isCurrentShort', 'shortsVideoIds.has(vid)');
    assert.ok(cur.indexOf('anyByTag(SHORTS_TAGS)') < cur.indexOf('isVisibleNode(shortsEl)'));
    assert.ok(/enforceNoHoverAutoplay\(\);\s*var player = sharedPlayer\(shared\);/.test(s));
    const chk = between(s, 'function checkSpeedMenuState', 'var lastAutoTranslateOpenAt');
    assert.ok(chk.indexOf('VIDEO_CUSTOM_SPEED_KEY, true)) return;') < chk.indexOf('updateSettingsMenuSubtitle(undefined, isShort);'));
});

test('ads: the Shorts QR scan keeps our narrow candidates and the author\'s checks', () => {
    const s = rd('ads.js');
    const f = between(s, 'function hideShortsLeftQrCards', 'var QR_URL_RE');
    assert.ok(/ytlr-reel-player-overlay-renderer img/.test(f) && !/\bcanvas, img\b/.test(f), 'no page-wide img/canvas');
    for (const w of ["[class*='shopping']", "[class*='pause-ad']", "[class*='companion-ad']"]) assert.ok(f.includes(w), w);
    assert.ok(f.indexOf('!candidates.length || !shortVideoShown()') > 0);
    assert.ok(f.indexOf('r.width < 80') < f.indexOf('el.closest(QR_SKIP_SHORTS)'), 'size before closest');
    assert.ok(/explicitQr/.test(f) && /isWhiteBox/.test(f) && /hideQrCard\(el, maxCardW, maxCardH, maxLeftRight \+ 30, 6\)/.test(f));
    const skip = between(s, 'var QR_SKIP_SHORTS', 'var QR_SKIP_WATCH');
    for (const w of ['ytlr-reel-item-renderer', 'ytlr-shorts-lockup-view-model', 'ytlr-button-renderer', 'ytlr-video-owner-renderer', 'ytlr-library-page']) assert.ok(skip.includes(w), w);
});

test('player: the author\'s quick nav inside the pivot with our caches; chapters and sub search wired in', () => {
    const s = rd('player.js');
    const pos = between(s, 'function positionQuickNavBar', 'function ensureQuickNavBar');
    assert.ok(/currentPivotElement\(\)/.test(pos) && /QUICK_NAV_BLOCKED_SELECTOR/.test(pos) && !/getComputedStyle/.test(pos), 'cached lookups, no per-call style walk');
    assert.ok(/pivot\.appendChild\(quickNavEl\)/.test(pos), 'the bar lives in the pivot');
    const sel = between(s, 'var QUICK_NAV_BLOCKED_SELECTOR', 'var quickNavPivot = null');
    for (const w of ['#birdy-chapters-drawer-backdrop', '#birdy-sub-search-backdrop', '#birdy-queue-drawer-backdrop']) assert.ok(sel.includes(w), w);
    assert.ok(/\[aria-label='Video Chapters'\]/.test(between(s, 'var CONTROL_BUTTONS_SELECTOR', 'function anyControlButtonPresent')));
    const sync = between(s, 'function syncPlayerButtonStates', 'window.birdySyncQueueButton');
    assert.ok(/if \(anyControlButtonPresent\(\)\)/.test(sync) && /"Video Chapters"/.test(sync) && /document\.hidden/.test(sync));
    const dim = between(s, 'function syncDimInsideSettingsMenu', 'ensureCtrlUiSheet();');
    assert.ok(/show_dim_menu/.test(dim) && /document\.hidden/.test(dim) && /indexOf\("watch"\)/.test(dim));
    assert.ok(/syncSubSearchSoon = coalesce\(syncSubSearchPreviewForFocus, 45\)/.test(s) && /syncSubSearchSoon\(\);/.test(s));
});

test('settings hub: topics sit in the Appearance tab with our "unchanged pill" rule, the language change still refreshes the hub', () => {
    const s = rd('settings-hub.js');
    assert.equal((s.match(/getBool\("YOUTV_TOPICS", false\)/g) || []).length, 1, 'one topics block');
    assert.ok(/var wasRemove = getBool\(key, true\);/.test(s));
    assert.ok(/activeTabKey === "aislist"/.test(s) && /YOUTV_MEMBERS_ONLY/.test(s));
    assert.ok(/addRestartBannerIfNeeded\(\);\s*refreshHubLanguage\(\);\s*renderContent\(\);/.test(s));
    const ads = between(s, 'activeTabKey === "ads"', 'activeTabKey === "aislist"');
    assert.ok(ads.includes('YOUTV_MEMBERS_ONLY'), 'members toggle stays in the ads tab');
});

test('NetBridge: one readBytes with a limit, null when over it, used by every caller', () => {
    const s = fs.readFileSync('extensions/extension/src/main/java/app/tvpatches/extension/youtubetv/NetBridge.java', 'utf8');
    assert.equal((s.match(/byte\[\] readBytes\(/g) || []).length, 1);
    assert.ok(/readBytes\(InputStream input, int expectedLength, int maxBytes\)|readBytes\(InputStream in, int expectedLength, int maxBytes\)/.test(s));
    const calls = s.split('\n').filter(l => /\breadBytes\(/.test(l) && !/static byte\[\] readBytes/.test(l));
    assert.equal(calls.length, 3);
    for (const l of calls) assert.ok(/, (MAX_BODY|MAX_AISLIST_BODY)\)/.test(l), l);
    assert.ok(/if \(out\.size\(\) > maxBytes\) return null;/.test(s));
    assert.ok(/Pattern DIGITS/.test(s) && /Pattern LANGUAGE/.test(s) && /AISLIST_CACHE_TTL_MS/.test(s));
});
