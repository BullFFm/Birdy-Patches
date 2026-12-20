const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

const NEW_SRC = fs.readFileSync('extensions/extension/src/main/js/captions-translate.js', 'utf8');
const OLD_SRC = fs.readFileSync('tools/tests/fixtures/before-perf-pass/captions-translate-before-opt.js', 'utf8');

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length)];

// ---- the script with its inner functions exposed ---------------------------------------------------
function expose(src, names) {
    const out = src.replace(/\}\)\(\);\s*$/, 'window.__t={' + names.map(n => n + ':typeof ' + n + '==="function"?' + n + ':undefined').join(',') + '};})();');
    assert.notEqual(out, src);
    return out;
}
const NAMES = ['getParam', 'stripParam', 'distributeProportionally', 'translatePayload', 'decodeXmlEntities', 'encodeXmlEntities', 'isValidTimedtext', 'detectContentType', 'buildSentenceGroups'];

function load(src, env) {
    env = env || {};
    const reports = [], timers = [], requests = [];
    let clock = 1000;
    const win = { youtv: { report: m => reports.push(m), rawParse: JSON.parse,
        request: (u, cb) => { requests.push(['request', u]); (env.request || ((u2, cb2) => cb2(500, '')))(u, cb); } } };
    if (env.translate) win.youtv.translate = (spec, q, cb) => { requests.push(['translate', spec, q]); env.translate(spec, q, cb); };
    if (env.fetch) win.fetch = env.fetch;
    const ctx = vm.createContext({ window: win, youtv: win.youtv, Date: { now: () => clock++ }, Math, JSON, String, Array, Object, RegExp, parseInt, encodeURIComponent, decodeURIComponent,
        Promise, Response: env.Response, XMLHttpRequest: env.XMLHttpRequest, Event: env.Event, setTimeout: f => { timers.push(f); return timers.length; } });
    vm.runInContext(expose(src, NAMES), ctx);
    return { win, ctx, reports, requests, timers, t: win.__t, drain() { let n = 0; while (timers.length && n++ < 10000) timers.shift()(); } };
}

// ---- URL parameters -----------------------------------------------------------------------------------
test('getParam and stripParam read and cut the parameters like the old regexes, on random urls', () => {
    const rnd = mulberry32(7);
    const names = ['v', 'lang', 'kind', 'fmt', 'tlang', 'xv', 'tl', 'vv', 'a'];
    const vals = ['', 'abc', 'en', 'ru', 'a+b', 'a%20b', '%D0%B0%D0%B1', 'zh-Hans', 'x=y', 'a%2Bb', 'json3', 'vtt', 'asr', '1'];
    const o = load(OLD_SRC), n = load(NEW_SRC);
    let checked = 0, found = 0;
    for (let i = 0; i < 4000; i++) {
        const k = Math.floor(rnd() * 7);
        let url = pick(rnd, ['', 'https://www.youtube.com/api/timedtext', '/api/timedtext', 'x']);
        const parts = [];
        for (let j = 0; j < k; j++) parts.push(pick(rnd, names) + (rnd() < 0.93 ? '=' : '') + pick(rnd, vals));
        url += (rnd() < 0.9 ? '?' : '&') + parts.join(rnd() < 0.95 ? '&' : '#');
        if (rnd() < 0.15) url += '#' + pick(rnd, names) + '=' + pick(rnd, vals);
        if (rnd() < 0.05) url = null;
        for (const name of ['v', 'lang', 'kind', 'fmt', 'tlang']) {
            const a = (() => { try { return o.t.getParam(url, name); } catch (e) { return 'THROW:' + e.name; } })();
            const b = (() => { try { return n.t.getParam(url, name); } catch (e) { return 'THROW:' + e.name; } })();
            assert.equal(b, a, name + ' in ' + url);
            checked++; if (a) found++;
        }
        assert.equal(n.t.stripParam(url, 'tlang'), o.t.stripParam(url, 'tlang'), 'strip ' + url);
        assert.equal(n.t.stripParam(url, 'fmt'), o.t.stripParam(url, 'fmt'), 'strip fmt ' + url);
    }
    assert.ok(found > 3000, 'coverage ' + found);
});

