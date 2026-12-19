const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const root = 'extensions/extension/src/main/js/';
const read = f => fs.readFileSync(f, 'utf8');
const oldTree = read(__dirname + '/fixtures/before-perf-pass/response-tree.js');
const newTree = read(root + 'response-tree.js');

function sandbox(treeSource, names) {
    const features = []; const reports = [];
    const p = vm.createContext({ youtv: {
        feature: f => { features.push(f); return { enabled: () => true }; },
        mentions: (t, m) => !t || (m.test ? m.test(t) : m.some(x => t.includes(x))),
        report: m => reports.push(m) } });
    vm.runInContext('window=this;', p);
    vm.runInContext(treeSource, p);
    for (const n of names) vm.runInContext(read(root + n + '.js'), p);
    return { p, features, reports };
}
function run(env, data) {
    const text = JSON.stringify(data); const active = [];
    for (const f of env.features) {
        const r = f.treeFilter; if (!r) continue;
        if (f.beforeTree) f.beforeTree(data);
        if ((!r.eligible || r.eligible(data)) && env.p.youtv.mentions(text, r.markers)) active.push({ rule: r, removed: 0 });
    }
    env.p.youtv.applyTreeFilters(data, active);
    return { data, removed: active.map(a => a.removed) };
}

// ---- skipped service branches -------------------------------------------------------------------
function tile(i, extra) {
    return { tileRenderer: Object.assign({ contentId: 'v' + i, trackingParams: 'tp' + i,
        header: { tileHeaderRenderer: { thumbnail: { thumbnails: [{ url: 'u' + i, width: 400, height: 225 }] } } },
        metadata: { tileMetadataRenderer: { title: { simpleText: 'Video ' + i, accessibility: { accessibilityData: { label: 'Video ' + i } } } } } }, extra) };
}
function feed(n) {
    const items = []; for (let i = 0; i < n; i++) items.push(tile(i));
    items.splice(2, 0, { adSlotRenderer: {} }, { mealbarPromoRenderer: {} }, { tileRenderer: { style: 'TILE_STYLE_YTLR_SHORTS' } });
    return { responseContext: { serviceTrackingParams: [{ service: 'x', params: [{ key: 'k', value: 'v' }] }] },
        contents: { sectionListRenderer: { contents: [{ shelfRenderer: { content: { horizontalListRenderer: { items } } },
            trackingParams: 'x' }] } }, playerConfig: { a: [1, 2, { b: 3 }] } };
}
test('skipping service branches gives the same result as a full walk on realistic feeds', () => {
    const names = ['ads', 'premium'];
    const before = sandbox(oldTree, names), after = sandbox(newTree, names);
    for (const n of [0, 1, 5, 60]) {
        assert.deepEqual(run(after, feed(n)), run(before, feed(n)));
    }
});
test('skipped branches are not walked, but key rules still remove the key itself', () => {
    const env = sandbox(newTree, []);
    const seen = [];
    const data = { thumbnail: { deep: [{ id: 1 }] }, list: [{ id: 2 }] };
    const rule = { item: o => { seen.push(o.id); return false; }, key: k => k === 'thumbnails' };
    data.thumbnails = [{ id: 3 }];
    env.p.youtv.applyTreeFilters(data, [{ rule, removed: 0 }]);
    assert.deepEqual(seen.sort(), [2]);
    assert.equal('thumbnails' in data, false);
    assert.equal('thumbnail' in data, true);
});

