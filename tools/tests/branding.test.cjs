const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

const NEW_SRC = fs.readFileSync('extensions/extension/src/main/js/branding.js', 'utf8');
const OLD_SRC = fs.readFileSync('tools/tests/fixtures/before-perf-pass/branding-before-opt.js', 'utf8');

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

// ---- fake CSSOM -------------------------------------------------------------------------------
function styleRule(selector, decls, extra) {
    const style = { length: decls.length, cssText: decls.map(d => d[0] + ': ' + d[1] + ';').join(' '), getPropertyValue(p) { const d = decls.find(x => x[0] === p); return d ? d[1] : ''; } };
    decls.forEach((d, i) => { style[i] = d[0]; });
    return Object.assign({ selectorText: selector, style, cssText: selector + ' { ' + style.cssText + ' }' }, extra);
}
function group(head, rules) { return { cssRules: rules, cssText: head + ' { ... }' }; }

const PROPS = ['color', 'background-color', 'border-color', 'fill', 'box-shadow', 'background', 'width', 'opacity'];
const VALUES = ['#ff0033', '#FF0033', '#f03', '#ff0000', '#F00', '#ff2791', 'rgb(255, 0, 51)', 'rgb(255, 0, 0)', 'rgb(255, 39, 145)',
    'rgba(225, 0, 45, 0.5)', 'rgba(225, 0, 45, .25)', 'rgb(225, 0, 45)', 'rgba(225, 0, 45)', 'linear-gradient(#f00, #ff0033)',
    '#ff00339', '#f0', '#ff000', 'rgb(255, 0, 5)', 'red', '#fff', 'rgb(1, 2, 3)', '10px', '0.5', 'calc(100% - 4px)',
    '0 0 4px rgba(225, 0, 45, 0.3), 0 0 2px #ff0033'];
const SELECTORS = ['.a', '.b', '.c .d', 'ytlr-x', '#id', 'a:hover', '.a', '.b'];
const HEADS = ['@media (min-width: 100px)', '@media screen', '@supports (display: grid)', '@layer base', '@keyframes pulse', '@-webkit-keyframes spin', '@KEYFRAMES up', ''];

function genRule(rnd, depth) {
    const r = rnd();
    if (r < 0.08 && depth < 3) {
        const n = Math.floor(rnd() * 5), rules = [];
        for (let i = 0; i < n; i++) rules.push(genRule(rnd, depth + 1));
        return group(HEADS[Math.floor(rnd() * HEADS.length)], rules);
    }
    if (r < 0.10) return { cssText: '@font-face { }', style: { cssText: 'src: url(x)', length: 0 } };           // style, no selector
    if (r < 0.12) return { cssText: '@import url(x);' };                                                         // nothing
    if (r < 0.14) return { selectorText: '.noStyle' };                                                           // selector, no style
    if (r < 0.16) return { get selectorText() { throw new Error('boom'); }, style: { cssText: '', length: 0 }, cssText: 'x' };                      // throws (real rules have a style next to the selector)
    const n = 1 + Math.floor(rnd() * 3), decls = [];
    for (let i = 0; i < n; i++) decls.push([PROPS[Math.floor(rnd() * PROPS.length)], VALUES[Math.floor(rnd() * VALUES.length)]]);
    const nested = rnd() < 0.1 ? { cssRules: [genRule(rnd, 3)] } : undefined;   // CSS nesting: a style rule that also has cssRules
    return styleRule(SELECTORS[Math.floor(rnd() * SELECTORS.length)], decls, nested);
}
function genSheet(rnd, size) {
    if (rnd() < 0.06) return { get cssRules() { throw new Error('cross-origin'); } };
    const rules = [];
    for (let i = 0; i < size; i++) rules.push(genRule(rnd, 0));
    return { cssRules: rules };
}

