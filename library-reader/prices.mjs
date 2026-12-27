import { readFileSync, renameSync, writeFileSync } from 'fs';
import { join } from 'path';
import { privateDirectory } from './library.mjs';
import { items, summarize, tagNames } from './store.mjs';

async function itad(path, params, body) {
  const key = process.env.ITAD_API_KEY;
  if (!key) throw new Error('Set ITAD_API_KEY to enable IsThereAnyDeal prices and history.');
  const url = new URL(path, 'https://api.isthereanydeal.com');
  url.search = new URLSearchParams(params);
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    headers: { 'ITAD-API-Key': key, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000), redirect: 'error',
  });
  if (!response.ok) throw new Error(`IsThereAnyDeal returned HTTP ${response.status} for ${path}.`);
  return response.json();
}

export async function compare(appIds, country, history = false) {
  const comparisons = new Map();
  for (let i = 0; i < appIds.length; i += 100) {
    const batch = appIds.slice(i, i + 100);
    const mapping = await itad('/lookup/id/shop/61/v1', {}, batch.map(id => 'app/' + id));
    const ids = [...new Set(Object.values(mapping).filter(Boolean))];
    if (!ids.length) continue;
    const results = await itad('/games/prices/v3', { country, deals: false }, ids);
    for (const appId of batch) {
      const id = mapping['app/' + appId];
      const row = results.find(r => r.id === id);
      if (!row) continue;
      const deals = row.deals.map(deal => ({
        store: deal.shop.name, steam: deal.shop.id === 61 || deal.drm.some(d => d.name === 'Steam'),
        price: deal.price.amount, currency: deal.price.currency, discountPercent: deal.cut,
        storeLow: deal.storeLow?.amount, expires: deal.expiry, url: deal.url,
      })).sort((a, b) => a.price - b.price);
      const best = deals.find(d => d.steam);
      const low = row.historyLow.all;
      const premium = best && low && best.currency === low.currency
        ? low.amount > 0 ? Math.round((best.price / low.amount - 1) * 100) : best.price === 0 ? 0 : null
        : null;
      const comparison = { appId, historyLow: row.historyLow, bestSteamOffer: best, aboveLowPercent: premium };
      if (history) {
        comparison.deals = deals;
        comparison.priceChanges = (await itad('/games/history/v2', { id, country })).map(event => ({
          at: event.timestamp, store: event.shop.name, price: event.deal?.price ?? null,
        }));
        comparison.bundles = await itad('/games/bundles/v2', { id, country, expired: false });
      }
      comparisons.set(appId, comparison);
    }
  }
  return comparisons;
}

export async function watches(command, { appId, cc, maxPrice, minDiscount }, current) {
  const path = join(privateDirectory(), 'watches.json');
  let records = [];
  try {
    records = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (command === 'unwatch' || command === 'watch') {
    const index = records.findIndex(r => r.appId === appId && r.cc === cc);
    if (command === 'unwatch') {
      if (index === -1) throw new Error('No matching watch in this country.');
      records.splice(index, 1);
    } else {
      if (maxPrice == null && minDiscount == null) throw new Error('Set --max-price or --min-discount.');
      const record = { appId, cc, maxPrice, minDiscount, history: records[index]?.history ?? [] };
      if (index === -1) records.push(record);
      else records[index] = record;
    }
  }
  const selected = records.filter(r => r.cc === cc && (!appId || r.appId === appId)
    && (!current || current.has(r.appId)));
  if (!current) {
    const apps = await items(selected.map(r => r.appId), cc);
    const tags = apps.length ? await tagNames() : new Map();
    current = new Map(apps.map(app => [app.appid, summarize(app, tags)]));
  }
  let changed = command === 'watch' || command === 'unwatch';
  const result = selected.map(record => {
    const game = current.get(record.appId);
    const history = record.history;
    if (game?.amount != null && (history.at(-1)?.amount !== game.amount
        || history.at(-1)?.discountPercent !== game.discountPercent)) {
      history.push({ at: new Date().toISOString(), amount: game.amount, discountPercent: game.discountPercent });
      changed = true;
    }
    const matched = game?.amount != null && game.amount <= (record.maxPrice ?? Infinity)
      && game.discountPercent >= (record.minDiscount ?? 0);
    return { ...record, name: game?.name, price: game?.price ?? null, matched };
  });
  if (changed) {
    const temporary = path + '.' + process.pid;
    writeFileSync(temporary, JSON.stringify(records), { mode: 0o600 });
    renameSync(temporary, path);
  }
  return command === 'unwatch' ? { appId, cc, removed: true } : result;
}
