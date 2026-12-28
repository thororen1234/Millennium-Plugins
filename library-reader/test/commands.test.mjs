import assert from 'assert/strict';
import { spawnSync } from 'child_process';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { test } from 'node:test';
import { rank, run } from '../commands.mjs';
import { compare } from '../prices.mjs';
import { analyzeOffer, findApps, upgradePlan } from '../store.mjs';

test('playtime and available minutes change the ranking', () => {
  const games = [
    { name: 'Short', tagIds: [4234], tags: ['Short'] },
    { name: 'Long', tagIds: [122], tags: ['RPG'] },
  ];
  const library = [
    { playtimeMinutes: 6000, tagIds: [122] },
    { playtimeMinutes: 10, tagIds: [4234] },
    { playtimeMinutes: 60000, tagIds: [4234], hidden: true },
  ];
  assert.equal(rank(games, library)[0].name, 'Long');
  assert.equal(rank(games, library, 20)[0].name, 'Short');
});

test('bundle estimates count only missing games and account for fixed prices', () => {
  const offer = {
    item_type: 2, id: 100, name: 'Bundle',
    best_purchase_option: { bundle_discount_pct: 25, final_price_in_cents: '1500' },
    included_items: { included_apps: [1, 2].map(appid => ({
      appid, best_purchase_option: { final_price_in_cents: '1000' },
    })) },
  };
  const partial = analyzeOffer(offer, new Set([1]));
  assert.equal(partial.amount, 7.5);
  assert.equal(partial.estimate, true);
  assert.equal(partial.savings, 2.5);
  assert.deepEqual(partial.missing, [2]);
  assert.equal(analyzeOffer(offer, new Set([1, 2])).amount, 0);
  assert.equal(analyzeOffer({ ...offer, item_type: 1 }, new Set([1])).amount, 15);
  assert.equal(upgradePlan([{ appId: 2, amount: 10 }, { appId: 3, amount: 4 }], [partial]).total, 11.5);
  assert.equal(upgradePlan([{ appId: 3, amount: null }], [partial]), null);
});

test('price comparisons keep currencies and Steam activation separate', async t => {
  const original = process.env.ITAD_API_KEY;
  process.env.ITAD_API_KEY = 'fixture';
  t.after(() => {
    if (original === undefined) delete process.env.ITAD_API_KEY;
    else process.env.ITAD_API_KEY = original;
  });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url.host, 'api.isthereanydeal.com');
    assert.equal(init.headers['ITAD-API-Key'], 'fixture');
    assert.ok(!url.search.includes('fixture'));
    if (url.pathname === '/lookup/id/shop/61/v1') return Response.json({ 'app/42': 'example' });
    if (url.pathname === '/games/prices/v3') return Response.json([{
      id: 'example', historyLow: { all: { amount: 5, currency: 'USD' } },
      deals: [
        { shop: { name: 'Other' }, price: { amount: 2, currency: 'USD' }, drm: [] },
        { shop: { name: 'Keys' }, price: { amount: 5.5, currency: 'USD' }, drm: [{ name: 'Steam' }] },
      ],
    }]);
    if (url.pathname === '/games/history/v2') return Response.json([{ shop: { name: 'Keys' }, deal: null }]);
    if (url.pathname === '/games/bundles/v2') return Response.json([]);
    throw new Error('Unexpected endpoint');
  });
  const result = (await compare([42], 'US', true)).get(42);
  assert.equal(result.aboveLowPercent, 10);
  assert.equal(result.bestSteamOffer.store, 'Keys');
  assert.equal(result.priceChanges[0].price, null);
});

test('Steam pages are aligned even when the requested page spans two batches', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    const start = Number(url.searchParams.get('start'));
    assert.equal(start % 50, 0);
    const rows = Array.from({ length: 50 }, (_, i) => `data-ds-itemkey="App_${start + i + 1}"`);
    return Response.json({ results_html: rows.join(' '), total_count: 100 });
  });
  const ids = await findApps('search', { query: 'sample', cc: 'US', page: 3, limit: 20 });
  assert.equal(ids.length, 20);
  assert.equal(ids[0], 41);
  assert.equal(ids.at(-1), 60);
});

