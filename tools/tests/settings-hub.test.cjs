// settings-hub.js against a small fake DOM: the same screens, the same stored values, the same callbacks and the same
// swallowed keys as the version before the cleanup, on random settings and random key walks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../../extensions/extension/src/main/js/');
const oldSource = fs.readFileSync(path.join(__dirname, 'fixtures/before-perf-pass/settings-hub-before-opt.js'), 'utf8');
const newSource = fs.readFileSync(path.join(root, 'settings-hub.js'), 'utf8');

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- fake DOM ---------------------------------------------------------------------------------------------------
class El {
    constructor(tag, ns) {
        this.tagName = String(tag).toUpperCase(); this.ns = ns || ''; this.attrs = {}; this.childNodes = []; this.parentNode = null;
        this.style = {}; this._text = ''; this.className = ''; this.onclick = null; this._h = 0;
        const self = this;
        this.classList = {
            _set() { return self.className.split(/\s+/).filter(Boolean); },
            contains(c) { return this._set().indexOf(c) !== -1; },
            add(c) { if (!this.contains(c)) self.className = this._set().concat([c]).join(' '); },
            remove(c) { self.className = this._set().filter(x => x !== c).join(' '); },
            toggle(c, force) { const on = force === undefined ? !this.contains(c) : !!force; if (on) this.add(c); else this.remove(c); return on; }
        };
    }
    get children() { return this.childNodes; }
    get nextSibling() { if (!this.parentNode) return null; const a = this.parentNode.childNodes; return a[a.indexOf(this) + 1] || null; }
    get clientHeight() { return 400; }
    get offsetTop() { let y = 0; if (this.parentNode) for (const c of this.parentNode.childNodes) { if (c === this) break; y += c.offsetHeight; } return y; }
    get offsetHeight() { return 70 + this.childNodes.length; }
    setAttribute(n, v) { this.attrs[n] = String(v); }
    appendChild(c) {
        if (c.isFrag) { for (const k of c.childNodes.slice()) this.appendChild(k); c.childNodes = []; return c; }
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = this; this.childNodes.push(c); return c;
    }
    insertBefore(c, ref) {
        if (c.parentNode) c.parentNode.removeChild(c);
        const i = ref ? this.childNodes.indexOf(ref) : -1;
        c.parentNode = this; if (i < 0) this.childNodes.push(c); else this.childNodes.splice(i, 0, c); return c;
    }
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; return c; }
    set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; this._text = String(v); }
    get textContent() { return this._text + this.childNodes.map(c => c.textContent).join(''); }
    click() { if (typeof this.onclick === 'function') this.onclick({ target: this }); }
    querySelector(sel) {
        const cls = sel.replace(/^\./, '');
        const walk = n => { for (const c of n.childNodes) { if (c.classList.contains(cls)) return c; const r = walk(c); if (r) return r; } return null; };
        return walk(this);
    }
}
function ser(el) {
    return [el.tagName, el.className, Object.keys(el.attrs).sort().map(k => k + '=' + el.attrs[k]).join(';'),
        Object.keys(el.style).sort().map(k => k + ':' + el.style[k]).join(';'), el._text, el._scrollY === undefined ? '' : el._scrollY,
        el.childNodes.map(ser)];
}

