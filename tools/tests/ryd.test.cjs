const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '../../extensions/extension/src/main/js');
const oldSource = fs.readFileSync(path.join(__dirname, 'fixtures/before-perf-pass/ryd.js'), 'utf8');
const newSource = fs.readFileSync(path.join(root, 'ryd.js'), 'utf8');
const treeSource = fs.readFileSync(path.join(root, 'response-tree.js'), 'utf8');

function env(source) {
    let now = 1e6; const requests = []; const reports = []; let feature = null;
    const youtv = {
        request: (url, cb) => { requests.push({ url, cb }); },
        feature: def => { feature = def; }, mentions: (text, m) => m.some(x => text.indexOf(x) !== -1),
        t: (key, v) => key + ':' + v.count, locale: () => 'en', rawParse: JSON.parse, report: m => reports.push(m)
    };
    const ctx = vm.createContext({ youtv, Intl, Date: { now: () => now } });
    vm.runInContext('window = this;', ctx);
    vm.runInContext(treeSource, ctx);          // publishes youtv.treeSkipBranches (the old ryd ignores it)
    vm.runInContext(source, ctx);
    const respond = response => feature.onResponse(response, {}, JSON.stringify(response));
    return { requests, reports, respond, advance: ms => { now += ms; }, ok: (i, d) => requests[i].cb(200, JSON.stringify({ dislikes: d })) };
}
const like = (id, extra) => ({ likeButtonRenderer: Object.assign({ target: { videoId: id } }, extra) });
const nextResponse = (...buttons) => ({ transportControls: { transportControlsRenderer: { promotedActions: buttons } } });
const counts = r => [r.dislikeCountText && r.dislikeCountText.simpleText, r.dislikeCountWithDislikeText && r.dislikeCountWithDislikeText.simpleText,
    r.dislikeCountWithUndislikeText && r.dislikeCountWithUndislikeText.simpleText];

function scenario(source) {
    const e = env(source); const out = [];
    const a = like('aaaaaaaaaaa'), b = like('bbbbbbbbbbb'), a2 = like('aaaaaaaaaaa'), bad = like('short'), hidden = like('ccccccccccc', { hideDislikeButton: true });
    e.respond(nextResponse(a, b, bad, hidden));
    out.push(['requests', e.requests.map(r => r.url)]);
    e.ok(0, 1234); e.requests[1].cb(500, '');
    out.push(['after first answers', counts(a.likeButtonRenderer), counts(b.likeButtonRenderer), counts(bad.likeButtonRenderer), counts(hidden.likeButtonRenderer)]);
    e.respond(nextResponse(a2));                       // cached: no request
    out.push(['cached', e.requests.length, counts(a2.likeButtonRenderer)]);
    const b2 = like('bbbbbbbbbbb'); e.respond(nextResponse(b2));   // failure was not cached: asked again
    out.push(['retry after failure', e.requests.length]);
    e.requests[2].cb(200, '{"dislikes":"x"}'); e.requests[2].cb(200, 'not json');
    out.push(['garbage ignored', counts(b2.likeButtonRenderer)]);
    e.advance(11 * 60 * 1000);                         // expired: asked again
    const a3 = like('aaaaaaaaaaa'); e.respond(nextResponse(a3));
    out.push(['expired', e.requests.length]);
    e.requests[3].cb(200, '{"dislikes":0}');
    out.push(['zero dislikes', counts(a3.likeButtonRenderer)]);
    // no transport controls: found in a nested response
    const n = like('ddddddddddd'); e.respond({ contents: { x: [{ y: n }] } });
    e.requests[e.requests.length - 1].cb(200, '{"dislikes":1500000}');
    out.push(['nested', counts(n.likeButtonRenderer)]);
    e.respond({ other: 1 }); e.respond({ contents: 1 });
    return out;
}

test('ryd gives the same requests and texts as the previous version', () => {
    assert.deepEqual(scenario(newSource), scenario(oldSource));
});

test('callers of one request share its answer: one parse, one report, every button filled', () => {
    for (const [source, expectedReports] of [[newSource, 1], [oldSource, 2]]) {
        const e = env(source);
        const a = like('aaaaaaaaaaa'), b = like('aaaaaaaaaaa');
        e.respond(nextResponse(a)); e.respond(nextResponse(b));
        // the runtime joins identical urls; emulate it: both callbacks fire from one delivery
        const [first, second] = e.requests;
        first.cb(200, '{"dislikes":42}'); second.cb(200, '{"dislikes":42}');
        assert.deepEqual(counts(a.likeButtonRenderer), counts(b.likeButtonRenderer));
        assert.equal(counts(a.likeButtonRenderer)[0], '42');
        assert.equal(e.reports.length, expectedReports);
    }
});

test('the cache is bounded and drops the oldest video first', () => {
    const e = env(newSource);
    const ids = Array.from({ length: 101 }, (_, i) => 'v' + String(i).padStart(10, '0'));
    ids.forEach((id, i) => { e.respond(nextResponse(like(id))); e.ok(i, i); });
    const before = e.requests.length;
    e.respond(nextResponse(like(ids[100])));           // newest: cached
    assert.equal(e.requests.length, before);
    e.respond(nextResponse(like(ids[0])));             // oldest: gone, asked again
    assert.equal(e.requests.length, before + 1);
});

test('branches the shared walk skips (thumbnails, tracking) are not searched for like buttons', () => {
    const e = env(newSource);
    const hiddenOne = like('eeeeeeeeeee');
    e.respond({ contents: { thumbnails: [hiddenOne], real: like('fffffffffff') } });
    assert.deepEqual(e.requests.map(r => r.url.slice(-11)), ['fffffffffff']);
    assert.equal(hiddenOne.likeButtonRenderer.dislikeCountText, undefined);
});

test('a video with zero dislikes is cached like any other', () => {
    const e = env(newSource);
    e.respond(nextResponse(like('zzzzzzzzzzz'))); e.ok(0, 0);
    e.respond(nextResponse(like('zzzzzzzzzzz')));
    assert.equal(e.requests.length, 1);
});
