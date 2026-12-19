const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const NEW_SRC = fs.readFileSync('extensions/extension/src/main/js/i18n.js', 'utf8');
const OLD_SRC = fs.readFileSync('tools/tests/fixtures/before-perf-pass/i18n-before-opt.js', 'utf8');
const LOCALES = 'extensions/extension/src/main/locales';
const CATALOGS = Object.fromEntries(fs.readdirSync(LOCALES).map(f => [f.replace('.json', ''), JSON.parse(fs.readFileSync(path.join(LOCALES, f), 'utf8'))]));
const KEY = 'yt.leanback.default::YOUTV_LANGUAGE';

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

// A page around one copy of the script; storage, YouTube config and html language are all changeable.
function page(src, catalogs) {
    const state = { store: new Map(), ytcfg: undefined, lang: 'en', nav: 'en-US', storageThrows: false, reads: 0 };
    const win = { __farotvTranslations: catalogs };
    Object.defineProperty(win, 'ytcfg', { get: () => state.ytcfg });
    const ctx = vm.createContext(Object.assign(win, {
        window: win,
        localStorage: {
            getItem(k) { state.reads++; if (state.storageThrows) throw new Error('blocked'); return state.store.has(k) ? state.store.get(k) : null; },
            setItem(k, v) { if (state.storageThrows) throw new Error('blocked'); state.store.set(k, String(v)); }
        },
        document: { get documentElement() { return state.lang === null ? null : { lang: state.lang }; } },
        navigator: { get language() { return state.nav; } },
        Object, String, JSON
    }));
    vm.runInContext(src, ctx);
    return { state, api: win.farotvI18n, win };
}

const SAVED = [null, '"ru"', '"es"', '"auto"', '{"data":"fr"}', '{"data":"auto"}', '{"data":"AR"}', 'garbage', '5', 'null', '""', '{"data":{}}', '{"data":5}',
    '"pt_BR"', '"zh-Hans"', '{"data":"xx"}', '{}', '[]', '"ar-SA"', '"EN"', '"toString"', '"__proto__"', '"constructor"', '{"data":null}'];
const YT = [undefined, { get: () => undefined }, { get: k => k === 'HL' ? 'es-419' : undefined }, { get: k => k === 'HL' ? 'ar' : undefined },
    { get: k => k === 'INNERTUBE_CONTEXT' ? { client: { hl: 'fr' } } : undefined }, { get: () => { throw new Error('x'); } }, { get: 'notfn' },
    { get: k => k === 'HL' ? 'RU_ru' : undefined }, { get: k => k === 'INNERTUBE_CONTEXT' ? { client: {} } : undefined }, { get: k => k === 'HL' ? { toString: () => 'es' } : undefined }];
const LANGS = ['en', 'es', 'es-MX', 'ar', 'ar-EG', 'ru-RU', 'fr_CA', '', null, 'de', 'EN-us', 'zh', 'ru', 'pt-BR'];
const NAVS = ['en-US', 'ru', '', undefined, 'fr'];
const KEYS = Object.keys(CATALOGS.en).slice(0, 60).concat(['nope.missing', 'constructor', 'toString', '__proto__', 'hasOwnProperty', '', 'valueOf']);
const VALUES = [undefined, null, {}, { brand: 'BirdyTV' }, { brand: 5, count: 0, name: null }, { x: undefined }, { brand: { toString: () => 'obj' } }, Object.create({ brand: 'inherited' })];

test('t, locale and direction return what they returned before, listeners fire at the same moments', () => {
    let calls = 0, nonEmpty = 0;
    for (let seed = 1; seed <= 300; seed++) {
        const rnd = mulberry32(seed), pick = a => a[Math.floor(rnd() * a.length)];
        const o = page(OLD_SRC, CATALOGS), n = page(NEW_SRC, CATALOGS);
        const events = { o: [], n: [] };
        for (let step = 0; step < 80; step++) {
            const r = rnd();
            const both = fn => { fn(o); fn(n); };
            if (r < 0.15) { const v = pick(SAVED); both(p => v === null ? p.state.store.delete(KEY) : p.state.store.set(KEY, v)); }
            else if (r < 0.25) { const v = pick(YT); both(p => { p.state.ytcfg = v; }); }
            else if (r < 0.33) { const v = pick(LANGS); both(p => { p.state.lang = v; }); }
            else if (r < 0.36) { const v = pick(NAVS); both(p => { p.state.nav = v; }); }
            else if (r < 0.38) { const v = rnd() < 0.3; both(p => { p.state.storageThrows = v; }); }
            else if (r < 0.43) { both(p => p.api.onChange(l => events[p === o ? 'o' : 'n'].push('change:' + l + '@' + step))); }
            else if (r < 0.47) { const lang = pick(['ru', 'ar', 'EN', 'xx', 5, null, 'auto', 'es-MX']); both(p => p.api.setLanguage(lang)); }
            // any number of reads in the same step
            for (let k = 0; k < 4; k++) {
                const key = pick(KEYS), values = pick(VALUES), which = rnd();
                let a, b;
                if (which < 0.6) { a = o.api.t(key, values); b = n.api.t(key, values); }
                else if (which < 0.8) { a = o.api.locale(); b = n.api.locale(); }
                else { a = o.api.direction(); b = n.api.direction(); }
                assert.equal(b, a, 'seed ' + seed + ' step ' + step);
                calls++;
                if (typeof a === 'string' && a !== key && a) nonEmpty++;
            }
            assert.deepEqual(events.n, events.o, 'listener events, seed ' + seed + ' step ' + step);
            assert.deepEqual([...n.state.store], [...o.state.store], 'storage');
        }
    }
    assert.ok(calls > 90000 && nonEmpty > 20000, calls + ' ' + nonEmpty);
});

