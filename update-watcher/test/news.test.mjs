import assert from 'assert/strict';
import { buildStatus, patchNotes } from '../frontend/watcher.ts';

const day = 86400;
const post = { tags: ['patchnotes'], gid: '1852363463726828', date: 6 * day };
const raw = JSON.stringify({
  appnews: {
    appid: 730,
    count: 50,
    newsitems: [
      { ...post, date: day, tags: undefined },
      post,
      { ...post, date: 8 * day, gid: '9' },
      { ...post, gid: '../' },
      { ...post, tags: ['sale'] },
    ],
  },
});
const feed = patchNotes(raw, 730);
assert.deepEqual(feed.notes.map(n => n.gid), ['9', post.gid]);
assert.equal(feed.oldest, day);
assert.equal(buildStatus({ feed }, 10 * day), 'Notes within 2 days');
assert.equal(buildStatus({ feed }, day), 'Outside feed');
assert.equal(buildStatus({ feed }, 11 * day), 'No nearby notes');
assert.equal(buildStatus({ feed, failed: true }, 11 * day), '');
assert.equal(buildStatus({}, 11 * day), '');
assert.equal(patchNotes('{"appnews":{"appid":730,"count":0,"newsitems":[]}}', 730).oldest, 0);
assert.throws(() => patchNotes(raw, 620));
assert.throws(() => patchNotes('', 730));
