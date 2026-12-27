import { readLibrary } from './library.mjs';

export async function get(path, params) {
  const url = new URL(path, 'https://store.steampowered.com');
  url.search = new URLSearchParams(params);
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Steam returned HTTP ${response.status} for ${url.pathname}.`);
  return response;
}

let names;
export async function tagNames() {
  if (!names) {
    const response = await get('https://api.steampowered.com/IStoreService/GetTagList/v1/', { language: 'english' });
    names = new Map((await response.json()).response.tags.map(t => [t.tagid, t.name]));
  }
  return names;
}

export async function items(ids, cc, full = false) {
  const results = [];
  for (let i = 0; i < ids.length; i += 50) {
    const response = await get('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/', {
      input_json: JSON.stringify({
        ids: ids.slice(i, i + 50).map(id => typeof id === 'number' ? { appid: id } : id),
        context: { country_code: cc, language: 'english' },
        data_request: {
          include_reviews: true, include_tag_count: 20,
          include_all_purchase_options: full, include_included_items: full,
        },
      }),
    });
    const batch = (await response.json()).response?.store_items;
    if (!Array.isArray(batch)) throw new Error('Steam returned no store items.');
    results.push(...batch.filter(app => app.success === 1));
  }
  return results;
}

export function summarize(app, tags) {
  const price = app.best_purchase_option;
  const reviews = app.reviews?.summary_filtered;
  const tagIds = app.tags?.map(t => t.tagid) ?? [];
  const categories = app.categories?.supported_player_categoryids ?? [];
  return {
    appId: app.appid, name: app.name,
    price: app.is_free ? 'Free' : price?.formatted_final_price ?? null,
    amount: app.is_free ? 0 : price?.final_price_in_cents != null ? Number(price.final_price_in_cents) / 100 : null,
    discountPercent: price?.discount_pct ?? 0,
    saleEnds: price?.active_discounts?.[0]?.discount_end_date,
    positivePercent: reviews?.percent_positive, reviews: reviews?.review_count,
    rating: reviews?.review_score_label,
    tags: tagIds.map(id => tags.get(id)).filter(Boolean), tagIds, categories,
    url: `https://store.steampowered.com/app/${app.appid}/`,
  };
}

export async function findApps(command, { query, cc, page, tag, limit = 50 }) {
  if (command === 'related') {
    const response = await get(`/recommended/morelike/app/${query}/`, { cc, l: 'english' });
    const html = await response.text();
    const ids = [...html.matchAll(/class="similar_grid_capsule"[^>]*data-ds-appid="(\d+)"/g)];
    if (!ids.length) throw new Error('Steam returned no related games.');
    return ids.map(match => Number(match[1]));
  }
  const start = (page - 1) * limit;
  const params = { term: query, category1: 998, infinite: 1, count: 50, cc, l: 'english' };
  if (command === 'deals') params.specials = 1;
  if (tag) {
    const tags = [...await tagNames()];
    params.tags = tag.split(',').map(name => {
      const result = tags.find(([, label]) => label.toLowerCase() === name.trim().toLowerCase());
      if (!result) throw new Error(`Unknown Steam tag "${name}".`);
      return result[0];
    }).join(',');
  }
  const ids = [];
  for (let offset = start - start % 50; offset < start + limit; offset += 50) {
    const response = await get('/search/results/', { ...params, start: offset });
    const { results_html, total_count } = await response.json();
    const rows = [...results_html.matchAll(/data-ds-itemkey="([^"]+)"/g)];
    if (!rows.length && total_count > offset) throw new Error('Could not read Steam search results.');
    for (const row of rows.slice(Math.max(0, start - offset), start + limit - offset)) {
      if (/^App_\d+$/.test(row[1])) ids.push(Number(row[1].slice(4)));
    }
    if (total_count <= offset + 50) break;
  }
  return ids;
}

export async function appDetails(appId, cc) {
  const response = await get('/api/appdetails', { appids: appId, cc, l: 'english' });
  const app = (await response.json())[appId]?.data;
  if (!app) throw new Error(`Steam returned no details for app ${appId} in ${cc}.`);
  return app;
}

export async function recentReviews(appId, cc) {
  const html = await (await get(`/app/${appId}/`, { cc, l: 'english' })).text();
  const match = html.match(/(\d+)% of the ([\d,]+) user reviews in the last 30 days are positive/i);
  return match ? { positivePercent: Number(match[1]), reviews: Number(match[2].replaceAll(',', '')) } : null;
}

export async function wishlist(cc) {
  const { ids, steamId } = await readLibrary('wishlist');
  if (!ids.length) return [];
  const ranks = new Map();
  try {
    const response = await get('https://api.steampowered.com/IWishlistService/GetWishlist/v1/', { steamid: steamId });
    for (const game of (await response.json()).response.items ?? []) ranks.set(game.appid, game);
  } catch {
    ranks.clear();
  }
  const tags = await tagNames();
  const apps = new Map((await items(ids, cc)).map(app => [app.appid, app]));
  return ids.map(id => {
    const app = apps.get(id);
    return {
      ...(app ? summarize(app, tags) : { appId: id, name: null, price: null, amount: null }),
      rank: ranks.get(id)?.priority ?? null, added: ranks.get(id)?.date_added ?? null,
    };
  }).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
}

