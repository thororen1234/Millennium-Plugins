import assert from 'assert/strict';
import { compare, parse, share, subscriptions } from '../frontend/compare.ts';

const local = subscriptions([
  { publishedfileid: '11', manifestid: '18446744073709551615', disabled_locally: false },
  { publishedfileid: '12', manifestid: '9007199254740993', disabled_locally: true },
  { publishedfileid: '13', manifestid: '0' },
  { ulPublishedFileID: '18446744073709551610', manifestid: '1234' },
]);
const code = share(10, local);
assert.deepEqual(parse(10, code.replaceAll('\n', '\r\n')), local);
assert.deepEqual(parse(10, share(10, new Map())), new Map());
assert.equal(local.get('13').version, '?');
assert.throws(() => subscriptions([{ publishedfileid: 1234 }]));
assert.throws(() => subscriptions([{ publishedfileid: '1' }, { publishedfileid: '1' }]));

const friend = parse(10, 'WC1 10 4\n11 18446744073709551615 off\n12 9007199254740992 on\n13 100 ?\n15 998 on');
assert.deepEqual(compare(local, friend), {
  differences: [
    { id: '11', label: 'Disabled for friend' },
    { id: '12', label: 'Different version · Disabled here' },
    { id: '15', label: 'Missing here' },
    { id: '18446744073709551610', label: 'Only here' },
  ],
  shared: 3,
  unknown: 1,
});
assert.deepEqual(compare(local, parse(10, code)), { differences: [], shared: 4, unknown: 1 });
assert.throws(() => parse(11, code), /different game/);
assert.throws(() => parse(10, code.slice(0, code.lastIndexOf('\n'))), /entire list/);
for (const bad of ['0', '1&x=1', '18446744073709551616', '-1', '01', '123abc']) {
  assert.throws(() => parse(10, 'WC1 10 1\n' + bad + ' 1 on'));
  assert.throws(() => parse(10, 'WC1 10 1\n1 ' + bad + ' on'));
}
assert.throws(() => parse(10, 'WC1 10 2\n1 1 on\n1 2 off'));
assert.throws(() => parse(10, 'WC1 10 1\n1 1 none'));
assert.throws(() => parse(10, 'WC1 10 1\n1 1 on extra'));
