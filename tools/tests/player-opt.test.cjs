// player.js after the clean-up pass against the version before it: the same answers to "is this one of our buttons",
// the same decision on OK (which control, which stops of the event) while the page-wide queries are asked only when an
// element they could find exists, the same open/close of the channel search, the same event stops.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../../extensions/extension/src/main/js/');
const oldSrc = fs.readFileSync(path.join(__dirname, 'fixtures/before-perf-pass/player-before-opt.js'), 'utf8');
const newSrc = fs.readFileSync(path.join(root, 'player.js'), 'utf8');

function cut(src, a, b) {
    const i = src.indexOf(a), j = src.indexOf(b, i + 1);
    assert.ok(i >= 0 && j > i, 'markers: ' + a + ' .. ' + b);
    return src.slice(i, j);
}
function fnSrc(src, name) { // a top-level function declaration, up to its closing brace at four spaces
    const i = src.indexOf('    function ' + name + '(');
    assert.ok(i >= 0, name);
    return src.slice(i, src.indexOf('\n    }\n', i) + 7);
}
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];

// ---- a fake chain of elements -----------------------------------------------------------------------------------------
const LABELS = ['Picture-in-Picture', 'Volume Boost', 'Sleep Timer', 'Screen Dimming Toggle', 'Screen Dimming Menu', 'Video Queue', 'Video Chapters', 'Search subscribed channels', 'Like', ''];
const TEXTS = ['', ' ', 'Boost', ' Boost ON ', 'Boost +100%', 'Boost +50%', 'Sleep', 'Sleep 30m', 'Sleep 12:30', 'Sleep Music', 'Screen Dimming', 'screen dimming  ›', 'Screen Dimming Menu extra', 'Search channels', '  Search Channels ', '\u25B6 Search channels', 'Search subscribed channels', 'Home', 'Subscriptions Library', 'x'.repeat(59), 'x'.repeat(60), 'screen dimming' + 'İ' + 'x'.repeat(44), 'screen dimming' + 'x'.repeat(46), 'İ' + 'x'.repeat(58), 'Screen dimming' + ' '.repeat(80)];
function chain(rnd, opts) {
    const depth = 1 + Math.floor(rnd() * 8);
    let parent = null, deepest = null;
    for (let i = 0; i < depth; i++) {
        const attrs = {};
        if (rnd() < 0.2) attrs['aria-label'] = pick(rnd, LABELS);
        const big = rnd() < 0.2;
        const text = big ? Array.from({ length: 20 + Math.floor(rnd() * 80) }, () => pick(rnd, ['Home', 'Boost', 'Sleep 5m', 'Video title', '\n  '])).join(' ') + (opts && opts.bigWithLabel && rnd() < 0.3 ? ' Search channels' : '') : pick(rnd, TEXTS);
        const el = { parentElement: null, textContent: text, getAttribute(k) { return k in attrs ? attrs[k] : null; } };
        if (!deepest) deepest = el; else parent.parentElement = el;
        parent = el;
    }
    return deepest;
}
const DOC = { documentElement: { id: 'html' } };
function load(src, names, extra) {
    const code = names.map(n => fnSrc(src, n)).join('\n') + (extra || '');
    const ctx = vm.createContext({ document: DOC, youtv: { t: k => (k === 'subs.search.button' ? 'Search channels' : k === 'player.dim.menu_title' ? 'Screen Dimming' : '') } });
    const helpers = ['T', 'boostText', 'sleepText', 'sleepTextRe', 'trimmedText', 'hasLabelAbove'].filter(h => src.includes('function ' + h + '(')).map(h => fnSrc(src, h)).join('\n');
    const maxLabel = (/var MAX_LABEL_TEXT[^;]*;/.exec(src) || [''])[0];
    const sleepRe = (/var SLEEP_LABEL_RE[^\n]*\n/.exec(src) || [''])[0] + (src.includes('function sleepTextRe') ? 'var sleepReWord = "", sleepRe = null;\n' : '');
    vm.runInContext(helpers + '\n' + maxLabel + '\n' + sleepRe + '\n' + code + '\n;' + names.map(n => 'this.' + n + '=' + n + ';').join(''), ctx);
    return ctx;
}
const ELEMENT_FNS = ['isPipElement', 'isBoostElement', 'isSleepElement', 'isDimToggleElement', 'isDimMenuElement', 'isQueueElement', 'isChaptersElement', 'isSubSearchElement'];