// ---- harness ----------------------------------------------------------------------------------
// clockStep: how much the fake clock moves on every performance.now() call (ms).
function load(src, sheets, { clockStep = 0.001, noPerf = false, localName = 'BirdyTV' } = {}) {
    const timeouts = [], reports = [], applied = [], sheetObjs = [];
    let intervalFn = null, cleared = false, clock = 0;
    class CSSStyleSheet {
        constructor() { this.text = null; this.accent = sheetObjs.length === 0; sheetObjs.push(this); }
        replaceSync(t) { this.text = t; if (this.accent) applied.push(t); }
    }
    const document = { styleSheets: sheets, adoptedStyleSheets: [] };
    const win = { youtv: { report: m => reports.push(m) }, __youtvBranding: localName };
    if (!noPerf) win.performance = { now() { clock += clockStep; return clock; } };
    win.__farotvDiagnostics = true;
    const ctx = vm.createContext({
        window: win, document, CSSStyleSheet, Array, String, Math, Date: { now() { clock += clockStep; return clock; } }, encodeURIComponent,
        youtv: win.youtv, performance: win.performance,
        setTimeout(fn) { timeouts.push(fn); return timeouts.length; },
        setInterval(fn) { intervalFn = fn; return 1; },
        clearInterval() { cleared = true; }
    });
    vm.runInContext(src, ctx);
    return {
        win, document, reports, applied, sheetObjs, ctx,
        get cleared() { return cleared; },
        pending: () => timeouts.length,
        step() { const fn = timeouts.shift(); if (fn) fn(); return !!fn; },
        drain(max = 200000) { let n = 0; while (timeouts.length && n++ < max) timeouts.shift()(); assert.ok(n < max, 'scan did not finish'); },
        tick() { intervalFn(); }
    };
}
const norm = v => JSON.stringify(v);
// Everything the user can see: the accent sheet text per replace, the reports, the wordmark sheet and what got adopted.
function observe(h) {
    return norm({ applied: h.applied, reports: h.reports, brand: h.sheetObjs.slice(1).map(s => s.text.length), adopted: h.document.adoptedStyleSheets.length });
}
function run(src, build, opts) {
    const h = load(src, build(), opts);
    h.drain();
    return h;
}

