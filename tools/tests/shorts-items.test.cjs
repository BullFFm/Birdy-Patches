const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../../extensions/extension/src/main/js');
const oldSource = fs.readFileSync(path.join(__dirname, 'fixtures/before-perf-pass/shorts-before-opt.js'), 'utf8');
const newSource = fs.readFileSync(path.join(root, 'shorts.js'), 'utf8');

function load(source, extra = {}) {
    const features = {}; const reports = [];
    const intervals = []; let now = 5000; const store = Object.assign({}, extra.store || {});
    const ctx = vm.createContext(Object.assign({
        youtv: { feature: def => { features[def.id] = def; }, report: m => reports.push(m), rawParse: JSON.parse },
        localStorage: { getItem: k => (k in store ? store[k] : null) },
        Date: { now: () => now }, setInterval: fn => { intervals.push(fn); return 1; }, Intl
    }, extra.globals || {}));
    vm.runInContext('window = this;', ctx);
    vm.runInContext(source, ctx);
    return { features, reports, intervals, ctx, store, advance: ms => { now += ms; } };
}

// ---- the two item checks ------------------------------------------------------------------------
let seed = 99;
const rnd = n => {   // mulberry32
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
};
const pick = a => a[rnd(a.length)];
function renderer() {
    const o = {};
    if (rnd(3) === 0) o.style = pick(['TILE_STYLE_YTLR_SHORTS', 'TILE_STYLE_YTLR_DEFAULT']);
    if (rnd(3) === 0) o.contentType = pick(['TILE_CONTENT_TYPE_SHORTS', 'TILE_CONTENT_TYPE_VIDEO']);
    if (rnd(4) === 0) o.onSelectCommand = pick([{ reelWatchEndpoint: {} }, { watchEndpoint: {} }]);
    if (rnd(5) === 0) o.navigationEndpoint = pick([{ reelWatchEndpoint: {} }, {}]);
    if (rnd(5) === 0) o.rendererContext = { commandContext: { onTap: { innertubeCommand: pick([{ reelWatchEndpoint: {} }, {}]) } } };
    if (rnd(4) === 0) o.thumbnailOverlays = [null, { thumbnailOverlayTimeStatusRenderer: { style: pick(['SHORTS', 'DEFAULT']) } }];
    if (rnd(4) === 0) o.header = { tileHeaderRenderer: { thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: pick(['SHORTS', 'DEFAULT']) } }] } };
    return rnd(12) === 0 ? pick([0, 'x', null, true]) : o;
}
function item() {
    const o = {};
    const keys = ['tileRenderer', 'gridVideoRenderer', 'videoRenderer', 'compactVideoRenderer', 'lockupViewModel'];
    for (let i = rnd(3); i > 0; i--) o[pick(keys)] = renderer();
    if (rnd(6) === 0) o.guideEntryRenderer = pick([{ navigationEndpoint: { reelWatchEndpoint: {} } }, { navigationEndpoint: {} }, {}, 0]);
    if (rnd(6) === 0) o.shelfRenderer = pick([{ tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS' }, { tvhtml5ShelfRendererType: 'X' }, {}, null]);
    if (rnd(8) === 0) o[pick(['reelShelfRenderer', 'reelItemRenderer', 'shortsLockupViewModel'])] = pick([{}, 0, null, 1]);
    if (rnd(8) === 0) o.other = {};
    return rnd(15) === 0 ? pick([null, 0, 'x', [], undefined]) : o;
}

test('isShorts and isShortItemAnywhere answer like before on random items (several renderer names per item included)', () => {
    const o = load(oldSource), n = load(newSource);
    let shorts = 0, anywhere = 0;
    for (let i = 0; i < 20000; i++) {
        const it = item();
        const a = o.features.shorts.treeFilter.item(it), b = n.features.shorts.treeFilter.item(it);
        assert.equal(b, a, 'isShorts ' + JSON.stringify(it));
        const c = o.features['shorts-everywhere'].treeFilter.item(it), d = n.features['shorts-everywhere'].treeFilter.item(it);
        assert.equal(d, c, 'anywhere ' + JSON.stringify(it));
        if (a) shorts++; if (c) anywhere++;
    }
    assert.ok(shorts > 500 && anywhere > 3000, 'the generator must reach both outcomes (' + shorts + ', ' + anywhere + ')');
});

test('text markers are regular expressions that still match every word the old lists had', () => {
    const o = load(oldSource), n = load(newSource);
    for (const id of ['shorts', 'shorts-everywhere']) {
        const re = n.features[id].treeFilter.markers;
        assert.equal(typeof re.test, 'function');
        for (const word of o.features[id].treeFilter.markers) assert.ok(re.test('{"a":"' + word + '"}'), id + ' ' + word);
        assert.ok(!re.test('{"videoRenderer":{"title":"hello"}}'), id);
    }
});

// ---- auto-scroll --------------------------------------------------------------------------------
function player(source) {
    const sent = []; const counts = { querySelector: 0, getVideoData: 0 };
    const video = { paused: false, seeking: false, readyState: 4, duration: 30, currentTime: 0, videoHeight: 1920, videoWidth: 1080,
        listeners: {}, addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); } };
    let current = video;
    const body = { dispatchEvent: e => { sent.push(e.type + ':' + e.key); return true; } };
    const keyListeners = [];
    const g = {
        document: { hidden: false, body, activeElement: null, documentElement: {}, getElementById: id => (id === 'movie_player' ? moviePlayer : null),
            querySelector: () => { counts.querySelector++; return null; }, querySelectorAll: () => [current] },
        location: { href: 'https://www.youtube.com/tv#/shorts/AAAAAAAAAAA', hash: '#/shorts/AAAAAAAAAAA' },
        KeyboardEvent: class { constructor(type, o) { this.type = type; this.key = o.key; } },
        addEventListener: (t, f) => keyListeners.push([t, f])
    };
    const moviePlayer = { getVideoData: () => { counts.getVideoData++; return { video_id: 'AAAAAAAAAAA' }; } };
    const env = load(source, { globals: g, store: { 'yt.leanback.default::YOUTV_SHORTS_AUTOSCROLL': '{"data":true}' } });
    return { env, video, sent, counts, keyListeners, useVideo: v => { current = v; }, setHash: h => { g.location.hash = h; g.location.href = 'https://www.youtube.com/tv' + h; } };
}
function timeline(source, mutate) {
    const p = player(source);
    const t = (ms, cur, fn) => { p.env.advance(ms); p.video.currentTime = cur; if (fn) fn(); p.env.intervals.forEach(f => f()); (p.video.listeners.timeupdate || []).forEach(f => f()); };
    mutate(p, t);
    return p;
}
const watch = p => p.setHash('#/watch?v=AAAAAAAAAAA');

test('auto-scroll: a looping Short advances once, a normal video never does, and the answer is the same as before', () => {
    const run = source => {
        const p = timeline(source, (p, t) => {
            t(300, 1); t(300, 6); t(300, 7); t(300, 8);              // playing
            t(300, 0.5);                                              // loop-back -> advance
            t(300, 5); t(300, 9); t(300, 0.4);                        // again within 2 s: throttled
            p.env.advance(3000); t(300, 6); t(300, 0.5);              // 3 s later: advances again
            watch(p); p.video.videoHeight = 720; p.video.videoWidth = 1280;
            t(300, 7); t(300, 8); t(300, 0.5); p.env.advance(3000); t(300, 9); t(300, 0.3);   // not a Short: nothing
        });
        return p.sent.join(',');
    };
    const before = run(oldSource), after = run(newSource);
    assert.equal(after, before);
    assert.equal(after.split(',').length, 4, 'two advances = keydown+keyup twice: ' + after);
});

test('auto-scroll: a normal video does not look the video id up, and a Short is asked about once per 150 ms', () => {
    const quiet = source => timeline(source, (p, t) => { watch(p); p.video.videoHeight = 720; p.video.videoWidth = 1280; t(300, 2); t(300, 3); t(300, 4); });
    assert.equal(quiet(newSource).counts.getVideoData, 0);
    assert.ok(quiet(oldSource).counts.getVideoData > 0);
    const asks = source => { const p = timeline(source, (p, t) => { watch(p); p.video.videoHeight = 720; p.video.videoWidth = 1280; p.counts.querySelector = 0; t(300, 2); t(300, 3); }); return p.counts.querySelector; };
    assert.ok(asks(newSource) < asks(oldSource), asks(newSource) + ' vs ' + asks(oldSource));
});

test('auto-scroll: a recent key press by the user holds the advance back; a synthetic one does not count', () => {
    const run = (source, trusted) => timeline(source, (p, t) => {
        t(300, 6); t(300, 7); t(300, 8);
        p.keyListeners.filter(k => k[0] === 'keydown').forEach(k => k[1]({ isTrusted: trusted }));
        t(300, 0.5);
    }).sent.length;
    assert.equal(run(newSource, true), 0);
    assert.equal(run(oldSource, true), 0);
    assert.equal(run(newSource, false), 2);
    assert.equal(run(oldSource, false), 2);
});

test('the 150 ms answer belongs to one video: another video is asked about at once', () => {
    const lookups = source => {
        const p = player(source);
        watch(p); p.video.videoHeight = 720; p.video.videoWidth = 1280;
        const other = Object.assign({}, p.video, { listeners: {} });
        p.env.intervals.forEach(f => f());          // binds the first video, asks about it
        p.counts.querySelector = 0;
        p.useVideo(other);
        p.env.intervals.forEach(f => f());          // same instant, another video
        return p.counts.querySelector;
    };
    assert.ok(lookups(newSource) > 0);
    assert.equal(lookups(newSource) > 0, lookups(oldSource) > 0);
});
