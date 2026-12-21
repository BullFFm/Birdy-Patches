// aislist.js: the card filter now runs in the shared tree pass and scans a card in one pass. Same results as before.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const root = 'extensions/extension/src/main/js/';
const read = f => fs.readFileSync(f, 'utf8');
const oldSrc = read(__dirname + '/fixtures/before-perf-pass/aislist-before-opt.js');
const newSrc = read(root + 'aislist.js');
const treeSrc = read(root + 'response-tree.js');

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];

const uc = n => 'UC' + String(n).padStart(22, 'x');
const BLOCK = [uc(1), uc(2), uc(3)], WARN = [uc(10), uc(11)], OTHER = [uc(20), uc(21), uc(22)];
const BLOCK_TXT = ['! comment', BLOCK[0], '  ' + BLOCK[1] + '  ', 'UCshort', '@nothandle', BLOCK[2]].join('\n');
const WARN_TXT = ['! w', WARN[0], WARN[1], '@WarnHandle', '@other_one', 'junk'].join('\n');

function world(mode, warnlist, useNew) {
    const features = [], reports = [], timers = [], requests = [];
    const store = {};
    if (mode) store['yt.leanback.default::YOUTV_AISLIST_MODE'] = JSON.stringify({ data: mode });
    if (warnlist) store['yt.leanback.default::YOUTV_AISLIST_WARNLIST'] = JSON.stringify({ data: true });
    const ctx = vm.createContext({
        localStorage: { getItem: k => (k in store ? store[k] : null) },
        setTimeout: (fn, d) => { timers.push({ fn, d }); return timers.length; }, clearTimeout() {},
        Date, Set, Array, Object, JSON, Math, Error,
    });
    ctx.window = ctx;
    ctx.youtv = {
        feature: f => features.push(f), report: m => reports.push(String(m)),
        rawParse: JSON.parse, t: k => k,
        request: (url, cb) => requests.push({ url, cb }),
        mentions: (t, m) => !t || (m.test ? m.test(t) : m.some(x => t.includes(x))),
    };
    if (useNew) vm.runInContext(treeSrc, ctx);
    vm.runInContext(useNew ? newSrc : oldSrc, ctx);
    const f = features.find(x => x.id === 'aislist');
    const w = { ctx, f, reports, timers, requests, store };
    w.load = () => {
        ctx.birdySyncAisList();
        for (const r of requests.splice(0)) r.cb(200, r.url.includes('blocklist') ? BLOCK_TXT : WARN_TXT);
    };
    w.respond = data => {
        const text = JSON.stringify(data);
        if (!useNew) { f.onResponse(data, { get() {} }, text); return; }
        if (f.beforeTree) f.beforeTree(data);
        const r = f.treeFilter;
        if ((!r.eligible || r.eligible(data)) && ctx.youtv.mentions(text, r.markers)) {
            const active = [{ rule: r, removed: 0 }];
            ctx.youtv.applyTreeFilters(data, active);
            if (active[0].removed && r.report) r.report(active[0].removed);
        }
    };
    return w;
}

