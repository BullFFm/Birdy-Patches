const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

const NEW_SRC = fs.readFileSync('extensions/extension/src/main/js/topics.js', 'utf8');
const OLD_SRC = fs.readFileSync('tools/tests/fixtures/before-perf-pass/topics-before-opt.js', 'utf8');

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

// Loads one copy of the script against a fake youtv. switches: setting key -> boolean (missing = the stored default).
function load(src, switches) {
    const reports = [], reads = [];
    let definition = null;
    const youtv = {
        feature(def) {
            definition = def;
            return { enabled: () => true, settings: { get(key) { reads.push(key); return switches[key]; } } };
        },
        report: m => reports.push(m)
    };
    const ctx = vm.createContext({ window: { youtv }, youtv, Array, String });
    vm.runInContext(src, ctx);
    return { definition, reports, reads, run: response => definition.onResponse(response, null, '') };
}

const TOPICS = ['gaming', 'music', 'news', 'sports', 'podcasts', 'movies'];
function entry(rnd) {
    const r = rnd();
    const topic = TOPICS[Math.floor(rnd() * TOPICS.length)];
    const browseIds = ['FEtopics', 'FEtopics_', 'FEtopics_' + topic, 'FEtopics_' + topic.toUpperCase(), 'FEtopics_' + topic + '_extra',
        'FEtopics_unknown', 'FEtopics_\nmusic', 'FEtopics_\rmusic', 'FEtopics_\u2028', 'FEtopics_\u2029', 'FEtopics_x', 'FEwhat_to_watch', 'FEsubscriptions', 'feTopics_music', 'xFEtopics_music', 'FEtopics_music\n'];
    if (r < 0.07) return null;
    if (r < 0.12) return { guideEntryRenderer: null };
    if (r < 0.17) return { guideEntryRenderer: { navigationEndpoint: {} } };
    if (r < 0.22) return { guideEntryRenderer: { navigationEndpoint: { browseEndpoint: { browseId: 5 } } } };
    if (r < 0.26) return { guideEntryRenderer: { navigationEndpoint: { browseEndpoint: { browseId: { x: 1 } } } } };
    if (r < 0.30) return { guideEntryRenderer: { navigationEndpoint: { browseEndpoint: {} } } };
    return { guideEntryRenderer: { navigationEndpoint: { browseEndpoint: { browseId: browseIds[Math.floor(rnd() * browseIds.length)] } }, id: Math.floor(rnd() * 1e6) } };
}
function response(rnd) {
    const r = rnd();
    if (r < 0.04) return {};
    if (r < 0.08) return { items: 'no' };
    if (r < 0.12) return { items: null };
    const items = [];
    const n = Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
        const k = rnd();
        if (k < 0.1) items.push(null);
        else if (k < 0.2) items.push({ other: 1 });
        else if (k < 0.3) items.push({ guideSectionRenderer: null });
        else if (k < 0.4) items.push({ guideSectionRenderer: { items: 'x' } });
        else if (k < 0.45) items.push({ guideSectionRenderer: {} });
        else {
            const list = [];
            const m = Math.floor(rnd() * 9);
            for (let j = 0; j < m; j++) list.push(entry(rnd));
            items.push({ guideSectionRenderer: { title: 't' + i, items: list } });
        }
    }
    return { items, extra: rnd() };
}

