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

// A list that scrolls for real: rows are laid out from scrollTop like in the browser.
function makeWorld(opts) {
    opts = opts || {};
    const calls = { closed: 0, dismissed: 0, selected: [], listeners: [], removed: 0, scrollIntoView: 0 };
    let scrollTop = 0;
    const max = RATES.length * (ITEM_H + GAP) - GAP + 24 - LIST_H;
    const list = {
        getBoundingClientRect: () => ({ top: LIST_TOP, bottom: LIST_TOP + LIST_H, height: LIST_H }),
        get scrollTop() { return scrollTop; },
        set scrollTop(v) { if (!opts.stuck) scrollTop = Math.max(0, Math.min(max, v)); }
    };
    const items = RATES.map((r, i) => {
        const cls = new Set();
        return {
            classList: { add: c => cls.add(c), remove: c => cls.delete(c), has: c => cls.has(c) },
            getAttribute: n => n === 'data-rate' ? String(r) : null,
            focus() { items.focused = i; },
            scrollIntoView() { calls.scrollIntoView++; scrollTop = Math.min(max, i * (ITEM_H + GAP)); },
            getBoundingClientRect() {
                const top = LIST_TOP + i * (ITEM_H + GAP) - scrollTop;
                return { top, bottom: top + ITEM_H, height: ITEM_H };
            }
        };
    });
    const win = {
        addEventListener: (t, f, c) => calls.listeners.push([t, f, c]),
        removeEventListener: () => { calls.removed++; }
    };
    const sandbox = {
        window: win, Date, Math, parseFloat,
        closeCustomSpeedDrawer: () => { calls.closed++; ctx.detachSpeedKeys(); },
        dismissNativeSpeedDialog: () => { calls.dismissed++; }
    };
    const ctx = vm.createContext(sandbox);
    vm.runInContext(code + ';this.speedNavGet=function(){return speedNav;};this.onSpeedDrawerKey=onSpeedDrawerKey;this.attachSpeedKeys=attachSpeedKeys;this.detachSpeedKeys=detachSpeedKeys;this.moveSpeedFocus=moveSpeedFocus;this.scrollSpeedItemIntoView=scrollSpeedItemIntoView;', ctx);
    const nav = { list, items, idx: 3, openedAt: Date.now() - 1000, select: r => calls.selected.push(r) };
    ctx.attachSpeedKeys(nav);
    const press = (keyCode, extra) => {
        const ev = Object.assign({ keyCode, prevented: 0, stopped: 0, immediate: 0,
            preventDefault() { this.prevented++; }, stopPropagation() { this.stopped++; }, stopImmediatePropagation() { this.immediate++; } }, extra);
        ctx.onSpeedDrawerKey(ev);
        return ev;
    };
    return { ctx, nav, list, items, calls, press, rowRect: i => items[i].getBoundingClientRect(), get scrollTop() { return scrollTop; }, max };
}

function visible(w, i) {
    const r = w.rowRect(i);
    return r.top >= LIST_TOP - 1 && r.bottom <= LIST_TOP + LIST_H + 1;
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

test('a WebView that ignores scrollTop still scrolls through scrollIntoView', () => {
    const w = makeWorld({ stuck: true });
    for (let i = 0; i < 6; i++) w.press(40);
    assert.ok(w.calls.scrollIntoView > 0);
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

test('Back, Escape, Backspace and Left close the drawer, hand the key to the native dialog and release the keys', () => {
    for (const code of [4, 27, 8, 37]) {
        const w = makeWorld();
        const ev = w.press(code);
        assert.equal(w.calls.closed, 1, 'code ' + code);
        assert.equal(w.calls.dismissed, 1);
        assert.ok(ev.immediate);
        assert.equal(w.ctx.speedNavGet(), null, 'detached');
        const again = w.press(40);                  // after the close the keys are no longer taken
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

test('source: the drawer attaches the keys on open and releases them on close; layout does not rely on 100vh', () => {
    const open = src.slice(src.indexOf('function openCustomSpeedDrawer'), src.indexOf('function checkSpeedMenuState'));
    assert.ok(/attachSpeedKeys\(nav\)/.test(open), 'attached when the drawer is shown');
    assert.ok(/attachSpeedKeys\(existingNav\)/.test(open), 'and when a closing drawer is reopened');
    assert.ok(!/item\.onkeydown|el\.onkeydown/.test(open), 'no second row-level key path');
    const close = src.slice(src.indexOf('function closeCustomSpeedDrawer'), src.indexOf('function openCustomSpeedDrawer'));
    assert.ok(/detachSpeedKeys\(\)/.test(close));
    assert.ok(/"bottom: 0 !important; "/.test(open) && !/height: 100vh !important; " \+\s*\n\s*"background: #0f0f0f/.test(open), 'drawer is pinned top and bottom');
    assert.ok(/"flex: 1 1 0 !important; "/.test(open) && /"min-height: 0 !important; "/.test(open), 'list takes the remaining height');
});
