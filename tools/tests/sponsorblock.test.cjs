const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

const NEW_SRC = fs.readFileSync('extensions/extension/src/main/js/sponsorblock.js', 'utf8');
const OLD_SRC = fs.readFileSync('tools/tests/fixtures/before-perf-pass/sponsorblock-before-opt.js', 'utf8');
const CATS = ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'music_offtopic', 'filler'];
const DEFAULT_ON = { sponsor: true, selfpromo: true, interaction: true };
const PREFIX = 'yt.leanback.default::';
const settingKey = (id, key) => ('YOUTV_' + id + (key ? '_' + key : '')).toUpperCase().replace(/[^A-Z0-9]/g, '_');
const VIDEOS = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'];

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

// What the API says for a video: deterministic from the id.
function apiSegments(videoId) {
    const rnd = mulberry32(videoId.charCodeAt(0) * 7919);
    const list = [];
    const n = 6 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
        const start = Math.floor(rnd() * 500);
        const cat = rnd() < 0.08 ? 'poi_highlight' : CATS[Math.floor(rnd() * CATS.length)];
        const r = rnd();
        list.push({
            category: cat,
            segment: r < 0.07 ? [start + 5, start + 5] : [start, start + 3 + Math.floor(rnd() * 60)],
            actionType: r > 0.9 ? 'mute' : (r > 0.8 ? 'skip' : undefined)
        });
    }
    return JSON.stringify(list);
}

