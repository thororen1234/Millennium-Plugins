import assert from 'assert/strict';
import { checklist } from '../frontend/checklist.ts';

const local = { installed: true, display_status: 11 };
const app = {
  appid: 7, app_type: 1, display_name: 'Example', local_per_client_data: local,
  rt_last_time_played: 123, rt_last_time_locally_played: 0,
};
const played = { ...app, rt_last_time_locally_played: 123 };
const details = { eDisplayStatus: 11, iInstallFolder: 0, nBuildID: 80, eCloudStatus: 3 };
const saved = { 7: 80 };

const games = checklist([
  app, { ...played, appid: 8 }, { ...app, app_type: 4 },
  { ...app, local_per_client_data: undefined },
  { ...app, local_per_client_data: { installed: false } },
], {}, {});
assert.deepEqual(games.map(g => [g.id, g.group]), [[7, 1], [8, 2]]);
assert.equal(games[0].canTest, false);
assert.equal(checklist([app], {}, { 7: details })[0].canTest, true);
assert.equal(checklist([played], saved, {})[0].group, 2);
assert.equal(checklist([played], saved, { 7: details })[0].group, 3);
const [changed] = checklist([played], saved, { 7: { ...details, nBuildID: 81 } });
assert.equal(changed.group, 2);
assert.equal(changed.canTest, true);
assert.match(changed.reason, /Build changed/);

for (const status of [0, 1, 3, 5, 6, 7, 8, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 34, 35, 38, 39, 99]) {
  const [game] = checklist([{ ...played, local_per_client_data: { ...local, display_status: status } }], saved, { 7: details });
  assert.equal(game.group, 0);
  assert.equal(game.canTest, false);
}
for (const eCloudStatus of [4, 5, 6, 7, 8, 9, 10]) {
  const [game] = checklist([played], saved, { 7: { ...details, eCloudStatus } });
  assert.equal(game.group, 0);
  assert.equal(game.canTest, false);
}
for (const status of [{ iInstallFolder: -1 }, { nBuildID: 0 }, { eDisplayStatus: 20 }]) {
  const [game] = checklist([played], saved, { 7: { ...details, ...status } });
  assert.notEqual(game.group, 3);
  assert.equal(game.canTest, false);
}