export function analyzeOffer(offer, owned) {
  const price = offer.best_purchase_option;
  const included = offer.included_items?.included_apps ?? [];
  const ids = offer.included_appids ?? included.map(a => a.appid);
  const missing = ids.filter(id => !owned.has(id));
  const ownedCount = ids.length - missing.length;
  const remaining = missing.map(id => included.find(a => a.appid === id));
  const costs = remaining.map(a => a?.is_free ? 0 : Number(a?.best_purchase_option?.final_price_in_cents));
  const separate = costs.every(Number.isFinite) ? costs.reduce((sum, n) => sum + n, 0) : null;
  const fixed = offer.item_type === 1 || price?.must_purchase_as_set;
  const estimate = ownedCount > 0 && !fixed && missing.length > 0;
  const amount = !missing.length ? 0 : estimate
    ? separate == null || price?.bundle_discount_pct == null ? null
      : Math.round(separate * (100 - price.bundle_discount_pct) / 100) / 100
    : price?.final_price_in_cents == null ? null : Number(price.final_price_in_cents) / 100;
  return {
    name: offer.name, id: offer.id, type: offer.item_type === 1 ? 'package' : 'bundle',
    contents: ids.map(appId => ({ appId, name: included.find(a => a.appid === appId)?.name, owned: owned.has(appId) })),
    missing, ownedCount, publicPrice: price?.formatted_final_price, amount, estimate,
    requiresFullSet: !!fixed,
    separate: separate == null ? null : separate / 100,
    savings: separate == null || amount == null ? null : (separate - Math.round(amount * 100)) / 100,
    url: `https://store.steampowered.com/${offer.item_type === 1 ? 'sub' : 'bundle'}/${offer.id}/`,
  };
}

export function upgradePlan(dlc, offers) {
  const plans = new Map([['', { amount: 0, covered: new Set(), purchases: [] }]]);
  for (const offer of offers) {
    if (offer.amount == null) continue;
    for (const plan of [...plans.values()]) {
      const covered = new Set([...plan.covered, ...offer.missing]);
      const key = [...covered].sort().join(',');
      const amount = plan.amount + Math.round(offer.amount * 100);
      if (plans.has(key) && plans.get(key).amount <= amount) continue;
      plans.set(key, { amount, covered, purchases: [...plan.purchases, offer] });
    }
    if (plans.size > 4096) return { unavailable: 'Too many package combinations.' };
  }
  let cheapest = null;
  for (const plan of plans.values()) {
    const singles = dlc.filter(d => !plan.covered.has(d.appId));
    if (singles.some(d => d.amount == null)) continue;
    const total = (plan.amount + singles.reduce((sum, d) => sum + Math.round(d.amount * 100), 0)) / 100;
    if (!cheapest || total < cheapest.total) {
      cheapest = {
        total, estimate: plan.purchases.some(p => p.estimate),
        purchases: [...plan.purchases, ...singles].map(({ name, amount, url }) => ({ name, amount, url })),
      };
    }
  }
  return cheapest;
}

export async function upgrades(appId, cc) {
  const [game, [base], licensed, local] = await Promise.all([
    appDetails(appId, cc), items([appId], cc, true), readLibrary('ownership'), readLibrary('dlc', { appId }),
  ]);
  const owned = new Set(licensed);
  const missing = (game.dlc ?? []).filter(id => !owned.has(id));
  const choices = (base?.purchase_options ?? []).filter(p => p.bundleid || p.included_game_count > 1)
    .map(p => p.bundleid ? { bundleid: p.bundleid } : { packageid: p.packageid });
  const offers = (await items(choices, cc, true)).map(item => analyzeOffer(item, owned))
    .filter(offer => offer.missing.some(id => missing.includes(id)));
  const prices = new Map((await items(missing, cc)).map(app => [app.appid, app]));
  const tags = await tagNames();
  const dlc = missing.map(id => {
    const app = prices.get(id);
    const entry = app ? summarize(app, tags) : { appId: id, price: null, amount: null };
    const paths = offers.filter(o => o.missing.includes(id) && o.amount != null)
      .map(o => ({ name: o.name, amount: o.amount, estimate: o.estimate, url: o.url }));
    if (entry.amount != null) paths.push({ name: entry.name, amount: entry.amount, url: entry.url });
    return { ...entry, availableInClient: local.includes(id), cheapest: paths.sort((a, b) => a.amount - b.amount)[0] ?? null };
  });
  return {
    appId, name: game.name, baseOwned: owned.has(appId),
    ownedDlc: (game.dlc ?? []).filter(id => owned.has(id)), dlc, offers,
    cheapestUpgrade: owned.has(appId) ? upgradePlan(dlc, offers) : null,
  };
}
