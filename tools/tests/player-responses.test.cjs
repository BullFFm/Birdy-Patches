// player.js, per response: chapters, subscriptions channel list and grid columns are looked for only in responses
// whose text can hold them. The results are the same as when every response was walked.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const oldSrc = fs.readFileSync(__dirname + '/fixtures/before-perf-pass/player-before-v29.js', 'utf8');
const newSrc = fs.readFileSync('extensions/extension/src/main/js/player.js', 'utf8');

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];
const cut = (src, a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, a); const j = src.indexOf(b, i); assert.ok(j > i, b); return src.slice(i, j); };

function chaptersEnv(src, withMentions) {
    const code = cut(src, 'var currentChaptersVideoId', 'function injectChaptersButton');
    const ctx = vm.createContext({
        document: { getElementById: () => ({ getVideoData: () => ({ video_id: ctx.__playing }) }) },
        location: { href: 'https://www.youtube.com/tv#/watch?v=zzzzzzzzzzz' }, Array, Object, JSON, Math, Date, String, parseInt, isNaN, isFinite, Number, RegExp,
        youtv: { mentions: (t, m) => !t || m.some(x => t.includes(x)) },
    });
    vm.runInContext(code + ';this.api={run:function(r,t){extractChaptersFromResponse(r,t);},get cur(){return currentChaptersVideoId;},get by(){return chaptersByVideoId;},get order(){return chaptersVideoOrder;}};', ctx);
    return ctx;
}
function chapterResponse(r) {
    const o = {}; const vid = 'v' + String(Math.floor(r() * 4)).padStart(10, '0');
    const kind = Math.floor(r() * 9);
    if (r() < 0.6) o.videoDetails = { videoId: vid };
    else if (r() < 0.3) o.currentVideoEndpoint = { watchEndpoint: { videoId: vid } };
    const ts = n => { const a = []; for (let i = 0; i < n; i++) a.push(i * 60 + Math.floor(r() * 40)); return a; };
    if (kind === 0) o.engagementPanels = [{ x: { chapters: ts(4).map((s, i) => ({ chapterRenderer: { title: { simpleText: 'C' + i }, timeRangeStartMillis: String(s * 1000), thumbnail: { thumbnails: [{ url: 'u' + i, width: 200 }] } } })) } }];
    if (kind === 1) o.frameworkUpdates = { entityBatchUpdate: { mutations: [{ payload: { macroMarkersListEntity: { markersList: { markerType: pick(r, ['MARKER_TYPE_CHAPTERS', 'MARKER_TYPE_HEATMAP']), markers: ts(3).map((s, i) => ({ title: { runs: [{ text: 'M' + i }] }, startMillis: String(s * 1000) })) } } } }] } };
    if (kind === 2) o.playerOverlays = { l: [{ macroMarkersListItemRenderer: { title: { simpleText: 'T1' }, timeDescription: { simpleText: '1:05' } } }, { macroMarkersListItemRenderer: { title: { simpleText: 'T2' }, onTap: { watchEndpoint: { startTimeSeconds: 90 } } } }] };
    if (kind === 3) (o.videoDetails = o.videoDetails || { videoId: vid }).shortDescription = '00:00 Intro\n1:10 Middle part\n2:30 - End\nnot a line';
    if (kind === 4) o.contents = { tw: { a: [{ attributedDescription: { content: 'Chapters\n0:00 Start of it\n3:20 Later on in the video\n5:00 The end' } }] } };
    if (kind === 5) o.contents = { items: [{ videoRenderer: { videoId: 'x', title: { simpleText: 'Feed ' + r() } } }] };
    if (kind === 6) o.playerResponse = { videoDetails: { videoId: vid, shortDescription: '0:00 a b\n2:00 c d' } };
    if (kind === 7) o.contents = { z: { chapterRenderer: { title: { simpleText: 'Deep' }, timeRangeStartMillis: '5000' }, more: { chapterRenderer: { title: { simpleText: 'Deeper' }, timeRangeStartMillis: '65000' } } } };
    return o;
}
test('chapters: the same chapters and current video as with a walk of every response', () => {
    let stored = 0;
    for (let seed = 1; seed <= 400; seed++) {
        const a = chaptersEnv(oldSrc), b = chaptersEnv(newSrc);
        for (let n = 0; n < 6; n++) {
            const r = mulberry32(seed * 31 + n), r2 = mulberry32(seed * 31 + n);
            const d1 = chapterResponse(r), d2 = chapterResponse(r2);
            a.__playing = b.__playing = 'p' + n;
            a.api.run(d1, JSON.stringify(d1)); b.api.run(d2, JSON.stringify(d2));
        }
        assert.equal(JSON.stringify(b.api.by), JSON.stringify(a.api.by), 'seed ' + seed);
        assert.equal(b.api.cur, a.api.cur);
        assert.equal(JSON.stringify(b.api.order), JSON.stringify(a.api.order));
        stored += Object.keys(a.api.by).length;
    }
    assert.ok(stored > 300, 'stored ' + stored);
});
test('chapters: an unknown text (not given) still walks; a text without the markers does not', () => {
    const e = chaptersEnv(newSrc);
    e.__playing = 'abcdefghijk';
    const d = { contents: { a: [{ chapterRenderer: { title: { simpleText: 'A' }, timeRangeStartMillis: '0' } }, { chapterRenderer: { title: { simpleText: 'B' }, timeRangeStartMillis: '9000' } }] } };
    e.api.run(JSON.parse(JSON.stringify(d)), '{"contents":{"items":[]}}');
    assert.equal(Object.keys(e.api.by).length, 0, 'text without markers: not walked');
    e.api.run(JSON.parse(JSON.stringify(d)), '');
    assert.equal(Object.keys(e.api.by).length, 1, 'no text: walked');
    const e2 = chaptersEnv(newSrc); e2.__playing = 'abcdefghijk';
    e2.api.run({ videoDetails: { videoId: 'vvvvvvvvvvv' } }, '{"videoDetails":{}}');
    assert.equal(e2.api.cur, 'vvvvvvvvvvv', 'the video id is noted even when nothing is walked');
});