test('getParam: the odd urls spelled out', () => {
    const n = load(NEW_SRC).t;
    assert.equal(n.getParam('/t?xv=1&v=2', 'v'), '2', 'xv is not v');
    assert.equal(n.getParam('/t?v=a+b%26c&lang=en', 'v'), 'a b&c');
    assert.equal(n.getParam('/t?v=1&v=2', 'v'), '1', 'the first one');
    assert.equal(n.getParam('/t?v=1#x&v=2', 'v'), '1', 'stops at #');
    assert.equal(n.getParam('/t?a=1#v=2', 'v'), '', 'but not inside a fragment-less other value');
    assert.equal(n.getParam('v=1', 'v'), '', 'needs ? or & before it');
    assert.equal(n.getParam('/t?v=', 'v'), '');
    assert.equal(n.getParam('', 'v'), '');
    assert.equal(n.getParam(null, 'v'), '');
    assert.throws(() => n.getParam('/t?v=%E0%A4%A', 'v'), URIError, 'a broken escape throws as before');
    assert.equal(n.stripParam('/t?v=1&tlang=ru&fmt=json3', 'tlang'), '/t?v=1&fmt=json3');
    assert.equal(n.stripParam('/t?tlang=ru&v=1', 'tlang'), '/t?v=1');
    assert.equal(n.stripParam('/t?v=1&tlang=ru', 'tlang'), '/t?v=1');
});

// ---- distributing a translated sentence over its cues ------------------------------------------------
test('distributeProportionally: the same pieces as the old split/slice/join on random texts', () => {
    const rnd = mulberry32(11);
    const o = load(OLD_SRC).t, n = load(NEW_SRC).t;
    const words = ['hello', 'мир', 'a', '漢字', '😀', 'x\u00a0y', 'don\'t', '', ' ', '\t', '\n', '\r\n', '\u2028', 'ab  cd'];
    let spaced = 0, unspaced = 0;
    for (let i = 0; i < 6000; i++) {
        const count = 1 + Math.floor(rnd() * 7);
        const lines = Array.from({ length: count }, () => 'x'.repeat(Math.floor(rnd() * 40)));
        let text;
        const mode = rnd();
        if (mode < 0.2) text = Array.from({ length: Math.floor(rnd() * 30) }, () => pick(rnd, ['漢', '字', '😀', 'か', 'a', 'é'])).join('');
        else text = Array.from({ length: Math.floor(rnd() * 30) }, () => pick(rnd, words)).join(pick(rnd, [' ', ' ', '  ', '\n', ' \n ']));
        if (text.indexOf(' ') === -1) unspaced++; else spaced++;
        assert.equal(JSON.stringify(n.distributeProportionally(text, lines)), JSON.stringify(o.distributeProportionally(text, lines)), JSON.stringify([text, lines.map(l => l.length)]));
    }
    assert.ok(spaced > 2000 && unspaced > 500, spaced + '/' + unspaced);
    const four = n.distributeProportionally('one two three four five six', ['aa', 'aa', 'aa']);
    assert.deepEqual(Array.from(four), ['one two', 'three four', 'five six']);
});

test('the sentence-end test is the old regex', () => {
    const rnd = mulberry32(5);
    const n = load(NEW_SRC);
    const re = /[.!?؟。！？]["'”’)\]]*$/;
    const chars = ['a', ' ', '.', '!', '?', '\u061f', '\u3002', '\uff01', '\uff1f', '"', "'", '\u201d', '\u2019', ')', ']', '(', ',', ';', '\u201c'];
    // buildSentenceGroups closes a group after a line that ends a sentence: compare the groups it builds
    const o = load(OLD_SRC);
    let ended = 0;
    for (let i = 0; i < 3000; i++) {
        const cues = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, k) => ({ text: Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => pick(rnd, chars)).join(''), startMs: k * 500, endMs: k * 500 + 400 }));
        for (const c of cues) if (re.test(c.text.trim() || ' ')) ended++;
        const go = o.t.buildSentenceGroups(cues), gn = n.t.buildSentenceGroups(cues);
        assert.equal(JSON.stringify(gn.map(g => [g.indices, g.lines, g.sentence])), JSON.stringify(go.map(g => [g.indices, g.lines, g.sentence])), JSON.stringify(cues.map(c => c.text)));
    }
    assert.ok(ended > 1500, 'coverage ' + ended);
});