function makeEnv(source, storage) {
    const listeners = { keydown: [], keyup: [] };
    const log = [];
    const timers = [];
    const store = Object.assign({}, storage);
    const doc = {
        body: new El('body'), adoptedStyleSheets: [],
        createElement: t => new El(t), createElementNS: (ns, t) => new El(t, ns),
        createDocumentFragment: () => { const f = new El('#frag'); f.isFrag = true; return f; }
    };
    const win = {
        youtv: { t: (k, p) => (k === 'speed.normal' ? 'Normal' : '{' + k + (p ? JSON.stringify(p) : '') + '}'), report: m => log.push('report ' + m) },
        localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); log.push('set ' + k + '=' + v); } },
        addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
        removeEventListener: (t, f) => { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
        farotvI18n: { setLanguage: l => log.push('lang ' + l) },
        __youtvBranding: 'BirdyTV', __farotvVersion: '9.9', __youtubeVersion: '',
        birdyBuildThemeGradient: (n, h) => 'grad:' + n + JSON.stringify(h)
    };
    for (const n of new Set((oldSource + newSource).match(/\bbirdy(?:Apply|Sync)\w*/g))) {
        win[n] = function () { log.push('call ' + n + JSON.stringify([].slice.call(arguments))); };
    }
    const ctx = vm.createContext({
        window: win, document: doc, localStorage: win.localStorage, location: { reload: () => log.push('reload') },
        CSSStyleSheet: class { replaceSync() { log.push('css'); } }, setTimeout: f => { timers.push(f); return timers.length; },
        parseInt, parseFloat, isFinite, Math, JSON, Object, Array, String, Number, Date, Error, console
    });
    win.window = win; ctx.youtv = win.youtv;
    Object.keys(win).forEach(k => { ctx[k] = win[k]; });
    vm.runInContext(source, ctx);
    const press = (code, key) => {
        const e = { keyCode: code, which: code, key: key || '', defaultPrevented: false, stopped: false,
            preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; } };
        for (const f of (listeners.keydown || []).slice()) f(e);
        log.push('key ' + code + (e.defaultPrevented ? ' swallowed' : ''));
    };
    const click = el => el.click();
    return { win, doc, store, log, press, timers, listeners, click };
}

const SRC_KEYS = Array.from(new Set((oldSource + newSource).match(/"YOUTV_[A-Z_]+"/g))).map(s => s.slice(1, -1));
const KEYS_STR = ['auto', 'en', 'ru', 'skip', 'prompt', 'off', 'hide', 'warn', 'hd1080', '1.5', '100', '125', '12h', '24h', 'default', 'custom', 'always', 'home', '220,75,45', 'x'];
function randomStorage(rnd) {
    const st = {};
    for (const k of SRC_KEYS) {
        const r = rnd();
        if (r < 0.35) continue;
        const full = 'yt.leanback.default::' + k;
        if (r < 0.7) st[full] = JSON.stringify({ data: rnd() < 0.5 });
        else if (r < 0.85) st[full] = JSON.stringify(KEYS_STR[Math.floor(rnd() * KEYS_STR.length)]);
        else st[full] = JSON.stringify({ data: KEYS_STR[Math.floor(rnd() * KEYS_STR.length)] });
    }
    return st;
}
const TAB_KEYS = ['ads', 'sponsorblock', 'aislist', 'video', 'shorts', 'player', 'appearance', 'dearrow', 'misc', 'about', 'nope'];
const snapshot = env => JSON.stringify({ tree: env.doc.body.childNodes.map(ser), store: env.store, log: env.log, sheets: env.doc.adoptedStyleSheets.length });

test('every tab is built the same on random settings', () => {
    let screens = 0;
    for (let seed = 1; seed <= 60; seed++) {
        const st = randomStorage(mulberry32(seed));
        const a = makeEnv(oldSource, st), b = makeEnv(newSource, st);
        for (const tab of TAB_KEYS) {
            a.win.birdyTvSettingsHub.open(tab); b.win.birdyTvSettingsHub.open(tab);
            assert.equal(snapshot(b), snapshot(a), 'seed ' + seed + ' tab ' + tab);
            screens++;
        }
    }
    assert.equal(screens, 660);
});