test('a language changed in the storage, in the page or in YouTube config shows on the next call', () => {
    const p = page(NEW_SRC, CATALOGS);
    p.state.lang = 'es';
    assert.equal(p.api.locale(), 'es');
    p.state.lang = 'ru';
    assert.equal(p.api.locale(), 'ru');
    p.state.store.set(KEY, '"ar"');
    assert.equal(p.api.locale(), 'ar');
    assert.equal(p.api.direction(), 'rtl');
    p.state.store.set(KEY, '{"data":"fr"}');
    assert.equal(p.api.locale(), 'fr');
    p.state.store.set(KEY, '"auto"');
    p.state.ytcfg = { get: k => k === 'HL' ? 'es' : undefined };
    assert.equal(p.api.locale(), 'es');
    p.state.ytcfg = undefined;
    assert.equal(p.api.locale(), 'ru');
    p.state.store.delete(KEY);
    p.state.lang = 'ar-EG';
    assert.equal(p.api.locale(), 'ar');
});

test('placeholders are filled, unknown ones stay, texts without braces come back as they are', () => {
    const p = page(NEW_SRC, { en: { a: 'plain', b: 'Hello {name}, {n} left, {missing}', c: '{x}{x}' }, es: { a: 'llano' } });
    assert.equal(p.api.t('a'), 'plain');
    assert.equal(p.api.t('b', { name: 'Ann', n: 0 }), 'Hello Ann, 0 left, {missing}');
    assert.equal(p.api.t('b'), 'Hello {name}, {n} left, {missing}');
    assert.equal(p.api.t('c', { x: 'ab' }), 'abab');
    assert.equal(p.api.t('c', { x: 'ab' }), 'abab', 'the pattern is reusable');
    p.state.lang = 'es';
    assert.equal(p.api.t('a'), 'llano');
    assert.equal(p.api.t('b', { name: 'X', n: 1 }), 'Hello X, 1 left, {missing}', 'falls back to English');
    assert.equal(p.api.t('zzz'), 'zzz');
    assert.equal(p.api.t('toString'), 'toString');
});

test('the stored language is decoded once per stored text, and a broken text is retried every call like before', () => {
    const calls = [];
    const parse = JSON.parse;
    const p = page(NEW_SRC, CATALOGS);
    p.win.JSON = { parse: s => { calls.push(s); return parse(s); }, stringify: JSON.stringify };
    p.state.store.set(KEY, '"ru"');
    for (let i = 0; i < 50; i++) p.api.t('hub.title');
    assert.equal(calls.length, 1);
    p.state.store.set(KEY, '"es"');
    for (let i = 0; i < 50; i++) p.api.t('hub.title');
    assert.equal(calls.length, 2);
    p.state.store.set(KEY, 'garbage');
    for (let i = 0; i < 5; i++) p.api.t('hub.title');
    assert.equal(calls.length, 7, 'invalid text is parsed (and fails) each time');
});

test('a language object whose text changes between calls, and an empty own translation', () => {
    const p = page(NEW_SRC, CATALOGS);
    const hl = { text: 'es', toString() { return this.text; } };
    p.state.ytcfg = { get: k => k === 'HL' ? hl : undefined };
    assert.equal(p.api.locale(), 'es');
    hl.text = 'ru';
    assert.equal(p.api.locale(), 'ru', 'same object, other text');
    const q = page(NEW_SRC, { en: { a: 'plain', b: 'only english' }, es: { a: '' } });
    q.state.lang = 'es';
    assert.equal(q.api.t('a'), '', 'an own empty translation is used, not the English one');
    assert.equal(q.api.t('b'), 'only english');
});

test('source: the replace pattern and the own-property lookup are shared, not rebuilt per call', () => {
    const tBody = NEW_SRC.slice(NEW_SRC.indexOf('function t('), NEW_SRC.indexOf('window.farotvI18n = {'));
    assert.ok(!/\/\\\{\(\[A-Za-z0-9_\]\+\)\\\}\/g/.test(tBody), 'no regex literal inside t');
    assert.ok(!/Object\.prototype\.hasOwnProperty/.test(tBody));
});
