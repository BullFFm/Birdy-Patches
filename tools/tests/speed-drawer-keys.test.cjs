const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const src = fs.readFileSync('extensions/extension/src/main/js/quality.js', 'utf8');
const a = src.indexOf('var speedNav = null;');
const b = src.indexOf('function detachSpeedKeys');
const end = src.indexOf('\n    }\n', src.indexOf('function detachSpeedKeys')) + 7;
assert.ok(a > 0 && b > a && end > b, 'drawer key code found');
const code = src.slice(a, end);

const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3, 3.5, 4];
const ITEM_H = 98, GAP = 12, LIST_TOP = 116, LIST_H = 934;

// A list whose rows are moved by a transform on the track, like the drawer does. scrollTop is not used at all.
function makeWorld(opts) {
    opts = opts || {};
    const calls = { closed: 0, dismissed: 0, selected: [], listeners: [], removed: 0 };
    const TOTAL = RATES.length * (ITEM_H + GAP) - GAP + 24;
    const styles = { list: {}, track: {} };
    const setter = o => ({ setProperty: (k, v) => { o[k] = v; } });
    const offset = () => { const m = /translateY\((-?[\d.]+)px\)/.exec(styles.track.transform || ''); return m ? (-parseFloat(m[1]) || 0) : 0; };
    const list = {
        clientHeight: opts.unpinned ? TOTAL : LIST_H,
        style: setter(styles.list),
        getBoundingClientRect: () => ({ top: LIST_TOP, bottom: LIST_TOP + LIST_H, height: LIST_H }),
        get scrollTop() { return 0; },
        set scrollTop(v) { calls.scrollTopWritten = true; }
    };
    const track = { scrollHeight: TOTAL, offsetHeight: TOTAL, style: setter(styles.track) };
    const items = RATES.map((r, i) => {
        const cls = new Set();
        return {
            classList: { add: c => cls.add(c), remove: c => cls.delete(c), has: c => cls.has(c) },
            getAttribute: n => n === 'data-rate' ? String(r) : null,
            focus() { items.focused = i; },
            offsetTop: i * (ITEM_H + GAP), offsetHeight: ITEM_H,
            getBoundingClientRect() {
                const top = LIST_TOP + i * (ITEM_H + GAP) - offset();
                return { top, bottom: top + ITEM_H, height: ITEM_H };
            }
        };
    });
    const win = {
        innerHeight: opts.vh || 1080,
        addEventListener: (t, f, c) => calls.listeners.push([t, f, c]),
        removeEventListener: () => { calls.removed++; }
    };
    const sandbox = {
        window: win, Date, Math, parseFloat,
        closeCustomSpeedDrawer: () => { calls.closed++; ctx.detachSpeedKeys(); },
        endSpeedDialog: () => { calls.dismissed++; }
    };
    const ctx = vm.createContext(sandbox);
    vm.runInContext(code + ';this.speedNavGet=function(){return speedNav;};this.onSpeedDrawerKey=onSpeedDrawerKey;this.attachSpeedKeys=attachSpeedKeys;this.detachSpeedKeys=detachSpeedKeys;this.moveSpeedFocus=moveSpeedFocus;this.scrollSpeedItemIntoView=scrollSpeedItemIntoView;', ctx);
    const nav = { list, track, items, idx: 3, openedAt: Date.now() - 1000, offset: 0, select: r => calls.selected.push(r) };
    ctx.attachSpeedKeys(nav);
    const press = (keyCode, extra) => {
        const ev = Object.assign({ keyCode, prevented: 0, stopped: 0, immediate: 0,
            preventDefault() { this.prevented++; }, stopPropagation() { this.stopped++; }, stopImmediatePropagation() { this.immediate++; } }, extra);
        ctx.onSpeedDrawerKey(ev);
        return ev;
    };
    return { ctx, nav, list, items, calls, styles, press, rowRect: i => items[i].getBoundingClientRect(), get scrollTop() { return offset(); }, max: TOTAL - LIST_H };
}

function visible(w, i) {
    const r = w.rowRect(i);
    const bottom = LIST_TOP + (w.styles.list['max-height'] ? parseFloat(w.styles.list['max-height']) : LIST_H);
    return r.top >= LIST_TOP - 1 && r.bottom <= bottom + 1;
}