test('the element tests: the same answers on random chains of elements', () => {
    const co = load(oldSrc, ELEMENT_FNS), cn = load(newSrc, ELEMENT_FNS);
    const hits = {}; let total = 0;
    for (let seed = 1; seed <= 6000; seed++) {
        const rnd = mulberry32(seed);
        const el = chain(rnd);
        for (const f of ELEMENT_FNS) {
            const a = co[f](el), b = cn[f](el);
            assert.equal(b, a, f + ' seed ' + seed);
            if (a) hits[f] = (hits[f] || 0) + 1;
        }
        total++;
    }
    for (const f of ELEMENT_FNS) assert.ok(hits[f] > 60, f + ' is found sometimes: ' + hits[f]);
    for (const f of ELEMENT_FNS) { assert.equal(cn[f](null), false); assert.equal(co[f](null), false); }
});

test('isSubSearchElement: the deliberate narrowing - a label buried in more than 400 characters', () => {
    const co = load(oldSrc, ['isSubSearchElement']), cn = load(newSrc, ['isSubSearchElement']);
    const mk = text => ({ parentElement: null, textContent: text, getAttribute() { return null; } });
    assert.equal(co.isSubSearchElement(mk('  \u25B6 Search channels  ')), true);
    assert.equal(cn.isSubSearchElement(mk('  \u25B6 Search channels  ')), true);
    const buried = mk(' '.repeat(300) + 'Search channels' + ' '.repeat(300));
    assert.equal(co.isSubSearchElement(buried), true);
    assert.equal(cn.isSubSearchElement(buried), false, 'a text that long is a container');
    const edge = mk('Search channels' + ' '.repeat(385)); assert.equal(edge.textContent.length, 400);
    assert.equal(cn.isSubSearchElement(edge), true);
    edge.textContent += ' '; assert.equal(cn.isSubSearchElement(edge), false);
    // the aria-label of a container is still found whatever its text
    const labeled = { parentElement: null, textContent: 'x'.repeat(5000), getAttribute: k => (k === 'aria-label' ? 'Search subscribed channels' : null) };
    assert.equal(cn.isSubSearchElement(labeled), true);
});

test('isDimMenuElement and isSubSearchElement: the long texts of containers are not copied (the text is read once)', () => {
    let reads = 0;
    const mk = text => ({ parentElement: null, get textContent() { reads++; return text; }, getAttribute() { return null; } });
    const cn = load(newSrc, ['isDimMenuElement', 'isBoostElement', 'isSleepElement', 'isSubSearchElement']);
    const co = load(oldSrc, ['isDimMenuElement', 'isBoostElement', 'isSleepElement', 'isSubSearchElement']);
    for (const f of ['isDimMenuElement', 'isBoostElement', 'isSleepElement', 'isSubSearchElement']) {
        reads = 0; co[f](mk('Home Subscriptions Library')); const before = reads;
        reads = 0; cn[f](mk('Home Subscriptions Library')); assert.ok(reads <= before, f);
        assert.equal(reads, 1, f + ' reads the text once per element');
    }
});

