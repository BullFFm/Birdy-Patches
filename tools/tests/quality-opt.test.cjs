// quality.js after the clean-up pass against the version before it: the same title targets, the same remembered
// Shorts, the same text on the speed row, the same answers about open dialogs; and the per-tick row update no longer
// looks the player up again.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../../extensions/extension/src/main/js/');
const oldSrc = fs.readFileSync(path.join(__dirname, 'fixtures/before-perf-pass/quality-before-opt2.js'), 'utf8');
const newSrc = fs.readFileSync(path.join(root, 'quality.js'), 'utf8');

function cut(src, a, b) {
    const i = src.indexOf(a), j = src.indexOf(b, i + 1);
    assert.ok(i >= 0 && j > i, 'markers: ' + a + ' .. ' + b);
    return src.slice(i, j);
}
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ID_RE = /^[A-Za-z0-9_-]{11}$/;

// ---- random response trees -------------------------------------------------------------------------------------
function randomId(rnd) {
    const ch = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
    const len = rnd() < 0.12 ? (rnd() < 0.5 ? 10 : 12) : 11;
    let s = ''; for (let i = 0; i < len; i++) s += ch[Math.floor(rnd() * ch.length)];
    if (rnd() < 0.05) s = s.slice(0, 5) + '!' + s.slice(6);
    return s;
}
function randomTree(rnd, depth) {
    if (depth > 9 || rnd() < 0.12) return rnd() < 0.5 ? 'x' : (rnd() < 0.5 ? null : 5);
    const r = rnd();
    if (r < 0.2) { const n = Math.floor(rnd() * 5); return Array.from({ length: n }, () => randomTree(rnd, depth + 1)); }
    const o = {};
    const add = (k, v) => { o[k] = v; };
    if (rnd() < 0.2) add('tileRenderer', { contentId: rnd() < 0.9 ? randomId(rnd) : 7, metadata: rnd() < 0.85 ? { tileMetadataRenderer: rnd() < 0.85 ? { title: { simpleText: 'T' } } : {} } : undefined,
        onSelectCommand: rnd() < 0.4 ? { reelWatchEndpoint: { videoId: randomId(rnd) } } : { watchEndpoint: {} } });
    for (const k of ['gridVideoRenderer', 'videoRenderer', 'compactVideoRenderer', 'playlistVideoRenderer']) {
        if (rnd() < 0.12) add(k, { videoId: rnd() < 0.9 ? randomId(rnd) : null, title: rnd() < 0.85 ? { runs: [{ text: 'R' }] } : undefined });
    }
    if (rnd() < 0.1) add('videoDetails', { videoId: randomId(rnd), isShortsEligible: rnd() < 0.5, title: 'x' });
    if (rnd() < 0.1) add('reelWatchEndpoint', { videoId: rnd() < 0.9 ? randomId(rnd) : 3 });
    if (rnd() < 0.08) add('shelfRenderer', { tvhtml5ShelfRendererType: rnd() < 0.5 ? 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS' : 'OTHER', content: randomTree(rnd, depth + 1) });
    if (rnd() < 0.05) add('reelPlayerOverlayRenderer', randomTree(rnd, depth + 1));
    if (rnd() < 0.04) add('shortsLockupViewModel', {});
    const n = Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) add('k' + i + (rnd() < 0.3 ? 'x' : ''), randomTree(rnd, depth + 1));
    return o;
}

test('collectTitleTargets: the same targets in the same order on random responses', () => {
    const mk = src => {
        const code = /var VIDEO_ID_RE[^;]*;/.exec(src);
        const body = src.includes('var VIDEO_RENDERER_KEYS') ? cut(src, 'var VIDEO_RENDERER_KEYS', 'function isHdrFormat') : cut(src, 'function collectTitleTargets', 'function isHdrFormat');
        const ctx = vm.createContext({});
        vm.runInContext((code ? code[0] : '') + body + ';this.f=collectTitleTargets;', ctx);
        return ctx.f;
    };
    const fo = mk(oldSrc), fn = mk(newSrc);
    let total = 0, withTargets = 0;
    for (let seed = 1; seed <= 500; seed++) {
        const tree = randomTree(mulberry32(seed), 0);
        const a = JSON.stringify(fo(tree, 0, false, [])), b = JSON.stringify(fn(tree, 0, false, []));
        assert.equal(b, a, 'seed ' + seed);
        total++; if (a !== '[]') withTargets++;
    }
    assert.ok(withTargets > 150, 'the trees contain targets: ' + withTargets);
    assert.equal(total, 500);
});

test('Shorts ids: the same set, in the same order, with the same limit', () => {
    const mk = src => {
        const ctx = vm.createContext({});
        const code = (/var VIDEO_ID_RE[^;]*;/.exec(src) || [''])[0];
        vm.runInContext(code + cut(src, 'var shortsVideoIds', 'var decodedCache') + ';this.walk=collectShortsIds;this.ids=function(){return Array.from(shortsVideoIds);};this.rem=rememberShortId;', ctx);
        return ctx;
    };
    for (let seed = 1; seed <= 200; seed++) {
        const rnd = mulberry32(seed * 31);
        const a = mk(oldSrc), b = mk(newSrc);
        for (let i = 0; i < 6; i++) { const t = randomTree(rnd, 0); a.walk(t, 0); b.walk(t, 0); }
        assert.equal(JSON.stringify(b.ids()), JSON.stringify(a.ids()), 'seed ' + seed);
    }
    // the limit of 200 drops the oldest
    const a = mk(oldSrc), b = mk(newSrc);
    for (let i = 0; i < 260; i++) { const id = ('s' + String(i).padStart(10, '0')); a.rem(id); b.rem(id); }
    assert.equal(JSON.stringify(b.ids()), JSON.stringify(a.ids()));
    assert.equal(b.ids().length, 200);
});

// ---- the speed row ---------------------------------------------------------------------------------------------
function rowEnv(src, o) {
    const calls = { findPlayer: 0, isShort: 0, getString: [] };
    const subsOf = [];
    const mkSub = (text, kids) => ({ textContent: text, children: kids || [] });
    const rows = o.rows.map(r => ({ textContent: r.text, closest: () => (r.inDrawer ? {} : null), querySelectorAll: () => r.subs.map(t => mkSub(t)), _subs: null }));
    rows.forEach((row, i) => { const subs = o.rows[i].subs.map(t => mkSub(t)); row.querySelectorAll = () => subs; row._subs = subs; });
    const ctx = vm.createContext({
        document: { querySelectorAll: () => rows, documentElement: { lang: o.lang } },
        findPlayer: () => { calls.findPlayer++; return { p: 1 }; },
        isCurrentShort: () => { calls.isShort++; return o.shortNow; },
        getStringSetting: (k, d) => { calls.getString.push(k); return o.stored[k] !== undefined ? o.stored[k] : d; },
        youtv: { t: k => (k === 'speed.normal' ? (String(o.lang).indexOf('ru') === 0 ? 'Обычная' : (String(o.lang).indexOf('fr') === 0 ? 'Normale' : 'Normal')) : k) },
        currentVideoOverrideRate: o.override, SHORTS_SPEED_KEY: 'S', VIDEO_SPEED_KEY: 'V', parseFloat, Math, isFinite
    });
    const a = src.indexOf('var SPEED_WORD_RE'), b = src.indexOf('function findSpeedHeading');
    vm.runInContext(src.slice(a, b).replace(/function isSpeedMenuItem[^]*$/, '') + cut(src, 'var SPEED_SUBTITLE_RE', 'function openCustomSpeedDrawer') + ';this.f=updateSettingsMenuSubtitle;', ctx);
    return { ctx, calls, rows, f: ctx.f };
}
test('the speed row shows the same text as before, whichever way the rate is known', () => {
    let cases = 0, changed = 0;
    for (let seed = 1; seed <= 300; seed++) {
        const rnd = mulberry32(seed * 977);
        const text = ['Normal', 'Обычная', '2×', '1.5x', 'Normale', '4х', 'something', '\u2022 3,5×'];
        const o = () => ({
            lang: ['en', 'ru', 'fr-CA', ''][Math.floor(rnd() * 4)],
            shortNow: rnd() < 0.5, override: rnd() < 0.4 ? [0.5, 1, 1.25, 2, 3.5][Math.floor(rnd() * 5)] : null,
            stored: { V: ['1', '1.5', 'x', '0', '2'][Math.floor(rnd() * 5)], S: ['1', '2', '3'][Math.floor(rnd() * 3)] },
            rows: Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({ text: ['Playback speed Normal', 'Скорость воспроизведения 2×', 'Quality 1080p', 'Video speed', 'Speed'][Math.floor(rnd() * 5)],
                subs: Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => text[Math.floor(rnd() * text.length)]), inDrawer: rnd() < 0.15 }))
        });
        const spec = o();
        const rate = [undefined, null, 1, 1.5, 4, 0.25][Math.floor(rnd() * 6)];
        const asShort = rnd() < 0.5;
        spec.shortNow = asShort;
        const a = rowEnv(oldSrc, spec), b = rowEnv(newSrc, spec);
        a.f(rate);
        // the caller of the new code knows whether this is a Short (the tick has it); the old code asked again
        b.f(rate, asShort);
        const ta = a.rows.map(r => r._subs.map(s => s.textContent)), tb = b.rows.map(r => r._subs.map(s => s.textContent));
        assert.equal(JSON.stringify(tb), JSON.stringify(ta), 'seed ' + seed);
        // without the flag the new code asks, and gets the same answer
        const c = rowEnv(newSrc, spec); c.f(rate);
        assert.equal(JSON.stringify(c.rows.map(r => r._subs.map(s => s.textContent))), JSON.stringify(ta), 'seed ' + seed + ' without the flag');
        // nothing is looked up when it is not needed
        if (rate !== undefined && rate !== null) assert.equal(b.calls.findPlayer + b.calls.isShort + b.calls.getString.length, 0, 'given rate: no lookup');
        else assert.equal(b.calls.findPlayer + b.calls.isShort, 0, 'flag given: the player is not looked up again');
        cases++; if (JSON.stringify(ta) !== JSON.stringify(spec.rows.map(r => r.subs))) changed++;
    }
    assert.equal(cases, 300);
    assert.ok(changed > 100, 'many cases rewrite the row: ' + changed);
});