function gridEnv(src, pct) {
    const code = cut(src, 'function extractChapterText', 'function pickChapterThumb') + 'var CARD_SIZE_KEY = "k";\n' +
        cut(src, src.includes('var scalePctCache') ? 'var scalePctCache' : 'function readScalePct', 'function syncBirdyCardScale') +
        cut(src, 'function getShelfItemsList', 'if (typeof window !== "undefined") {\n        window.birdySyncCardScale');
    const ctx = vm.createContext({ localStorage: { getItem: () => (pct == null ? null : JSON.stringify({ data: String(pct) })) }, Array, Object, JSON, Math, String, parseInt,
        youtv: { mentions: (t, m) => !t || m.some(x => t.includes(x)) } });
    vm.runInContext(code + ';this.run=function(r,t){adjustGridColumnsForCardScale(r,t);};', ctx);
    return ctx;
}
function shelf(r, n, titled) { const items = []; for (let i = 0; i < n; i++) items.push(r() < 0.1 ? { continuationItemRenderer: {} } : { tileRenderer: { contentId: 'v' + Math.floor(r() * 1e6) } });
    const s = { shelfRenderer: { content: pick(r, [{ horizontalListRenderer: { items } }, { gridRenderer: { items } }]) } };
    if (titled) s.shelfRenderer.title = { simpleText: 'Shelf' }; return s; }
