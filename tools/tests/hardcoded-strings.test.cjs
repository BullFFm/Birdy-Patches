// Text the user reads comes from the catalogs (src/main/locales) in every file: no English literal in a label, a toast, a
// heading; every key the code asks for is in the catalogs; the labels follow the language of the screen.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const main = path.resolve(__dirname, '../../extensions/extension/src/main');
const jsDir = path.join(main, 'js');
const files = fs.readdirSync(jsDir).filter(f => f.endsWith('.js'));
const src = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(jsDir, f), 'utf8')]));
const catalogs = Object.fromEntries(['en', 'ru', 'es', 'fr', 'ar'].map(l => [l, JSON.parse(fs.readFileSync(path.join(main, 'locales', l + '.json'), 'utf8'))]));
const javaDir = path.join(main, 'java/app/tvpatches/extension/youtubetv');
const java = Object.fromEntries(fs.readdirSync(javaDir).filter(f => f.endsWith('.java')).map(f => [f, fs.readFileSync(path.join(javaDir, f), 'utf8')]));

function fnSrc(code, name) {
    const i = code.indexOf('    function ' + name + '(');
    assert.ok(i >= 0, name);
    return code.slice(i, code.indexOf('\n    }\n', i) + 7);
}

test('every catalog key the code asks for exists, and has its text in every language', () => {
    const used = new Map();
    const note = (k, where) => { if (!used.has(k)) used.set(k, where); };
    for (const [f, code] of Object.entries(src)) {
        for (const m of code.matchAll(/(?:youtv\.t|\bt|tOr|\bT|catalogText|translate)\(\s*"([a-z0-9_.]+)"/g)) note(m[1], f);
        for (const m of code.matchAll(/(?:nameKey|summaryKey|titleKey|labelKey|textKey):\s*"([a-z0-9_.]+)"/g)) note(m[1], f);
    }
    for (const [f, code] of Object.entries(java)) for (const m of code.matchAll(/I18n\.text\(\s*"([a-z0-9_.A-Z]+)"/g)) note(m[1], f);
    assert.ok(used.size > 250);
    for (const [k, where] of used) {
        if (k.endsWith('.')) continue; // a prefix the code completes
        for (const l of Object.keys(catalogs)) assert.ok(typeof catalogs[l][k] === 'string' && catalogs[l][k].trim(), k + ' (' + where + ') is missing in ' + l);
    }
});

test('no English text is written into a label, a toast, a heading or a banner', () => {
    const patterns = [/\.textContent\s*=\s*"[A-Za-z][^"]*[A-Za-z]{3}/, /[Tt]oast\(\s*"[A-Za-z]/, /^\s+label:\s*"[A-Za-z]/, /\.(?:title|placeholder)\s*=\s*"[A-Za-z]{3}/, /\btext:\s*"[A-Z][a-z]/];
    // What is not for translation: the PiP abbreviation, the report channel, the repository line, the names of the languages in their own words.
    const allowed = [/runs: \[\{ text: "PiP" \}\]/, /document\.title = "tvp:"/, /repoSummary\.textContent = "BIRDY141\//, /\{ id: "[A-Za-z-]+", text: "[^"]+" \}/];
    const bad = [];
    for (const [f, code] of Object.entries(src)) {
        code.split('\n').forEach((line, i) => {
            if (/^\s*\/\//.test(line)) return;
            if (patterns.some(p => p.test(line)) && !allowed.some(a => a.test(line))) bad.push(f + ':' + (i + 1) + ' ' + line.trim().slice(0, 100));
        });
    }
    assert.deepEqual(bad, []);
});

test('the messages that were English only are asked from the catalogs now, in the code and in the Java toasts', () => {
    const was = [
        ['queue.js', 'Failed to save to playlist', 'queue.toast.playlist_failed'], ['queue.js', 'No playlists found', 'queue.playlists.none'],
        ['queue.js', 'Loading playlists...', 'queue.playlists.loading'], ['queue.js', 'Remove from queue', 'queue.action.remove'],
        ['queue.js', 'Removed from queue', 'queue.toast.removed'], ['queue.js', 'Save to Watch later', 'queue.action.wl_save'],
        ['queue.js', 'Not interested', 'queue.action.not_interested'], ['queue.js', 'Video removed', 'queue.toast.video_removed'],
        ['queue.js', "Don't recommend channel", 'queue.action.dont_recommend'], ['queue.js', 'This playlist has no videos.', 'browse.playlist_empty'],
        ['queue.js', 'Go to channel', 'queue.action.channel'],
    ];
    for (const [f, text, key] of was) {
        for (const line of src[f].split('\n')) if (line.includes('"' + text + '"')) assert.ok(line.includes('"' + key + '"'), f + ': "' + text + '" is not asked from ' + key);
    }
    for (const [f, text] of [['PipHelper.java', 'Stock YouTube TV'], ['PipHelper.java', 'Open supported links'], ['PipHelper.java', 'Picture-in-Picture'], ['BackgroundPlayService.java', 'Playing in the background'], ['BackgroundPlayService.java', 'Background play']]) {
        const code = java[f].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
        assert.ok(!code.includes(text), f + ' still has "' + text + '" in the code');
    }
    assert.ok(!/Toast\.makeText\(\s*activity,\s*"/.test(java['PipHelper.java']), 'no literal text in a toast');
});

test('the labels of the player controls follow the language of the screen and are still found by it', () => {
    const p = src['player.js'];
    let lang = 'en';
    const ctx = vm.createContext({ document: { documentElement: { id: 'html' } }, youtv: { t: (k, v) => { let s = catalogs[lang][k] || catalogs.en[k] || k; for (const n in v || {}) s = s.replace('{' + n + '}', v[n]); return s; } } });
    vm.runInContext(['T', 'boostText', 'sleepText', 'dimText', 'queueText', 'chaptersText', 'sleepTextRe', 'trimmedText', 'isBoostElement', 'isSleepElement'].map(n => fnSrc(p, n)).join('\n') +
        (/var SLEEP_LABEL_RE[^\n]*\n/.exec(p)[0]) + 'var sleepReWord = "", sleepRe = null;' + ';this.f={boostText,sleepText,dimText,queueText,chaptersText,isBoostElement,isSleepElement};', ctx);
    const f = ctx.f;
    const el = text => ({ parentElement: null, textContent: text, getAttribute() { return null; } });
    assert.equal(f.boostText(), 'Boost'); assert.equal(f.sleepText('12:30'), 'Sleep 12:30'); assert.equal(f.queueText(3), 'Queue (3)');
    lang = 'ru';
    assert.equal(f.boostText(), 'Усиление'); assert.equal(f.sleepText(''), 'Сон'); assert.equal(f.sleepText('12:30'), 'Сон 12:30');
    assert.equal(f.dimText(), 'Затемнить'); assert.equal(f.queueText(0), catalogs.ru['queue.drawer.title']); assert.equal(f.queueText(2), catalogs.ru['queue.drawer.title'] + ' (2)'); assert.equal(f.chaptersText(), catalogs.ru['player.chapters.title']);
    // the text of the button in Russian is still the button; other text is not
    assert.equal(f.isBoostElement(el('Усиление')), true); assert.equal(f.isBoostElement(el('Boost')), true); assert.equal(f.isBoostElement(el('Усиление звука на трёх каналах')), false);
    assert.equal(f.isSleepElement(el('Сон')), true); assert.equal(f.isSleepElement(el('Сон 12:30')), true); assert.equal(f.isSleepElement(el('Сон 5m')), true);
    assert.equal(f.isSleepElement(el('Сон музыка 8 часов')), false); assert.equal(f.isSleepElement(el('Sleep 12:30')), true); assert.equal(f.isSleepElement(el('Sleep Music 8 hours')), false);
    lang = 'fr'; assert.equal(f.sleepText('5:00'), 'Veille 5:00'); assert.equal(f.isSleepElement(el('Veille 5:00')), true);
    // a word with regular-expression characters in some language does not break the match
    catalogs.es['player.btn.sleep'] = 'Dormir (zz)'; lang = 'es'; assert.equal(f.isSleepElement(el('Dormir (zz)')), true);
    catalogs.es['player.btn.sleep'] = 'Dormir';
});

test('the quick bar says Search and Home in the language of the screen', () => {
    assert.ok(/kind: "search", label: T\("player\.quicknav\.search", "Search"\)/.test(src['player.js']));
    assert.ok(/kind: "home", label: T\("browse\.tab\.home", "Home"\)/.test(src['player.js']));
});

test('the speed drawer and the Library shelves say it in the language of the screen', () => {
    const q = src['queue.js'], qual = src['quality.js'];
    assert.ok(/catalogText\("speed\.drawer_title"/.test(qual) && /catalogText\("speed\.normal"/.test(qual));
    for (const l of ['ru', 'fr', 'es', 'ar']) { assert.notEqual(catalogs[l]['speed.drawer_title'], catalogs.en['speed.drawer_title']); assert.notEqual(catalogs[l]['browse.shelf.history'], 'History'); }
    // the shelf names the code looks for stay English inside, the screen gets the translation
    let lang = 'ru';
    const ctx = vm.createContext({ youtv: { t: (k, v) => { let s = catalogs[lang][k] || k; for (const n in v || {}) s = s.replace('{' + n + '}', v[n]); return s; } } });
    vm.runInContext(fnSrc(q, 'tOr') + fnSrc(q, 'getBrowseTabLabel') + fnSrc(q, 'shelfDisplayTitle') + ';this.f={shelfDisplayTitle,tOr};', ctx);
    assert.equal(ctx.f.shelfDisplayTitle('History'), 'История'); assert.equal(ctx.f.shelfDisplayTitle('Watch later'), 'Смотреть позже');
    assert.equal(ctx.f.shelfDisplayTitle('Playlists'), 'Плейлисты'); assert.equal(ctx.f.shelfDisplayTitle('Мои подборки'), 'Мои подборки'); assert.equal(ctx.f.shelfDisplayTitle(''), 'Библиотека');
    assert.equal(ctx.f.tOr('queue.toast.playlist_saved', 'Saved to {title}', { title: 'Музыка' }), 'Сохранено в «Музыка»');
    // without the catalogs the English text is used, with the tokens filled in
    const bare = vm.createContext({ youtv: { t: k => k } });
    vm.runInContext(fnSrc(q, 'tOr') + ';this.tOr=tOr;', bare);
    assert.equal(bare.tOr('x.y', 'Saved to {title}', { title: 'Mix $1' }), 'Saved to Mix $1');
});

test('the names of the translation languages follow the screen language and fall back to English', () => {
    const code = src['quality.js'];
    const a = code.indexOf('var TRANSLATION_LANGUAGES'), b = code.indexOf('var VIDEO_ID_RE');
    let locale = 'en';
    const ctx = vm.createContext({ window: { farotvI18n: { locale: () => locale } }, Intl });
    vm.runInContext(code.slice(a, b) + ';this.L=TRANSLATION_LANGUAGES;', ctx);
    const find = c => ctx.L.find(x => x.code === c);
    assert.equal(find('de').name, 'German'); assert.equal(find('fil').name, 'Filipino');
    locale = 'ru'; assert.match(find('de').name, /^немецкий$/i); assert.match(find('fr').name, /французский/i);
    locale = 'es'; assert.match(find('de').name, /alem[aá]n/i);
    locale = 'ar'; assert.ok(/[\u0600-\u06FF]/.test(find('en').name));
    locale = 'en'; assert.equal(find('en').name, 'English');
    // a browser without Intl.DisplayNames keeps the English names
    const old = vm.createContext({ window: { farotvI18n: { locale: () => 'ru' } }, Intl: {} });
    vm.runInContext(code.slice(a, b) + ';this.L=TRANSLATION_LANGUAGES;', old);
    assert.equal(old.L.find(x => x.code === 'de').name, 'German');
    // a name the browser does not know is the English one
    const partial = vm.createContext({ window: { farotvI18n: { locale: () => 'ru' } }, Intl: { DisplayNames: class { of(c) { return c === 'de' ? 'Немецкий' : undefined; } } } });
    vm.runInContext(code.slice(a, b) + ';this.L=TRANSLATION_LANGUAGES;', partial);
    assert.equal(partial.L.find(x => x.code === 'de').name, 'Немецкий'); assert.equal(partial.L.find(x => x.code === 'cy').name, 'Welsh');
    // the list keeps its shape for the code that reads it
    assert.ok(ctx.L.length > 50 && ctx.L.every(x => typeof x.code === 'string' && typeof x.name === 'string'));
});