test('the drawer takes the keys on window in the capture phase', () => {
    const w = makeWorld();
    const l = w.calls.listeners.find(x => x[0] === 'keydown');
    assert.ok(l && l[2] === true, 'keydown, capture');
});

test('Down walks the whole list and the focused row is always visible (the list scrolls)', () => {
    const w = makeWorld();
    for (let i = 4; i < RATES.length; i++) {
        const ev = w.press(40);
        assert.equal(w.nav.idx, i);
        assert.ok(visible(w, i), 'row ' + i + ' visible after Down, scrollTop ' + w.scrollTop);
        assert.ok(ev.prevented && ev.stopped && ev.immediate, 'key is swallowed');
        assert.equal(w.items.focused, i);
    }
    assert.ok(w.scrollTop > 0, 'scrolled');
    w.press(40);
    assert.equal(w.nav.idx, RATES.length - 1, 'stays on the last row');
    assert.ok(visible(w, RATES.length - 1));
});

test('Up scrolls back to the top and the focus class follows the row', () => {
    const w = makeWorld();
    for (let i = 0; i < 12; i++) w.press(40);
    for (let i = RATES.length - 2; i >= 0; i--) {
        w.press(38);
        assert.equal(w.nav.idx, i);
        assert.ok(visible(w, i), 'row ' + i + ' visible after Up');
        assert.equal(w.items.filter(x => x.classList.has('focused')).length, 1, 'one focused row');
        assert.ok(w.items[i].classList.has('focused'));
    }
    w.press(38);
    assert.equal(w.nav.idx, 0);
    assert.equal(w.scrollTop, 0);
});

test('Android D-pad codes 19 and 20 work like the arrows', () => {
    const w = makeWorld();
    w.press(20); assert.equal(w.nav.idx, 4);
    w.press(19); assert.equal(w.nav.idx, 3);
});

test('scrolling never depends on scrollTop (a TV WebView may ignore it)', () => {
    const w = makeWorld();
    for (let i = 0; i < 12; i++) w.press(40);
    assert.ok(!w.calls.scrollTopWritten);
    assert.ok(w.scrollTop > 0 && w.scrollTop <= w.max, 'track moved ' + w.scrollTop);
    assert.match(w.styles.track.transform, /^translateY\(-[\d.]+px\)$/);
    assert.ok(visible(w, RATES.length - 1));
});

test('a list taller than the screen is capped to the room left and still scrolls the focused row into view', () => {
    const w = makeWorld({ unpinned: true });     // the page did not pin the drawer: the list is as tall as its content
    w.press(40);
    const cap = parseFloat(w.styles.list['max-height']);
    assert.equal(cap, 1080 - LIST_TOP - 32);
    for (let i = 0; i < 12; i++) { w.press(40); assert.ok(visible(w, w.nav.idx), 'row ' + w.nav.idx); }
    const small = makeWorld({ vh: 720 });
    for (let i = 0; i < 12; i++) { small.press(40); assert.ok(visible(small, small.nav.idx), '720p row ' + small.nav.idx); }
    assert.equal(parseFloat(small.styles.list['max-height']), 720 - LIST_TOP - 32);
    assert.ok(small.scrollTop > w.scrollTop, 'a shorter screen scrolls further');
});

test('centering a row puts it in the middle, stops at the end of the list and does not touch the DOM when nothing moves', () => {
    const w = makeWorld();
    w.ctx.scrollSpeedItemIntoView(w.nav, w.items[6], true);
    assert.equal(w.scrollTop, 6 * (ITEM_H + GAP) + ITEM_H / 2 - (1080 - LIST_TOP - 32) / 2);   // the view is what is left of the screen
    w.ctx.scrollSpeedItemIntoView(w.nav, w.items[RATES.length - 1], true);
    assert.equal(w.scrollTop, RATES.length * (ITEM_H + GAP) - GAP + 24 - (1080 - LIST_TOP - 32), 'never past the last row');
    w.ctx.scrollSpeedItemIntoView(w.nav, w.items[0], true);
    assert.equal(w.scrollTop, 0, 'never before the first row');
    let writes = 0;
    const set = w.nav.track.style.setProperty;
    w.nav.track.style.setProperty = (k, v) => { writes++; set(k, v); };
    w.ctx.scrollSpeedItemIntoView(w.nav, w.items[2], false);       // already visible
    w.ctx.scrollSpeedItemIntoView(w.nav, w.items[0], true);        // already centred at the top
    assert.equal(writes, 0);
});

