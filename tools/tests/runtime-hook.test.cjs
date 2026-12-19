const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const main = path.resolve(__dirname, '../../extensions/extension/src/main');
const catalogs = Object.fromEntries(fs.readdirSync(path.join(main, 'locales')).filter(f => f.endsWith('.json'))
    .map(f => [f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(main, 'locales', f), 'utf8').replace(/^\uFEFF/, ''))]));

const JSONOF = p => ({ call: (_, text) => vm.runInContext("JSON.parse(" + JSON.stringify(text) + ")", p) });
function page() {
    const timers = []; const reads = []; const reloads = []; const hubOpens = [];
    const context = vm.createContext({
        __farotvTranslations: structuredClone(catalogs), reads, reloads, hubOpens,
        document: { documentElement: { lang: 'en' }, title: 'YouTube' },
        navigator: { language: 'en-US' }, Intl,
        location: { hostname: 'www.youtube.com', href: 'https://www.youtube.com/tv', hash: '', reload: () => reloads.push(1) },
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}, setInterval: () => 0
    });
    vm.runInContext(`window = this; class Storage { constructor() { this.data = {}; }
        getItem(k) { if (k.indexOf('YOUTV_') > 0) reads.push(k); return k in this.data ? this.data[k] : null; }
        setItem(k, v) { this.data[k] = String(v); } removeItem(k) { delete this.data[k]; } }
        localStorage = new Storage(); sessionStorage = new Storage();
        _yttv = { registry: { ENABLE_PREVIEWS_WITH_SOUND: true }, defaults: new Map([['ENABLE_PREVIEWS_WITH_SOUND', true]]) };
        birdyTvSettingsHub = { open: () => hubOpens.push(1) };`, context);
    for (const name of ['i18n', 'runtime', 'response-tree']) {
        vm.runInContext(fs.readFileSync(path.join(main, 'js', name + '.js'), 'utf8'), context, { filename: name + '.js' });
    }
    context.timers = timers;
    return context;
}
const KEY = 'yt.leanback.default::';

test('inside one parsed response a switch is read from storage once; outside and between responses it is read every time', () => {
    const p = page();
    const seen = [];
    const a = p.youtv.feature({ id: 'one', treeFilter: { markers: /zzz/, item: () => false } });
    p.youtv.feature({ id: 'two', onResponse: () => { a.enabled(); seen.push('two'); } });
    p.youtv.feature({ id: 'three', treeFilter: { markers: /zzz/, item: () => false } });
    p.reads.length = 0;
    JSONOF(p).call(null, '{"contents":{"items":[{"a":{"b":1}}]}}');
    const one = p.reads.filter(k => k === KEY + 'YOUTV_ONE').length;
    assert.equal(one, 1);
    assert.deepEqual(seen, ['two']);
    p.reads.length = 0;
    a.enabled(); a.enabled();
    assert.equal(p.reads.length, 2);   // no caching outside a parse
    // A switch flipped natively takes effect in the very next response.
    vm.runInContext(`localStorage.setItem('${KEY}YOUTV_TWO', '{"data":false}')`, p);
    seen.length = 0;
    JSONOF(p).call(null, '{"contents":{"items":[{"a":{"b":1}}]}}');
    assert.deepEqual(seen, []);
    vm.runInContext(`localStorage.setItem('${KEY}YOUTV_TWO', '{"data":true}')`, p);
    JSONOF(p).call(null, '{"contents":{"items":[{"a":{"b":1}}]}}');
    assert.deepEqual(seen, ['two']);
});

test('a throwing feature or a nested parse does not leave the read cache switched on', () => {
    const p = page();
    p.youtv.feature({ id: 'boom', onResponse: () => { throw new Error('x'); } });
    const nested = p.youtv.feature({ id: 'nest', onResponse: () => { JSONOF(p).call(null, '{"x":{"y":[1]}}'); } });
    JSONOF(p).call(null, '{"contents":{"items":[{"a":{"b":1}}]}}');
    p.reads.length = 0;
    nested.enabled(); nested.enabled();
    assert.equal(p.reads.length, 2);
    vm.runInContext(`localStorage.setItem('${KEY}YOUTV_NEST', '{"data":false}')`, p);
    assert.equal(nested.enabled(), false);
});

test('storage hook: only the three request keys of localStorage do anything, and only when the value says true', () => {
    const p = page();
    const run = code => vm.runInContext(code, p);
    // other keys and other storages: nothing
    run(`localStorage.setItem('${KEY}OTHER', 'true'); localStorage.setItem('x', 'true');
         sessionStorage.setItem('${KEY}YOUTV_RESTART_REQUEST', '{"data":true}'); sessionStorage.setItem('${KEY}BIRDY_OPEN_HUB_REQUEST', 'true');
         localStorage.setItem('${KEY}YOUTV_RESTART_REQUEST', '{"data":false}'); localStorage.setItem('${KEY}BIRDY_OPEN_HUB_REQUEST', 'false')`);
    assert.equal(p.timers.length === 0 || p.timers.every(t => t.ms !== 300), true);
    assert.equal(p.hubOpens.length, 0);
    // open hub: the request key is removed and the hub opens from a timer
    run(`localStorage.setItem('${KEY}BIRDY_OPEN_HUB_REQUEST', '{"data":true}')`);
    assert.equal(run(`localStorage.getItem('${KEY}BIRDY_OPEN_HUB_REQUEST')`), null);
    p.timers.filter(t => t.ms === 0).forEach(t => t.fn());
    assert.equal(p.hubOpens.length, 1);
    // restart: the key is removed and the page reloads after 300 ms, once
    run(`localStorage.setItem('${KEY}YOUTV_RESTART_REQUEST', '{"data":true}')`);
    assert.equal(run(`localStorage.getItem('${KEY}YOUTV_RESTART_REQUEST')`), null);
    run(`localStorage.setItem('${KEY}YOUTV_RESTART_REQUEST', '{"data":true}')`);   // a second request while one is pending
    const reloadTimers = p.timers.filter(t => t.ms === 300);
    assert.equal(reloadTimers.length, 1);
    reloadTimers[0].fn();
    assert.equal(p.reloads.length, 1);
    // PiP request: removed, reported through the title
    run(`localStorage.setItem('${KEY}BIRDY_ENTER_PIP_REQUEST', '{"data":true}')`);
    assert.equal(run(`localStorage.getItem('${KEY}BIRDY_ENTER_PIP_REQUEST')`), null);
    for (let i = 0; i < 6 && p.timers.length; i++) { const t = p.timers.shift(); if (t.ms !== 300) t.fn(); }
    assert.match(String(vm.runInContext('document.title', p)), /tvp:@enterpip/);
});