// ---- members-only ---------------------------------------------------------------------------------
const membersSource = read(root + 'members.js');
const literal = name => eval(membersSource.match(new RegExp('var ' + name + ' = (?:toSet\\()?(\\[[\\s\\S]*?\\])\\)?;'))[1]);
function members() { return sandbox(newTree, ['members']); }
const badge = { metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_MEMBERS_ONLY', label: 'Members only' } };
const label = t => t.tileRenderer ? t.tileRenderer.contentId : t.videoRenderer ? t.videoRenderer.videoId :
    t.shelfRenderer ? t.shelfRenderer.title.simpleText : t.buttonRenderer ? t.buttonRenderer.text.simpleText :
    t.tabRenderer ? t.tabRenderer.title : 'other';

test('members-only is off by default and has item and key rules', () => {
    const f = members().features.find(x => x.id === 'members-only');
    assert.ok(f && f.defaultEnabled === false && f.treeFilter && f.treeFilter.item && f.treeFilter.key);
});
test('members-only removes member videos, shelves, join buttons and membership tabs from lists, keeps the rest', () => {
    const input = { contents: { items: [
        tile(1), tile(2, { header: { tileHeaderRenderer: { badges: [badge] } } }),
        { videoRenderer: { videoId: 'a', title: { simpleText: 'Normal' } } },
        { videoRenderer: { videoId: 'b', badges: [badge] } },
        { shortsLockupViewModel: { entityId: 's', overlayMetadata: { primaryText: { content: 'Members only' } } } },
        { shelfRenderer: { title: { simpleText: 'Members only videos' }, content: {} } },
        { shelfRenderer: { title: { simpleText: 'Popular' }, content: {} } },
        { buttonRenderer: { text: { simpleText: 'Join' }, command: { sponsorshipsEndpoint: {} } } },
        { buttonRenderer: { text: { simpleText: 'Join (tap)' }, onTap: { showSponsorshipsEngagementsPanelCommand: {} } } },
        { buttonRenderer: { text: { simpleText: 'Subscribe' }, command: { subscribeEndpoint: {} } } },
        { menuServiceItemRenderer: { text: { simpleText: 'Menu join' }, serviceEndpoint: { sponsorshipsEndpoint: {} } } },
        { tabRenderer: { title: 'Membership' } }, { tabRenderer: { title: 'Videos' } },
        { tabRenderer: { title: 'Tab 3', endpoint: { commandExecutorCommand: { commands: [{ sponsorshipsEndpoint: {} }] } } } },
        { sponsorshipsOfferButtonRenderer: {} },
        { videoRenderer: { videoId: 'c', title: { simpleText: 'Why Members only content is annoying' } } },
    ] } };
    const out = run(members(), structuredClone(input));
    assert.deepEqual(out.data.contents.items.map(label), ['v1', 'a', 'Popular', 'Subscribe', 'Videos', 'c']);
    assert.equal(out.removed[0], 10);
});
test('members-only removes membership renderers and commands that are plain object fields', () => {
    const input = { header: { channelHeaderRenderer: { title: 'Chan', subscribeButton: { buttonRenderer: { id: 'sub' } },
        sponsorButton: { buttonRenderer: { id: 'join' } }, sponsorshipsOfferButtonRenderer: { id: 'offer' },
        membershipPerksRenderer: { id: 'perks' }, membersOnlyBadgeRenderer: { id: 'badge' },
        engagement: { showSponsorshipsEngagementsPanelCommand: {}, keep: 1 } } },
        contents: { items: [tile(1)] } };
    const out = run(members(), structuredClone(input));
    const header = out.data.header.channelHeaderRenderer;
    assert.deepEqual(Object.keys(header).sort(), ['engagement', 'subscribeButton', 'title']);
    assert.deepEqual(header.engagement, { keep: 1 });
    assert.deepEqual(out.data.contents.items.map(label), ['v1']);
    assert.equal(out.removed[0], 5);
});
test('members-only matches every localized label and the markers cover every rule', () => {
    const strings = literal('MEMBERS_STRINGS'), tabs = literal('TAB_STRINGS');
    const markers = eval(membersSource.match(/var MARKERS = (\/.*\/);/)[1]);
    const keys = literal('MEMBER_KEYS'), prefixes = literal('PREFIXES');
    const samples = strings.concat(tabs, keys, prefixes.map(p => p + 'Thing' + 'Renderer'));
    for (const sample of samples) {
        assert.ok(markers.test(sample), 'no marker covers ' + sample);
    }
    for (const str of strings) {
        const out = run(members(), { contents: { items: [{ videoRenderer: { videoId: 'x', badges: [str] } }, { videoRenderer: { videoId: 'ok' } }] } });
        assert.deepEqual(out.data.contents.items.map(label), ['ok'], 'card label ' + str);
        const shelf = run(members(), { contents: { items: [{ shelfRenderer: { title: { simpleText: str } } }, { tileRenderer: { contentId: 'ok' } }] } });
        assert.deepEqual(shelf.data.contents.items.map(label), ['ok'], 'shelf label ' + str);
    }
    for (const str of tabs) {
        const out = run(members(), { contents: { items: [{ tabRenderer: { title: str } }, { tabRenderer: { title: 'Videos' } }] } });
        assert.deepEqual(out.data.contents.items.map(label), ['Videos'], 'tab ' + str);
    }
});
test('members-only keeps ordinary content: similar words, other buttons and responses without markers', () => {
    const data = feed(30);
    const before = JSON.stringify(data);
    assert.equal(JSON.stringify(run(members(), data).data), before);
    const similar = { contents: { items: [
        { videoRenderer: { videoId: 'a', title: { simpleText: 'He remembers his members' } } },
        { buttonRenderer: { text: { simpleText: 'Join us' }, command: { subscribeEndpoint: {} } } },
        { shelfRenderer: { title: { simpleText: 'Membership tips' } } },
        { tabRenderer: { title: 'Community' } },
        { sponsorBlockRenderer: {} },
    ] } };
    const out = run(members(), structuredClone(similar));
    assert.equal(out.removed[0], 0);
    assert.deepEqual(out.data, similar);
});

test('runtime mentions() accepts a list of strings or one regular expression', () => {
    const noop = () => {};
    const p = vm.createContext({ window: null, location: { hostname: 'www.youtube.com', href: '' }, document: { title: '' },
        localStorage: { getItem: () => null, setItem: noop, removeItem: noop }, Storage: function () {},
        setTimeout: noop, clearTimeout: noop,
        farotvI18n: { t: k => k, locale: 'en', onChange: noop } });
    p.window = p; p.Storage.prototype = { setItem: noop, removeItem: noop, clear: noop };
    vm.runInContext(read(root + 'runtime.js'), p);
    const mentions = p.youtv.mentions;
    assert.equal(mentions('abc sponsorshipsEndpoint', ['x', 'sponsorships']), true);
    assert.equal(mentions('abc', ['x', 'y']), false);
    assert.equal(mentions('abc Members', /embers|zzz/), true);
    assert.equal(mentions('abc', /embers|zzz/), false);
    assert.equal(mentions('', /embers/), true);          // unknown text: do not skip
    assert.equal(mentions(undefined, ['x']), true);
});

test('members-only removes membership popups with the action that opens them, and view model / command names', () => {
    const input = { actions: [{ openPopupAction: { popup: { sponsorshipsOfferRenderer: { id: 1 } } } },
        { openPopupAction: { popup: { confirmDialogRenderer: { id: 2 } } } }],
        contents: { items: [
            { openPopupAction: { popup: { membershipPerksViewModel: {} } } },
            { sponsorshipsOfferViewModel: {} }, { sponsorshipsPurchaseCommand: {} }, { membersOnlyBadgeEndpoint: {} },
            { actionButtonRenderer: { text: { simpleText: 'Join' }, command: { sponsorshipsEndpoint: {} } } },
            { actionButtonRenderer: { text: { simpleText: 'Share' }, command: { shareEndpoint: {} } } },
            { membershipNote: {} }, { sponsorBlockRenderer: {} }, tile(1)],
            promo: { sponsorshipsPromoViewModel: {}, membershipUpsellCommand: {}, keep: 1 } } };
    const out = run(members(), structuredClone(input));
    assert.deepEqual(out.data.actions, [{ openPopupAction: { popup: { confirmDialogRenderer: { id: 2 } } } }]);
    assert.deepEqual(out.data.contents.items.map(i => Object.keys(i)[0]),
        ['actionButtonRenderer', 'membershipNote', 'sponsorBlockRenderer', 'tileRenderer']);
    assert.equal(out.data.contents.items[0].actionButtonRenderer.text.simpleText, 'Share');
    assert.deepEqual(out.data.contents.promo, { keep: 1 });
    assert.equal(out.removed[0], 8);   // 6 list items + 2 fields of an object
});
test('members-only removes a Join button inside a tab but never the tab itself', () => {
    const input = { contents: { items: [{ tabRenderer: { title: 'Home', content: { sectionListRenderer: { contents: [
        { buttonRenderer: { command: { sponsorshipsEndpoint: {} } } }, tile(1)] } } } },
        { tabRenderer: { title: 'Membership' } }] } };
    const out = run(members(), structuredClone(input));
    assert.deepEqual(out.data.contents.items.map(i => i.tabRenderer.title), ['Home']);
    assert.deepEqual(out.data.contents.items[0].tabRenderer.content.sectionListRenderer.contents.map(label), ['v1']);
});
test('members-only removes only the membership side of ypc (paid content), never rent / buy offers', () => {
    const input = { contents: { items: [
        { ypcMembershipOfferRenderer: { id: 1 } }, { ypcGetMembershipCheckoutEndpoint: {} },
        { openPopupAction: { popup: { ypcSponsorshipsClickwrapRenderer: {} } } },
        { ypcOfferModuleRenderer: {} }, { ypcTrailerRenderer: {} }, { ypcGetOfflineUpsellEndpoint: {} },
        { ypcMembershipNote: {}, keep: 1 }, { yesterdayRenderer: {} }, tile(1)],
        offer: { ypcMembershipCheckoutCommand: {}, ypcCheckoutCommand: {}, keep: 1 } } };
    const out = run(members(), structuredClone(input));
    assert.deepEqual(out.data.contents.items.map(i => Object.keys(i)[0]),
        ['ypcOfferModuleRenderer', 'ypcTrailerRenderer', 'ypcGetOfflineUpsellEndpoint', 'ypcMembershipNote', 'yesterdayRenderer', 'tileRenderer']);
    assert.deepEqual(out.data.contents.offer, { ypcCheckoutCommand: {}, keep: 1 });
    assert.equal(out.removed[0], 4);   // 3 list items + 1 field of an object
    assert.ok(members().features[0].treeFilter.markers.test('{"a":{"ypcMembershipOfferRenderer":{}}}'));
});
test('members-only removes a Join / "Стать спонсором" button by its label, whatever commands it carries', () => {
    const generic = { innertubeCommand: { ypcGetOffersEndpoint: { params: 'x' } } };   // no membership name in the command
    const input = { header: { buttons: [
        { buttonViewModel: { title: 'Включить микс', onTap: {} } },
        { buttonViewModel: { title: 'Стать спонсором', onTap: generic } },
        { buttonRenderer: { text: { simpleText: 'Join' }, navigationEndpoint: generic } },
        { buttonRenderer: { text: { runs: [{ text: 'Become a member' }] } } },
        { toggleButtonRenderer: { defaultText: { simpleText: 'x' }, text: { simpleText: 'Присоединиться' } } },
        { buttonViewModel: { titleFormatted: { content: 'Devenir membre' } } },
        { buttonViewModel: { title: 'Вы подписаны' } },
        { buttonViewModel: { title: 'Join the party' } },
        { buttonRenderer: { text: { simpleText: 'Rent' }, navigationEndpoint: generic } },
        { buttonRenderer: { text: { simpleText: 'Buy' } } }] },
        contents: { items: [{ videoRenderer: { title: { simpleText: 'Join' } } }, tile(1)] } };
    const env = members();
    const out = run(env, structuredClone(input));
    const rest = out.data.header.buttons.map(b => { const v = Object.values(b)[0]; return v.title || v.text.simpleText; });
    assert.deepEqual(rest, ['Включить микс', 'Вы подписаны', 'Join the party', 'Rent', 'Buy']);
    assert.equal(out.data.contents.items.length, 2);   // a video that is called "Join" is a video, not a button
    assert.equal(out.removed[0], 5);
    for (const label of ['Стать спонсором', 'Присоединиться', 'Devenir membre', 'Become a member', 'Join', 'Приєднатися', 'Mitglied werden']) {
        assert.ok(env.features[0].treeFilter.markers.test('{"title":"' + label + '"}'), label);
    }
});