test('Enter picks the focused rate, once, and not while the opening key is still held', () => {
    const w = makeWorld();
    w.press(40); w.press(40);                       // 1.5x
    w.press(13);
    assert.deepEqual(w.calls.selected, [1.5]);
    w.press(23, { repeat: true });
    w.press(66, { repeat: true });
    assert.equal(w.calls.selected.length, 1, 'repeat ignored');
    const w2 = makeWorld();
    w2.nav.openedAt = Date.now();                   // just opened
    const ev = w2.press(13);
    assert.equal(w2.calls.selected.length, 0, 'too early');
    assert.ok(ev.immediate, 'still swallowed, so the app does not act on it');
});

test('Back, Escape, Backspace and Left close the drawer, are swallowed and send one Back of our own to the app', () => {
    for (const code of [4, 27, 8, 37]) {
        const w = makeWorld();
        const ev = w.press(code);
        assert.equal(w.calls.closed, 1, 'code ' + code);
        assert.equal(w.calls.dismissed, 1, 'one Back of our own');
        assert.ok(ev.immediate && ev.prevented, 'the real key would start outside the app, so it stops here');
        assert.equal(w.ctx.speedNavGet(), null, 'detached');
        const again = w.press(40);
        assert.equal(again.immediate, 0);
        assert.equal(w.nav.idx, 3);
    }
});

test('Right is swallowed, unrelated keys pass through to the app', () => {
    const w = makeWorld();
    assert.ok(w.press(39).immediate, 'Right swallowed');
    for (const code of [77, 175, 113, 32]) {
        const ev = w.press(code);
        assert.equal(ev.immediate + ev.prevented + ev.stopped, 0, 'code ' + code);
    }
    assert.equal(w.nav.idx, 3);
});

test('source: keys attach on open and release on close; one Back after a pick; rows sit in a transformed track', () => {
    const open = src.slice(src.indexOf('function openCustomSpeedDrawer'), src.indexOf('function checkSpeedMenuState'));
    assert.ok(/attachSpeedKeys\(nav\)/.test(open), 'attached when the drawer is shown');
    assert.ok(/attachSpeedKeys\(existingNav\)/.test(open), 'and when a closing drawer is reopened');
    assert.ok(!/item\.onkeydown|el\.onkeydown/.test(open), 'no second row-level key path');
    const close = src.slice(src.indexOf('function closeCustomSpeedDrawer'), src.indexOf('function openCustomSpeedDrawer'));
    assert.ok(/detachSpeedKeys\(\)/.test(close));
    assert.ok(/"bottom: 0 !important; "/.test(open), 'drawer is pinned top and bottom');
    assert.ok(/"flex: 1 1 0 !important; "/.test(open) && /"min-height: 0 !important; "/.test(open) && /"overflow: hidden !important; "/.test(open), 'list takes the remaining height and clips');
    assert.ok(/track\.appendChild\(item\)/.test(open) && /will-change: transform/.test(open), 'rows are in the track');
    assert.ok(!/\[27, 4\]/.test(src.slice(src.indexOf('var speedNav = null;'), src.indexOf('function updateSettingsMenuSubtitle'))) && !/\[27, 4\]/.test(open), 'never both Escape and Back');
    assert.equal((open.match(/endSpeedDialog\(\)/g) || []).length, 2, 'backdrop click and a pick');
    const dismiss = src.slice(src.indexOf('function dismissNativeSpeedDialog'), src.indexOf('function closeCustomSpeedDrawer'));
    assert.equal((dismiss.match(/dispatchEvent/g) || []).length, 1, 'one event');
});

