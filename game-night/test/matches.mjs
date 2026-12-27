import assert from 'assert/strict';
import { compare, describe } from '../frontend/matches.ts';

const local = { appid: 10, display_name: 'Game', app_type: 1, store_category: [1, 38], local_per_client_data: { installed: true } };
const alex = { id: 1, name: 'Alex', games: new Set([10, 20]), installed: new Set([10]) };
const sam = { id: 2, name: 'Sam', games: new Set([10, 20, 30]) };
const store = { appid: 20, name: 'Store game', success: 1, type: 0, categories: { supported_player_categoryids: [1, 36] } };

const games = compare([local, { ...local, appid: 30 }, { ...local, appid: 40 }], [sam, alex]);
assert.deepEqual(games.map(g => [g.id, g.missing]), [[10, []], [30, ['Alex']], [40, ['Sam', 'Alex']], [20, ['You']]]);
assert.equal(describe(games[3], undefined, 3), undefined);
assert.equal(describe(games[3], store, 3).pvp, true);
assert.equal(describe(games[3], { ...store, type: 1 }, 3), undefined);
assert.equal(describe(games[0], undefined, 3).coop, true);

const [borrowed] = compare([{ ...local, owner_account_id: 1 }], [alex]);
assert.deepEqual(borrowed.missing, ['You']);
assert.equal(borrowed.host, 'Alex');
assert.deepEqual(compare([local], []), []);
assert.equal(games[0].everywhere, false);
assert.equal(compare([local], [alex, { ...sam, installed: new Set([10]) }])[0].everywhere, true);
assert.equal(compare([{ ...local, local_per_client_data: {} }], [alex])[0].everywhere, false);

const details = { ...store, basic_info: { short_description: 'For 4-15 players.' } };
assert.equal(describe(games[3], details, 3).fits, false);
assert.equal(describe(games[3], details, 4).fits, true);
assert.equal(describe(games[3], details, 16).fits, false);
assert.equal(describe(games[3], { ...store, basic_info: { short_description: '1-4 player co-op' } }, 4).fits, true);
assert.equal(describe(games[3], { ...store, basic_info: { short_description: 'Up to 8 players' } }, 9).fits, false);
assert.equal(describe(games[3], store, 2).fits, undefined);

assert.equal(describe(games[3], store, 3).cost, Infinity);
assert.equal(describe(games[3], { ...store, is_free: true }, 3).cost, 0);
const item = { ...store, best_purchase_option: { final_price_in_cents: '299', formatted_final_price: '$2.99' } };
assert.equal(describe(games[3], item, 3).cost, 299);
assert.equal(describe(games[3], item, 3).price, '$2.99');

const [remote] = compare([{ ...local, appid: 40, store_category: [44] }], [alex, sam]);
assert.deepEqual(remote.missing, ['Alex', 'Sam']);
assert.equal(describe(remote, undefined, 3).cost, 0);
assert.equal(remote.host, 'You');

const guest = compare([], [alex, sam]).find(g => g.id === 30);
const streamable = { ...item, appid: 30, categories: { supported_player_categoryids: [1, 38], feature_categoryids: [44] } };
assert.equal(guest.host, 'Sam');
assert.deepEqual(guest.missing, ['You', 'Alex']);
assert.equal(describe(guest, streamable, 3).cost, 0);
assert.equal(describe(guest, streamable, 3, false).cost, 598);
assert.equal(describe(guest, streamable, 3, false).remote, false);