// ---- the whole translation of a track -----------------------------------------------------------------
function genJson(rnd, cuesN) {
    const events = []; let t = 0;
    const words = ['so', 'today', 'we', 'talk', 'about', 'this', 'и', 'вот', '漢字', 'ok.', 'right?', 'done!', '"yes"', '(no)', 'a  b', '\n', '\r\n', '\r', 'x\ny', 'p\rq'];
    for (let i = 0; i < cuesN; i++) {
        if (rnd() < 0.05) { events.push(pick(rnd, [null, { tStartMs: t }, { segs: 5 }, { tStartMs: t, segs: [{}] }])); continue; }
        const segs = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({ utf8: Array.from({ length: Math.floor(rnd() * 6) }, () => pick(rnd, words)).join(pick(rnd, [' ', ' ', ''])) }));
        events.push({ tStartMs: rnd() < 0.9 ? t : 'x', dDurationMs: rnd() < 0.8 ? 1500 : undefined, segs });
        t += 1600 + (rnd() < 0.2 ? 1500 : 0);
    }
    return JSON.stringify({ wireMagic: 'pb3', events });
}
function genXml(rnd, cuesN) {
    const bits = ['hello', 'мир', 'a &amp; b', '&lt;i&gt;', '&quot;q&quot;', '&#39;s', '&#1099;', '<i>it</i>', 'one\ntwo', 'one\r\ntwo', 'a\rb', '  ', 'x &amp;lt; y', '.', 'end?', ''];
    let body = '';
    for (let i = 0; i < cuesN; i++) {
        const tag = pick(rnd, ['text', 'p']);
        body += '<' + tag + ' start="' + i + '" dur="2">' + Array.from({ length: Math.floor(rnd() * 5) }, () => pick(rnd, bits)).join(pick(rnd, [' ', ''])) + '</' + tag + '>' + pick(rnd, ['', '\n', ' ']);
    }
    return pick(rnd, ['<?xml version="1.0"?><transcript>', '<timedtext>', '<tt>']) + body + '</transcript>';
}
function translators(rnd) {
    const mode = pick(rnd, ['echo', 'merge', 'one', 'fail', 'flaky', 'flat', 'nested', 'blank', 'padded']);
    let calls = 0;
    return { mode, translate(spec, q, cb) {
        calls++;
        const lines = q.split('\n');
        const up = lines.map(l => l.toUpperCase() + ' ~');
        switch (mode) {
            case 'echo': return cb(200, JSON.stringify([[[up.join('\n'), q]]]));
            case 'merge': return cb(200, JSON.stringify([[[up.slice(0, Math.max(1, up.length - 1)).join('\n') + ' ' + up[up.length - 1], q]]]));
            case 'one': return cb(200, JSON.stringify([[[up.join(' '), q]]]));
            case 'blank': return cb(200, JSON.stringify([[[up.join('\n \t\n'), q]]]));
            case 'padded': return cb(200, JSON.stringify([[[up.map(l => '  ' + l + ' \t').join('\n'), q]]]));
            case 'fail': return cb(500, '');
            case 'flaky': return calls % 3 === 0 ? cb(200, JSON.stringify([[[up.join('\n'), q]]])) : cb(calls % 2 ? 500 : 200, calls % 2 ? '' : 'not json');
            case 'flat': return cb(200, JSON.stringify([up.join('\n')]));
            default: return cb(200, JSON.stringify([[[up.slice(0, 1).join(''), q], [up.slice(1).join('\n'), q]]]));
        }
    } };
}

