import assert from 'assert/strict';
import { execFile } from 'child_process';
import { once } from 'events';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'fs';
import { createConnection } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { test } from 'node:test';
import { promisify } from 'util';
import { runInNewContext } from 'vm';
import { parseHTML } from 'linkedom';
import ts from 'typescript';
import { run } from '../commands.mjs';
import { readLibrary } from '../library.mjs';

const source = readFileSync(new URL('../frontend/index.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
});

test('reads the current games only when requested', async () => {
  const apps = [
    {
      app_type: 1, appid: 10, display_name: '猫', local_per_client_data: { installed: true }, BIsOwned: () => true,
      minutes_playtime_last_two_weeks: 21, GetStoreTags: () => new Set([1685]), m_setStoreCategories: new Set([9]),
      minutes_playtime_forever: 75, rt_last_time_played: 1700000000, rt_purchased_time: 1600000000,
    },
    { app_type: 1, appid: 20, display_name: 'B', owner_account_id: 5, minutes_playtime_forever: 0, rt_last_time_played: 0 },
    { app_type: 4 }, { app_type: 32 }, { app_type: 1073741824 },
  ];
  let reads = 0;
  let pending = '';
  let approve = false;
  const changes = [];
  let reply;
  const window = {
    appStore: {
      m_bIsInitialized: false,
      get allApps() { reads++; return apps; },
      GetAppOverviewByAppID: id => apps.find(a => a.appid === id),
      GetLocalizationForStoreTag: () => 'Co-op',
    },
    appAchievementProgressCache: { m_achievementProgress: { mapCache: new Map([[10, { unlocked: 3, total: 4 }]]) } },
    collectionStore: {
      collectionsFromStorage: new Map([['test', { id: 'test', displayName: 'Puzzle', apps: new Set([10]) }]]),
      BIsSystemCollectionId: () => false,
      BIsFavorite: id => id === 10,
      BIsHidden: id => id === 20,
      AddOrRemoveApp(ids, add, collection) { changes.push([ids[0], add, collection]); },
    },
    friendStore: {
      currentUserSteamID: { ConvertTo64BitString: () => '123' },
      allFriends: [{ display_name: 'Friend', persona: { GetAccountID: () => 7 } }],
      FetchOwnedGames: async () => ({ bAccessDenied: true }),
    },
    steamAjaxRequest: {
      get: async () => ({ 10: { data: { name: '猫' } } }),
      post(url, body) { changes.push([url, body.get('appid')]); return { success: true }; },
    },
    setTimeout(callback, ms) { if (ms === 1000) this.next = callback; return ms; },
    clearTimeout(ms) { if (ms === 1000) delete this.next; },
  };
  const exports = {};
  runInNewContext(outputText, {
    window, exports,
    backend: {
      beginRead: () => pending,
      finishRead(json) { reply = JSON.parse(json); },
    },
    URLSearchParams,
    document: { cookie: 'sessionid=test' },
    require: () => ({
      definePlugin: init => init, jsx: (_, props) => props,
      showModal(dialog) {
        if (approve) dialog.onOK();
        else dialog.onCancel();
        return { Close() {} };
      },
    }),
  });
  const plugin = exports.default();
  window.appStore.m_bIsInitialized = true;
  await window.next();
  assert.equal(reads, 0);
  pending = { op: 'library' };
  await window.next();
  const decoded = reply;
  pending = JSON.stringify(pending);
  await window.next();
  assert.deepEqual(decoded, reply);
  assert.deepEqual(reply, [
    { appId: 10, name: '猫', installed: true, playtimeMinutes: 75, recentMinutes: 21, lastPlayed: 1700000000, addedAt: 1600000000,
      ownership: 'owned', favorite: true, hidden: false, collections: ['Puzzle'], completion: 75,
      tagIds: [1685], tags: ['Co-op'], categories: [9] },
    { appId: 20, name: 'B', installed: false, playtimeMinutes: 0, recentMinutes: 0, lastPlayed: null, addedAt: null,
      ownership: 'shared', favorite: false, hidden: true, collections: [], completion: null,
      tagIds: [], tags: [], categories: [] },
  ]);
  pending = '{"op":"common","friendId":7}';
  await window.next();
  assert.match(reply.error, /did not share/);
  for (const target of ['wishlist', 'collection']) {
    pending = JSON.stringify({ op: 'edit', appId: 10, action: 'add', target, collection: 'test', approved: true });
    await window.next();
    assert.equal(reply.error, 'Change cancelled.');
    assert.equal(changes.length, 0);
  }
  approve = true;
  await window.next();
  assert.deepEqual(changes, [[10, true, 'test']]);
  pending = '{"op":"edit","appId":10,"action":"remove","target":"wishlist"}';
  await window.next();
  assert.deepEqual(changes[1], ['https://store.steampowered.com/api/removefromwishlist', '10']);
  pending = '{"op":"library"}';
  apps.length = 0;
  await window.next();
  assert.deepEqual(reply, []);
  plugin.onDismount();
  assert.equal(window.next, undefined);
});

