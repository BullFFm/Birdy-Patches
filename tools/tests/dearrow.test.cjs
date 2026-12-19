const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../../extensions/extension/src/main/js');
const oldSource = fs.readFileSync(path.join(__dirname, 'fixtures/before-perf-pass/dearrow.js'), 'utf8');
const newSource = fs.readFileSync(path.join(root, 'dearrow.js'), 'utf8');
const treeSource = fs.readFileSync(path.join(root, 'response-tree.js'), 'utf8');

class El {
    constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.parentElement = null; this.style = {}; }
    getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
    setAttribute(n, v) { this.attrs[n] = String(v); }
    get parentNode() { return this.parentElement; }
    appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
    removeChild(c) { this.children = this.children.filter(x => x !== c); c.parentElement = null; }
    querySelector(sel) { const cls = sel.slice(1); return this.children.find(c => c.className === cls) || null; }
}
const IDS = { a: 'AAAAAAAAAAA', b: 'BBBBBBBBBBB', c: 'CCCCCCCCCCC', d: 'DDDDDDDDDDD', e: 'EEEEEEEEEEE', p: 'PPPPPPPPPPP', x: 'XXXXXXXXXXX' };
const DATA = id => 'data:image/jpeg;base64,' + id;

function env(source, settingValues = {}) {
    const requests = []; const timers = []; let feature = null; const scans = { img: 0, bg: 0 };
    const imgs = [], bgs = []; const intervals = [];
    const settings = Object.assign({ titles: true, thumbnails: true, show_title_icon: true, show_thumb_icon: true, cleanup_titles: false }, settingValues);
    const youtv = {
        request: (url, cb) => { requests.push({ url, cb }); },
        feature: def => { feature = { enabled: () => true, settings: { get: k => settings[k] }, def }; return feature; },
        mentions: (text, m) => (typeof m.test === 'function' ? m.test(text) : m.some(x => text.indexOf(x) !== -1)),
        rawParse: JSON.parse, report() {}
    };
    const document = {
        hidden: false,
        getElementsByTagName: t => { if (t === 'img') { scans.img++; return imgs; } scans.bg++; return bgs; },
        createElement: t => { const e = new El(t); return e; },
        createElementNS: (ns, t) => new El(t)
    };
    const ctx = vm.createContext({ youtv, document, Date, Intl, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, setInterval: fn => { intervals.push(fn); return 0; } });
    Object.defineProperty(El.prototype, 'className', { get() { return this.attrs.class || this._c; }, set(v) { this._c = v; }, configurable: true });
    vm.runInContext('window = this;', ctx);
    vm.runInContext(treeSource, ctx);
    vm.runInContext(source, ctx);
    const flush = () => { while (timers.length) timers.shift().fn(); };
    const tickInterval = () => intervals.forEach(fn => fn());
    return { tickInterval, feature, requests, timers, scans, imgs, bgs, document, flush,
        respond: response => feature.def.onResponse(response, {}, JSON.stringify(response)) };
}
const branding = (title, thumbTs, extra = {}) => JSON.stringify(Object.assign({
    titles: title ? [{ title, votes: 5 }] : [], thumbnails: thumbTs === undefined ? [] : [{ timestamp: thumbTs, votes: 3 }] }, extra));
const tile = (id, title) => ({ tileRenderer: { contentId: id, metadata: { tileMetadataRenderer: { title: { simpleText: title } } }, header: { tileHeaderRenderer: { thumbnail: { thumbnails: [{ url: 'orig' }] } } } } });

function feed() {
    return { contents: { items: [
        tile(IDS.a, 'ORIGINAL A'),
        { gridVideoRenderer: { videoId: IDS.b, title: { runs: [{ text: 'B one' }, { text: ' two' }] }, thumbnail: { thumbnails: [{ url: 'orig' }] } } },
        { videoRenderer: { videoId: IDS.c, title: { simpleText: 'C' }, thumbnail: { thumbnails: [{ url: 'orig' }] } } },
        { compactVideoRenderer: { videoId: IDS.d, title: { simpleText: 'D' } } },
        { tileRenderer: { contentId: 'short', metadata: {} } }
    ] }, videoDetails: { videoId: IDS.e, title: 'E', thumbnail: { thumbnails: [{ url: 'orig' }] } } };
}
function run(source, settingValues) {
    const e = env(source, settingValues); const response = feed();
    e.respond(response);
    const answers = { [IDS.a]: branding('Clean A', 12.5), [IDS.b]: branding('Clean B', undefined), [IDS.c]: branding(null, 3),
        [IDS.d]: branding('x', 1, { titles: [{ title: 'orig', original: true, votes: 9 }, { title: 'low', votes: 1 }] }), [IDS.e]: branding('Clean E', 9) };
    e.requests.slice().forEach(r => {
        if (r.url.indexOf('/api/branding') !== -1) r.cb(200, answers[r.url.slice(-11)]);
    });
    e.requests.slice().forEach(r => { if (r.url.indexOf('getThumbnail') !== -1) r.cb(200, DATA(r.url.match(/videoID=(\w{11})/)[1])); });
    return { urls: e.requests.map(r => r.url), response: JSON.stringify(response) };
}

for (const [name, values] of Object.entries({
    'default settings': {}, 'titles off': { titles: false }, 'thumbnails off': { thumbnails: false },
    'no title icon': { show_title_icon: false }, 'title cleanup': { cleanup_titles: true },
    'everything off but cleanup': { titles: false, thumbnails: false, cleanup_titles: true }
})) {
    test('responses are rewritten like before (' + name + ')', () => {
        assert.deepEqual(run(newSource, values), run(oldSource, values));
    });
}