// ---- tests ------------------------------------------------------------------------------------
test('random style sheets: same recoloured stylesheet, order and reports as the old scan', () => {
    let withRules = 0, withNested = 0;
    for (let seed = 1; seed <= 400; seed++) {
        const build = () => { const rnd = mulberry32(seed); const n = 1 + Math.floor(rnd() * 4), s = []; for (let i = 0; i < n; i++) s.push(genSheet(rnd, Math.floor(rnd() * 120))); return s; };
        for (const clockStep of [0.001, 0.7, 5]) {
            const a = run(OLD_SRC, build, { clockStep }), b = run(NEW_SRC, build, { clockStep });
            assert.equal(observe(b), observe(a), 'seed ' + seed + ' step ' + clockStep);
        }
        const o = run(NEW_SRC, build);
        if (o.applied.length && o.applied[0].length) withRules++;
        if (/\{\s*\.?[a-z#]/.test(o.applied.join('')) && o.applied.join('').includes('@media')) withNested++;
    }
    assert.ok(withRules > 300, 'rules recoloured in ' + withRules);
    assert.ok(withNested > 60, 'wrapped rules in ' + withNested);
});

test('output text: colours are mapped, wrapped in their @media/@supports, keyframes skipped, duplicates dropped', () => {
    const build = () => [{
        cssRules: [
            styleRule('.a', [['color', '#ff0033'], ['width', '1px'], ['background-color', 'rgba(225, 0, 45, 0.5)']]),
            styleRule('.a', [['color', '#ff0033'], ['width', '1px'], ['background-color', 'rgba(225, 0, 45, 0.5)']]),      // same rule again
            group('@media (min-width: 10px)', [group('@supports (display: grid)', [styleRule('.w', [['fill', 'rgb(255, 39, 145)']])])]),
            group('@keyframes k', [styleRule('50%', [['color', '#f00']])]),
            styleRule('.n', [['color', '#fff']]),
            styleRule('.same', [['color', '#f00']]), group('@media print', [styleRule('.same', [['color', '#f00']])])
        ]
    }];
    for (const src of [OLD_SRC, NEW_SRC]) {
        const h = run(src, build);
        assert.equal(h.applied.length, 1);
        assert.equal(h.applied[0], [
            '.a { color: #FF2028 !important; background-color: rgba(255, 32, 40, 0.5) !important }',
            '@media (min-width: 10px) { @supports (display: grid) { .w { fill: #FF3741 !important } } }',
            '.same { color: #FF2028 !important }',
            '@media print { .same { color: #FF2028 !important } }'
        ].join('\n'), src === OLD_SRC ? 'old' : 'new');
    }
});

test('sheets that appear later are scanned again, old ones are not emitted twice', () => {
    const rnd = mulberry32(7);
    const a = genSheet(rnd, 60), b = genSheet(rnd, 60);
    const runIt = src => {
        const sheets = [a];
        const h = load(src, sheets);
        h.drain();
        h.tick();                            // same count: nothing new
        assert.equal(h.pending(), 0);
        sheets.push(b);
        h.tick();
        assert.ok(h.pending() > 0);
        h.drain();
        h.tick(); assert.equal(h.pending(), 0);
        return observe(h);
    };
    assert.equal(runIt(NEW_SRC), runIt(OLD_SRC));
});

test('a sheet added while a scan runs: the rescan runs afterwards and the final stylesheet matches', () => {
    for (let seed = 1; seed <= 40; seed++) {
        const rnd = mulberry32(seed);
        const a = genSheet(rnd, 300), b = genSheet(rnd, 100);
        const final = (src, mid) => {
            const sheets = [a], h = load(src, sheets, { clockStep: 0.5 });
            if (mid) { h.step(); sheets.push(b); h.tick(); h.tick(); }       // sheet count changes during the scan, twice asking
            else { h.drain(); sheets.push(b); h.tick(); }
            h.drain();
            return h.applied[h.applied.length - 1];
        };
        const expected = final(OLD_SRC, false);
        assert.equal(final(NEW_SRC, true), expected, 'new, mid-scan, seed ' + seed);
        assert.equal(final(NEW_SRC, false), expected, 'new, quiescent, seed ' + seed);
    }
});

test('a sheet that disappears and a throwing sheet do not stop the scan', () => {
    const rnd = mulberry32(3);
    const good = genSheet(rnd, 80);
    const bad = { get cssRules() { throw new Error('x'); } };
    for (const src of [OLD_SRC, NEW_SRC]) {
        const sheets = [bad, good, bad], h = load(src, sheets);
        h.drain();
        const first = h.applied.length;
        sheets.length = 1;                    // count changed again
        h.tick(); h.drain();
        assert.ok(first >= 0);
    }
    const sheets = [bad, good, bad];
    assert.equal(observe(run(NEW_SRC, () => sheets)), observe(run(OLD_SRC, () => sheets)));
});

test('the page scan stays cheap: whole big sheets finish in few timer hops and the metrics are kept', () => {
    const rnd = mulberry32(11);
    const rules = []; while (rules.length < 5000) { const r = genRule(rnd, 0); try { void r.selectorText; rules.push(r); } catch (e) { /* a throwing rule would end the scan of its sheet */ } }
    const hops = src => { const h = load(src, [{ cssRules: rules }], { clockStep: 0.0001 }); let n = 0; while (h.step()) n++; return { n, h }; };
    const o = hops(OLD_SRC), n = hops(NEW_SRC);
    assert.ok(n.n * 4 <= o.n, 'old hops ' + o.n + ', new ' + n.n);
    assert.equal(observe(n.h), observe(o.h));
    const m = n.h.win.__farotvBrandingPerformance;
    assert.equal(m.passes, 1);
    assert.equal(m.slices, n.n);
    assert.ok(m.slices >= 4, 'a slice stops after at most 1024 rules, slices ' + m.slices);
    assert.ok(m.rules >= 5000);
    assert.ok(m.maxSliceMs >= 0);
});

test('a slice stops when the clock says it ran long, and every slice does at least one rule', () => {
    const rules = []; for (let i = 0; i < 200; i++) rules.push(styleRule('.r' + i, [['color', '#f00']]));
    const h = load(NEW_SRC, [{ cssRules: rules }], { clockStep: 3 });       // each clock read costs 3 ms
    let hops = 0; while (h.step()) hops++;
    assert.ok(hops > 3 && hops < 100, 'hops ' + hops);       // 16 rules per clock read, so ~30 rules a hop here
    assert.equal(h.applied.length, 1);
    assert.equal(h.applied[0].split('\n').length, 200);
    const m = h.win.__farotvBrandingPerformance;      // the last slice is the short one, so the maximum is above the mean
    assert.ok(m.slices === hops && m.maxSliceMs > m.ms / m.slices, JSON.stringify(m));
});

test('works without performance.now (Date.now) and with an empty page', () => {
    const rnd = mulberry32(5);
    const s = genSheet(rnd, 50);
    assert.equal(observe(run(NEW_SRC, () => [s], { noPerf: true })), observe(run(OLD_SRC, () => [s], { noPerf: true })));
    const e = run(NEW_SRC, () => []);
    assert.deepEqual(e.applied, []);
    assert.ok(e.reports.some(r => r === 'branding: BirdyTV'));
});

test('the wordmark sheet is the same and the script is skipped without the patch flag or when run twice', () => {
    const a = run(OLD_SRC, () => []), b = run(NEW_SRC, () => []);
    assert.equal(b.sheetObjs[1].text, a.sheetObjs[1].text);
    assert.match(b.sheetObjs[1].text, /livingroom\/youtube\/wordmark/);
    const h = load(NEW_SRC, [], { localName: '' });
    assert.equal(h.sheetObjs.length, 0);
    vm.runInContext(NEW_SRC, h.ctx);
    assert.equal(h.sheetObjs.length, 0);
    const twice = load(NEW_SRC, []);
    const before = twice.sheetObjs.length;
    vm.runInContext(NEW_SRC, twice.ctx);
    assert.equal(twice.sheetObjs.length, before);
});

test('the interval keeps checking and stops after 120 more checks', () => {
    const h = load(NEW_SRC, []);
    for (let i = 0; i < 120; i++) h.tick();
    assert.equal(h.cleared, false);
    h.tick();
    assert.equal(h.cleared, true);
});
