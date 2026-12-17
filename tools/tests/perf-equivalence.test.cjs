// The performance pass (set lookup in ads isAdItem, allocation-free Shorts overlay check, Shorts
// "everywhere" joining the shared tree pass) must not change what gets removed.
// Reference copies of the previous ads/premium/shorts live in fixtures/before-perf-pass.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../../extensions/extension/src/main/js/');
const reference = path.resolve(__dirname, 'fixtures/before-perf-pass');

function engine(scriptsDir, everywhereEnabled) {
    const defs = [];
    const youtv = {
        feature: f => { defs.push(f); return f; }, report() {}, rawParse: JSON.parse,
        mentions: (t, m) => !t || (m.test ? m.test(t) : m.some(k => t.includes(k)))
    };
    const sandbox = vm.createContext({
        youtv, localStorage: { getItem: k => (k.endsWith('SHORTS_EVERYWHERE') && everywhereEnabled) ? '{"data":true}' : null }
    });
    vm.runInContext('window = this;', sandbox);
    vm.runInContext(fs.readFileSync(path.join(root, 'response-tree.js'), 'utf8'), sandbox);
    for (const name of ['ads', 'premium', 'shorts']) {
        vm.runInContext(fs.readFileSync(path.join(scriptsDir, name + '.js'), 'utf8'), sandbox);
    }
    // Same order as runtime.js: shared tree pass first, then plain onResponse handlers.
    return function run(data, text) {
        const active = [];
        for (const f of defs) {
            if (!f.treeFilter) continue;
            const rule = f.treeFilter;
            if (f.beforeTree) f.beforeTree(data);
            if ((!rule.eligible || rule.eligible(data)) && youtv.mentions(text, rule.markers)) active.push({ rule, removed: 0 });
        }
        if (active.length) youtv.applyTreeFilters(data, active);
        for (const f of defs) if (f.onResponse) f.onResponse(data, { get: () => true }, text);
        return data;
    };
}

let seed = 20261213;
const random = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
const pick = list => list[random(list.length)];
const AD_KEYS = ['adSlotRenderer', 'inFeedAdLayoutRenderer', 'promotedVideoRenderer', 'reelAdRenderer', 'adParams',
    'qrCodeRenderer', 'shoppingOverlayRenderer', 'productListRenderer', 'adSlotLoggingData', 'bannerPromoRenderer'];
function leaf() {
    switch (random(26)) {
        case 0: return { adSlotRenderer: { id: random(9) } };
        case 1: return { [pick(AD_KEYS)]: {} };
        case 2: return { isAd: true };
        case 3: return { isAd: false, tileRenderer: { title: 'keep' } };
        case 4: return { mealbarPromoRenderer: {} };
        case 5: return { openPopupAction: { popup: { upsellDialogRenderer: {} } } };
        case 6: return { shelfRenderer: { tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS' } };
        case 7: return { guideEntryRenderer: { navigationEndpoint: { reelWatchEndpoint: {} } } };
        case 8: return { guideEntryRenderer: { navigationEndpoint: { browseEndpoint: {} } } };
        case 9: return { reelShelfRenderer: {} };
        case 10: return { reelItemRenderer: {} };
        case 11: return { shortsLockupViewModel: {} };
        case 12: return { tileRenderer: { style: 'TILE_STYLE_YTLR_SHORTS' } };
        case 13: return { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_SHORTS' } };
        case 14: return { gridVideoRenderer: { navigationEndpoint: { reelWatchEndpoint: {} } } };
        case 15: return { videoRenderer: { onSelectCommand: { reelWatchEndpoint: {} } } };
        case 16: return { lockupViewModel: { rendererContext: { commandContext: { onTap: { innertubeCommand: { reelWatchEndpoint: {} } } } } } };
        case 17: return { tileRenderer: { thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'SHORTS' } }] } };
        case 18: return { tileRenderer: { header: { tileHeaderRenderer: { thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'SHORTS' } }, null] } } } };
        case 19: return { tileRenderer: { header: { tileHeaderRenderer: { thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'DEFAULT' } }] } }, thumbnailOverlays: 'not-an-array' } };
        case 20: return { command: { reelWatchEndpoint: { adParams: 'x' } } };
        case 21: return { reelPlayerOverlayRenderer: { style: 'REEL_PLAYER_OVERLAY_STYLE_AD' } };
        case 22: return { reelPlayerOverlayRenderer: { style: 'other', adBadgeRenderer: {} } };
        case 23: return [leaf()];
        case 24: return random(2) ? 'keep' : null;
        default: return { tileRenderer: { title: 'keep', id: random(99) } };
    }
}
function node(depth) {
    if (!depth) return leaf();
    switch (random(5)) {
        case 0: return Array.from({ length: random(6) }, () => node(depth - 1));
        case 1: return { contents: node(depth - 1), items: node(depth - 1) };
        case 2: return { playerResponse: { adPlacements: [], adSlots: [], playerAds: [] }, items: node(depth - 1) };
        case 3: return { adSlotRenderer: { items: node(depth - 1) }, title: 'keep' };
        default: return leaf();
    }
}

