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
      app_type: 1, appid: 10, display_name: '猫', local_per_client_data: { installed: true },
      minutes_playtime_forever: 75, rt_last_time_played: 1700000000,
    },
    { app_type: 1, appid: 20, display_name: 'B', minutes_playtime_forever: 0, rt_last_time_played: 0 },
    { app_type: 4 }, { app_type: 32 }, { app_type: 1073741824 },
  ];
  let reads = 0;
  let pending = false;
  let reply;
  const window = {
    appStore: {
      m_bIsInitialized: false,
      get allApps() { reads++; return apps; },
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
    require: () => ({ definePlugin: init => init, jsx: () => null }),
  });
  const plugin = exports.default();
  window.appStore.m_bIsInitialized = true;
  await window.next();
  assert.equal(reads, 0);
  pending = true;
  await window.next();
  assert.deepEqual(reply, [
    { appId: 10, name: '猫', installed: true, playtimeMinutes: 75, lastPlayed: 1700000000 },
    { appId: 20, name: 'B', installed: false, playtimeMinutes: 0, lastPlayed: null },
  ]);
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
});