// A fake page around one copy of the script. Everything it does to the page is written to logs.
function makeEnv(src) {
    const env = {
        clock: 1000000, ls: new Map(), reqs: [], reports: [], writes: [], videoSets: [], timers: [], listeners: [],
        created: [], intervals: [], pending: [], barOn: true, playerMounted: true, playerVid: null, reads: 0, queries: 0,
        props: {}, rootClasses: {}, failC: 0, async: false, apiStatus: null, readKeys: Object.create(null), bodyFor: null, dup: false
    };
    const el = () => {
        const e = {
            className: '', style: {}, children: [], parentNode: null, _text: '', dir: '', onclick: null,
            appendChild(n) { n.parentNode = e; e.children.push(n); return n; },
            setAttribute() {},
            classList: { toggle(name, on) {
                const parts = e.className.split(/\s+/).filter(Boolean);
                const i = parts.indexOf(name);
                if (on && i < 0) parts.push(name); else if (!on && i >= 0) parts.splice(i, 1);
                e.className = parts.join(' ');
            } }
        };
        Object.defineProperty(e, 'textContent', { get: () => e._text, set: v => { e._text = v; e.children = []; } });
        env.created.push(e);
        return e;
    };
    const player = el();
    player.getVideoData = () => ({ video_id: env.playerVid });
    const video = { paused: false, duration: 600, _t: 0 };
    Object.defineProperty(video, 'currentTime', { get: () => video._t, set: v => { env.videoSets.push(Number(v.toFixed(3))); video._t = v; } });
    const bar = {
        tagName: 'DIV', parentElement: null, classList: [],
        matches: sel => sel === '.ytlr-multi-markers-player-bar-renderer-bar',
        getAttribute: () => null, querySelector: () => null, getBoundingClientRect: () => ({ width: 800, height: 8 })
    };
    Object.defineProperty(bar, 'isConnected', { get: () => env.barOn });
    const body = el();
    let sheetCount = 0;
    const doc = {
        hidden: false, body, activeElement: null, adoptedStyleSheets: [],
        documentElement: {
            style: {
                setProperty(n, v) { if (env.props[n] !== v) env.writes.push(['set', n, v]); env.props[n] = v; },
                removeProperty(n) { if (n in env.props) { env.writes.push(['rm', n]); delete env.props[n]; } }
            },
            classList: { toggle(n, on) { if (!!env.rootClasses[n] !== !!on) env.writes.push(['cls', n, !!on]); env.rootClasses[n] = !!on; } }
        },
        getElementById: id => (id === 'movie_player' && env.playerMounted) ? player : null,
        querySelector(sel) {
            env.queries++;
            if (sel === 'video') return video;
            if (env.barOn && sel === '.ytlr-multi-markers-player-bar-renderer-bar') return bar;
            return null;
        },
        getElementsByTagName: tag => tag === 'video' ? [video] : [],
        querySelectorAll(sel) { env.queries++; return env.barOn && sel === '.ytlr-multi-markers-player-bar-renderer-bar' ? (env.dup ? [bar, bar] : [bar]) : []; },
        createElement: el, createElementNS: el, createTextNode: text => ({ textContent: text })
    };
    const location = { hash: '', search: '' };
    const win = {
        document: doc, location,
        localStorage: {
            getItem(k) { env.reads++; env.readKeys[k] = (env.readKeys[k] || 0) + 1; return env.ls.has(k) ? env.ls.get(k) : null; },
            setItem(k, v) { env.ls.set(k, String(v)); }
        },
        addEventListener(type, fn) { env.listeners.push([type, fn]); },
        removeEventListener(type, fn) { env.listeners = env.listeners.filter(l => !(l[0] === type && l[1] === fn)); },
        getComputedStyle: () => ({ content: 'none', display: 'block', visibility: 'visible', opacity: '1' }),
        farotvI18n: { direction: () => 'ltr' },
        setTimeout(fn, ms) { env.timers.push({ at: env.clock + ms, fn, id: ++env.timerId }); return env.timerId; },
        clearTimeout(id) { env.timers = env.timers.filter(t => t.id !== id); },
        setInterval(fn, ms) { env.intervals.push({ fn, ms }); return 1; },
        Date: { now: () => env.clock },
        CSSStyleSheet: class {
            constructor() { this.id = sheetCount++; }
            replaceSync(text) { if (this.id > 0) env.writes.push(['sheet', this.id, text]); }
        }
    };
    env.timerId = 0;
    const readSetting = (key, def) => {
        const raw = win.localStorage.getItem(PREFIX + key);
        if (raw === null) return def;
        try { const v = JSON.parse(raw); return typeof v.data === 'boolean' ? v.data : def; } catch (e) { return def; }
    };
    win.youtv = {
        request(url, cb) {
            env.reqs.push(url);
            const id = /videoID=([^&]+)/.exec(url)[1];
            let status = 200, body = env.bodyFor ? env.bodyFor(id, url) : apiSegments(id);
            if (id === 'ccccccccccc' && env.failC < 2) { env.failC++; status = 500; body = ''; }
            if (id === 'bbbbbbbbbbb' && env.apiStatus) { status = env.apiStatus; body = status === 200 ? body : ''; }
            if (env.async) env.pending.push(() => cb(status, body)); else cb(status, body);
        },
        rawParse: JSON.parse,
        report: m => env.reports.push(m),
        t: k => k,
        feature(def) {
            const master = settingKey(def.id);
            const extras = {};
            (def.settings || []).forEach(x => { extras[x.key] = { key: settingKey(def.id, x.key), def: !!x.default }; });
            return {
                enabled: () => readSetting(master, def.defaultEnabled !== false),
                settings: { get: key => extras[key] ? readSetting(extras[key].key, extras[key].def) : undefined }
            };
        }
    };
    win.window = win;
    win.youtv = win.youtv;
    const ctx = vm.createContext(Object.assign(win, { JSON, Math, Object, Array, Map, String, RegExp, isFinite, parseFloat, encodeURIComponent, Number }));
    vm.runInContext(src, ctx);
    env.tick = () => env.intervals.find(i => i.ms === 400).fn();
    env.video = video; env.player = player; env.win = win; env.location = location; env.doc = doc;
    env.advance = ms => {
        env.clock += ms;
        for (;;) {
            const due = env.timers.filter(t => t.at <= env.clock).sort((a, b) => a.at - b.at)[0];
            if (!due) break;
            env.timers = env.timers.filter(t => t !== due);
            due.fn();
        }
    };
    env.fire = (type, ev) => env.listeners.filter(l => l[0] === type).slice().forEach(l => l[1](ev));
    env.key = code => {
        const ev = { keyCode: code, key: code === 13 ? 'Enter' : '', preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
        env.fire('keydown', ev);
    };
    env.set = (key, val) => { if (val === undefined) env.ls.delete(PREFIX + key); else env.ls.set(PREFIX + key, JSON.stringify({ data: val })); };
    env.describe = rx => {
        const e = env.created.find(x => rx.test(x.className));
        return e && { cls: e.className, text: e.children.map(c => c.textContent).join('|'), inPlayer: e.parentNode === player };
    };
    env.snapshot = () => JSON.stringify({
        t: video._t, sets: env.videoSets, rep: env.reports, req: env.reqs, writes: env.writes,
        prompt: env.describe(/birdy-skip-prompt/), notice: env.describe(/birdy-skip-notice/), props: env.props, root: env.rootClasses
    });
    return env;
}

const SETTING_KEYS = ['YOUTV_SPONSORBLOCK', 'YOUTV_SPONSORBLOCK_COLORS', 'YOUTV_SPONSORBLOCK_PROMPT_ALL']
    .concat(CATS.map(c => 'YOUTV_SPONSORBLOCK_' + c.toUpperCase()), CATS.map(c => 'YOUTV_SPONSORBLOCK_COLORS_' + c.toUpperCase() + '_SEEKBAR'));

// Same random script for both copies.
function runScript(seed, steps, onStep, walk) {
    const a = makeEnv(OLD_SRC), b = makeEnv(NEW_SRC);
    const rnd = mulberry32(seed);
    const pick = arr => arr[Math.floor(rnd() * arr.length)];
    const both = fn => { fn(a); fn(b); };
    both(e => { e.playerVid = null; e.location.hash = '#/watch?v=aaaaaaaaaaa'; });
    let baseDuration = 600;
    for (let i = 0; i < steps; i++) {
        const r = rnd();
        if (r < 0.08) { const k = rnd() < 0.12 ? pick(SETTING_KEYS.slice(0, 3)) : pick(SETTING_KEYS.slice(3)), v = pick([true, true, false, undefined]); both(e => e.set(k, v)); }
        else if (r < 0.14) {
            const k = PREFIX + 'YOUTV_SPONSORBLOCK_' + pick(CATS).toUpperCase() + '_MODE', v = pick(['"skip"', '"skip"', '"prompt"', '"off"', 'garbage', '5', null, null]);
            both(e => { if (v === null) e.ls.delete(k); else e.ls.set(k, v); });
        }
        else if (r < 0.18) { const h = rnd() < 0.2 ? pick(['', '#/browse']) : '#/watch?v=' + pick(VIDEOS); both(e => { e.location.hash = h; }); }
        else if (r < (walk ? 0.17 : 0.26)) { const t = rnd() * 560; both(e => { e.video._t = t; }); }
        else if (r < 0.34) both(e => { e.barOn = !e.barOn; e.key(40); });
        else if (r < 0.37) both(e => { e.key(13); });
        else if (r < 0.38) both(e => { const p = e.created.find(x => /birdy-skip-prompt/.test(x.className)); if (p && p.onclick) p.onclick(); });
        else if (r < 0.40) both(e => { e.playerMounted = !e.playerMounted; });
        else if (r < 0.44) baseDuration = pick([600, 1200]);
        else if (r < 0.46) { const v = rnd() < 0.3; both(e => { e.async = v; }); }
        else if (r < 0.50) both(e => { const f = e.pending.splice(0); f.forEach(x => x()); });
        else if (r < 0.52) { const s = pick([null, 404, 429, 200]); both(e => { e.apiStatus = s; }); }
        else if (r < 0.53) both(e => { e.set('YOUTV_SPONSORBLOCK_PROMPT_ALL', true); });
        // short-lived states, re-rolled every step
        const paused = rnd() < 0.08, hidden = rnd() < 0.04, pv = rnd() < 0.05 ? 'zzzzzzzzzzz' : null;
        const dur = rnd() < 0.05 ? pick([0, NaN]) : baseDuration;
        both(e => { e.video.paused = paused; e.doc.hidden = hidden; e.playerVid = pv; e.video.duration = dur; });
        // play on
        if (rnd() < 0.9) both(e => { if (!e.video.paused) e.video._t += walk ? 2.2 : 0.4; });
        const ms = rnd() < 0.06 ? pick([1000, 4100, 5200]) : 400;
        both(e => { e.advance(ms); e.tick(); });
        onStep(a, b, i);
    }
    return { a, b };
}

test('sponsorblock behaves exactly like the version before the speed pass (random scripts)', () => {
    let steps = 0, skips = 0, prompts = 0, gradients = 0, rearmed = 0;
    for (const walk of [false, true]) {
        for (let seed = 1; seed <= 80; seed++) {
            const { b } = runScript(seed * (walk ? 31 : 1), 450, (a, b, i) => {
                assert.equal(b.snapshot(), a.snapshot(), 'walk ' + walk + ' seed ' + seed + ' step ' + i);
                steps++;
            }, walk);
            skips += b.reports.filter(x => /: skipped /.test(x)).length;
            prompts += b.reports.filter(x => /prompt shown/.test(x)).length;
            gradients += b.writes.filter(x => x[0] === 'set').length;
            const skipped = b.reports.filter(x => /: skipped /.test(x));
            rearmed += skipped.length - new Set(skipped).size;
        }
    }
    // The scripts must have exercised skipping, prompts, replays and the seekbar, otherwise equality proves nothing.
    assert.equal(steps, 160 * 450);
    assert.ok(skips > 100, 'skips ' + skips);
    assert.ok(prompts > 200, 'prompts ' + prompts);
    assert.ok(gradients > 1000, 'gradients ' + gradients);
    assert.ok(rearmed >= 4, 'replayed skips ' + rearmed);
});

test('rewinding and changing the mode between passes re-arms segments the same way as before', () => {
    const a = makeEnv(OLD_SRC), b = makeEnv(NEW_SRC);
    const both = fn => { fn(a); fn(b); };
    const sameNow = label => assert.equal(b.snapshot(), a.snapshot(), label);
    both(e => { e.location.hash = '#/watch?v=aaaaaaaaaaa'; e.playerVid = 'aaaaaaaaaaa'; e.barOn = false; for (const c of CATS) e.set('YOUTV_SPONSORBLOCK_' + c.toUpperCase(), true); e.tick(); });
    const modeOf = c => PREFIX + 'YOUTV_SPONSORBLOCK_' + c.toUpperCase() + '_MODE';
    const passes = [
        e => { for (const c of CATS) e.ls.set(modeOf(c), '"skip"'); },
        e => { for (const c of CATS) e.ls.set(modeOf(c), '"prompt"'); },
        e => { for (const c of CATS) e.ls.delete(modeOf(c)); e.set('YOUTV_SPONSORBLOCK_PROMPT_ALL', true); },
        e => { e.set('YOUTV_SPONSORBLOCK_PROMPT_ALL', false); for (const c of CATS) e.ls.set(modeOf(c), '"skip"'); },
        e => { for (const c of CATS.slice(0, 4)) e.ls.set(modeOf(c), '"off"'); },
        e => { CATS.forEach((c, i) => e.ls.set(modeOf(c), ['"skip"', '"prompt"', '"off"'][i % 3])); },
        e => { CATS.forEach((c, i) => e.ls.set(modeOf(c), ['"prompt"', '"skip"', '"skip"', '"off"'][i % 4])); }
    ];
    let jumps = 0;
    passes.forEach((setMode, p) => {
        both(setMode);
        for (let t = 0; t < 560; t += 1.5) {
            both(e => { e.video._t = t; e.advance(400); e.tick(); });
            sameNow('pass ' + p + ' t ' + t);
        }
        // a rewind into the middle and again past it, with a mode flip while the segments are behind
        both(e => { e.video._t = 40; e.advance(400); e.tick(); });
        sameNow('rewind ' + p);
        jumps = b.videoSets.length;
    });
    assert.ok(jumps >= 5, 'jumps ' + jumps);
});

function playTo(env, t) { env.video._t = t; env.advance(400); env.tick(); }

test('a skip-mode segment is skipped once, replayed segments are skipped again', () => {
    const e = makeEnv(NEW_SRC);
    e.location.hash = '#/watch?v=aaaaaaaaaaa';
    e.playerVid = 'aaaaaaaaaaa';
    e.tick();
    const segs = JSON.parse(apiSegments('aaaaaaaaaaa')).filter(s => s.category === 'sponsor' && s.segment[1] > s.segment[0]);
    if (!segs.length) return;
    const s = segs[0];
    playTo(e, s.segment[0] + 1);
    assert.equal(e.video._t, Math.min(s.segment[1], 599.9));
    const n = e.videoSets.length;
    playTo(e, s.segment[1] + 5);
    assert.equal(e.videoSets.length, n, 'no second jump');
});

test('the OK key skips the prompted segment, and not while the settings screen is open', () => {
    for (const hubOpen of [false, true]) {
        const e = makeEnv(NEW_SRC);
        e.barOn = false;
        e.set('YOUTV_SPONSORBLOCK_PROMPT_ALL', true);
        e.location.hash = '#/watch?v=aaaaaaaaaaa';
        e.playerVid = 'aaaaaaaaaaa';
        e.tick();
        const s = JSON.parse(apiSegments('aaaaaaaaaaa')).filter(x => x.category === 'sponsor' && x.segment[1] > x.segment[0] && !x.actionType)[0];
        if (!s) continue;
        playTo(e, s.segment[0] + 1);
        assert.ok(/show/.test(e.describe(/birdy-skip-prompt/).cls), 'prompt shown');
        e.win.birdyTvSettingsHub = { isOpen: () => hubOpen };
        e.key(13);
        if (hubOpen) assert.equal(e.video._t, s.segment[0] + 1, 'the hub gets the key');
        else assert.equal(e.video._t, Math.min(s.segment[1], 599.9));
    }
});

// ---- the speed side: fewer reads and page queries for the same result -----------------------------------------
const CROWDED = () => JSON.stringify([
    { category: 'sponsor', segment: [10, 20] }, { category: 'sponsor', segment: [40, 50] }, { category: 'sponsor', segment: [70, 80] },
    { category: 'selfpromo', segment: [100, 110] }, { category: 'selfpromo', segment: [130, 140] }, { category: 'intro', segment: [0, 5] }
]);
function steadyEnv(src, barOn, bodyFor) {
    const e = makeEnv(src);
    e.barOn = barOn;
    e.bodyFor = bodyFor || null;
    e.location.hash = '#/watch?v=aaaaaaaaaaa';
    e.playerVid = 'aaaaaaaaaaa';
    for (const c of CATS) e.set('YOUTV_SPONSORBLOCK_' + c.toUpperCase(), true);
    for (const c of CATS) e.set('YOUTV_SPONSORBLOCK_COLORS_' + c.toUpperCase() + '_SEEKBAR', true);
    e.tick();
    return e;
}

test('with the controls hidden the progress bar is not searched for every tick', () => {
    const o = steadyEnv(OLD_SRC, false), n = steadyEnv(NEW_SRC, false);
    for (const e of [o, n]) { e.queries = 0; for (let i = 0; i < 20; i++) { e.video._t = 5; e.advance(400); e.tick(); } }
    assert.ok(o.queries >= 20 * 3, 'old searches every tick: ' + o.queries);
    assert.ok(n.queries <= o.queries * 0.4, 'new: ' + n.queries + ' old ' + o.queries);
});

test('the controls appearing on a key press get the colored markers on the next tick, without a key within a second', () => {
    for (const how of ['key', 'focus', 'none']) {
        const withKey = how !== 'none';
        const e = steadyEnv(NEW_SRC, false);
        for (let i = 0; i < 6; i++) { e.advance(400); e.tick(); }
        assert.equal(e.props['--birdy-sb-gradient'], undefined);
        e.barOn = true;
        if (how === 'key') e.key(40);
        if (how === 'focus') e.fire('focusin', {});
        let ticks = 0;
        while (e.props['--birdy-sb-gradient'] === undefined && ticks < 6) { e.advance(400); e.tick(); ticks++; }
        assert.ok(e.props['--birdy-sb-gradient'] && /linear-gradient/.test(e.props['--birdy-sb-gradient']));
        assert.ok(ticks <= (withKey ? 1 : 3), 'ticks ' + ticks);
        assert.ok(e.writes.some(w => w[0] === 'sheet'), 'rule written');
    }
});

test('steady playback with segments reads the storage less than before and writes nothing to the page', () => {
    const o = steadyEnv(OLD_SRC, true), n = steadyEnv(NEW_SRC, true);
    for (const e of [o, n]) { e.video._t = 580; e.tick(); e.reads = 0; e.writes.length = 0; for (let i = 0; i < 50; i++) { e.video._t = 580; e.advance(400); e.tick(); } }
    assert.deepEqual(n.writes.filter(w => w[0] !== 'cls'), o.writes.filter(w => w[0] !== 'cls'));
    assert.ok(n.reads < o.reads * 0.8, 'reads old ' + o.reads + ' new ' + n.reads);
});

test('source: dead settings-pane code is gone, tick uses one lookup of the switches', () => {
    assert.ok(!/enhanceSettingsPane|updateButtonCheckmarks|setCategoryMode/.test(NEW_SRC));
    assert.ok(/function updateSeekbarMarkers\(sbOn, barOn\)/.test(NEW_SRC));
});

test('a reload with other segments of the same categories redraws the seekbar', () => {
    const a = makeEnv(OLD_SRC), b = makeEnv(NEW_SRC);
    const both = fn => { fn(a); fn(b); };
    both(e => {
        e.location.hash = '#/watch?v=aaaaaaaaaaa'; e.playerVid = 'aaaaaaaaaaa';
        e.bodyFor = (id, url) => /filler/.test(url)
            ? JSON.stringify([{ category: 'sponsor', segment: [200, 260] }, { category: 'sponsor', segment: [300, 330] }])
            : JSON.stringify([{ category: 'sponsor', segment: [100, 160] }, { category: 'sponsor', segment: [300, 330] }]);
        e.tick();
        for (let i = 0; i < 4; i++) { e.video._t = 5; e.advance(400); e.tick(); }
    });
    const before = b.props['--birdy-sb-gradient'];
    assert.ok(before);
    // filler gets switched on without a seekbar entry of its own: the same category is drawn, other segments
    both(e => { e.set('YOUTV_SPONSORBLOCK_FILLER', true); e.set('YOUTV_SPONSORBLOCK_COLORS_FILLER_SEEKBAR', false); e.advance(4500); e.video._t = 5; e.tick(); e.advance(400); e.tick(); });
    assert.notEqual(b.props['--birdy-sb-gradient'], before, 'the new segments are drawn');
    assert.equal(b.snapshot(), a.snapshot());
});

test('a bar whose selector stops being unique gets a qualified rule within a few ticks', () => {
    const e = steadyEnv(NEW_SRC, true);
    for (let i = 0; i < 6; i++) { e.video._t = 5; e.advance(400); e.tick(); }
    const rules = () => e.writes.filter(w => w[0] === 'sheet').length;
    const before = rules();
    e.dup = true;
    for (let i = 0; i < 8; i++) { e.video._t = 5; e.advance(400); e.tick(); }
    assert.ok(rules() > before, 'rule rewritten');
    assert.ok(/div\.ytlr-multi-markers/.test(e.writes.filter(w => w[0] === 'sheet').pop()[2]));
});

test('each seekbar switch is read at most once per tick however many segments share the category', () => {
    const o = steadyEnv(OLD_SRC, true, CROWDED), n = steadyEnv(NEW_SRC, true, CROWDED);
    for (const e of [o, n]) { e.video._t = 300; e.tick(); e.readKeys = Object.create(null); for (let i = 0; i < 30; i++) { e.video._t = 300; e.advance(400); e.tick(); } }
    const worst = (e, rx) => Math.max(...Object.entries(e.readKeys).filter(([k]) => rx.test(k)).map(([, v]) => v));
    assert.ok(worst(o, /SEEKBAR/) > 40, 'old reads one switch several times per tick: ' + worst(o, /SEEKBAR/));
    assert.ok(worst(n, /SEEKBAR/) <= 40, 'new: ' + worst(n, /SEEKBAR/));
});

test('the mode of a category is read once per tick, however many of its segments were skipped', () => {
    const o = steadyEnv(OLD_SRC, true, CROWDED), n = steadyEnv(NEW_SRC, true, CROWDED);
    for (const e of [o, n]) {
        for (const c of CATS) e.ls.set(PREFIX + 'YOUTV_SPONSORBLOCK_' + c.toUpperCase() + '_MODE', '"skip"');
        for (let t = 0; t < 150; t += 2) { e.video._t = t; e.advance(400); e.tick(); }
        e.readKeys = Object.create(null);
        for (let i = 0; i < 20; i++) { e.video._t = 145; e.advance(400); e.tick(); }
    }
    const worst = e => Math.max(...Object.entries(e.readKeys).filter(([k]) => /SPONSOR_MODE/.test(k)).map(([, v]) => v));
    assert.ok(worst(o) >= 60, 'old: three skipped sponsor segments read the mode three times per tick: ' + worst(o));
    assert.ok(worst(n) <= 25, 'new: ' + worst(n));
});
