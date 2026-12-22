// queue.js after the clean-up pass against the version before it: the same answer to "is this the Play next / Add to
// queue button", the same decisions on OK and click (and the same stops of the event), the same text of titles, and
// the empty queue is answered before the settings are read.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../../extensions/extension/src/main/js/');
const oldSrc = fs.readFileSync(path.join(__dirname, 'fixtures/before-perf-pass/queue-before-opt.js'), 'utf8');
const newSrc = fs.readFileSync(path.join(root, 'queue.js'), 'utf8');

function cut(src, a, b) {
    const i = src.indexOf(a), j = src.indexOf(b, i + 1);
    assert.ok(i >= 0 && j > i, 'markers: ' + a + ' .. ' + b);
    return src.slice(i, j);
}
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];
const SQUASH = /function squash\(s\) \{[\s\S]*?\n    \}\n/.exec(newSrc);
const SWALLOW = /function swallow\(e\) \{[\s\S]*?\n    \}\n/.exec(newSrc);

// ---- a small fake DOM: a chain of elements ------------------------------------------------------------------------
const LABELS = { play: 'Play next', add: 'Add to queue' };
const WORDS = ['Home', 'Subscriptions', 'Library', 'Play', 'next', 'Add', 'to', 'queue', 'Watch', 'later', 'x', 'Play next', 'Add to queue'];
function whitespace(rnd) { return pick(rnd, ['', ' ', '  ', '\n', '\t ', '\u00a0', ' \n ']); }
function randomText(rnd) {
    const r = rnd();
    if (r < 0.2) return pick(rnd, ['Play next', 'Add to queue', 'play NEXT', 'ADD TO QUEUE']);
    if (r < 0.4) return whitespace(rnd) + pick(rnd, ['Play next', 'Add to queue', 'Add  to\nqueue', 'Play\u00a0next']) + whitespace(rnd);
    if (r < 0.5) return '';
    if (r < 0.7) { const n = 1 + Math.floor(rnd() * 5); let s = ''; for (let i = 0; i < n; i++) s += pick(rnd, WORDS) + whitespace(rnd) + ' '; return s; }
    // a container: a long text made of many tiles
    const n = 20 + Math.floor(rnd() * 120); let s = ''; for (let i = 0; i < n; i++) s += pick(rnd, WORDS) + '\n  ';
    if (rnd() < 0.2) s += 'Play next';
    return s;
}
function makeChain(rnd) {
    const depth = 1 + Math.floor(rnd() * 9);
    let parent = null; const nodes = [];
    for (let i = depth - 1; i >= 0; i--) {
        const attrs = {};
        if (rnd() < 0.25) attrs['aria-label'] = pick(rnd, ['Play next', ' play next ', 'Add to queue', 'Next', 'Like', '']);
        const el = {
            parentElement: parent, textContent: randomText(rnd), childElementCount: Math.floor(rnd() * 30),
            getAttribute(k) { return k in attrs ? attrs[k] : null; },
            closest(sel) { return rnd2.skip ? null : null; },
        };
        nodes.push(el); parent = el;
    }
    return nodes[nodes.length - 1]; // the deepest: the others are its ancestors
}
const rnd2 = { skip: true };

function loadDetect(src, tCalls) {
    const body = cut(src, 'function detectNativeQueueAction', 'function extractVideoFromOpenNativeMenu');
    const html = { id: 'html' };
    const ctx = vm.createContext({
        document: { documentElement: html },
        youtv: { t(k) { if (tCalls) tCalls.push(k); return k === 'queue.action.play_next' ? LABELS.play : k === 'queue.action.add' ? LABELS.add : ''; } },
    });
    // the helper the new version uses; the old one does not know it
    vm.runInContext((SQUASH ? SQUASH[0] : '') + (/var MAX_LABEL_TEXT[^;]*;/.exec(src) || [''])[0] + body + ';this.f=detectNativeQueueAction;', ctx);
    return ctx.f;
}
// an element of the chain the function walks from, described for comparison
const describe = (hit, chain) => { if (!hit) return null; let d = 0; for (let c = chain; c && c !== hit.el; c = c.parentElement) d++; return { action: hit.action, depth: d }; };