for (const everywhere of [true, false]) {
    test('ads/premium/shorts output is unchanged on random trees (shorts-everywhere ' + (everywhere ? 'on' : 'off') + ')', () => {
        const before = engine(reference, everywhere), after = engine(root, everywhere);
        let removedSomething = 0;
        for (let i = 0; i < 400; i++) {
            const input = { contents: node(5), onResponseReceivedActions: [] };
            const text = JSON.stringify(input);
            const expected = before(structuredClone(input), text);
            const actual = after(structuredClone(input), text);
            assert.deepEqual(actual, expected, 'case ' + i + ': ' + text);
            if (JSON.stringify(expected) !== text) removedSomething++;
        }
        assert.ok(removedSomething > 100, 'the generator must exercise removals (' + removedSomething + ')');
    });
}

test('Shorts "everywhere" still obeys its own switch and its text markers', () => {
    const input = { contents: [{ tileRenderer: { style: 'TILE_STYLE_YTLR_SHORTS' } }, { tileRenderer: { title: 'keep' } }] };
    const on = engine(root, true)(structuredClone(input), JSON.stringify(input));
    assert.equal(on.contents.length, 1);
    const off = engine(root, false)(structuredClone(input), JSON.stringify(input));
    assert.equal(off.contents.length, 2);
    const noMarker = { contents: [{ tileRenderer: { title: 'keep' } }] };
    assert.deepEqual(engine(root, true)(structuredClone(noMarker), JSON.stringify(noMarker)), noMarker);
});

// ---- JSON.parse hook: tiny flat values skip the per-feature work --------------------------------
function hookContext() {
    let reads = 0;
    const context = vm.createContext({
        document: { documentElement: { lang: 'en' }, title: 'YouTube' }, navigator: { language: 'en' },
        location: { hostname: 'www.youtube.com', href: 'https://www.youtube.com/tv' },
        __farotvTranslations: { en: JSON.parse(fs.readFileSync(path.resolve(root, '../locales/en.json'), 'utf8')) },
        setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, KeyboardEvent: function () {}, Intl
    });
    vm.runInContext(`window = this; Storage = function () {}; Storage.prototype.setItem = function () {};
        localStorage = { getItem: function () { __read(); return null; }, setItem() {}, removeItem() {} };
        _yttv = {};`, context);
    context.__read = () => { reads++; };
    for (const name of ['i18n', 'runtime', 'response-tree', 'ads', 'premium', 'shorts', 'topics', 'ryd']) {
        vm.runInContext(fs.readFileSync(path.join(root, name + '.js'), 'utf8'), context);
    }
    return { context, reads: () => reads, reset: () => { reads = 0; } };
}

test('tiny flat JSON values are returned untouched without reading settings', () => {
    const h = hookContext();
    h.reset();
    for (const text of ['{"data":true}', '{"data":"220,75,45"}', '[1,2,3]', '"x"', '42', 'null'])
        assert.equal(JSON.stringify(vm.runInContext('JSON.parse(' + JSON.stringify(text) + ')', h.context)), JSON.stringify(JSON.parse(text)));
    assert.equal(h.reads(), 0);
});

test('real responses, even short nested ones, still reach the filters', () => {
    const h = hookContext();
    const text = JSON.stringify({ contents: { items: [{ tileRenderer: { a: 1 } }, { adSlotRenderer: {} }] } });
    const parsed = vm.runInContext('JSON.parse(' + JSON.stringify(text) + ')', h.context);
    assert.equal(parsed.contents.items.length, 1);
    assert.ok(h.reads() > 0);
    const nested = vm.runInContext('JSON.parse(\'{"a":{"adSlotRenderer":{}}}\')', h.context);
    assert.equal(JSON.stringify(nested), '{"a":{"adSlotRenderer":{}}}'); // nested but not a list: unchanged, as before
});

// ---- The bundle can be injected twice into one page: the second copy must not poll again ----------
test('a second injection of ads.js and shorts.js registers no extra timers or key listeners', () => {
    let intervals = 0, listeners = 0;
    const defs = new Set();
    const sandbox = vm.createContext({
        document: { hidden: false, head: { appendChild() {} }, createElement: () => ({ style: {} }), getElementById: () => null },
        location: { hash: '' }, setInterval: () => { intervals++; return 1; }, KeyboardEvent: function () {},
        addEventListener: () => { listeners++; },
        youtv: { feature: d => (defs.has(d.id) ? undefined : (defs.add(d.id), { enabled: () => true, settings: { get: () => false } })), report() {}, rawParse: JSON.parse, mentions: () => true }
    });
    vm.runInContext('window = this; localStorage = { getItem() { return null; } };', sandbox);
    const load = () => ['ads', 'shorts'].forEach(n => vm.runInContext(fs.readFileSync(path.join(root, n + '.js'), 'utf8'), sandbox));
    load();
    const first = { intervals, listeners };
    assert.ok(first.intervals >= 2 && first.listeners >= 1, 'first copy registers its timers: ' + JSON.stringify(first));
    load();
    assert.deepEqual({ intervals, listeners }, first);
});