test('watch thresholds are opt-in and record only price changes', async t => {
  const root = mkdtempSync(join(tmpdir(), 'library-price-'));
  const key = process.platform === 'win32' ? 'LOCALAPPDATA' : 'HOME';
  const original = process.env[key];
  process.env[key] = root;
  t.after(() => {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
    rmSync(root, { recursive: true, force: true });
  });
  let price = 1500;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.pathname.includes('GetTagList')) return Response.json({ response: { tags: [] } });
    assert.ok(url.pathname.includes('GetItems'));
    return Response.json({ response: { store_items: [{
      success: 1, appid: 42, name: 'Sample', best_purchase_option: {
        final_price_in_cents: String(price), formatted_final_price: String(price / 100), discount_pct: 50,
      },
    }] } });
  });
  const [sale] = await run('watch', { appId: 42 });
  assert.equal(sale.minDiscount, 1);
  assert.equal(sale.matched, true);
  const [initial] = await run('watch', { appId: 42, maxPrice: 10, minDiscount: 40 });
  assert.equal(initial.matched, false);
  assert.deepEqual(await run('watchlist', { matched: true }), []);
  price = 999;
  const [watch] = await run('watchlist', { matched: true });
  assert.equal(watch.history.length, 2);
  assert.equal(watch.history.at(-1).amount, 9.99);
  await run('unwatch', { appId: 42 });
  assert.deepEqual(await run('watchlist'), []);
});

test('rejects invalid input before contacting the Steam client', async () => {
  await assert.rejects(run('claim', { giftId: 123 }), /giftId/);
  await assert.rejects(run('claim', { giftId: '12/decline' }), /giftId/);
  await assert.rejects(run('claim', { giftId: '12', approved: true }), /approved/);
  await assert.rejects(run('edit', { appId: -1, action: 'add', target: 'wishlist' }), /appId/);
  await assert.rejects(run('edit', { appId: 42, action: 'add', target: 'collection' }), /collection ID/);
  await assert.rejects(run('edit', { appId: 42, action: 'add', target: 'wishlist', approved: true }), /approved/);
  await assert.rejects(run('deals', { cc: 'USA' }), /cc/);
  await assert.rejects(run('library', { page: 0 }), /page/);
});

test('MCP lists the query and edit tools and refuses unauthorized parameters', () => {
  const requests = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
    { id: 3, method: 'tools/call', params: { name: 'edit', arguments: { approved: true } } },
    { id: 4, method: 'tools/call', params: { name: 'unwatch', arguments: {} } },
  ];
  const { status, stdout } = spawnSync(process.execPath, ['steam.mjs', 'mcp'], {
    input: requests.map(r => JSON.stringify({ jsonrpc: '2.0', ...r })).join('\n') + '\n',
    encoding: 'utf8', timeout: 5000,
  });
  assert.equal(status, 0);
  const [init, list, invalid, unknown] = stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.ok(list.result.tools.find(t => t.name === 'library').annotations.readOnlyHint);
  assert.ok(list.result.tools.find(t => t.name === 'edit').annotations.destructiveHint);
  assert.equal(list.result.tools.find(t => t.name === 'gifts').annotations.readOnlyHint, false);
  assert.ok(list.result.tools.find(t => t.name === 'gift-history').annotations.readOnlyHint);
  assert.ok(list.result.tools.find(t => t.name === 'claim').annotations.destructiveHint);
  assert.equal(list.result.tools.find(t => t.name === 'watch').annotations.readOnlyHint, false);
  assert.equal(invalid.result.isError, true);
  assert.equal(unknown.error.code, -32602);
});
