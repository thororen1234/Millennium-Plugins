export type Friend = { id: number; name: string; installed?: Set<number> };
export type Game = {
  appid: number;
  display_name: string;
  app_type: number;
  local_per_client_data?: { installed?: boolean };
  store_category?: number[];
  m_setStoreCategories?: Set<number>;
  owner_account_id?: number;
  BIsBorrowed?(): boolean;
  BIsOwned?(): boolean;
};

export type StoreGame = {
  appid: number;
  success: number;
  type: number;
  name?: string;
  is_free?: boolean;
  best_purchase_option?: { final_price_in_cents?: string; formatted_final_price?: string };
  categories?: { supported_player_categoryids?: number[]; feature_categoryids?: number[] };
  basic_info?: { short_description?: string };
};

export function compare(apps: Game[], party: (Friend & { games: Set<number> })[]) {
  if (!party.length) return [];
  const library = new Map(apps.filter(a => a.app_type === 1).map(a => [a.appid, a]));
  const ids = new Set(library.keys());
  for (const friend of party) for (const id of friend.games) ids.add(id);
  return [...ids].flatMap(id => {
    const app = library.get(id);
    const mine = app && !app.owner_account_id && !app.BIsBorrowed?.() && app.BIsOwned?.() !== false;
    let host = mine ? 'You' : undefined;
    const missing = mine ? [] : ['You'];
    for (const friend of party) {
      if (friend.games.has(id)) host ??= friend.name;
      else missing.push(friend.name);
    }
    if (!host) return [];
    const installed = !!app?.local_per_client_data?.installed;
    const everywhere = installed && party.every(f => f.installed?.has(id));
    return [{ id, app, missing, installed, everywhere, host }];
  });
}

export function describe(game: ReturnType<typeof compare>[number], store: StoreGame | undefined, size: number, allowRemote = true) {
  if (store && store.type !== 0) return;
  const categories = new Set([
    ...(store?.categories?.supported_player_categoryids ?? game.app?.store_category ?? game.app?.m_setStoreCategories ?? []),
    ...(store?.categories?.feature_categoryids ?? []),
  ]);
  const coop = categories.has(38);
  const pvp = categories.has(36);
  const remote = allowRemote && categories.has(44);
  if (!coop && !pvp && !remote && !categories.has(1) && !categories.has(9)) return;
  const name = store?.name || game.app?.display_name;
  if (!name) return;
  const text = store?.basic_info?.short_description ?? '';
  const range = text.match(/\b(?:(\d{1,3})\s*(?:-|\u2013|to)\s*|up to\s+)(\d{1,3})[ -]+players?\b/i);
  const maximum = range?.[2] ?? text.match(/\b(\d{1,3})[ -]+player (?:online )?co-?op\b/i)?.[1];
  const fits = maximum ? size >= Number(range?.[1] ?? 1) && size <= Number(maximum) : undefined;
  const capacity = maximum && (range?.[1] ? range[1] + '-' : 'Up to ') + maximum + ' players';
  const offer = store?.best_purchase_option;
  const copy = store?.is_free ? 0 : Number(offer?.final_price_in_cents);
  const cost = !game.missing.length || remote ? 0 : copy * game.missing.length;
  const price = copy === 0 ? 'Free' : offer?.formatted_final_price;
  return { ...game, name, coop, pvp, remote, capacity, fits, price, cost: Number.isFinite(cost) ? cost : Infinity };
}