// ---- the OK key --------------------------------------------------------------------------------------------------------
function loadOk(src) {
    const body = cut(src, '            if (code === 13 || code === 23 || code === 66) {\n                var ', '        }, true);\n    }\n\n    function unlockSpeedButton');
    const helperNames = ['labeledControlsPresent', 'focusedControl', 'swallow', 'halt', 'stealKey'].filter(n => src.includes('function ' + n + '('));
    const selector = (/var LABELED_CONTROLS_SELECTOR = [\s\S]*?;\n/.exec(src) || [''])[0];
    const log = [];
    const ctx = vm.createContext({ log, DOC: null });
    vm.runInContext('var document, window;' + selector + helperNames.map(n => fnSrc(src, n)).join('\n') +
        'function run(e, code, S) {' +
        ' document = S.document; window = S.window;' +
        ' var isPipElement = function (el) { return !!(el && el.is === "pip"); }, isBoostElement = function (el) { return !!(el && el.is === "boost"); }, isSleepElement = function (el) { return !!(el && el.is === "sleep"); },' +
        ' isDimToggleElement = function (el) { return !!(el && el.is === "dimToggle"); }, isQueueElement = function (el) { return !!(el && el.is === "queue"); }, isChaptersElement = function (el) { return !!(el && el.is === "chapters"); },' +
        ' isSubSearchElement = function (el) { return !!(el && el.is === "sub"); }, isDimMenuElement = function (el) { return !!(el && el.is === "dimMenu"); };' +
        ' var requestEnterPip = function () { log.push("pip"); }, toggleVolumeBoost = function () { log.push("boost"); }, cycleSleepTimer = function () { log.push("sleep"); }, toggleScreenDim = function () { log.push("dim"); },' +
        ' openChaptersDrawer = function () { log.push("chapters"); }, openSubSearchDrawer = function (x) { log.push("sub" + x); }, openDimDrawer = function () { log.push("dimMenu"); };' +
        body + '}\n;this.run=run;', ctx);
    return { run: ctx.run, log };
}
const ALL_LABELS = ['Picture-in-Picture', 'Volume Boost', 'Sleep Timer', 'Screen Dimming Toggle', 'Video Queue', 'Video Chapters', 'Search subscribed channels', 'Screen Dimming Menu'];
const KINDS = ['pip', 'boost', 'sleep', 'dimToggle', 'queue', 'chapters', 'sub', 'dimMenu'];
function randomPage(rnd) {
    // which labelled elements exist and which of them are focused (focused implies present)
    const present = {}, focused = {};
    for (const l of ALL_LABELS) { present[l] = rnd() < 0.35; focused[l] = present[l] && rnd() < 0.4; }
    const dimRow = rnd() < 0.2, dimRowFocused = dimRow && rnd() < 0.5;
    const mkEl = () => (rnd() < 0.15 ? { is: pick(rnd, KINDS) } : { is: null });
    const active = rnd() < 0.8 ? mkEl() : null;
    const foc = Array.from({ length: Math.floor(rnd() * 4) }, mkEl);
    return { present, focused, dimRow, dimRowFocused, active, foc };
}
function runOk(L, page, code) {
    L.log.length = 0; const stops = []; const queries = [];
    const e = { preventDefault() { stops.push('p'); }, stopPropagation() { stops.push('s'); }, stopImmediatePropagation() { stops.push('i'); } };
    const document = {
        activeElement: page.active,
        querySelectorAll(sel) { queries.push('all'); assert.equal(sel, ".focused, [focused], [aria-selected='true']"); return page.foc; },
        querySelector(sel) {
            queries.push('one');
            const m = /^\[aria-label='([^']+)'\]\.focused, \.focused \[aria-label='\1'\]/.exec(sel);
            if (m && !/birdy-dim-menu-row/.test(sel.replace(/\[aria-label='Screen Dimming Menu'\].*/, ''))) {
                const lab = m[1];
                if (lab === 'Screen Dimming Menu') return (page.focused[lab] || page.dimRowFocused) ? {} : null;
                return page.focused[lab] ? {} : null;
            }
            // the page-wide "is any of them there" question
            // the answer follows the labels the selector names
            const named = ALL_LABELS.filter(l => sel.includes("[aria-label='" + l + "']"));
            return (named.some(l => page.present[l]) || (sel.includes('.birdy-dim-menu-row') && page.dimRow)) ? {} : null;
        },
    };
    L.run(e, code, { document, window: { birdyQueue: { openDrawer() { L.log.push('queue'); } } } });
    return { log: L.log.slice(), stops, queries: queries.length };
}

test('OK key: the same control is acted on, with the same stops, and the page-wide queries only when a control is there', () => {
    const lo = loadOk(oldSrc), ln = loadOk(newSrc);
    const acted = {}; let nothing = 0, fewer = 0, none = 0;
    for (let seed = 1; seed <= 8000; seed++) {
        const rnd = mulberry32(seed);
        const page = randomPage(rnd);
        const code = pick(rnd, [13, 23, 66]);
        const a = runOk(lo, page, code), b = runOk(ln, page, code);
        assert.deepEqual(b.log, a.log, 'seed ' + seed);
        assert.deepEqual(b.stops, a.stops, 'seed ' + seed);
        assert.ok(b.queries <= a.queries + 1, 'seed ' + seed + ': ' + b.queries + ' > ' + a.queries); // the one more is the question whether any control is there
        if (b.queries < a.queries) fewer++;
        if (!ALL_LABELS.some(l => page.present[l]) && !page.dimRow) { none++; assert.ok(b.queries <= 2, 'a page without those controls is asked ' + b.queries + ' times'); }
        if (a.log.length) acted[a.log[0]] = (acted[a.log[0]] || 0) + 1; else nothing++;
    }
    assert.ok(Object.keys(acted).length >= 7 && nothing > 100 && fewer > 300 && none > 100, JSON.stringify(acted) + ' ' + nothing + ' ' + fewer + ' ' + none);
});