// The OK release that picked a rate must not reach the app (it could press "Speed" again and reopen the native dialog).
test('the release of OK is swallowed for 700 ms after a pick and only then', () => {
    const f = src.slice(src.indexOf('function swallowSpeedEnterRelease'), src.indexOf('    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {\n        window.addEventListener("keyup"'));
    const w = makeWorld();
    let now = 10000;
    const ctx = vm.createContext({ Date: { now: () => now }, speedEnterGuardUntil: 0 });
    vm.runInContext(f + ';this.swallow=swallowSpeedEnterRelease;this.arm=function(t){speedEnterGuardUntil=t;};', ctx);
    const ev = k => ({ keyCode: k, n: 0, preventDefault() { this.n++; }, stopPropagation() { this.n++; }, stopImmediatePropagation() { this.n++; } });
    let e = ev(13); ctx.swallow(e); assert.equal(e.n, 0, 'not armed');
    ctx.arm(now + 700);
    for (const k of [13, 23, 66]) { e = ev(k); ctx.swallow(e); assert.equal(e.n, 3, 'code ' + k); }
    e = ev(40); ctx.swallow(e); assert.equal(e.n, 0, 'other keys pass');
    now += 700; e = ev(13); ctx.swallow(e); assert.equal(e.n, 0, 'expired');
    // armed by the pick key, on keyup and keypress, in the capture phase
    const key = src.slice(src.indexOf('function onSpeedDrawerKey'), src.indexOf('function attachSpeedKeys'));
    assert.ok(/speedEnterGuardUntil = Date\.now\(\) \+ 700;\s*nav\.select/.test(key));
    assert.ok(/addEventListener\("keyup", swallowSpeedEnterRelease, true\)/.test(src) && /addEventListener\("keypress", swallowSpeedEnterRelease, true\)/.test(src));
    void w;
});

test('source: a picked rate retries Back with the other key, one at a time, only while the dialog is on screen', () => {
    const pick = src.slice(src.indexOf('function onSelectRate'), src.indexOf('var itemsList = []'));
    assert.ok(/closeCustomSpeedDrawer\(\);[\s\S]*endSpeedDialog\(\);/.test(pick), 'drawer closed, then the Back');
    const open = src.slice(src.indexOf('function openCustomSpeedDrawer'), src.indexOf('function checkSpeedMenuState'));
    assert.equal((open.match(/endSpeedDialog\(\)/g) || []).length, 2, 'backdrop click and a pick');
    const chk = src.slice(src.indexOf('function checkSpeedMenuState'), src.indexOf('var lastAutoTranslateOpenAt'));
    assert.ok(/speedPickTries < 2 && tNow - speedPickSentAt >= 300/.test(chk), 'at most 2 retries, 300 ms apart');
    assert.ok(/dismissNativeSpeedDialog\(speedPickTries === 1 \? 4 : 27\)/.test(chk), 'the other Back key first');
    assert.ok(/leftRect\.width > 20 && leftRect\.height > 0/.test(chk), 'only while visible');
    assert.ok(/Date\.now\(\) - speedPickAt < 3000 && speedNativeDialog/.test(chk));
    assert.ok(/speedNativeDialog = nativeDialog;/.test(chk), 'remembered when the drawer replaces it');
    const close = src.slice(src.indexOf('function closeCustomSpeedDrawer'), src.indexOf('function updateSettingsMenuSubtitle'));
    assert.ok(/if \(!immediate\) restoreAppFocus\(\);/.test(close), 'the focus goes back to the app when the drawer closes');
    assert.ok(close.indexOf('removeProperty("display")') < close.indexOf('restoreAppFocus()'), 'after the dialog is displayed again, so that it can take the focus');
});

// The drawer takes the DOM focus for its rows. With the focus left on <body> the app ignores every key, so the focus
// is given back to the app's own element before our Back is sent from it.
function focusWorld(opts) {
    opts = opts || {};
    const a = src.indexOf('var SPEED_OWN_NODES'), b = src.indexOf('function closeCustomSpeedDrawer');
    assert.ok(a > 0 && b > a);
    const log = { focused: [], events: [] };
    const el = (name, own) => ({ nodeType: 1, name, closest: sel => own ? {} : null, focus(o) { log.focused.push(name); log.opts = o; doc.activeElement = this; }, matches: () => false });
    const dialogItem = el('dialogItem');
    const dialog = { style: { props: {}, setProperty(k, v) { this.props[k] = v; } }, querySelector: () => dialogItem };
    const doc = { body: { nodeType: 1, dispatchEvent: e => { log.events.push(['body', e]); } }, activeElement: null,
        documentElement: { nodeType: 1, closest: () => null, contains: n => !(opts.gone || []).includes(n) } };
    doc.activeElement = doc.body;
    let focusin = null;
    class KeyboardEvent { constructor(t, o) { this.type = t; Object.assign(this, o); } }
    const ctx = vm.createContext({ document: doc, KeyboardEvent, Date,
        window: { addEventListener: (t, f, c) => { if (t === 'focusin') { focusin = f; assert.equal(c, true); } } },
        speedNativeDialog: opts.noDialog ? null : dialog, speedPickAt: 0, speedPickTries: 0, speedPickSentAt: 0 });
    for (const n of ['body']) void n;
    vm.runInContext(src.slice(a, b) + ';this.restoreAppFocus=restoreAppFocus;this.dismiss=dismissNativeSpeedDialog;this.end=endSpeedDialog;this.get=function(){return [lastAppFocus,speedPickAt,speedPickTries,speedPickSentAt];};', ctx);
    return { ctx, doc, log, el, dialog, dialogItem, focusin: e => focusin(e) };
}