test('detectNativeQueueAction: the same button found on random chains of elements', () => {
    const fo = loadDetect(oldSrc), fn = loadDetect(newSrc);
    let total = 0, hits = 0, byText = 0, byAria = 0, long = 0;
    for (let seed = 1; seed <= 4000; seed++) {
        const rnd = mulberry32(seed);
        const chain = makeChain(rnd);
        const a = describe(fo(chain), chain), b = describe(fn(chain), chain);
        assert.deepEqual(b, a, 'seed ' + seed);
        total++; if (a) { hits++; }
        for (let c = chain; c; c = c.parentElement) if (c.textContent.length > 400) long++;
    }
    assert.ok(hits > 600 && long > 2000, 'the generator reaches both outcomes: ' + hits + ' ' + long);
    assert.equal(fn(null), null);
});

test('detectNativeQueueAction: our own panels are skipped, six steps at most, the label is read from the user language', () => {
    const fo = loadDetect(oldSrc), fn = loadDetect(newSrc);
    const mk = (n, label, closestHit) => {
        let parent = null, first = null;
        for (let i = 0; i < n; i++) {
            const el = { parentElement: parent, textContent: i === n - 1 ? label : 'x ' + i, childElementCount: 1, getAttribute() { return null; }, closest() { return closestHit ? {} : null; } };
            parent = el; if (i === 0) first = el;
        }
        // the deepest element is the first created one; the label sits on the last (the highest ancestor)
        return first;
    };
    for (const n of [1, 3, 6, 7, 8]) {
        const chain = mk(n, 'Play next', false);
        assert.deepEqual(describe(fn(chain), chain), describe(fo(chain), chain), 'n=' + n);
    }
    const inPanel = mk(3, 'Play next', true);
    assert.equal(fn(inPanel), null); assert.equal(fo(inPanel), null);
});

test('detectNativeQueueAction: the deliberate narrowing - a label buried in more than 400 characters of white space', () => {
    const fn = loadDetect(newSrc), fo = loadDetect(oldSrc);
    const el = { parentElement: null, textContent: ' '.repeat(300) + 'Play next' + ' '.repeat(300), childElementCount: 0, getAttribute() { return null; }, closest() { return null; } };
    assert.equal(fo(el).action, 'play_next');
    assert.equal(fn(el), null, 'a text that long is a container, not the label');
    el.textContent = ' '.repeat(150) + 'Add to queue' + ' '.repeat(150);
    assert.equal(fn(el).action, 'add_end');
    // the boundary: 400 characters still count
    el.textContent = 'Play next' + ' '.repeat(391); assert.equal(el.textContent.length, 400);
    assert.equal(fn(el).action, 'play_next');
    el.textContent = 'Play next' + ' '.repeat(392); assert.equal(fn(el), null);
});

test('the text helpers: squash and swallow do what the inline code did', () => {
    assert.ok(SQUASH && SWALLOW);
    const ctx = vm.createContext({});
    vm.runInContext(SQUASH[0] + SWALLOW[0] + ';this.squash=squash;this.swallow=swallow;', ctx);
    const rnd = mulberry32(5);
    for (let i = 0; i < 3000; i++) {
        let s = ''; const n = Math.floor(rnd() * 12);
        for (let k = 0; k < n; k++) s += pick(rnd, ['a', 'Б', ' ', '  ', '\n', '\t', '\u00a0', '\u2003', '1', '-']);
        assert.equal(ctx.squash(s), String(s).replace(/\s+/g, ' ').trim());
    }
    assert.equal(ctx.squash(null), 'null'); assert.equal(ctx.squash(12), '12');
    for (let i = 0; i < 64; i++) {
        const calls = [], e = {};
        for (const [bit, name] of [[1, 'preventDefault'], [2, 'stopPropagation'], [4, 'stopImmediatePropagation']]) if (i & bit) e[name] = () => calls.push(name);
        ctx.swallow(e);
        assert.deepEqual(calls, ['preventDefault', 'stopPropagation', 'stopImmediatePropagation'].filter((n, k) => i & (1 << k)));
    }
});

