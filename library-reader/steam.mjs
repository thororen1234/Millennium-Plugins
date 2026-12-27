import { parseArgs } from 'util';
import { readLibrary } from './library.mjs';

async function get(path, params) {
  const url = new URL(path, 'https://store.steampowered.com');
  url.search = new URLSearchParams(params);
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Steam returned HTTP ${response.status} for ${url.pathname}.`);
  return response;
}

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      cc: { type: 'string', default: 'US' },
      page: { type: 'string', default: '1' },
      all: { type: 'boolean' },
    },
  });
  const [command, ...words] = positionals;
  const query = words.join(' ').trim();
  const cc = values.cc.toUpperCase();
  const page = Number(values.page);
  if (!/^[A-Z]{2}$/.test(cc)) throw new Error('Use a two-letter country code.');
  if (!Number.isSafeInteger(page) || page < 1) throw new Error('Page numbers start at 1.');
  if (['details', 'related'].includes(command) && !/^[1-9]\d*$/.test(query)) {
    throw new Error('Provide a Steam app ID.');
  }

  if (command === 'library') {
    const games = await readLibrary();
    console.log(JSON.stringify(games.filter(game =>
      String(game.appId) === query || game.name.toLowerCase().includes(query.toLowerCase())
    )));
  } else if (command === 'details') {
    const response = await get('/api/appdetails', { appids: query, cc, l: 'english' });
    const app = (await response.json())[query]?.data;
    if (!app) throw new Error(`Steam returned no details for app ${query} in ${cc}.`);
    console.log(JSON.stringify({
      appId: app.steam_appid, name: app.name, description: app.short_description,
      genres: app.genres?.map(g => g.description), features: app.categories?.map(c => c.description),
      developers: app.developers, release: app.release_date, free: app.is_free,
      price: app.price_overview, platforms: app.platforms, metacritic: app.metacritic?.score,
      url: `https://store.steampowered.com/app/${query}/`,
    }));
  } else if (['search', 'deals', 'related'].includes(command)) {
    if (command === 'search' && !query) throw new Error('Provide a search term.');
    const excluded = new Set();
    if (!values.all && command !== 'search') {
      for (const game of await readLibrary()) excluded.add(game.appId);
    }

    let ids;
    if (command === 'related') {
      const response = await get(`/recommended/morelike/app/${query}/`, { cc, l: 'english' });
      const html = await response.text();
      ids = [...html.matchAll(/class="similar_grid_capsule"[^>]*data-ds-appid="(\d+)"/g)];
      if (!ids.length) throw new Error('Steam returned no related games.');
    } else {
      const response = await get('/search/results/', {
        term: query, category1: 998, infinite: 1, count: 50, start: (page - 1) * 50, cc, l: 'english',
        ...(command === 'deals' && { specials: 1 }),
      });
      const { results_html, total_count } = await response.json();
      ids = [...results_html.matchAll(/data-ds-itemkey="App_(\d+)"/g)];
      if (!ids.length && total_count > (page - 1) * 50 && !results_html.includes('data-ds-itemkey')) {
        throw new Error('Could not read Steam search results.');
      }
    }

    const candidates = new Set(ids.map(match => Number(match[1])));
    const games = [];
    if (candidates.size) {
      const response = await get('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/', {
        input_json: JSON.stringify({
          ids: [...candidates].slice(0, 50).map(appid => ({ appid })),
          context: { country_code: cc, language: 'english' },
          data_request: { include_reviews: true },
        }),
      });
      const { store_items } = (await response.json()).response;
      for (const app of store_items) {
        const price = app.best_purchase_option;
        const reviews = app.reviews?.summary_filtered;
        if (app.success !== 1 || app.type !== 0 || excluded.has(app.appid)) continue;
        if (command === 'deals' && !price?.discount_pct) continue;
        games.push({
          appId: app.appid, name: app.name,
          price: app.is_free ? 'Free' : price?.formatted_final_price ?? null,
          discountPercent: price?.discount_pct ?? 0,
          saleEnds: price?.active_discounts?.[0]?.discount_end_date,
          positivePercent: reviews?.percent_positive, reviews: reviews?.review_count,
          url: `https://store.steampowered.com/app/${app.appid}/`,
        });
      }
    }
    console.log(JSON.stringify(games));
  } else {
    throw new Error('Use library [name or ID], search <name>, details <ID>, deals [term] or related <ID>.');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
