const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const oldSrc = fs.readFileSync(__dirname + '/fixtures/before-perf-pass/response-tree-skip-branches.js', 'utf8');
const newSrc = fs.readFileSync('extensions/extension/src/main/js/response-tree.js', 'utf8');

function load(source) {
    const p = vm.createContext({ youtv: {} });
    vm.runInContext('window=this;', p);
    vm.runInContext(source, p);
    return p.youtv.applyTreeFilters;
}
const oldWalk = load(oldSrc), newWalk = load(newSrc);

// Deterministic pseudo-random trees made of the shapes the rules care about.
let seed = 12345;
const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const KEYS = ['a', 'b', 'items', 'contents', 'x', 'adSlot', 'thumbnails', 'trackingParams', 'runs', 'boom', 'bad', 'k'];
function tree(depth) {
    const t = rnd(depth <= 0 ? 3 : 7);
    if (t === 0) return rnd(100);
    if (t === 1) return 's' + rnd(5);
    if (t === 2) return null;
    if (t <= 4) { const arr = []; for (let i = rnd(6); i > 0; i--) arr.push(tree(depth - 1)); return arr; }
    const o = {}; for (let i = rnd(5); i > 0; i--) o[KEYS[rnd(KEYS.length)]] = tree(depth - 1);
    return o;
}
function filters() {
    const mk = rule => ({ rule, removed: 0 });
    return [
        mk({ item: i => !!(i && typeof i === 'object' && i.bad !== undefined), key: k => k === 'x' }),
        mk({ item: i => { if (i && i.boom !== undefined) throw new Error('odd item'); return !!(i && i.adSlot !== undefined); } }),
        mk({ key: k => k === 'adSlot' || k === 'k' }),
        mk({ item: i => typeof i === 'string' && i === 's3' })
    ];
}

test('the walk gives the same tree, visit count and removal counts as the previous implementation', () => {
    for (let n = 0; n < 400; n++) {
        const t = tree(6);
        const a = JSON.parse(JSON.stringify({ r: t })), b = JSON.parse(JSON.stringify({ r: t }));
        const fa = filters(), fb = filters();
        const va = oldWalk(a, fa), vb = newWalk(b, fb);
        assert.equal(vb, va, 'visited #' + n);
        assert.equal(JSON.stringify(b), JSON.stringify(a), 'tree #' + n);
        assert.deepEqual(fb.map(f => f.removed), fa.map(f => f.removed), 'counts #' + n);
    }
});

test('a rule that throws keeps the item and the array stays intact; the next pass starts clean', () => {
    const f = [{ rule: { item: i => { if (i.boom) throw new Error('x'); return i.drop === true; } }, removed: 0 }];
    const data = { list: [{ id: 1 }, { boom: 1 }, { drop: true }, { id: 4 }] };
    newWalk(data, f);
    assert.deepEqual(data.list, [{ id: 1 }, { boom: 1 }, { id: 4 }]);
    assert.equal(f[0].removed, 1);
    const g = [{ rule: { key: k => k === 'id' }, removed: 0 }];
    const second = { list: [{ id: 1, v: 2 }] };
    assert.equal(newWalk(second, g), 3);
    assert.deepEqual(second, { list: [{ v: 2 }] });
    assert.equal(g[0].removed, 1);
});

test('an exception from a key rule propagates and does not leak state into the next pass', () => {
    const bad = [{ rule: { key: () => { throw new Error('key rule'); } }, removed: 0 }];
    assert.throws(() => newWalk({ a: { b: 1 } }, bad), /key rule/);
    const ok = [{ rule: { item: i => i.drop === true }, removed: 0 }];
    const data = { l: [{ drop: true }, { keep: 1 }] };
    assert.equal(newWalk(data, ok), 3);   // root, list, the kept item
    assert.deepEqual(data.l, [{ keep: 1 }]);
});
