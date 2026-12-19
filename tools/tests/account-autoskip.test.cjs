// account-autoskip.js against a small fake DOM: same outcome as the previous version on every start screen,
// and the cheap checks (tag collections) answer before the expensive ones (attribute / heading scans).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../../extensions/extension/src/main/js/');
const oldSource = fs.readFileSync(path.join(__dirname, 'fixtures/before-perf-pass/account-autoskip.js'), 'utf8');
const newSource = fs.readFileSync(path.join(root, 'account-autoskip.js'), 'utf8');

// ---- fake DOM: elements with tag, attrs, children, text, rect; the selectors this script uses ----------------
class El {
    constructor(tag, o = {}) {
        this.tag = tag; this.attrs = o.attrs || {}; this.children = []; this.parent = null; this.own = o.text || '';
        this.rect = o.rect || { width: 200, height: 120 }; this.classes = new Set(o.classes || []); this.clicks = 0; this.events = [];
    }
    add(child) { child.parent = this; this.children.push(child); return child; }
    get textContent() { return this.own + this.children.map(c => c.textContent).join(''); }
    get childElementCount() { return this.children.length; }
    getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
    hasAttribute(n) { return n in this.attrs; }
    get classList() { return { contains: c => this.classes.has(c) }; }
    getBoundingClientRect() { return this.rect; }
    contains(o) { for (let n = o; n; n = n.parent) if (n === this) return true; return false; }
    click() { this.clicks++; }
    focus() {}
    dispatchEvent(e) { this.events.push(e.type); return true; }
    closest(sel) { for (let n = this; n; n = n.parent) if (matchesAny(n, sel)) return n; return null; }
}
function matchesSimple(el, s) {
    s = s.trim();
    if (s === '*') return true;
    let m;
    const re = /^([a-z0-9-]*)((?:\[[^\]]+\]|\.[\w-]+|#[\w-]+)*)$/i;
    if (!(m = re.exec(s))) throw new Error('selector not supported: ' + s);
    if (m[1] && el.tag !== m[1].toLowerCase()) return false;
    const parts = m[2].match(/\[[^\]]+\]|\.[\w-]+|#[\w-]+/g) || [];
    for (const p of parts) {
        if (p[0] === '.') { if (!el.classes.has(p.slice(1))) return false; continue; }
        if (p[0] === '#') { if (el.attrs.id !== p.slice(1)) return false; continue; }
        const a = /^\[([\w-]+)(\*?=)?(?:'([^']*)')?\]$/.exec(p);
        const v = el.getAttribute(a[1]);
        if (v === null) return false;
        if (a[2] === '*=' && !v.includes(a[3])) return false;
        if (a[2] === '=' && v !== a[3]) return false;
    }
    return true;
}
function matchesAny(el, list) {
    return list.split(',').some(group => {
        const chain = group.trim().split(/\s+/);
        if (!matchesSimple(el, chain[chain.length - 1])) return false;
        let node = el.parent;
        for (let i = chain.length - 2; i >= 0; i--) {
            while (node && !matchesSimple(node, chain[i])) node = node.parent;
            if (!node) return false;
            node = node.parent;
        }
        return true;
    });
}
function walk(el, out) { for (const c of el.children) { out.push(c); walk(c, out); } return out; }

function page(source, build, { hash = '', saved = null, session = null } = {}) {
    const body = new El('body'); const html = new El('html'); html.add(body);
    build(body);
    const store = {}; if (saved) store['yt.leanback.default::BIRDY_LAST_ACCOUNT'] = saved;
    const session_ = {}; if (session) session_.birdy_account_autoskipped = session;
    const calls = { querySelector: [], querySelectorAll: [] };
    let intervalFn = null, now = 1000, active = body;
    const document = {
        body, documentElement: html,
        get activeElement() { return active; }, set activeElement(v) { active = v; },
        querySelector(sel) { calls.querySelector.push(sel); return walk(html, []).find(e => matchesAny(e, sel)) || null; },
        querySelectorAll(sel) { calls.querySelectorAll.push(sel); return walk(html, []).filter(e => matchesAny(e, sel)); },
        getElementsByTagName(t) { return walk(html, []).filter(e => e.tag === t); },
        getElementById(id) { return walk(html, []).find(e => e.attrs.id === id) || null; },
        addEventListener(type, fn) { (document.handlers = document.handlers || {})[type] = fn; }
    };
    const reports = [];
    const ctx = vm.createContext({
        document, location: { hash }, KeyboardEvent: class { constructor(type) { this.type = type; } },
        youtv: { report: m => reports.push(m) },
        localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
        sessionStorage: { getItem: k => (k in session_ ? session_[k] : null), setItem: (k, v) => { session_[k] = String(v); } },
        setInterval: fn => { intervalFn = fn; return 1; }, clearInterval: () => { intervalFn = null; },
        Date: { now: () => now }
    });
    vm.runInContext('window = this;', ctx);
    vm.runInContext(source, ctx);
    return {
        document, store, session: session_, reports, calls, body,
        tick(advance = 300) { now += advance; if (intervalFn) intervalFn(); },
        running: () => intervalFn !== null
    };
}
const tile = (parent, label, o = {}) => parent.add(new El('ytlr-button', { attrs: { 'aria-label': label }, ...o }));
const picker = body => {
    const p = body.add(new El('ytlr-who-is-watching'));
    p.add(new El('h1', { text: "Who's watching?" }));
    return p;
};

function outcome(source, build, opts, ticks = 4) {
    const p = page(source, build, opts);
    for (let i = 0; i < ticks; i++) p.tick();
    const tiles = walk(p.body, []).filter(e => e.tag === 'ytlr-button');
    return { clicked: tiles.filter(t => t.clicks > 0).map(t => t.attrs['aria-label']), events: tiles.map(t => t.events.join()),
        saved: p.store['yt.leanback.default::BIRDY_LAST_ACCOUNT'] || null, session: p.session.birdy_account_autoskipped || null,
        running: p.running(), reports: p.reports };
}

const scenarios = {
    'picker, saved account': [b => { const p = picker(b); tile(p, 'Anna'); tile(p, 'Boris'); tile(p, 'Add account'); }, { saved: 'Boris' }],
    'picker, saved name is a part of the label': [b => { const p = picker(b); tile(p, 'Anna (work)'); tile(p, 'Boris Ivanov'); }, { saved: 'boris' }],
    'picker, nothing saved, focused tile': [b => { const p = picker(b); tile(p, 'Anna'); const t = tile(p, 'Boris', { classes: ['focused'] }); }, {}],
    'picker, nothing saved, first real tile': [b => { const p = picker(b); tile(p, 'Guest'); tile(p, 'Anna'); tile(p, 'Boris'); }, {}],
    'picker found only by its heading': [b => { const d = b.add(new El('div')); d.add(new El('yt-formatted-string', { text: 'Quién está viendo?' })); tile(d, 'Ana'); }, {}],
    'picker found by hash': [b => { tile(b, 'Anna'); tile(b, 'Boris'); }, { hash: '#/who_is_watching', saved: 'Anna' }],
    'picker found by idomkey': [b => { const d = b.add(new El('div', { attrs: { idomkey: 'who-is-watching-page' } })); tile(d, 'Anna'); }, {}],
    'app already loaded (guide)': [b => { b.add(new El('ytlr-guide')); tile(b, 'Home'); }, { saved: 'Home' }],
    'app already loaded (player)': [b => { b.add(new El('div', { attrs: { id: 'movie_player' } })); }, {}],
    'app already loaded (hash)': [b => { picker(b); tile(b, 'Anna'); }, { hash: '#/watch?v=abc' }],
    'guide behind the picker': [b => { b.add(new El('ytlr-guide')); const p = picker(b); tile(p, 'Anna'); tile(p, 'Boris'); }, { saved: 'Boris' }],
    'nothing on the page yet': [b => {}, {}],
    'already skipped this session': [b => { const p = picker(b); tile(p, 'Anna'); }, { session: '1' }],
    'tiles too small / settings hub inside': [b => { const p = picker(b); tile(p, 'Tiny', { rect: { width: 20, height: 20 } }); const hub = p.add(new El('div', { attrs: { id: 'birdytv-settings-hub' } })); tile(hub, 'Hub'); }, {}]
};

for (const [name, [build, opts]] of Object.entries(scenarios)) {
    test('start screen "' + name + '": same result as the previous version', () => {
        const before = outcome(oldSource, build, opts), after = outcome(newSource, build, opts);
        assert.deepEqual(after, before);
    });
}

test('the picker is selected (sanity of the fake DOM): saved account, then focused, then the first tile', () => {
    assert.deepEqual(outcome(newSource, ...scenarios['picker, saved account']).clicked, ['Boris']);
    assert.deepEqual(outcome(newSource, ...scenarios['picker, nothing saved, focused tile']).clicked, ['Boris']);
    assert.deepEqual(outcome(newSource, ...scenarios['picker, nothing saved, first real tile']).clicked, ['Anna']);
    assert.equal(outcome(newSource, ...scenarios['app already loaded (guide)']).clicked.length, 0);
    assert.equal(outcome(newSource, ...scenarios['app already loaded (guide)']).running, false);
});

test('Enter on a normal screen asks only for tag collections first, no attribute or heading scan when the picker tag is there', () => {
    const p = page(newSource, b => { picker(b); tile(b, 'x'); }, { session: '1' });
    p.calls.querySelector.length = 0; p.calls.querySelectorAll.length = 0;
    p.document.handlers.keydown({ keyCode: 13 });
    assert.equal(p.calls.querySelector.length, 1);      // only the focused-element lookup after the picker was found
    assert.equal(p.calls.querySelectorAll.length, 0);
    const q = page(oldSource, b => { picker(b); tile(b, 'x'); }, { session: '1' });
    q.calls.querySelector.length = 0;
    q.document.handlers.keydown({ keyCode: 13 });
    assert.ok(q.calls.querySelector.some(s => /who-is-watching/.test(s) && /ytlr-who-is-watching/.test(s)));
});

test('manual pick on the picker is remembered (Enter on a focused tile, click on a tile); other keys are ignored', () => {
    const p = page(newSource, b => { const pk = picker(b); tile(pk, 'Anna'); tile(pk, 'Boris', { classes: ['focused'] }); }, { session: '1' });
    p.document.handlers.keydown({ keyCode: 37 });
    assert.equal(p.store['yt.leanback.default::BIRDY_LAST_ACCOUNT'], undefined);
    // the focus of the app is class based: activeElement is <body>, whose text here is short on purpose
    p.document.activeElement = new El('body', { text: 'x'.repeat(200) });
    p.document.handlers.keydown({ keyCode: 13 });
    assert.equal(p.store['yt.leanback.default::BIRDY_LAST_ACCOUNT'], 'Boris');
    const anna = walk(p.body, []).find(e => e.attrs['aria-label'] === 'Anna');
    p.document.handlers.click({ target: anna });
    assert.equal(p.store['yt.leanback.default::BIRDY_LAST_ACCOUNT'], 'Anna');
});

test('tiles that are not accounts ("Add account to YouTube", "Use signed out") are never chosen, and every OK key counts', () => {
    const build = b => { const p = picker(b); tile(p, 'Add account to YouTube'); tile(p, 'Continue signed out'); tile(p, 'Anna'); };
    assert.deepEqual(outcome(newSource, build, {}).clicked, ['Anna']);
    for (const keyCode of [13, 23, 66]) {
        const p = page(newSource, b => { const pk = picker(b); tile(pk, 'Boris', { classes: ['focused'] }); }, { session: '1' });
        p.document.activeElement = new El('body', { text: 'x'.repeat(200) });
        p.document.handlers.keydown({ keyCode });
        assert.equal(p.store['yt.leanback.default::BIRDY_LAST_ACCOUNT'], 'Boris', 'key ' + keyCode);
    }
});
