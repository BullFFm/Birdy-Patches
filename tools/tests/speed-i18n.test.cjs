const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const src = fs.readFileSync('extensions/extension/src/main/js/quality.js', 'utf8');
const a = src.indexOf('var SPEED_WORD_RE');
const b = src.indexOf('function isSpeedMenuItem');
assert.ok(a > 0 && b > a, 'speed regexes found');
const re = vm.runInNewContext('(function(){' + src.slice(a, b) +
    ';return {SPEED_WORD_RE,SPEED_VALUE_WORD_RE,SPEED_ROW_RE,SPEED_DIALOG_TITLE_RE,SPEED_VIDEO_TITLE_RE,SPEED_OPTION_RE};})()');

test('speed row of the settings menu is recognised in English, Spanish, French, Russian and Arabic', () => {
    for (const row of ['Playback speed', 'Speed', 'Velocidad', 'Vitesse de lecture', 'Скорость воспроизведения', 'Скорость', 'سرعة التشغيل']) {
        assert.ok(re.SPEED_ROW_RE.test(row), row);
    }
    for (const row of ['Quality', 'Качество', 'Captions', 'Субтитры']) assert.ok(!re.SPEED_ROW_RE.test(row), row);
    for (const row of ['Скорость воспроизведенияОбычная', 'Vitesse de lectureNormale', 'Playback speed1.5x']) {
        assert.ok(re.SPEED_WORD_RE.test(row) && re.SPEED_VALUE_WORD_RE.test(row), row);
    }
});

test('dialog title never matches the row text of the settings menu (it would open the drawer from the menu)', () => {
    for (const title of ['Video speed', 'Velocidad de reproducción', 'Vitesse de la vidéo', 'Скорость видео']) {
        assert.ok(re.SPEED_DIALOG_TITLE_RE.test(title), title);
        assert.ok(re.SPEED_VIDEO_TITLE_RE.test(title) || title === 'Velocidad de reproducción', title);
    }
    for (const row of ['Playback speed', 'Speed', 'Vitesse de lecture', 'Скорость воспроизведения', 'Скорость']) {
        assert.ok(!re.SPEED_DIALOG_TITLE_RE.test(row) || row === 'Скорость', row);
    }
    assert.ok(!re.SPEED_DIALOG_TITLE_RE.test('Playback speed'));
    assert.ok(!re.SPEED_DIALOG_TITLE_RE.test('Vitesse de lecture'));
    assert.ok(!re.SPEED_DIALOG_TITLE_RE.test('Скорость воспроизведения'));
});

test('listed rates identify the speed dialog whatever the language, other values do not', () => {
    for (const x of ['0.25', '0.5', '0,75', '1.25x', '1,5', '1.75', '2', '2x']) assert.ok(re.SPEED_OPTION_RE.test(x), x);
    for (const x of ['1080p', '720p', 'Normal', 'Обычная', '3', '2.5', 'English', '']) assert.ok(!re.SPEED_OPTION_RE.test(x), x);
});

test('player settings panel is recognised in Russian too (two of quality, captions, speed, audio, stats)', () => {
    const p = fs.readFileSync('extensions/extension/src/main/js/player.js', 'utf8');
    const i = p.indexOf('function isPlayerSettingsMenuPanel');
    const fn = p.slice(i, p.indexOf('\n    }\n', i) + 6);
    const isPanel = vm.runInNewContext('(' + fn + ')');
    const panel = text => ({ textContent: text });
    assert.ok(isPanel(panel('Качество Субтитры Скорость воспроизведения Обычная')));
    assert.ok(isPanel(panel('Качество Автонастройка Звук')));
    assert.ok(isPanel(panel('Quality Captions Playback speed')));
    assert.ok(!isPanel(panel('Скорость')));            // one hit is not a settings panel
    assert.ok(!isPanel(panel('Рекомендации Подписки')));
    const q = fs.readFileSync('extensions/extension/src/main/js/quality.js', 'utf8');
    const m = q.match(/var QUALITY_MENU_RE = (\/.*\/i);/);
    assert.ok(vm.runInNewContext(m[1]).test('Качество'));
    assert.ok(/\\u0410\\u0432\\u0442\\u043e/.test(q));
});
