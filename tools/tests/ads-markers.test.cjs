const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const src = fs.readFileSync('extensions/extension/src/main/js/ads.js', 'utf8');

function load() {
    const features = [];
    const p = vm.createContext({ document: undefined, youtv: {
        feature: f => { features.push(f); return { enabled: () => true }; }, report() {} } });
    vm.runInContext('window=this;', p);
    vm.runInContext(src, p);
    return features[0];
}
const keys = vm.runInNewContext(src.match(/var AD_ITEM_KEYS = (\[[\s\S]*?\]);/)[1]);

test('ads text pre-check is one RegExp that matches every ad item key, isAd and adInfo', () => {
    const m = load().treeFilter.markers;
    assert.equal(typeof m.test, 'function');
    assert.ok(keys.length >= 45);
    for (const k of keys.concat(['isAd', 'adInfo'])) assert.ok(m.test('{"x":{"' + k + '":1}}'), k);
    assert.ok(!m.test('{"videoRenderer":{"title":"hello","trackingParams":"CAE"}}'));
});

test('ads item filter still drops every ad key, isAd and reel ad endpoints', () => {
    const rule = load().treeFilter;
    for (const k of keys) assert.equal(rule.item({ [k]: {} }), true, k);
    assert.equal(rule.item({ isAd: true }), true);
    assert.equal(rule.item({ reelWatchEndpoint: { adParams: 'x' } }), true);
    assert.equal(rule.item({ reelPlayerOverlayRenderer: { style: 'REEL_PLAYER_OVERLAY_STYLE_AD' } }), true);
    assert.equal(rule.item({ videoRenderer: { videoId: 'a' } }), false);
    assert.equal(rule.item({ isAd: false }), false);
});