test('translatePayload: same output, chunking, failures and requests as the old version on random tracks', () => {
    const modes = new Set();
    let produced = 0, withFail = 0;
    for (let seed = 1; seed <= 300; seed++) {
        const rnd = mulberry32(seed * 31);
        const payload = pick(rnd, [genJson, genJson, genXml])(rnd, 1 + Math.floor(rnd() * (rnd() < 0.2 ? 400 : 40)));
        const lang = pick(rnd, ['en', 'zh-Hans', 'zh-Hant', 'fil', 'pt-BR', 'auto', '', undefined]);
        const results = [];
        for (const src of [OLD_SRC, NEW_SRC]) {
            const tr = translators(mulberry32(seed * 7)); modes.add(tr.mode);
            const h = load(src, { translate: tr.translate });
            const calls = [];
            h.t.translatePayload(payload, lang, pick(mulberry32(seed), ['ru', 'zh-Hans', 'fil', 'en-GB']), (out, chunks, failed) => calls.push([out, chunks, failed]));
            h.drain();
            results.push(JSON.stringify({ calls, requests: h.requests, reports: h.reports }));
        }
        assert.equal(results[1], results[0], 'seed ' + seed);
        const r = JSON.parse(results[1]);
        if (r.calls.length && r.calls[0][0]) produced++;
        if (r.calls.length && r.calls[0][2] > 0) withFail++;
    }
    assert.ok(modes.size >= 8, [...modes].join());
    assert.ok(produced > 150, 'tracks translated: ' + produced);
    assert.ok(withFail > 15, 'tracks with a failed chunk: ' + withFail);
});

test('translatePayload: without youtv.translate the request goes to translate.googleapis.com the same way', () => {
    const rnd = mulberry32(3);
    const payload = genJson(rnd, 30);
    const run = src => {
        const h = load(src, { request: (u, cb) => { const q = decodeURIComponent(u.split('&q=')[1]); cb(200, JSON.stringify([q.split('\n').map(l => [l.toUpperCase(), l])])); } });
        const calls = [];
        h.t.translatePayload(payload, 'en', 'ru', (o, c, f) => calls.push([o, c, f]));
        h.drain();
        return JSON.stringify([calls, h.requests]);
    };
    assert.equal(run(NEW_SRC), run(OLD_SRC));
});

test('xml entities: same result, text without an entity is returned as it is', () => {
    const rnd = mulberry32(9);
    const o = load(OLD_SRC).t, n = load(NEW_SRC).t;
    const bits = ['&amp;', '&lt;', '&gt;', '&quot;', '&#39;', '&#65;', '&amp;lt;', 'a', ' ', '<', '>', '"', "'", '&', '&#', ';', 'é'];
    for (let i = 0; i < 4000; i++) {
        const s = Array.from({ length: Math.floor(rnd() * 12) }, () => pick(rnd, bits)).join('');
        assert.equal(n.decodeXmlEntities(s), o.decodeXmlEntities(s), s);
        assert.equal(n.encodeXmlEntities(s), o.encodeXmlEntities(s), s);
    }
    for (const v of [undefined, null, 0, '', 12, false]) {
        assert.equal(n.decodeXmlEntities(v), o.decodeXmlEntities(v));
        assert.equal(n.encodeXmlEntities(v), o.encodeXmlEntities(v));
    }
});

// ---- the hooks: what is cached, what is requested, what is answered -----------------------------------
const BASE = JSON.stringify({ wireMagic: 'pb3', events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'hello there.' }] }, { tStartMs: 1200, dDurationMs: 1000, segs: [{ utf8: 'how are you' }] }, { tStartMs: 1400, dDurationMs: 900, segs: [{ utf8: 'today?' }] }] });
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };

async function fetchScenario(src, seed) {
    const rnd = mulberry32(seed);
    const net = [];
    const nativeMode = pick(rnd, ['ok', '429', 'sorry', '500', 'invalid']);
    const baseMode = pick(rnd, ['ok', 'fail']);
    const origFetch = url => {
        net.push(url);
        const tl = /[?&]tlang=/.test(url);
        let status = 200, body = BASE;
        if (tl) { if (nativeMode === '429') { status = 429; body = ''; } else if (nativeMode === 'sorry') { status = 200; body = '<html><title>Sorry...</title>'; } else if (nativeMode === '500') { status = 500; body = 'err'; } else if (nativeMode === 'invalid') { body = 'x'; } else body = BASE.replace('hello', 'NATIVE'); }
        else if (baseMode === 'fail') { status = 404; body = ''; }
        return Promise.resolve({ status, ok: status === 200, text: () => Promise.resolve(body), clone() { return this; } });
    };
    class FakeResponse { constructor(body, init) { this.body = body; this.status = init.status; this.statusText = init.statusText; this.headers = init.headers; } }
    const tr = translators(mulberry32(seed + 1));
    const h = load(src, { translate: tr.translate, fetch: origFetch, Response: FakeResponse });
    const log = [];
    const vids = ['aaaaaaaaaaa', 'bbbbbbbbbbb'];
    for (let i = 0; i < 8; i++) {
        const vid = pick(rnd, vids), lang = pick(rnd, ['&lang=en', '&lang=de', '']), kind = pick(rnd, ['', '&kind=asr']);
        const tlang = pick(rnd, ['', 'ru', 'ru', 'fr']);
        const url = 'https://www.youtube.com/api/timedtext?v=' + vid + lang + kind + '&fmt=json3' + (tlang ? '&tlang=' + tlang : '') + '&sig=1';
        const pr = h.win.fetch(url);
        let res = null;
        pr.then(r => { res = r; });
        for (let k = 0; k < 40 && !res; k++) { await flush(); h.drain(); }
        assert.ok(res, 'the fetch settled');
        const text = res.body !== undefined ? res.body : await res.text();
        log.push([url.length, res.status, res.headers, String(text).slice(0, 200)]);
        await flush(); h.drain(); await flush();
    }
    return JSON.stringify({ log, net, reports: h.reports, requests: h.requests });
}