// ---- the OK key and the click ----------------------------------------------------------------------------------------
function loadKeyBranch(src) {
    const body = cut(src, 'if ((code === 13 || code === 23 || code === 66) && !e.repeat && isQueueEnabled()) {', '        }, true);\n    }\n\n    youtv.feature({');
    const log = { calls: [], queries: 0 };
    const ctx = vm.createContext({ log });
    vm.runInContext((SWALLOW ? SWALLOW[0] : '') +
        'function run(e, code, S) { var document = S.document, queue = S.queue; var isQueueEnabled = function () { return S.enabled; };' +
        'var detectNativeQueueAction = function (el) { log.calls.push("detect:" + (el && el.id)); return el && el.hit ? { action: el.hit, el: el } : null; };' +
        'var isNextPlayerButton = function (el) { log.calls.push("next:" + (el && el.id)); return !!(el && el.next); };' +
        'var runNativeQueueAction = function (h) { log.calls.push("run:" + h.action + ":" + h.el.id); };' +
        'var playNextFromQueue = function () { log.calls.push("playNext"); };' +
        body + '}\n;this.run=run;', ctx);
    return { run: ctx.run, log };
}
function randomState(rnd) {
    const n = Math.floor(rnd() * 6);
    const els = [];
    for (let i = 0; i < n; i++) els.push({ id: 'e' + i, hit: rnd() < 0.15 ? pick(rnd, ['play_next', 'add_end']) : null, next: rnd() < 0.15 });
    const active = rnd() < 0.5 && els.length ? pick(rnd, els) : (rnd() < 0.5 ? { id: 'active', hit: rnd() < 0.15 ? 'add_end' : null, next: rnd() < 0.15 } : null);
    // the active element is usually among the focused ones too
    const focused = els.filter(() => rnd() < 0.7); if (active && active.id !== 'active' && rnd() < 0.8 && !focused.includes(active)) focused.push(active);
    const S = { enabled: rnd() < 0.9, queue: rnd() < 0.7 ? [1] : [] };
    return { S, active, focused, code: pick(rnd, [13, 23, 66, 13, 27, 40]), repeat: rnd() < 0.1 };
}
function runKey(L, st) {
    L.log.calls.length = 0; let queries = 0;
    const stops = [];
    const e = { repeat: st.repeat, preventDefault() { stops.push('p'); }, stopPropagation() { stops.push('s'); }, stopImmediatePropagation() { stops.push('i'); } };
    const S = Object.assign({}, st.S, { document: { activeElement: st.active, querySelectorAll(sel) { queries++; assert.equal(sel, '.focused, [focused]'); return st.focused; } } });
    L.run(e, st.code, S);
    // what the handler decided: the action, the next button, the stops; the number of lookups of the focused elements
    return { decisions: L.log.calls.filter(c => !/^(detect|next):/.test(c)), stops, queries };
}

test('OK key: the same decision and the same stops; the focused elements are asked once', () => {
    const lo = loadKeyBranch(oldSrc), ln = loadKeyBranch(newSrc);
    let acted = 0, played = 0, nothing = 0, twoQueriesOld = 0;
    for (let seed = 1; seed <= 6000; seed++) {
        const st = randomState(mulberry32(seed));
        const a = runKey(lo, st), b = runKey(ln, st);
        assert.deepEqual(b.decisions, a.decisions, 'seed ' + seed);
        assert.deepEqual(b.stops, a.stops, 'seed ' + seed);
        assert.ok(b.queries <= 1, 'seed ' + seed);
        assert.ok(b.queries <= a.queries, 'seed ' + seed);
        if (a.queries === 2) twoQueriesOld++;
        if (a.decisions.some(d => d.startsWith('run:'))) acted++; else if (a.decisions.includes('playNext')) played++; else nothing++;
    }
    assert.ok(acted > 300 && played > 100 && nothing > 1000 && twoQueriesOld > 100, [acted, played, nothing, twoQueriesOld].join(' '));
});