test('random key walks: same screens, stored values, callbacks and swallowed keys at every step', () => {
    const KEY_POOL = [[38], [40], [37], [39], [13], [27], [4], [10009], [23], [113], [65], [40], [40], [13], [39], [38], [37, 'Escape']];
    let steps = 0, withDropdown = 0, withPicker = 0;
    for (let seed = 1; seed <= 90; seed++) {
        const rnd = mulberry32(seed * 7919);
        const st = randomStorage(rnd);
        const a = makeEnv(oldSource, st), b = makeEnv(newSource, st);
        const tab = TAB_KEYS[Math.floor(rnd() * TAB_KEYS.length)];
        if (rnd() < 0.7) { a.win.birdyTvSettingsHub.open(tab); b.win.birdyTvSettingsHub.open(tab); }
        for (let i = 0; i < 160; i++) {
            const k = KEY_POOL[Math.floor(rnd() * KEY_POOL.length)];
            a.press(k[0], k[1]); b.press(k[0], k[1]);
            if (i % 4 === 0 || k[0] === 13) assert.equal(snapshot(b), snapshot(a), 'seed ' + seed + ' step ' + i);
            steps++;
            if (a.doc.body.childNodes.length && JSON.stringify(a.doc.body.childNodes.map(ser)).includes('birdy-yt-dropdown-backdrop')) withDropdown++;
            if (JSON.stringify(a.doc.body.childNodes.map(ser)).includes('birdy-cp-menu')) withPicker++;
            if (a.timers.length) { a.timers.splice(0).forEach(f => f()); b.timers.splice(0).forEach(f => f()); }
        }
        assert.equal(snapshot(b), snapshot(a), 'seed ' + seed + ' end');
    }
    assert.equal(steps, 90 * 160);
    assert.ok(withDropdown > 50, 'the walks open dropdowns: ' + withDropdown);
    assert.ok(withPicker > 5, 'and the color picker: ' + withPicker);
});

test('clicks on rows, pills and tabs behave the same', () => {
    for (let seed = 1; seed <= 40; seed++) {
        const rnd = mulberry32(seed * 104729);
        const st = randomStorage(rnd);
        const a = makeEnv(oldSource, st), b = makeEnv(newSource, st);
        const tab = TAB_KEYS[seed % 10];
        a.win.birdyTvSettingsHub.open(tab); b.win.birdyTvSettingsHub.open(tab);
        for (let i = 0; i < 40; i++) {
            const pick = (env) => { const hub = env.doc.body.childNodes[0]; const rows = []; const walk = n => { n.childNodes.forEach(c => { if (/\bbirdy-yt-(row|pill|cat|btn)\b/.test(c.className)) rows.push(c); walk(c); }); }; walk(hub); return rows; };
            const ra = pick(a), rb = pick(b);
            assert.equal(rb.length, ra.length, 'same clickable things');
            const idx = Math.floor(rnd() * ra.length);
            if (!ra.length) break;
            a.click(ra[idx]); b.click(rb[idx]);
            assert.equal(snapshot(b), snapshot(a), 'seed ' + seed + ' click ' + i);
        }
    }
});

test('F2 opens the hub once, the listener is added once, and only for F2', () => {
    for (const src of [oldSource, newSource]) {
        const env = makeEnv(src, {});
        assert.equal(env.win.birdyTvSettingsHub.isOpen(), false);
        env.press(65); assert.equal(env.win.birdyTvSettingsHub.isOpen(), false);
        env.press(113); assert.equal(env.win.birdyTvSettingsHub.isOpen(), true);
        assert.ok(env.log.includes('key 113 swallowed'));
        env.press(113); // open: the modal handler takes the key, F2 does not open a second hub
        assert.equal(env.doc.body.childNodes.length, 1);
        assert.equal(env.listeners.keydown.length, 2, 'the F2 listener and the modal one');
    }
});

test('the new code is shorter and shares its row parts', () => {
    assert.ok(newSource.split('\n').length < oldSource.split('\n').length - 80, 'fewer lines');
    assert.equal((newSource.match(/className = "birdy-yt-row-left"/g) || []).length, 2, 'one builder of the left half of a row (+ the About row)');
    assert.equal((newSource.match(/className = "birdy-yt-subsec"/g) || []).length, 1, 'one builder of sub-section headings');
    assert.equal((newSource.match(/typeof window\.birdy\w+ === "function"/g) || []).length, 3, 'the other callbacks go through callWin (3 with arguments remain)');
});