function tileOf(r, kind, ids, handles, noise) {
    const inner = { metadata: { tileMetadataRenderer: { title: { simpleText: 'T' + Math.floor(r() * 1000) } } }, trackingParams: 'x' };
    const links = ids.map((id, i) => i % 3 === 0 ? { onTap: { innerTubeCommand: { browseEndpoint: { browseId: id, canonicalBaseUrl: handles[i] || undefined } } } }
        : i % 3 === 1 ? { channelId: id } : { externalChannelId: id });
    inner.links = links.length > 1 ? links.slice(0, 1).concat([links.slice(1)]) : links;
    if (noise && r() < 0.5) inner.thumbnail = { thumbnails: [{ url: 'u' }] };
    if (handles.length && !ids.length) inner.h = { browseEndpoint: { canonicalBaseUrl: handles[0] } };
    if (r() < 0.2) inner.bid = { browseEndpoint: { browseId: 12345, canonicalBaseUrl: 7 } };
    return { [kind]: inner };
}
function response(r) {
    const kinds = ['tileRenderer', 'gridVideoRenderer', 'videoRenderer', 'compactVideoRenderer', 'lockupViewModel', 'reelItemRenderer'];
    const n = Math.floor(r() * 14);
    const items = [];
    for (let i = 0; i < n; i++) {
        const t = r();
        if (t < 0.1) { items.push({ adSlotRenderer: {} }); continue; }
        if (t < 0.15) { items.push(null); continue; }
        const nid = Math.floor(r() * 3), ids = [], handles = [];
        for (let j = 0; j < nid; j++) ids.push(pick(r, BLOCK.concat(WARN, OTHER, OTHER, ['UCshort', 7])));
        if (r() < 0.3) handles.push(pick(r, ['/@warnhandle', '/@WarnHandle', '/@other', 'nope']));
        items.push(tileOf(r, pick(r, kinds), ids, handles, true));
    }
    const out = { contents: { shelf: { items }, deeper: [[{ x: items.slice(0, 3).map(i => JSON.parse(JSON.stringify(i))) }]] } };
    if (r() < 0.2) out.videoDetails = { channelId: pick(r, BLOCK.concat(WARN, OTHER, [undefined, 5])), title: pick(r, ['Title', '\u26A0 [AI] Title', 5]), author: pick(r, ['A', 7]) };
    if (r() < 0.1) out.plain = { value: 1 };
    return out;
}
const summarize = w => {
    const hid = w.reports.filter(x => /hid=/.test(x)).map(x => +/hid=(\d+)/.exec(x)[1]).reduce((a, b) => a + b, 0);
    let warned = 0;
    for (const t of w.timers.splice(0)) if (t.fn.name !== 'hidePlayerWarning' && t.d === 0) { try { t.fn(); } catch (e) {} }
    for (const x of w.reports) { const m = /warned=(\d+)/.exec(x); if (m) warned += +m[1]; }
    return { hid, warned };
};

test('same filtering as the walk of its own, in every mode, with and without the warnlist and before the lists are loaded', () => {
    let seen = 0, hidden = 0, marked = 0, players = 0;
    for (const mode of [undefined, 'off', 'warn', 'hide']) for (const warnlist of [false, true]) for (const loaded of [false, true]) {
        const a = world(mode, warnlist, false), b = world(mode, warnlist, true);
        if (loaded) { a.load(); b.load(); }
        for (let seed = 1; seed <= 40; seed++) {
            const d1 = response(mulberry32(seed * 7 + 1)), d2 = response(mulberry32(seed * 7 + 1));
            a.reports.length = b.reports.length = 0;
            a.respond(d1); b.respond(d2);
            assert.equal(JSON.stringify(d2), JSON.stringify(d1), [mode, warnlist, loaded, seed].join());
            const sa = summarize(a), sb = summarize(b);
            assert.deepEqual(sb, sa, 'counts ' + [mode, warnlist, loaded, seed].join());
            seen++; hidden += sa.hid; marked += sa.warned;
            if (d1.videoDetails && String(d1.videoDetails.title).indexOf('[AI]') === 2) players++;
        }
        // the 250 ms player warnings and the hide timers are the same
        const key = w => w.reports.filter(x => /player matched/.test(x)).length;
        assert.equal(key(b), key(a));
    }
    assert.ok(seen === 640 && hidden > 50 && marked > 50 && players > 5, [seen, hidden, marked, players].join());
});

test('the player warning timers are the same', () => {
    for (const [mode, warnlist] of [['warn', false], ['hide', true]]) {
        const a = world(mode, warnlist, false), b = world(mode, warnlist, true);
        a.load(); b.load();
        for (const id of [BLOCK[0], WARN[0], OTHER[0], undefined]) {
            for (const w of [a, b]) { w.timers.length = 0; w.respond({ videoDetails: { channelId: id, title: 'T', author: 'Au' } }); }
            const shape = w => w.timers.map(t => t.d + ':' + t.fn.name);
            assert.deepEqual(shape(b), shape(a), String(id));
        }
    }
});