test('click: the same decision and the same stops', () => {
    for (const src of [oldSrc, newSrc]) {
        const body = cut(src, 'document.addEventListener("click", function (e) {', 'document.addEventListener("keyup"');
        assert.ok(/swallow\(e\);/.test(body) === (src === newSrc));
    }
    const mk = src => {
        const body = cut(src, 'document.addEventListener("click", function (e) {', '        }, true);\n\n        document.addEventListener("keyup"');
        const fn = body.replace('document.addEventListener("click", function (e) {', 'function handler(e) {') + '}';
        const log = [];
        const ctx = vm.createContext({ log });
        vm.runInContext((SWALLOW ? SWALLOW[0] : '') + 'var S = {};' +
            'var isQueueEnabled = function () { return S.enabled; }; var queue = [];' +
            'var detectNativeQueueAction = function (el) { return el && el.hit ? { action: el.hit, el: el } : null; };' +
            'var isNextPlayerButton = function (el) { return !!(el && el.next); };' +
            'var runNativeQueueAction = function (h) { log.push("run:" + h.action); }; var playNextFromQueue = function () { log.push("playNext"); };' +
            fn + ';this.S=S;this.setQ=function(n){queue.length=0;for(var i=0;i<n;i++)queue.push(i);};this.handler=handler;', ctx);
        return { ctx, log };
    };
    const lo = mk(oldSrc), ln = mk(newSrc);
    for (let seed = 1; seed <= 1500; seed++) {
        const rnd = mulberry32(seed);
        const target = { hit: rnd() < 0.3 ? 'play_next' : null, next: rnd() < 0.3 };
        const enabled = rnd() < 0.8, q = rnd() < 0.6 ? 1 : 0;
        const out = [];
        for (const l of [lo, ln]) {
            l.log.length = 0; l.ctx.S.enabled = enabled; l.ctx.setQ(q);
            const stops = [];
            l.ctx.handler({ target, preventDefault() { stops.push('p'); }, stopPropagation() { stops.push('s'); }, stopImmediatePropagation() { stops.push('i'); } });
            out.push(JSON.stringify([l.log.slice(), stops]));
        }
        assert.equal(out[1], out[0], 'seed ' + seed);
    }
});

// ---- the end of the video -------------------------------------------------------------------------------------------
test('onVideoEnded: the same playbacks; an empty queue does not read the setting', () => {
    const mk = src => {
        const body = cut(src, 'var lastEndedAt = 0;', 'function bindEndedListener');
        const st = { enabled: true, queue: [], now: 0, played: 0, reads: 0 };
        const ctx = vm.createContext({ st, Date: { now: () => st.now } });
        vm.runInContext('var queue = st.queue; function isQueueEnabled() { st.reads++; return st.enabled; } function playNextFromQueue() { st.played++; }' + body + ';this.f=onVideoEnded;', ctx);
        return { st, f: ctx.f };
    };
    const lo = mk(oldSrc), ln = mk(newSrc);
    for (let seed = 1; seed <= 400; seed++) {
        const rnd = mulberry32(seed);
        for (let step = 0; step < 30; step++) {
            const enabled = rnd() < 0.8, q = rnd() < 0.6, dt = pick(rnd, [0, 100, 2400, 2600, 5000]);
            for (const l of [lo, ln]) { l.st.enabled = enabled; l.st.queue.length = q ? 1 : 0; l.st.now += dt; l.f(); }
            assert.equal(ln.st.played, lo.st.played, 'seed ' + seed + ' step ' + step);
        }
    }
    ln.st.queue.length = 0; ln.st.reads = 0; ln.f();
    assert.equal(ln.st.reads, 0);
    assert.ok(lo.st.played > 100);
});

// ---- the structure --------------------------------------------------------------------------------------------------------
test('the structure: the white-space clean-up lives in squash, every triple stop goes through swallow, the long text is not normalized', () => {
    assert.ok(SQUASH && SWALLOW);
    assert.equal((newSrc.match(/e\.stopImmediatePropagation\) e\.stopImmediatePropagation\(\)/g) || []).length, 1, 'only the helper stops the event itself');
    assert.ok((newSrc.match(/swallow\(e\);/g) || []).length >= 8);
    assert.equal((newSrc.match(/replace\(\/\\s\+\/g, " "\)/g) || []).length, 1, 'only squash normalizes white space');
    assert.ok(/raw\.length <= MAX_LABEL_TEXT/.test(newSrc));
    assert.ok(/focusedEls\[fi\] === activeEl/.test(newSrc) && /focList\[ni\] !== activeEl/.test(newSrc));
    assert.ok(/if \(!queue\.length \|\| !isQueueEnabled\(\)\) return;/.test(newSrc));
    for (const dead of ['openActionMenu', 'closeActionMenu', 'extractVideoFromTile', 'makeMenuSvgIcon', 'watchLaterFetched']) assert.ok(!newSrc.includes(dead), dead + ' was never called and is gone');
});