function gridResponse(r) {
    const k = Math.floor(r() * 6), arr = [];
    const n = 1 + Math.floor(r() * 7); for (let i = 0; i < n; i++) arr.push(shelf(r, 1 + Math.floor(r() * 4), i === 0 || r() < 0.2));
    if (k === 0) return { contents: { sectionListRenderer: { contents: arr } } };
    if (k === 1) return { continuationContents: { gridContinuation: { items: arr } } };
    if (k === 2) return { contents: { a: { gridRenderer: Object.assign({ items: [] }, pick(r, [{}, { columnCount: 3 }, { visibleColumnCount: 3 }, { numColumns: 5 }, { itemsPerRow: 3 }])) } } };
    if (k === 3) return { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: arr } }] };
    if (k === 4) return { contents: { feed: [{ videoRenderer: { videoId: 'a' } }, { adSlotRenderer: {} }] } };
    return { someOther: arr };
}
test('grid columns: same result as a walk of every response, at every card size', () => {
    let changed = 0;
    for (const pct of [null, 100, 90, 85, 75, 60]) for (let seed = 1; seed <= 150; seed++) {
        const a = gridEnv(oldSrc, pct), b = gridEnv(newSrc, pct);
        const d1 = gridResponse(mulberry32(seed)), d2 = gridResponse(mulberry32(seed));
        const before = JSON.stringify(d1);
        a.run(d1, before); b.run(d2, before);
        assert.equal(JSON.stringify(d2), JSON.stringify(d1), pct + ' ' + seed);
        if (JSON.stringify(d1) !== before) changed++;
    }
    assert.ok(changed > 100, 'changed ' + changed);
    // without a text the response is still walked
    const e = gridEnv(newSrc, 75), d = { contents: { a: { gridRenderer: { columnCount: 3 } } } };
    e.run(d, ''); assert.equal(d.contents.a.gridRenderer.columnCount, 4);
});

test('subscriptions: the actions are serialized only when the text names the Subscriptions page; autoplay check uses the live collection', () => {
    const s = cut(newSrc, 'function processSubscriptionsResponse', 'var hasTvSecNav');
    assert.ok(/response\.onResponseReceivedActions && \(!text \|\| text\.indexOf\("FEsubscriptions"\) !== -1\)/.test(s));
    assert.ok(/JSON\.stringify\(response\.onResponseReceivedActions\)\.indexOf\("FEsubscriptions"\) !== -1\) onSubs = true;/.test(s), 'the exact check stays');
    assert.ok(/processSubscriptionsResponse\(response, !!settings\.get\("sub_search"\), text\)/.test(newSrc));
    assert.ok(/onResponse: function \(response, settings, text\)/.test(newSrc));
    const q = fs.readFileSync('extensions/extension/src/main/js/quality.js', 'utf8');
    const f = cut(q, 'function enforceNoHoverAutoplay', 'function applyAllTweaks');
    assert.ok(/getElementsByTagName\("video"\)/.test(f) && !/querySelectorAll/.test(f));
});

