import assert from 'assert/strict';
import { readFileSync } from 'fs';
import { runInNewContext } from 'vm';
import ts from 'typescript';
import { Reminders, fortnight } from '../frontend/reminders.ts';

const source = readFileSync(new URL('../frontend/index.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
});
const memory = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: key => memory.get(key), setItem: (key, value) => memory.set(key, value) },
});
const app = {
  appid: 1, display_name: 'Game', app_type: 1, minutes_playtime_forever: 106,
  rt_purchased_time: Math.floor(Date.now() / 1000) - fortnight + 7200,
  local_per_client_data: { display_status: 4 },
};
const messages = [];
let tick;
let account = 'alice';
const client = {
  appStore: { m_bIsInitialized: true, allApps: [app] },
  friendStore: { currentUserSteamID: { ConvertTo64BitString: () => account } },
  setInterval(fn) { tick = fn; return 1; },
  clearInterval(id) { assert.equal(id, 1); tick = undefined; },
};
let minutes = 120;
const exports = {};
runInNewContext(outputText, {
  exports,
  window: client,
  SteamClient: { Apps: { async GetPlaytime() { return { nPlaytimeForever: minutes }; } } },
  require(name) {
    if (name === 'millennium') return { definePlugin: fn => fn, toaster: { toast: data => messages.push(data.body) } };
    if (name === './reminders') return { Reminders };
    if (name === 'react/jsx-runtime') return { jsx() {}, jsxs() {} };
    if (name === 'react') return {};
    throw Error(name);
  },
});
const plugin = exports.default();
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(messages, []);
account = 'bob';
minutes = 112;
await tick();
assert.match(messages[0], /Game.*112 of 120 min played.*2 h until 14 days/);
await tick();
assert.equal(messages.length, 1);
account = 'carol';
const pending = tick();
plugin.onDismount();
await pending;
assert.equal(messages.length, 1);
assert.equal(tick, undefined);
