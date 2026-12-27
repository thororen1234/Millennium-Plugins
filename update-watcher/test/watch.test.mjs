import assert from 'assert/strict';
import { Watcher } from '../frontend/watcher.ts';

const storage = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem(key) { return storage.get(key); },
    setItem(key, value) { storage.set(key, value); },
  },
});
const callbacks = new Map();
globalThis.SteamClient = {
  Apps: {
    RegisterForAppDetails(id, callback) {
      assert.ok(!callbacks.has(id));
      callbacks.set(id, callback);
      return { unregister() { callbacks.delete(id); } };
    },
  },
};
const requests = [];
globalThis.backend = {
  async getNews(id) {
    requests.push(id);
    if (id === 10) return '';
    return JSON.stringify({ appnews: { appid: id, count: 0, newsitems: [] } });
  },
};

const list = new Watcher('alice', () => {});
await list.check();
assert.deepEqual(requests, []);
list.select(10);
await list.check();
assert.equal(list.games.get(10).failed, true);
list.select(20);
assert.ok(!callbacks.has(10));
const update = callbacks.get(20);
update({ nBuildID: 12, rtLastUpdated: 123 });
list.toggle(20);
list.select(0);
update({ nBuildID: 12, rtLastUpdated: 124 });
update({ nBuildID: 13, rtLastUpdated: 125 });
update({ nBuildID: 0 });
update({ nBuildID: 14, iInstallFolder: -1 });
assert.deepEqual(list.games.get(20).builds, [{ id: 13, date: 125 }, { id: 12, date: 123 }]);
assert.equal(list.games.get(20).installed, undefined);
list.toggle(30);
await Promise.all([list.check(), list.check()]);
assert.deepEqual(requests, [10, 20]);
await list.check();
await list.check();
assert.deepEqual(requests, [10, 20, 30]);
list.dispose();
assert.equal(callbacks.size, 0);
update({ nBuildID: 15 });
assert.equal(new Watcher('bob', () => {}).watched.size, 0);
const restored = new Watcher('alice', () => {});
assert.deepEqual([...restored.watched], [20, 30]);
assert.equal(restored.games.get(20).builds[0].id, 13);
for (let id = 16; id <= 70; id++) callbacks.get(20)({ nBuildID: id });
assert.equal(restored.games.get(20).builds.length, 50);
restored.toggle(20);
assert.ok(!callbacks.has(20));
restored.dispose();
const final = new Watcher('alice', () => {});
assert.deepEqual([...final.watched], [30]);
final.dispose();