// ---- transport carousel: which buttons can form the controls row ----------------------------------------------
function tcEnv(buttons, tagLists) {
    const body = { tagName: 'BODY' };
    const ctx = {
        window: { innerHeight: 1080, getComputedStyle: el => el.__style || { display: 'block', visibility: 'visible', opacity: '1' } },
        document: { body, getElementsByTagName: tag => buttons.filter(b => b.tagName.toLowerCase() === tag), querySelectorAll: () => buttons },
        parseFloat,
    };
    ctx.document.querySelectorAll = () => buttons;
    return ctx;
}
function mkButtons(r) {
    const body = { tagName: 'BODY' };
    const tags = ['ytlr-button', 'ytlr-button-renderer', 'ytlr-toggle-button-renderer', 'ytlr-like-button-renderer'];
    const out = []; const n = Math.floor(r() * 14);
    const panel = { tagName: 'DIV', parentElement: body, __excl: true };
    for (let i = 0; i < n; i++) {
        const top = r() < 0.7 ? 560 + Math.floor(r() * 3) * 10 : Math.floor(r() * 1080);
        const h = r() < 0.9 ? 56 : pick(r, [10, 130, 60, 24, 23, 120, 121]), w = r() < 0.9 ? 60 + Math.floor(r() * 100) : pick(r, [10, 400, 24, 23, 22, 360, 361]);
        const parent = r() < 0.15 ? panel : (r() < 0.2 && out.length ? out[Math.floor(r() * out.length)] : body);
        const el = { id: 'b' + i, tagName: pick(r, tags).toUpperCase(), parentElement: parent, __rect: { width: w, height: h, top, bottom: top + h },
            __style: r() < 0.1 ? { display: 'none', visibility: 'visible', opacity: '1' } : r() < 0.1 ? { display: 'block', visibility: 'visible', opacity: '0.01' } : undefined,
            getBoundingClientRect() { return this.__rect; },
            closest(sel) { for (let c = this; c && c !== body; c = c.parentElement) if (c.__excl) return c; return null; },
            contains(o) { for (let c = o; c; c = c.parentElement) if (c === this) return true; return false; } };
        out.push(el);
    }
    return out;
}
test('transport carousel: the same candidate buttons as the old loop, with fewer checks', () => {
    const oldCode = cut(fs.readFileSync(__dirname + '/fixtures/before-perf-pass/player-before-tc.js', 'utf8'), 'var rawBtns = document.querySelectorAll(', '        // Pick the horizontal band');
    const oldFn = 'function oldCollect(vh) { var excludeSel = "x";\n' + oldCode.replace(/^\s*var rawBtns = document\.querySelectorAll\(\s*"[^;]*;\n/, 'var rawBtns = document.querySelectorAll("x");\n') + '\n return candidates; }';
    const newCode = cut(newSrc, 'var TC_BUTTON_TAGS', 'function findTransportPill');
    const isVis = cut(newSrc, 'function isVisibleElement', 'var TC_BUTTON_TAGS');
    let found = 0, none = 0;
    for (let seed = 1; seed <= 400; seed++) {
        const buttons = mkButtons(mulberry32(seed));
        const env = tcEnv(buttons);
        const ctx = vm.createContext(env);
        vm.runInContext(isVis + newCode + oldFn + ';this.n=collectTransportCandidates;this.o=oldCollect;', ctx);
        const a = ctx.o(1080), b = ctx.n(1080);
        const ids = c => c.map(x => x.el.id + ':' + x.midY).join(',');
        assert.equal(b ? ids(b) : null, a && a.length >= 5 ? ids(a) : null, 'seed ' + seed);
        if (b) found++; else none++;
    }
    assert.ok(found > 40 && none > 40, found + '/' + none);
});
test('transport carousel: fewer than 5 buttons in the page ends before any measuring', () => {
    const newCode = cut(newSrc, 'var TC_BUTTON_TAGS', 'function findTransportPill');
    let measured = 0;
    const few = [0, 1, 2, 3].map(i => ({ id: 'f' + i, tagName: 'YTLR-BUTTON', parentElement: null, getBoundingClientRect() { measured++; return { width: 60, height: 56, top: 600, bottom: 656 }; } }));
    const ctx = vm.createContext({ window: { innerHeight: 1080 }, document: { getElementsByTagName: t => few.filter(b => b.tagName.toLowerCase() === t), querySelectorAll() { measured += 100; return few; } } });
    vm.runInContext('function isVisibleElement(){return true;}' + newCode + ';this.n=collectTransportCandidates;', ctx);
    assert.equal(ctx.n(1080), null);
    assert.equal(measured, 0, 'no selector walk and no layout read');
    assert.ok(/var candidates = collectTransportCandidates\(vh\);\s*if \(!candidates\) return null;/.test(newSrc));
});
test('startup tab: a key press does not look for the profile picker once the watcher is done or the user has moved', () => {
    const code = cut(newSrc, '    // Track real user navigation keys', '    if (typeof window !== "undefined") {\n        var initTab');
    const oldCode = cut(oldSrc, '    // Track real user navigation keys', '    if (typeof window !== "undefined") {\n        var initTab');
    const run = (src, script) => {
        let handler = null, calls = 0, now = 0, picker = false;
        const ctx = vm.createContext({ document: { addEventListener: (t, f) => { if (t === 'keydown') handler = f; } }, Date: { now: () => now },
            isProfilePickerVisible: () => { calls++; return picker; }, startupBootAt: 0, startupTabDone: false, startupUserNavigated: false });
        vm.runInContext(src + ';this.get=function(){return [startupUserNavigated,startupTabDone]};this.reset=function(){startupUserNavigated=false;startupTabDone=false;startupBootAt=Date.now();};this.done=function(){startupTabDone=true;};', ctx);
        const trace = [];
        for (const [kind, v] of script) {
            if (kind === 'time') now = v; else if (kind === 'picker') picker = v; else if (kind === 'reset') ctx.reset(); else if (kind === 'done') ctx.done();
            else { handler(v); trace.push(JSON.stringify(ctx.get())); }
        }
        return { trace, calls };
    };
    let saved = 0, seen = 0;
    for (const t of [1199, 1200, 1201]) { const a = run(oldCode, [['time', t], ['key', { keyCode: 37 }]]), b = run(code, [['time', t], ['key', { keyCode: 37 }]]); assert.deepEqual(b.trace, a.trace, 'at ' + t + ' ms'); }
    for (let seed = 1; seed <= 300; seed++) {
        const r = mulberry32(seed), script = [];
        for (let i = 0; i < 30; i++) {
            const t = r();
            if (t < 0.15) script.push(['time', Math.floor(r() * 4000)]);
            else if (t < 0.25) script.push(['picker', r() < 0.5]);
            else if (t < 0.28) script.push(['reset']);
            else if (t < 0.31) script.push(['done']);
            else script.push(['key', pick(r, [null, { isTrusted: false, keyCode: 37 }, { keyCode: 37 }, { keyCode: 13 }, { which: 40 }, { keyCode: 38 }, { keyCode: 65 }])]);
        }
        const a = run(oldCode, script), b = run(code, script);
        // the flag that matters is the same whenever the watcher has not finished; once it is done the flag is dead
        for (let i = 0; i < a.trace.length; i++) {
            const [na, da] = JSON.parse(a.trace[i]), [nb, db] = JSON.parse(b.trace[i]);
            assert.equal(db, da);
            if (!da) assert.equal(nb, na, 'seed ' + seed + ' step ' + i);
        }
        saved += a.calls - b.calls; seen += a.calls;
        assert.ok(b.calls <= a.calls);
    }
    assert.ok(saved > 500 && seen > saved, saved + '/' + seen);
});

test('card scale: the stored size is decoded only when its text changes, with the same values', () => {
    const mk = src => { let raw = null, parses = 0;
        const ctx = vm.createContext({ localStorage: { getItem: () => raw }, JSON: { parse: t => { parses++; return JSON.parse(t); } }, parseInt });
        vm.runInContext(cut(src, 'var scalePctCache', 'function syncBirdyCardScale') .replace(/^[^]*?(?=function readScalePct|var scalePctCache)/, '') + ';this.f=readScalePct;', ctx);
        return { f: ctx.f, set: v => { raw = v; }, parses: () => parses }; };
    const texts = [null, '', '{"data":"75"}', '{"data":"75"}', '"90"', '{"data":"59"}', '{"data":"160"}', '{"data":"161"}', '{"data":5}', 'junk{', '{"data":"100"}', '{"data":"75"}', '60'];
    const withOld = src => { let raw = null; const ctx = vm.createContext({ localStorage: { getItem: () => raw }, JSON, parseInt });
        vm.runInContext(cut(src, 'function readScalePct', 'function syncBirdyCardScale') + ';this.f=readScalePct;', ctx); return { f: ctx.f, set: v => { raw = v; } }; };
    const a = withOld(oldSrc), b = mk(newSrc);
    for (const t of texts) { a.set(t); b.set(t); assert.equal(b.f('k'), a.f('k'), String(t)); assert.equal(b.f('k'), a.f('k')); }
    b.set('{"data":"80"}'); const before = b.parses(); for (let i = 0; i < 50; i++) b.f('k');
    assert.equal(b.parses() - before, 1, 'decoded once for 50 reads');
    b.set('{"data":"81"}'); assert.equal(b.f('k'), 81);
    b.set('{"data":"80"}'); assert.equal(b.f('k'), 80);
    // two keys do not share an entry
    b.set('{"data":"70"}'); assert.equal(b.f('a'), 70); b.set('{"data":"120"}'); assert.equal(b.f('b'), 120); b.set('{"data":"70"}'); assert.equal(b.f('a'), 70);
});