// player.js is not loaded by the other tests, so its small timer helper is checked on its own:
// a held D-pad key must not pile up timers, yet the last key press must still be followed by a run.
test('player.js coalesce: one timer at a time, last call is always followed by a run', () => {
    const src = fs.readFileSync(path.join(root, 'player.js'), 'utf8');
    const m = src.match(/function coalesce\(fn, delay\) \{[\s\S]*?\n    \}\n/);
    assert.ok(m, 'coalesce() not found in player.js');
    let now = 0, id = 0, timers = [], maxPending = 0;
    const fakeSetTimeout = (f, d) => { timers.push({ id: ++id, at: now + d, f }); maxPending = Math.max(maxPending, timers.length); return id; };
    const advance = to => {
        for (;;) {
            timers.sort((a, b) => a.at - b.at);
            const t = timers[0];
            if (!t || t.at > to) break;
            timers.shift(); now = t.at; t.f();
        }
        now = to;
    };
    const coalesce = new Function('setTimeout', m[0] + '\nreturn coalesce;')(fakeSetTimeout);
    const runs = [];
    const held = coalesce(() => runs.push(now), 30);
    for (let t = 0; t <= 100; t += 10) { advance(t); held(); }
    advance(1000);
    assert.equal(maxPending, 1, 'never more than one pending timer');
    assert.ok(runs[runs.length - 1] >= 130, 'a run happens at least 30 ms after the last call: ' + runs);
    assert.equal(timers.length, 0, 'no leftover timers');
    runs.length = 0; now = 2000;
    held(); advance(2100);
    assert.equal(runs.length, 1, 'a single call runs exactly once');
    let calls = 0;
    const flaky = coalesce(() => { calls++; if (calls === 1) throw new Error('boom'); }, 10);
    flaky(); flaky();
    try { advance(now + 10); } catch (e) { /* the first run throws */ }
    advance(now + 100);
    flaky(); advance(now + 100);
    assert.ok(calls >= 2, 'a throwing run does not wedge the helper');
});

// OK on a tile titled "Sleep Music 8 hours" used to start the sleep timer: the ancestor-text check matched
// /^Sleep\s/ on the tile and on every container whose text begins with it.
test('player.js isSleepElement only matches the sleep button labels', () => {
    const src = fs.readFileSync(path.join(root, 'player.js'), 'utf8');
    const m = src.match(/var SLEEP_LABEL_RE = (\/.*\/);/);
    assert.ok(m, 'SLEEP_LABEL_RE not found in player.js');
    const re = new Function('return ' + m[1])();
    for (const label of ['Sleep', 'Sleep 30m', 'Sleep 12:30', 'Sleep 120:05']) assert.ok(re.test(label), label);
    for (const title of ['Sleep Music 8 hours', 'Sleep sounds', 'Sleeping', 'Sleep 8 hours', 'Sleep']
        .slice(0, 4)) assert.ok(!re.test(title), title);
});

// backgroundPromoRenderer is also YouTube's empty-state message ("No results"); only a Premium offer goes.
test('premium: empty-state backgroundPromo stays, Premium upsell variants go', () => {
    const defs = [];
    const sandbox = vm.createContext({ youtv: { feature: f => { defs.push(f); return f; }, report() {} } });
    vm.runInContext('window = this;', sandbox);
    vm.runInContext(fs.readFileSync(path.join(root, 'premium.js'), 'utf8'), sandbox);
    const rule = defs[0].treeFilter;
    const emptyState = { backgroundPromoRenderer: { title: { simpleText: 'No results' }, bodyText: { simpleText: 'Try different keywords' } } };
    const premiumOffer = { backgroundPromoRenderer: { title: { simpleText: 'Try it' }, command: { ypcGetOffersEndpoint: {} } } };
    assert.equal(rule.item(emptyState), false);
    assert.equal(rule.item(premiumOffer), true);
    assert.equal(rule.item({ mealbarPromoRenderer: {} }), true);
    assert.equal(rule.item({ openPopupAction: { popup: { upsellDialogRenderer: {} } } }), true);
    assert.equal(rule.key('backgroundPromoRenderer'), false);
    assert.ok(rule.markers.test('xbackgroundPromoRenderer'), 'text pre-check still looks for it');
});