test('the tick passes its Short flag on, and a rate picked from the drawer passes the rate', () => {
    const chk = cut(newSrc, 'function checkSpeedMenuState', 'var lastAutoTranslateOpenAt');
    assert.ok(/var isShort = sharedIsShort\(shared, player\);/.test(chk) && chk.includes('updateSettingsMenuSubtitle(undefined, isShort);'));
    assert.equal((newSrc.match(/updateSettingsMenuSubtitle\(rate\)/g) || []).length, 2, 'enforceSpeed and the drawer pass the rate');
});

// ---- open dialogs ----------------------------------------------------------------------------------------------
function dialogEnv(src, which, o) {
    const calls = { qsa: 0 };
    const ctx = vm.createContext({
        Date: { now: () => o.now },
        document: { querySelectorAll: () => { calls.qsa++; if (o.throws) throw new Error('x'); return o.titles.map(t => ({ textContent: t })); } },
        lastAutoTranslateOpenAt: o.at, lastQualityMenuOpenAt: o.at
    });
    const a = src.indexOf('var AUTO_TRANSLATE_MENU_RE'), b = src.indexOf('function findTranslationLangByText');
    const c = src.indexOf('var QUALITY_MENU_RE'), d = src.indexOf('function parseQualityOptionText');
    vm.runInContext(src.slice(a, b) + src.slice(c, d) + ';this.auto=isAutoTranslateDialogOpen;this.q=isQualityDialogOpen;', ctx);
    return { call: () => (which === 'auto' ? ctx.auto() : ctx.q()), calls };
}
test('isAutoTranslateDialogOpen and isQualityDialogOpen answer as before, and the page is not asked when the time says yes', () => {
    const titles = [[], ['Settings'], ['Auto-translate'], ['Quality'], ['Calidad'], ['  '], [''], ['Autotraducción', 'x'], ['Traduire automatiquement'], ['الجودة'], ['Качество'], ['Subtitles', 'Auto translate'], ['  Quality  '], ['\n Auto-translate \t']];
    let n = 0;
    for (const which of ['auto', 'q']) for (const t of titles) for (const at of [0, 1000, 30000, 54999, 55000, 59999, 60000, 60001]) for (const throws of [false, true]) {
        const o = { now: 61000, at, titles: t, throws };
        const a = dialogEnv(oldSrc, which, o), b = dialogEnv(newSrc, which, o);
        assert.equal(b.call(), a.call(), which + ' ' + JSON.stringify(o));
        assert.equal(b.calls.qsa, a.calls.qsa, 'the same number of page queries');
        n++;
    }
    assert.equal(n, 2 * 14 * 8 * 2);
});

test('source: the dead code is gone and the shared selectors are defined once', () => {
    assert.ok(!/VIDEO_PIP_KEY|getOptionalBoolSetting/.test(newSrc));
    assert.equal((newSrc.match(/ytlr-dialog-renderer, \[role='dialog'\]:not\(\[data-birdy-drawer\]\), \.ytlr-dialog-renderer/g) || []).length, 1);
    assert.equal((newSrc.match(/ytlr-overlay-panel \[idomkey='title'\], ytlr-dialog-renderer \[idomkey='title'\]/g) || []).length, 1);
    assert.equal((newSrc.match(/\^\[A-Za-z0-9_-\]\{11\}\$/g) || []).length, 1, 'one video id pattern');
});