test('the app focus is remembered and given back to the app, not stolen from it', () => {
    const w = focusWorld();
    const appBtn = w.el('appBtn'), drawerRow = w.el('drawerRow', true);
    w.focusin({ target: drawerRow }); w.focusin({ target: w.doc.body }); w.focusin({ target: w.doc.documentElement }); w.focusin({ target: { nodeType: 9 } });
    assert.equal(w.ctx.get()[0], null, 'drawer, body and document are not the app');
    w.focusin({ target: appBtn });
    assert.equal(w.ctx.get()[0], appBtn);
    w.doc.activeElement = drawerRow;                     // the drawer row had the focus
    w.ctx.restoreAppFocus();
    assert.deepEqual(w.log.focused, ['appBtn']);
    assert.equal(JSON.stringify(w.log.opts), '{"preventScroll":true}', 'the page must not jump');
    w.log.focused.length = 0; w.doc.activeElement = w.doc.documentElement;
    w.ctx.restoreAppFocus();
    assert.deepEqual(w.log.focused, ['appBtn'], 'also from the root element');
    w.log.focused.length = 0; w.doc.activeElement = w.doc.body;
    w.ctx.restoreAppFocus();
    assert.deepEqual(w.log.focused, ['appBtn'], 'also from body');
    w.log.focused.length = 0; w.doc.activeElement = w.el('other');
    w.ctx.restoreAppFocus();
    assert.deepEqual(w.log.focused, [], 'the app already has the focus');
});

test('a forgotten focus falls back to the native dialog, and nothing is focused when there is neither', () => {
    const gone = focusWorld(); const b = gone.el('b'); gone.focusin({ target: b });
    gone.doc.documentElement.contains = n => n !== b;           // the remembered element left the page
    gone.ctx.restoreAppFocus();
    assert.deepEqual(gone.log.focused, ['dialogItem']);
    const none = focusWorld({ noDialog: true }); const c = none.el('c'); none.focusin({ target: c });
    none.doc.documentElement.contains = () => false;
    assert.doesNotThrow(() => none.ctx.restoreAppFocus());
    assert.deepEqual(none.log.focused, []);
    const empty = focusWorld();                                 // never saw an app focus
    empty.ctx.restoreAppFocus();
    assert.deepEqual(empty.log.focused, ['dialogItem']);
});

test('our Back starts from the app element that has the focus, else from body, one event', () => {
    const w = focusWorld();
    const appBtn = w.el('appBtn'); appBtn.dispatchEvent = e => w.log.events.push(['appBtn', e]);
    w.doc.activeElement = appBtn;
    w.ctx.dismiss();
    assert.equal(w.log.events.length, 1);
    assert.equal(w.log.events[0][0], 'appBtn');
    const e = w.log.events[0][1];
    assert.deepEqual([e.type, e.key, e.keyCode, e.which, e.bubbles, e.cancelable], ['keydown', 'Escape', 27, 27, true, true]);
    w.doc.activeElement = w.el('drawerRow', true);
    w.ctx.dismiss(4);
    assert.equal(w.log.events[1][0], 'body', 'the drawer row is not the app');
    assert.deepEqual([w.log.events[1][1].key, w.log.events[1][1].keyCode], ['GoBack', 4]);
});