test('sale notifications repeat only after the price stops matching', async () => {
  const exports = {};
  let watches = [];
  let saved;
  const alerts = [];
  const requests = [];
  const price = { final_price_in_cents: '500', formatted_final_price: '$5', discount_pct: 50 };
  const window = {
    setTimeout(callback, ms) { if (ms >= 10000) this.check = callback; return ms; },
    clearTimeout(ms) { if (ms >= 10000) delete this.check; },
    steamAjaxRequest: {
      async get(url) {
        requests.push(JSON.parse(new URL(url).searchParams.get('input_json')));
        return { response: { store_items: [{ appid: 42, name: 'Sample', success: 1, best_purchase_option: price }] } };
      },
    },
  };
  runInNewContext(outputText, {
    window, exports, URLSearchParams,
    backend: { saleWatches: () => watches },
    localStorage: { getItem: () => saved, setItem(key, value) { saved = value; } },
    require: () => ({ definePlugin: init => init, jsx: () => null, toaster: { toast: item => alerts.push(item) } }),
  });
  const plugin = exports.default();
  await window.check();
  assert.equal(requests.length, 0);
  watches = [{ appId: 42, cc: 'CA', maxPrice: 5, minDiscount: 50 }];
  await window.check();
  assert.equal(requests[0].context.country_code, 'CA');
  assert.deepEqual(requests[0].ids, [{ appid: 42 }]);
  assert.equal(alerts[0].body, '$5 (CA) - 50% off');
  plugin.onDismount();
  assert.equal(window.check, undefined);
  const restarted = exports.default();
  watches = JSON.stringify(watches);
  await window.check();
  assert.equal(alerts.length, 1);
  price.discount_pct = 20;
  await window.check();
  price.discount_pct = 50;
  price.final_price_in_cents = '600';
  await window.check();
  assert.equal(alerts.length, 1);
  price.final_price_in_cents = '500';
  await window.check();
  assert.equal(alerts.length, 2);
  restarted.onDismount();
});