test('topics tabs are removed exactly as before (random guide responses and switch combinations)', () => {
    let removedTotal = 0, kept = 0, responses = 0;
    for (let seed = 1; seed <= 400; seed++) {
        const rnd = mulberry32(seed);
        const switches = {};
        for (const t of TOPICS) { const v = rnd(); if (v < 0.35) switches['hide_' + t] = false; else if (v < 0.5) switches['hide_' + t] = undefined; else switches['hide_' + t] = true; }
        const o = load(OLD_SRC, switches), n = load(NEW_SRC, switches);
        assert.equal(JSON.stringify(n.definition.settings), JSON.stringify(o.definition.settings), 'settings definition');
        for (let i = 0; i < 12; i++) {
            const base = response(rnd);
            const a = JSON.parse(JSON.stringify(base)), b = JSON.parse(JSON.stringify(base));
            o.run(a); n.run(b);
            // JSON drops undefined/NaN differences equally for both; compare the structures
            assert.equal(JSON.stringify(b), JSON.stringify(a), 'seed ' + seed + ' response ' + i);
            responses++;
            if (Array.isArray(base.items)) for (const it of base.items) if (it && Array.isArray(it.guideSectionRenderer && it.guideSectionRenderer.items)) {
                removedTotal += it.guideSectionRenderer.items.length - (b.items[base.items.indexOf(it)].guideSectionRenderer.items.length);
                kept += b.items[base.items.indexOf(it)].guideSectionRenderer.items.length;
            }
        }
        assert.deepEqual(n.reports, o.reports, 'reports, seed ' + seed);
        assert.deepEqual(n.reads, o.reads, 'switches read in the same order, seed ' + seed);
    }
    assert.equal(responses, 4800);
    assert.ok(removedTotal > 500 && kept > 3000, 'covered: removed ' + removedTotal + ' kept ' + kept);
});

test('the hidden tabs are the topic tabs with their switch on; Home and unknown topics behave as before', () => {
    const mk = id => ({ guideEntryRenderer: { navigationEndpoint: { browseEndpoint: { browseId: id } } } });
    const ids = ['FEtopics', 'FEtopics_music', 'FEtopics_gaming', 'FEtopics_news_live', 'FEtopics_unknown', 'FEwhat_to_watch'];
    for (const src of [OLD_SRC, NEW_SRC]) {
        const t = load(src, { hide_music: false, hide_gaming: true });
        const res = { items: [{ guideSectionRenderer: { items: ids.map(mk) } }, { guideSectionRenderer: { items: [mk('FEtopics')] } }] };
        t.run(res);
        assert.deepEqual(res.items[0].guideSectionRenderer.items.map(e => e.guideEntryRenderer.navigationEndpoint.browseEndpoint.browseId),
            ['FEtopics', 'FEtopics_music', 'FEwhat_to_watch']);
        assert.deepEqual(t.reports, ['topics: removed 3 tab(s)']);
    }
});

test('a section with nothing to remove keeps its own list, only sections with a topic tab get a new one', () => {
    const mk = id => ({ guideEntryRenderer: { navigationEndpoint: { browseEndpoint: { browseId: id } } } });
    const clean = [mk('FEtopics'), mk('FEwhat_to_watch')];
    const dirty = [mk('FEtopics'), mk('FEtopics_music'), mk('FEsubscriptions')];
    const t = load(NEW_SRC, {});
    const res = { items: [{ guideSectionRenderer: { items: clean } }, { guideSectionRenderer: { items: dirty } }] };
    t.run(res);
    assert.equal(res.items[0].guideSectionRenderer.items, clean, 'untouched list stays the same array');
    assert.notEqual(res.items[1].guideSectionRenderer.items, dirty);
    assert.equal(res.items[1].guideSectionRenderer.items.length, 2);
    assert.equal(dirty.length, 3, 'the old list is not changed in place');
    // no report when nothing was removed
    const t2 = load(NEW_SRC, {});
    t2.run({ items: [{ guideSectionRenderer: { items: clean } }] });
    assert.deepEqual(t2.reports, []);
});

test('a missing items list, or no switches object, does not throw', () => {
    const t = load(NEW_SRC, {});
    t.run({});
    t.run({ items: 5 });
    t.run({ items: [undefined, null, 0, 'x'] });
});

test('source: no per-entry regular expression and no closure per section', () => {
    assert.ok(!/\/\^FEtopics_/.test(NEW_SRC));
    assert.ok(!/\.forEach\(function \(item\)/.test(NEW_SRC));
});