test('the channel search follows the focus the same way', () => {
    const mk = src => {
        const names = ['syncSubSearchPreviewForFocus'].concat(src.includes('function focusedSubSearchTab(') ? ['focusedSubSearchTab'] : []);
        const log = [];
        const ctx = vm.createContext({ log, S: { subSearchActive: false, subSearchBackdrop: null } });
        vm.runInContext('var subSearchActive = false, subSearchBackdrop = null;' + 'var isSubSearchElement = function (el) { return !!(el && el.is === "sub"); };' +
            'var openSubSearchDrawer = function (a) { log.push("open" + a); subSearchBackdrop = {}; }; var closeSubSearchDrawer = function () { log.push("close"); subSearchBackdrop = null; };' +
            names.map(n => fnSrc(src, n)).join('\n') + ';this.f=syncSubSearchPreviewForFocus;this.set=function(a,b){subSearchActive=a;subSearchBackdrop=b;};', ctx);
        return ctx;
    };
    const co = mk(oldSrc), cn = mk(newSrc);
    let opened = 0, closed = 0, queriesOld = 0, queriesNew = 0;
    for (let seed = 1; seed <= 3000; seed++) {
        const rnd = mulberry32(seed);
        const present = rnd() < 0.3, focusedTab = present && rnd() < 0.5, onTab = rnd() < 0.2, active = rnd() < 0.2, backdrop = rnd() < 0.5;
        const out = [];
        for (const c of [co, cn]) {
            c.log.length = 0; c.set(active, backdrop ? {} : null); let q = 0;
            c.document = null;
            const docObj = { activeElement: onTab ? { is: 'sub' } : null, querySelector(sel) { q++; return /\.focused/.test(sel) ? (focusedTab ? {} : null) : (present ? {} : null); } };
            vm.runInContext('var document = this.__doc;', Object.assign(c, {}));
            c.__doc = docObj; vm.runInContext('document = __doc;', c);
            c.f();
            out.push(JSON.stringify(c.log)); (c === co ? (queriesOld += q) : (queriesNew += q));
        }
        assert.equal(out[1], out[0], 'seed ' + seed);
        if (out[0].includes('open')) opened++; if (out[0].includes('close')) closed++;
    }
    assert.ok(opened > 100 && closed > 100);
    assert.ok(queriesNew < queriesOld * 1.3, 'on a page without the tab: one cheap query'); // present pages ask two, the others one
});

test('the event helpers do what the inline code did', () => {
    const ctx = vm.createContext({});
    vm.runInContext(['swallow', 'halt', 'stealKey'].map(n => fnSrc(newSrc, n)).join('\n') + ';this.swallow=swallow;this.halt=halt;this.stealKey=stealKey;', ctx);
    const want = { swallow: ['preventDefault', 'stopPropagation', 'stopImmediatePropagation'], halt: ['preventDefault', 'stopPropagation'], stealKey: ['preventDefault', 'stopImmediatePropagation'] };
    for (const [fn, names] of Object.entries(want)) {
        for (let i = 0; i < 8; i++) {
            const calls = [], e = {};
            ['preventDefault', 'stopPropagation', 'stopImmediatePropagation'].forEach((n, k) => { if (i & (1 << k)) e[n] = () => calls.push(n); });
            ctx[fn](e);
            assert.deepEqual(calls, names.filter(n => e[n]), fn + ' ' + i);
        }
    }
});

test('the structure: the clean-up is in place and nothing that was dead came back', () => {
    for (const dead of ['findCommonAncestor', 'directChildOf', 'createDimSvg', 'findPivotNativeQuickNavBtn', 'dispatchSyntheticKeyOn', 'formatSeekTimestamp', 'dimSettingsMissCount', 'SUB_SEARCH_ICON_SVG', 'lastHorizontalArrow']) assert.ok(!newSrc.includes(dead), dead);
    // three spellings of the same stops are written once; the helpers hold the only copies
    assert.equal((newSrc.match(/\.preventDefault\) \w+\.preventDefault\(\)/g) || []).length, 3);
    assert.ok(!/cur\.textContent \? cur\.textContent\.trim\(\)/.test(newSrc), 'the text is read once');
    assert.ok(/raw\.length <= MAX_LABEL_TEXT/.test(newSrc) && /raw\.length < 60/.test(newSrc));
    assert.ok(newSrc.includes('function labeledControlsPresent') && newSrc.includes('function focusedSubSearchTab'));
    assert.ok(oldSrc.includes('findCommonAncestor'), 'the fixture is the version before');
});