test('fetch hook: caching of base tracks, native/429/Sorry fallbacks and answers match the old version', async () => {
    let tl = 0;
    for (let seed = 1; seed <= 60; seed++) {
        const a = await fetchScenario(OLD_SRC, seed), b = await fetchScenario(NEW_SRC, seed);
        assert.equal(b, a, 'seed ' + seed);
        if (/translated ru/.test(b)) tl++;
    }
    assert.ok(tl > 15, 'fallback translations seen: ' + tl);
});

test('XHR hook: base tracks are cached from loads, translated requests are answered, bypass requests are left alone', async () => {
    const run = async (src, seed) => {
        const rnd = mulberry32(seed);
        const sent = [];
        class FakeXHR {
            constructor() { this.listeners = {}; this.status = 0; this.responseText = ''; }
            open(m, u) { this.url = u; this.method = m; }
            send() { sent.push(this.url); const tl = /[?&]tlang=/.test(this.url); this.status = tl ? 429 : 200; this.responseText = tl ? '' : BASE; setImmediate(() => { (this.listeners.load || []).forEach(f => f()); if (typeof this.onload === 'function') this.onload(); }); }
            abort() { this.aborted = true; }
            addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
            dispatchEvent(e) { const f = this['on' + e.type]; this.events = (this.events || []).concat(e.type); if (typeof f === 'function') f(e); (this.listeners[e.type] || []).forEach(g => g(e)); return true; }
        }
        class FakeEvent { constructor(t) { this.type = t; } }
        const tr = translators(mulberry32(seed + 2));
        const h = load(src, { translate: tr.translate, XMLHttpRequest: FakeXHR, Event: FakeEvent });
        const out = [];
        for (let i = 0; i < 6; i++) {
            const tlang = pick(rnd, ['', 'ru', 'ru']);
            const x = new FakeXHR();
            const url = 'https://www.youtube.com/api/timedtext?v=ccccccccccc' + pick(rnd, ['&lang=en', '&lang=en', '']) + pick(rnd, ['', '&kind=asr']) + '&fmt=json3' + (tlang ? '&tlang=' + tlang : '') + (rnd() < 0.3 ? '&n=' + i : '');
            let done = false; x.onload = () => { done = true; };
            x.open('GET', rnd() < 0.1 ? 'https://example.com/x' : url, true);
            x.responseType = pick(rnd, ['', 'json']);
            x.send();
            if (rnd() < 0.15) x.abort();
            await flush(); h.drain(); await flush();
            out.push([x.status, String(x.responseText).slice(0, 100), x.events || null, typeof x.getResponseHeader === 'function' ? x.getResponseHeader('Content-Type') : null, done]);
        }
        return JSON.stringify({ out, sent, reports: h.reports, requests: h.requests });
    };
    let translated = 0;
    for (let seed = 1; seed <= 40; seed++) {
        const a = await run(OLD_SRC, seed), b = await run(NEW_SRC, seed);
        assert.equal(b, a, 'seed ' + seed);
        if (/translated ru/.test(b)) translated++;
    }
    assert.ok(translated > 8, 'translated: ' + translated);
});