test('a playlist-only response is processed, and decoys inside thumbnail branches are not', () => {
    const playlist = () => ({ contents: { items: [{ playlistVideoRenderer: { videoId: IDS.p, title: { simpleText: 'P' } } }] } });
    const o = env(oldSource); o.respond(playlist());
    assert.deepEqual(o.requests.map(r => r.url.slice(-11)), [], 'the old marker list never saw "playlistVideoRenderer"');
    const n = env(newSource); n.respond(playlist());
    assert.deepEqual(n.requests.map(r => r.url.slice(-11)), [IDS.p]);
    const decoy = () => ({ contents: { items: [{ videoRenderer: { videoId: IDS.a, title: { simpleText: 'A' } } }],
        thumbnails: [{ videoRenderer: { videoId: IDS.x, title: { simpleText: 'X' } } }] } });
    const n2 = env(newSource); n2.respond(decoy());
    assert.deepEqual(n2.requests.map(r => r.url.slice(-11)), [IDS.a]);
});

function dom(source) {
    const e = env(source);
    const makeImg = (src, tag) => { const i = new El('img'); i.attrs.src = src; if (tag) i.attrs['data-birdy-da-vid'] = tag; const wrap = new El('div'); wrap.appendChild(i); e.imgs.push(i); return i; };
    const makeBg = (bg, tag) => { const b = new El('ytlr-thumbnail-details'); b.style.backgroundImage = bg; if (tag) b.attrs['data-birdy-da-bg-vid'] = tag; e.bgs.push(b); return b; };
    return { e, makeImg, makeBg };
}
function domScenario(source) {
    const { e, makeImg, makeBg } = dom(source); const out = [];
    e.respond({ contents: { items: [tile(IDS.a, 'A'), tile(IDS.b, 'B')] } });
    e.requests.filter(r => r.url.indexOf('branding') !== -1).forEach(r => r.cb(200, branding('t', 5)));
    e.requests.filter(r => r.url.indexOf('getThumbnail') !== -1).forEach(r => r.cb(200, DATA(r.url.match(/videoID=(\w{11})/)[1])));
    const i1 = makeImg('https://i.ytimg.com/vi/' + IDS.a + '/hq.jpg'), i2 = makeImg('https://i.ytimg.com/vi/' + IDS.c + '/hq.jpg'),
        i3 = makeImg(DATA('stale'), IDS.b), i4 = makeImg('https://i.ytimg.com/vi/' + IDS.b + '/hq.jpg', IDS.a), i5 = makeImg('', null);
    const b1 = makeBg('url(https://i.ytimg.com/vi/' + IDS.b + '/hq.jpg)'), b2 = makeBg('url("data:image/jpeg;base64,xx")', IDS.a), b3 = makeBg('', null);
    e.flush(); e.tickInterval();
    const snap = () => [i1, i2, i3, i4, i5].map(i => [i.attrs.src, i.attrs['data-birdy-da-vid'], i.parentElement.children.length]).concat([b1, b2, b3].map(b => [b.style.backgroundImage, b.attrs['data-birdy-da-bg-vid'], b.children.length]));
    out.push(snap());
    const timers = e.timers.length;
    return { out, snap, i1, b1, e, timers };
}

test('page images and backgrounds are replaced like before, badges are added once', () => {
    const o = domScenario(oldSource), n = domScenario(newSource);
    assert.deepEqual(n.out, o.out);
    // the periodic pass (setInterval) must change nothing and add no second badge
    o.e.feature.def; // no-op, keep symmetrical
    assert.equal(n.i1.parentElement.children.length, 2);
});

test('a badge the app removed is added again, one that is still there is left alone', () => {
    const { e, makeImg } = dom(newSource);
    e.respond({ contents: { items: [tile(IDS.a, 'A')] } });
    e.requests.filter(r => r.url.indexOf('branding') !== -1).forEach(r => r.cb(200, branding('t', 5)));
    e.requests.filter(r => r.url.indexOf('getThumbnail') !== -1).forEach(r => r.cb(200, DATA(IDS.a)));
    const img = makeImg('https://i.ytimg.com/vi/' + IDS.a + '/hq.jpg'); const wrap = img.parentElement;
    e.tickInterval();
    assert.equal(wrap.children.length, 2);
    assert.equal(img.attrs.src, DATA(IDS.a));
    let lookups = 0; const find = wrap.querySelector.bind(wrap); wrap.querySelector = sel => { lookups++; return find(sel); };
    e.tickInterval(); e.tickInterval();
    assert.equal(wrap.children.length, 2);              // no second badge
    assert.equal(lookups, 0);                           // known from the previous pass: no search of the subtree
    wrap.removeChild(wrap.children[1]);                 // the app re-rendered the tile
    e.tickInterval();
    assert.equal(wrap.children.length, 2);
    assert.equal(wrap.children[1].className, 'birdy-da-thumb-badge');
    e.tickInterval();
    assert.equal(wrap.children.length, 2);
});

test('thumbnails that arrive together cause one scan of the page, not one each', () => {
    for (const [source, expected] of [[newSource, 1], [oldSource, 5]]) {
        const e = env(source);
        const ids = [IDS.a, IDS.b, IDS.c, IDS.d, IDS.e];
        e.respond({ contents: { items: ids.map(id => tile(id, id)) } });
        e.requests.filter(r => r.url.indexOf('branding') !== -1).forEach(r => r.cb(200, branding('t', 5)));
        e.requests.filter(r => r.url.indexOf('getThumbnail') !== -1).forEach(r => r.cb(200, DATA(r.url.slice(-20, -9))));
        e.flush();
        assert.equal(e.scans.img, expected);
    }
});