test('ending the speed dialog sends the first Back, arms the retries and keeps the native dialog invisible', () => {
    const w = focusWorld();
    w.ctx.end();
    const st = w.ctx.get();
    assert.ok(st[1] > 0 && st[1] === st[3] && st[2] === 0);
    assert.equal(w.log.events.length, 1);
    assert.equal(w.dialog.style.props.opacity, '0');
    assert.equal(w.dialog.style.props['pointer-events'], 'none');
    const none = focusWorld({ noDialog: true });
    assert.doesNotThrow(() => none.ctx.end());
    const removed = focusWorld({ gone: [] });
    removed.doc.documentElement.contains = () => false;
    removed.ctx.end();
    assert.deepEqual(removed.dialog.style.props, {}, 'a dialog that left the page is not touched');
});

// The Russian app writes rates as "4×" (U+00D7). A row or a dialog entry spelled that way was not recognised, so after
// the first pick (the row then shows 4×) the native dialog, which stops at 2×, opened instead of the extended list.
function rowWorld() {
    const a = src.indexOf('var SPEED_WORD_RE'), b = src.indexOf('function findSpeedHeading');
    assert.ok(a > 0 && b > a);
    const ctx = vm.createContext({ isSettingsHubActive: () => false });
    const c = src.indexOf('var SPEED_SUBTITLE_RE'), d = src.indexOf('function updateSettingsMenuSubtitle');
    assert.ok(c > 0 && d > c);
    vm.runInContext(src.slice(a, b) + src.slice(c, d) + ';this.isRow=isSpeedMenuItem;this.OPT=SPEED_OPTION_RE;this.SUB=SPEED_SUBTITLE_RE;', ctx);
    const row = text => ({ textContent: text, closest: () => null });
    return { isRow: text => ctx.isRow(row(text)), OPT: ctx.OPT, SUB: ctx.SUB };
}

test('the speed row is recognised with any way of writing the current rate', () => {
    const w = rowWorld();
    for (const t of ['Скорость воспроизведения', 'Скорость воспроизведенияОбычная', 'Скорость воспроизведения 2×', 'Скорость воспроизведения4×',
        'Скорость воспроизведения 3,5×', 'Скорость воспроизведения 4х', 'Скорость воспроизведения 4x', 'Playback speed 2.5×', 'Playback speed Normal',
        'Speed 0.25x', 'Vitesse de lecture 1,5×', 'Velocidad de reproducción 4 ×']) assert.ok(w.isRow(t), t);
    for (const t of ['Качество 1080p', 'Субтитры Выкл.', 'Скорость видео', 'Video speed', 'Автопереводчик', 'Яркость 4']) assert.ok(!w.isRow(t), t);
});

test('the entries of the native dialog count with ×, x, х or no sign', () => {
    const w = rowWorld();
    for (const t of ['0,25×', '0,5×', '0,75×', '1,25×', '1,5×', '1,75×', '2×', '0.25x', '1.5', '2', '1,25х']) assert.ok(w.OPT.test(t), t);
    for (const t of ['3×', '4×', '1×', 'Обычная', '1080p', '0,3×', '']) assert.ok(!w.OPT.test(t), t);
});

test('the value on the row is rewritten whatever sign it has, and "Обычная" stays', () => {
    const w = rowWorld();
    for (const t of ['2×', '4x', '3,5×', '2.5х', 'Обычная', 'Обычный', 'Normal', '\u2022 1,5×', '· Normale', '4 ×']) assert.ok(w.SUB.test(t), t);
    for (const t of ['Скорость', '4', 'Скорость 2×', '', '1080p']) assert.ok(!w.SUB.test(t), t);
    const upd = src.slice(src.indexOf('function updateSettingsMenuSubtitle'), src.indexOf('function pageLang'));
    assert.ok(/if \(SPEED_SUBTITLE_RE\.test\(st\)\) \{/.test(upd), 'the shared pattern is used');
    assert.ok(/st\.indexOf\("\\u00d7"\) >= 0 \? label\.replace\("x", "\\u00d7"\) : label/.test(upd), 'the sign of the app is kept');
});

test('with the extended speed picker off the row is left to the app', () => {
    const chk = src.slice(src.indexOf('function checkSpeedMenuState'), src.indexOf('var lastAutoTranslateOpenAt'));
    const off = chk.indexOf('VIDEO_CUSTOM_SPEED_KEY, true)) return;');
    const upd = chk.indexOf('updateSettingsMenuSubtitle(undefined, isShort);');
    assert.ok(off > 0 && upd > off, 'the row is rewritten only after the "picker off" return');
    assert.equal((chk.match(/updateSettingsMenuSubtitle\(/g) || []).length, 1);
});
