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
import ts from 'typescript';
import { readLibrary } from '../library.mjs';

test('reads the current games only when requested', async () => {
  const source = readFileSync(new URL('../frontend/index.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const apps = [
    {
      app_type: 1, appid: 10, display_name: '猫', local_per_client_data: { installed: true }, BIsOwned: () => true,
      minutes_playtime_last_two_weeks: 21, GetStoreTags: () => new Set([1685]), m_setStoreCategories: new Set([9]),
      minutes_playtime_forever: 75, rt_last_time_played: 1700000000,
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
    setTimeout(callback) { this.next = callback; },
    clearTimeout() { delete this.next; },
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
  pending = '{"op":"library"}';
  await window.next();
  assert.deepEqual(reply, [
    { appId: 10, name: '猫', installed: true, playtimeMinutes: 75, recentMinutes: 21, lastPlayed: 1700000000,
      ownership: 'owned', favorite: true, hidden: false, collections: ['Puzzle'], completion: 75,
      tagIds: [1685], tags: ['Co-op'], categories: [9] },
    { appId: 20, name: 'B', installed: false, playtimeMinutes: 0, recentMinutes: 0, lastPlayed: null,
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
});