test('the card scan', () => {
    const w = world('hide', true, true);
    w.load();
    const f = w.f.treeFilter.item;
    const card = (kind, body) => ({ [kind]: body });
    assert.equal(f(card('tileRenderer', { a: { browseEndpoint: { browseId: BLOCK[0] } } })), true);
    assert.equal(f(card('videoRenderer', { a: [{ b: { channelId: WARN[1] } }] })), true, 'warnlist channel hidden too');
    assert.equal(f(card('videoRenderer', { a: { browseEndpoint: { canonicalBaseUrl: '/@WARNhandle' } } })), true, 'handles compare lower case');
    assert.equal(f(card('videoRenderer', { a: { browseEndpoint: { canonicalBaseUrl: '@warnhandle' } } })), false, 'only /@ links');
    assert.equal(f(card('videoRenderer', { thumbnail: { x: { channelId: BLOCK[0] } }, trackingParams: { channelId: BLOCK[0] } })), false, 'service branches are not scanned');
    assert.equal(f({ notATile: { channelId: BLOCK[0] } }), false);
    assert.equal(f(null), false);
    assert.equal(f(card('tileRenderer', { a: { channelId: OTHER[0] } })), false);
    // a warn that comes first must not hide a later block: with the warnlist off only the block counts
    const off = world('warn', false, true); off.load();
    const g = off.f.treeFilter.item;
    const both = card('tileRenderer', { a: { channelId: WARN[0] }, b: { channelId: BLOCK[1] } });
    assert.equal(g(both), false);
    assert.equal(JSON.stringify(both).indexOf('[AI]'), -1, 'no title to mark on this card');
    const warnOnly = card('tileRenderer', { metadata: { tileMetadataRenderer: { title: { simpleText: 'V' } } }, a: { channelId: WARN[0] } });
    assert.equal(g(warnOnly), false);
    assert.equal(warnOnly.tileRenderer.metadata.tileMetadataRenderer.title.simpleText, 'V', 'warnlist off: not a match');
    // the scan is deeper than 16 levels? no: stops there, as before
    let deep = { channelId: BLOCK[0] }; for (let i = 0; i < 17; i++) deep = { n: deep };
    assert.equal(f(card('tileRenderer', deep)), false);
    let ok = { channelId: BLOCK[0] }; for (let i = 0; i < 15; i++) ok = { n: ok };
    assert.equal(f(card('tileRenderer', ok)), true);
});

test('registered as a tree filter that skips responses without channels, with the player step before the tree', () => {
    const w = world('hide', false, true);
    const r = w.f.treeFilter;
    assert.ok(r.markers.test('"browseId":"UCabc"') && r.markers.test('"canonicalBaseUrl":"/@x"') && !r.markers.test('{"a":1}'));
    assert.equal(typeof w.f.beforeTree, 'function');
    assert.equal(w.f.onResponse, undefined, 'no walk of its own');
    assert.equal(w.f.defaultEnabled, true);
    // mode off or lists empty: not eligible, the shared pass is not asked to walk for it
    assert.equal(r.eligible({ a: 1 }), false, 'lists not loaded yet');
    w.load();
    assert.equal(r.eligible({ a: 1 }), true);
    assert.equal(r.eligible(null), false);
    const off = world('off', false, true); off.load();
    assert.equal(off.f.treeFilter.eligible({ a: 1 }), false);
});

test('switching the mode off or the warnlist off after the lists are loaded takes effect at once; nothing is done before they are loaded', () => {
    for (const useNew of [false, true]) {
        const w = world('hide', true, useNew);
        // lists not loaded: nothing happens at all, not even the "no match" timer for the player
        w.timers.length = 0;
        const early = { videoDetails: { channelId: OTHER[0], title: 'T' }, items: [{ tileRenderer: { a: { channelId: BLOCK[0] } } }] };
        w.respond(early);
        assert.equal(early.items.length, 1);
        assert.equal(w.timers.filter(t => t.fn.name === 'hidePlayerWarning').length, 0, 'before the load (' + useNew + ')');
        w.load();
        const warnCard = () => ({ items: [{ videoRenderer: { a: { channelId: WARN[0] } } }, { videoRenderer: { a: { browseEndpoint: { canonicalBaseUrl: 'x@warnhandle' } } } }] });
        const d = warnCard(); w.respond(d);
        assert.equal(d.items.length, 1, 'a warnlist channel is hidden, a link that is no /@ handle stays (' + useNew + ')');
        // warnlist switched off: the loaded warn ids no longer count
        w.store['yt.leanback.default::YOUTV_AISLIST_WARNLIST'] = JSON.stringify({ data: false });
        w.ctx.birdySyncAisList();
        const d2 = warnCard(); w.respond(d2);
        assert.equal(d2.items.length, 2, 'warnlist off (' + useNew + ')');
        // mode switched off: nothing is touched, even a blocklisted card
        w.store['yt.leanback.default::YOUTV_AISLIST_MODE'] = JSON.stringify({ data: 'off' });
        w.ctx.birdySyncAisList();
        const d3 = { items: [{ videoRenderer: { a: { channelId: BLOCK[0] } } }] }; w.respond(d3);
        assert.equal(d3.items.length, 1, 'mode off (' + useNew + ')');
        if (useNew) assert.equal(w.f.treeFilter.eligible({ a: 1 }), false);
    }
});
