import assert from 'assert/strict';
import { inventory, plan } from '../frontend/plan.ts';

const now = 1800000000;
const apps = new Map();
const store = { GetAppOverviewByAppID: id => apps.get(id) };

function test(name, run) {
  apps.clear();
  run();
  console.log('Passed', name);
}

function app(id, days, minutes, installed = true) {
  apps.set(id, {
    app_type: 1,
    display_name: 'Game ' + id,
    local_per_client_data: { installed, display_status: 11 },
    rt_last_time_played: days ? now - days * 86400 : 0,
    minutes_playtime_forever: minutes,
  });
  return { nAppID: id, nUsedSize: 100 };
}

test('only mounted libraries, installed games and idle apps count', () => {
  const vecApps = [app(1), app(2), app(3), app(4, 0, 0, false), { nAppID: 5 }, app(6)];
  apps.get(2).app_type = 4;
  apps.get(3).local_per_client_data.display_status = 4;
  apps.get(6).local_per_client_data.display_status = 7;
  const folders = inventory([
    { bIsMounted: false, vecApps },
    { bIsMounted: true, nFreeSpace: 23, vecApps },
  ], store, now);
  assert.equal(folders.length, 1);
  assert.equal(folders[0].free, 23);
  assert.deepEqual(folders[0].games.map(game => game.id), [1]);
});

test('Workshop and shader data stay separate across numeric and string size fields', () => {
  const vecApps = [
    { ...app(1), nWorkshopSize: 20, nShaderSize: 5 },
    { ...app(2, 0, 0, false), nWorkshopSize: 30, nShaderSize: 2 },
    { ...app(3), nUsedSize: undefined, strUsedSize: '100', strWorkshopSize: '15' },
    { ...app(4), nUsedSize: 'unknown' },
  ];
  const [folder] = inventory([{ bIsMounted: true, vecApps, strFreeSpace: '55' }], store, now);
  assert.equal(folder.free, 55);
  assert.deepEqual(folder.games.map(game => game.bytes), [85, 75]);
  assert.deepEqual(folder.extras.map(item => item.id), [2, 1, 3]);
  assert.equal(folder.extras[0].uninstalled, true);
});

test('prefer older, less played games over recent games and long playtimes', () => {
  const vecApps = [app(1, 2, 60), app(2, 400, 6000), app(3, 400, 60), app(4, 400, 60)];
  apps.get(4).minutes_playtime_last_two_weeks = 60;
  const [{ games }] = inventory([{ bIsMounted: true, vecApps }], store, now);
  assert.deepEqual(plan(games, 100).games.map(game => game.id), [3]);
  assert.deepEqual(plan(games.slice(1), 100).games.map(game => game.id), [2]);
});

test('a better combination can skip the best individual ratio', () => {
  const games = [{ bytes: 7, cost: 2 }, { bytes: 10, cost: 3 }];
  assert.deepEqual(plan(games, 10), { bytes: 10, games: [games[1]] });
  assert.deepEqual(plan(games, 18), { bytes: 17, games });
  assert.deepEqual(plan(games, 0), { bytes: 0, games: [] });
  assert.deepEqual(plan([], 8), { bytes: 0, games: [] });
});

test('minimum disruption agrees with exhaustive search for every reachable target', () => {
  const games = [8, 3, 9, 2, 4, 5, 2, 6].map((bytes, id) => ({ bytes, id, cost: id % 4 + 1 }));
  let choices = [{ bytes: 0, cost: 0 }];
  for (const game of games) {
    choices = choices.concat(choices.map(c => ({ bytes: c.bytes + game.bytes, cost: c.cost + game.cost })));
  }
  for (let target = 1; target <= choices.at(-1).bytes; target++) {
    const result = plan(games, target);
    const expected = Math.min(...choices.filter(c => c.bytes >= target).map(c => c.cost));
    assert.equal(result.games.reduce((sum, g) => sum + g.cost, 0), expected);
    assert.equal(new Set(result.games).size, result.games.length);
    assert.equal(result.games.reduce((sum, g) => sum + g.bytes, 0), result.bytes);
    assert.ok(result.bytes >= target);
  }
});
