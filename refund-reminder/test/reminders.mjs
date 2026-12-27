import assert from 'assert/strict';
import { Reminders, fortnight } from '../frontend/reminders.ts';

const storage = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem(key) { return storage.get(key) ?? null; },
    setItem(key, data) { storage.set(key, data); },
  },
});

const now = 1800000000;
const recent = {
  appid: 1, app_type: 1, display_name: 'First', rt_purchased_time: now - fortnight + 3600,
  minutes_playtime_forever: 104, local_per_client_data: { display_status: 4 },
};
const games = [
  recent,
  { ...recent, appid: 2, display_name: 'Second', rt_purchased_time: now, minutes_playtime_forever: 120 },
  { ...recent, appid: 3, rt_purchased_time: now - fortnight },
  { ...recent, appid: 4, rt_purchased_time: 0 },
  { ...recent, appid: 5, rt_purchased_time: now + 60 },
  { ...recent, appid: 6, owner_account_id: 7 },
  { ...recent, appid: 7, app_type: 32 },
  { ...recent, appid: 8, BIsOwned: () => false },
  { ...recent, appid: 9, BIsUnreleased: () => true },
];
const list = new Reminders('alice');
const all = list.scan(games, now);
assert.deepEqual(all.map(game => game.id), [1, 2, 3, 4, 5]);
assert.deepEqual(all.filter(game => game.tracking).map(game => game.id), [1]);

const messages = [];
list.alert(all, body => messages.push(body));
assert.equal(messages.length, 1);
assert.match(messages[0], /1 h until 14 days/);
const next = list.scan([recent], now + 60);
assert.equal(next[0].estimated, true);
assert.equal(next[0].played, 105);
list.alert(next, body => messages.push(body));
assert.match(messages[1], /105 of 120/);
const synced = list.scan([{ ...recent, minutes_playtime_forever: 106 }], now + 120);
assert.equal(synced[0].played, 106);
assert.equal(synced[0].estimated, false);
list.alert(synced, body => messages.push(body));
assert.equal(messages.length, 2);
const stopped = { ...recent, local_per_client_data: { display_status: 11 } };
assert.equal(list.scan([stopped], now + 180)[0].played, 106);
assert.equal(list.scan([stopped], now + 600)[0].played, 106);
assert.equal(list.scan([recent], now + 660)[0].played, 106);
assert.equal(list.scan([recent], now + 720)[0].played, 107);
assert.equal(list.scan([recent], now + 1800)[0].tracking, false);

const again = new Reminders('alice');
again.alert(again.scan([{ ...recent, minutes_playtime_forever: 119 }], now), assert.fail);
assert.deepEqual(new Reminders('bob').entries, {});
again.entries[4] = { acquired: 0, start: recent.rt_purchased_time, dismissed: true };
again.save();
const restored = new Reminders('alice');
const manual = restored.scan([games[3]], now);
assert.equal(manual[0].tracking, true);
restored.alert(manual, assert.fail);
restored.alert(restored.scan([{ ...recent, appid: 4 }], now), body => messages.push(body));
assert.equal(messages.length, 3);

const custom = new Reminders('carol');
custom.hours = 0;
custom.minutes = 5;
custom.save();
const settings = new Reminders('carol');
settings.alert(settings.scan([{ ...recent, minutes_playtime_forever: 114 }], now), assert.fail);
const boundary = { ...recent, minutes_playtime_forever: 115 };
const pair = [boundary, { ...boundary, appid: 2, display_name: 'Second' }];
settings.alert(settings.scan(pair, now), body => messages.push(body));
assert.match(messages[3], /First/);
assert.equal(settings.entries[2], undefined);
settings.hours = 12;
settings.alert(settings.scan(pair, now), body => messages.push(body));
assert.match(messages[4], /Second.*115 of 120 min played.*1 h until 14 days/);
settings.alert(settings.scan(pair, now), body => messages.push(body));
assert.match(messages[5], /First.*1 h until 14 days/);
settings.alert(settings.scan(pair, now), assert.fail);
settings.hours = 0;
settings.minutes = 0;
settings.alert(settings.scan([{ ...boundary, appid: 3 }], now), assert.fail);

Object.defineProperty(globalThis, 'localStorage', { get() { throw Error(); } });
const unavailable = new Reminders('alice');
assert.equal(unavailable.storageError, true);
unavailable.alert(unavailable.scan([recent], now), body => messages.push(body));
unavailable.alert(unavailable.scan([recent], now), assert.fail);
assert.equal(messages.length, 7);