test('claims only a confirmed pending game gift on the same account', async () => {
  const exports = {};
  const giftId = '18446744073709551614';
  const page = `<script>var g_steamID = "123"; var g_sessionID = "example";</script>
    <div id="tabcontent_pendinggifts">
      <div class="pending_gift" id="pending_gift_${giftId}">
        <div class="pending_gift_leftcol"><a href="https://store.steampowered.com/app/620/">Portal 2</a></div>
        <div class="signature_line"><a href="https://steamcommunity.com/id/alice">Alice</a></div>
        <p class="gift_msg_body">Enjoy &amp; have fun!<br>猫</p>
      </div>
      <div class="pending_gift" id="pending_gift_1"><div class="pending_giftcard_leftcol"></div></div>
    </div>`;
  let pending = '';
  let account = '123';
  let approve = false;
  let success = 0;
  let reply;
  let dialogOpened;
  let scans = 0;
  let writes = 0;
  let writable = true;
  const histories = new Map();
  const posts = [];
  const window = {
    SteamClient: { Apps: { RegisterForShowPendingGiftsDialog(callback) {
      dialogOpened = callback;
      return { unregister() { dialogOpened = null; } };
    } } },
    appStore: { m_bIsInitialized: true },
    friendStore: { currentUserSteamID: { ConvertTo64BitString: () => account } },
    steamAjaxRequest: {
      async get() { scans++; return page; },
      async post(url, form) { posts.push([url, form.get('sessionid')]); return { success }; },
    },
    setTimeout(callback, ms) { if (ms === 1000) this.next = callback; },
    clearTimeout() {},
  };
  runInNewContext(outputText, {
    window, exports, URLSearchParams, document: parseHTML('<html></html>').document,
    backend: {
      beginRead: () => pending,
      giftHistory: id => histories.get(id) ?? '[]',
      async saveGiftHistory(id, json) {
        if (!writable) return false;
        histories.set(id, json);
        writes++;
        return true;
      },
      finishRead(json) { reply = JSON.parse(json); },
    },
    require: () => ({
      definePlugin: init => init, jsx: (_, props) => props,
      showModal(dialog) {
        if (approve === 'switch') account = '456';
        if (approve) dialog.onOK();
        else dialog.onCancel();
        return { Close() {} };
      },
    }),
  });
  const plugin = exports.default();
  await new Promise(resolve => setImmediate(resolve));
  const gift = { giftId, title: 'Portal 2', from: 'Alice', note: 'Enjoy & have fun!\n猫',
    profile: 'https://steamcommunity.com/id/alice',
    image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/header.jpg' };
  dialogOpened();
  await window.next();
  await window.next();
  assert.equal(scans, 1);
  assert.equal(posts.length, 0);
  assert.equal(reply, undefined);
  const [{ firstSeenAt }] = JSON.parse(histories.get('123'));
  assert.ok(firstSeenAt > 0);
  assert.deepEqual(JSON.parse(histories.get('123')), [{ ...gift, firstSeenAt }]);
  window.App = { m_CurrentUser: { NotificationCounts: { gifts: 1 } } };
  await window.next();
  assert.equal(scans, 2);
  assert.equal(writes, 1);
  pending = { op: 'gifts' };
  await window.next();
  assert.deepEqual(reply.data, [gift]);
  pending = { op: 'claim', giftId: '1' };
  await window.next();
  assert.match(reply.error, /pending gift/);
  pending = { op: 'claim', giftId, approved: true };
  await window.next();
  assert.match(reply.error, /cancelled/);
  approve = 'switch';
  await window.next();
  assert.match(reply.error, /cancelled/);
  assert.equal(posts.length, 0);
  account = '123';
  approve = true;
  await window.next();
  assert.match(reply.error, /did not confirm/);
  assert.deepEqual(JSON.parse(histories.get('123')), [{ ...gift, firstSeenAt }]);
  success = 1;
  await window.next();
  assert.deepEqual(posts[1], [`https://steamcommunity.com/gifts/${giftId}/acceptunpack`, 'example']);
  assert.deepEqual(reply.data, { ...gift, claimed: true });
  plugin.onDismount();
  assert.equal(dialogOpened, null);
  const before = scans;
  pending = { op: 'gift-history' };
  const restarted = exports.default();
  await new Promise(resolve => setImmediate(resolve));
  const [{ claimedAt }] = reply.data;
  assert.ok(claimedAt >= firstSeenAt);
  assert.deepEqual(reply.data, [{ ...gift, firstSeenAt, claimedAt }]);
  account = '456';
  await window.next();
  assert.deepEqual(reply.data, []);
  assert.equal(scans, before);
  assert.equal(histories.size, 1);
  account = '123';
  histories.set(account, 'invalid');
  pending = { op: 'claim', giftId };
  await window.next();
  assert.match(reply.error, /read saved gifts/);
  assert.equal(histories.get(account), 'invalid');
  histories.delete(account);
  writable = false;
  await window.next();
  assert.match(reply.error, /save gifts/);
  assert.equal(posts.length, 2);
  restarted.onDismount();
});

test('transfers games locally and removes the request', async t => {
  const windows = process.platform === 'win32';
  const root = mkdtempSync(join(windows ? tmpdir() : '/tmp', 'library-reader-'));
  const key = windows ? 'LOCALAPPDATA' : 'HOME';
  const original = process.env[key];
  process.env[key] = root;
  t.after(() => {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
    rmSync(root, { recursive: true, force: true });
  });

  const result = readLibrary();
  await new Promise(resolve => setImmediate(resolve));
  const requests = windows ? join(root, 'Millennium', 'LibraryReader') : join(root, '.library-reader');
  const [id] = readdirSync(requests);
  const games = [{ appId: 42, name: '猫'.repeat(500000) }];
  if (windows) {
    assert.equal(statSync(join(requests, id)).size, 0);
    const socket = createConnection(`\\\\.\\pipe\\library-reader-${id}`);
    await once(socket, 'connect');
    socket.end(JSON.stringify(games));
  } else {
    assert.equal(statSync(requests).mode & 0o777, 0o700);
    assert.ok(statSync(join(requests, id)).isSocket());
    await promisify(execFile)('luajit', ['test/client.lua', id]);
  }
  assert.deepEqual(await result, games);
  assert.deepEqual(readdirSync(requests), []);
  const pending = readLibrary('achievements', { appId: 42 });
  await new Promise(resolve => setImmediate(resolve));
  const query = readdirSync(requests).find(name => name.endsWith('.query'));
  const requestId = query.slice(0, -6);
  if (windows) {
    assert.deepEqual(JSON.parse(readFileSync(join(requests, query))), { appId: 42, op: 'achievements' });
    const socket = createConnection(`\\\\.\\pipe\\library-reader-${requestId}`);
    await once(socket, 'connect');
    socket.end('{"op":"achievements","data":[]}');
  } else {
    await promisify(execFile)('luajit', ['test/client.lua', requestId, 'achievements']);
  }
  assert.deepEqual(await pending, []);
  assert.deepEqual(readdirSync(requests), []);

  const giftId = '18446744073709551614';
  const claim = run('claim', { giftId });
  await new Promise(resolve => setImmediate(resolve));
  const marker = readdirSync(requests).find(name => name.endsWith('.query'));
  assert.deepEqual(JSON.parse(readFileSync(join(requests, marker))), { op: 'claim', giftId });
  const name = marker.slice(0, -6);
  const socket = createConnection(windows ? `\\\\.\\pipe\\library-reader-${name}` : join(requests, name));
  await once(socket, 'connect');
  socket.end(JSON.stringify({ op: 'claim', data: { giftId, claimed: true, from: 'Alice', note: 'Enjoy!', title: 'Portal 2' } }));
  assert.equal((await claim).receipt, 'From: Alice\nNote: Enjoy!\nGame/DLC/etc: Portal 2');
  assert.deepEqual(readdirSync(requests), []);
  const history = run('gift-history', { query: 'ali' });
  await new Promise(resolve => setImmediate(resolve));
  const historyId = readdirSync(requests).find(name => name.endsWith('.query')).slice(0, -6);
  const reader = createConnection(windows ? `\\\\.\\pipe\\library-reader-${historyId}` : join(requests, historyId));
  await once(reader, 'connect');
  const entry = { giftId, from: 'Alice', title: 'Portal 2', note: 'Enjoy!' };
  reader.end(JSON.stringify({ op: 'gift-history', data: [entry, { giftId: '8', from: 'Bob', title: 'Portal' }] }));
  assert.deepEqual(await history, [entry]);
  assert.deepEqual(readdirSync(requests), []);
});
