import { ConfirmModal, definePlugin, showModal, toaster, type AppDetails, type SteamAppOverview } from 'millennium';

type Game = SteamAppOverview & {
  m_setStoreCategories?: Set<number>;
  BIsOwned?(): boolean;
  BIsBorrowed?(): boolean;
  GetStoreTags?(): Set<number>;
};

type Collection = { id: string; displayName: string; bIsDynamic: boolean; apps: Set<number> };
type Request = { op: string; appId: number; friendId: number; action: string; target: string; collection: string; giftId: string };
type Gift = { giftId: string; title?: string; from: string; profile?: string; note: string; image: string | null };
type SavedGift = Gift & { firstSeenAt: number; claimedAt?: number };
type Watch = { appId: number; cc: string; maxPrice?: number; minDiscount?: number };
type Offer = {
  appid: number; name: string; success: number; is_free?: boolean;
  best_purchase_option?: { final_price_in_cents: string; formatted_final_price: string; discount_pct?: number };
};

const client = window as unknown as {
  SteamClient?: { Apps?: { RegisterForShowPendingGiftsDialog?(callback: () => void): { unregister(): void } } };
  appStore: {
    m_bIsInitialized: boolean;
    allApps: Game[];
    GetAppOverviewByAppID(id: number): Game | undefined;
    GetLocalizationForStoreTag?(id: number): string | undefined;
  };
  appDetailsStore: { RequestAppDetails(id: number): Promise<AppDetails> };
  appAchievementProgressCache?: {
    m_achievementProgress?: { mapCache: Map<number, { unlocked: number; total: number }> };
  };
  collectionStore?: {
    collectionsFromStorage: Map<string, Collection>;
    BIsSystemCollectionId(id: string): boolean;
    BIsFavorite(id: number): boolean;
    BIsHidden(id: number): boolean;
    AddOrRemoveApp(ids: number[], add: boolean, id: string): void;
  };
  friendStore: {
    currentUserSteamID: { ConvertTo64BitString(): string };
    allFriends: { persona: { GetAccountID(): number }; display_name: string }[];
    FetchOwnedGames(id: number): Promise<{ bAccessDenied: boolean; setApps: Set<number> } | undefined>;
  };
  steamAjaxRequest: {
    get<T>(url: string, options: { timeout: number }): Promise<T>;
    post(url: string, data: URLSearchParams, options: { timeout: number }): Promise<{ success: boolean | number }>;
  };
};

export default definePlugin(() => {
  let timer: number;
  let saleTimer: number;
  let stopped = false;
  let cancelApproval: (() => void) | undefined;
  let nextGiftCheck = Date.now() + 10000;
  let lastGiftCount = 0;
  const giftDialog = client.SteamClient?.Apps?.RegisterForShowPendingGiftsDialog?.(() => { nextGiftCheck = 0; });

  async function giftHistory(account: string): Promise<SavedGift[]> {
    const raw = await backend.giftHistory(account);
    const error = new Error('Could not read saved gifts. Check the Library Reader data folder.');
    let history;
    try {
      history = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      throw error;
    }
    if (!Array.isArray(history) || history.some(g => typeof g?.giftId !== 'string' || typeof g.from !== 'string')) throw error;
    return history;
  }

  async function checkSales() {
    try {
      const raw = await backend.saleWatches();
      const watches: Watch[] = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const key = 'com.thororen.library-reader.matches';
      const matched = new Set<string>(JSON.parse(localStorage.getItem(key) ?? '[]'));
      const active = watches.filter(w => Number.isSafeInteger(w.appId) && w.appId > 0 && /^[A-Z]{2}$/.test(w.cc))
        .map(w => ({ ...w, id: JSON.stringify([w.cc, w.appId, w.maxPrice, w.minDiscount]) }));
      for (const id of matched) if (!active.some(w => w.id === id)) matched.delete(id);
      for (const cc of new Set(active.map(w => w.cc))) {
        const apps = active.filter(w => w.cc === cc);
        for (let i = 0; i < apps.length && !stopped; i += 50) {
          const batch = apps.slice(i, i + 50);
          const params = new URLSearchParams({ input_json: JSON.stringify({
            ids: batch.map(w => ({ appid: w.appId })),
            context: { country_code: cc, language: 'english' }, data_request: {},
          }) });
          const result = await client.steamAjaxRequest.get<{ response: { store_items: Offer[] } }>(
            'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?' + params, { timeout: 10000 })
            .catch(() => null);
          if (stopped) return;
          for (const app of result?.response?.store_items ?? []) {
            const watch = batch.find(w => w.appId === app.appid);
            const price = app.best_purchase_option;
            const amount = app.is_free ? 0 : Number(price?.final_price_in_cents ?? NaN) / 100;
            if (!watch || app.success !== 1 || !Number.isFinite(amount)) continue;
            const { id, maxPrice, minDiscount } = watch;
            const discount = price?.discount_pct ?? 0;
            if (amount > (maxPrice ?? Infinity) || discount < (minDiscount ?? 0)) matched.delete(id);
            else if (!matched.has(id)) {
              const label = app.is_free ? 'Free' : price?.formatted_final_price;
              toaster.toast({ title: app.name, body: `${label} (${cc})${discount ? ' - ' + discount + '% off' : ''}`, duration: 10000 });
              matched.add(id);
            }
          }
        }
      }
      localStorage.setItem(key, JSON.stringify([...matched]));
    } catch (error) {
      console.error('Could not check Steam prices', error);
    } finally {
      if (!stopped) saleTimer = window.setTimeout(checkSales, 3600000);
    }
  }

  async function confirmChange(description: string, button: string, account: string) {
    if (stopped || account !== client.friendStore.currentUserSteamID.ConvertTo64BitString()) throw new Error('Change cancelled.');
    const approved = await new Promise<boolean>(resolve => {
      const modal = showModal(
        <ConfirmModal strTitle="Library Reader" strDescription={description}
          strOKButtonText={button} strCancelButtonText="Cancel"
          onOK={() => resolve(true)} onCancel={() => resolve(false)} onEscKeypress={() => resolve(false)} />
      );
      cancelApproval = () => { resolve(false); modal.Close(); };
      timer = window.setTimeout(cancelApproval, 45000);
    });
    window.clearTimeout(timer);
    cancelApproval = undefined;
    if (!approved || stopped || account !== client.friendStore.currentUserSteamID.ConvertTo64BitString()) {
      throw new Error('Change cancelled.');
    }
  }

  async function checkRequests() {
    let pending = false;
    try {
      const { appStore: store, collectionStore: collections, friendStore: friends } = client;
      if (!store?.m_bIsInitialized) return;
      const raw = await backend.beginRead();
      if (stopped) return;
      pending = !!raw;
      if (!pending) {
        const count = window.App?.m_CurrentUser?.NotificationCounts?.gifts ?? 0;
        if (count > lastGiftCount) nextGiftCheck = 0;
        lastGiftCount = count;
        if (Date.now() < nextGiftCheck || !friends?.currentUserSteamID || window.App?.m_CurrentUser?.bIsOfflineMode) return;
        nextGiftCheck = Date.now() + 300000;
      }
      const request = raw || { op: 'gifts' };
      const { op, appId, friendId, action, target, collection, giftId } = (typeof request === 'string' ? JSON.parse(request) : request) as Request;
      const validId = Number.isSafeInteger(appId) && appId > 0 && appId <= 0xffffffff;
      const custom = [...(collections?.collectionsFromStorage?.values() ?? [])]
        .filter(c => !['favorite', 'hidden'].includes(c.id) && !collections?.BIsSystemCollectionId(c.id));
      const storeUrl = 'https://store.steampowered.com';
      let data: unknown;
      if (op === 'library') {
        data = store.allApps.filter(app => app.app_type === 1).map(app => {
          const progress = client.appAchievementProgressCache?.m_achievementProgress?.mapCache.get(app.appid);
          const tagIds = [...(app.GetStoreTags?.() ?? app.store_tag ?? [])];
          return {
            appId: app.appid,
            name: app.display_name,
            installed: !!app.local_per_client_data?.installed,
            playtimeMinutes: app.minutes_playtime_forever,
            recentMinutes: app.minutes_playtime_last_two_weeks ?? 0,
            lastPlayed: app.rt_last_time_played || null,
            addedAt: app.rt_purchased_time || null,
            ownership: app.BIsBorrowed?.() || app.owner_account_id ? 'shared' : app.BIsOwned?.() ? 'owned' : 'unknown',
            favorite: !!collections?.BIsFavorite(app.appid),
            hidden: !!collections?.BIsHidden(app.appid),
            collections: custom.filter(c => c.apps.has(app.appid)).map(c => c.displayName),
            tagIds,
            tags: tagIds.map(id => store.GetLocalizationForStoreTag?.(id) ?? String(id)),
            categories: [...(app.m_setStoreCategories ?? app.store_category ?? [])],
            completion: progress?.total ? Math.round(progress.unlocked * 100 / progress.total) : null,
          };
        });
      } else if (op === 'collections') {
        data = custom.map(c => ({ id: c.id, name: c.displayName, dynamic: c.bIsDynamic, count: c.apps.size }));
      } else if (op === 'friends' || op === 'common') {
        const list = friends.allFriends.map(f => ({ friendId: f.persona.GetAccountID(), name: f.display_name }));
        if (op === 'friends') data = list;
        else {
          if (!list.some(f => f.friendId === friendId)) throw new Error('Select a current Steam friend.');
          const owned = await friends.FetchOwnedGames(friendId);
          if (!owned || owned.bAccessDenied) throw new Error("Steam did not share this friend's library.");
          data = store.allApps.filter(a => a.app_type === 1 && owned.setApps.has(a.appid)
            && a.owner_account_id !== friendId).map(a => a.appid);
        }
      } else if (op === 'achievements' && validId) {
        const result = await SteamClient.Apps.GetMyAchievementsForApp(String(appId));
        if (result.result !== 1) throw new Error('Steam could not load achievements.');
        data = result.data.rgAchievements.map(a => ({
          id: a.strID, name: a.strName, description: a.strDescription, unlocked: a.bAchieved,
          unlockedAt: a.rtUnlocked || null, globalPercent: a.flAchieved,
        }));
      } else if (op === 'dlc' && validId) {
        if (!store.GetAppOverviewByAppID(appId)) throw new Error('Choose a game in your library.');
        const details = await client.appDetailsStore.RequestAppDetails(appId);
        data = details.vecDLC.map(d => d.unAppID);
      } else if (op === 'wishlist' || op === 'ownership') {
        const account = await client.steamAjaxRequest.get<{ rgWishlist?: number[]; rgOwnedApps?: number[] }>(
          storeUrl + '/dynamicstore/userdata/?t=' + Date.now(), { timeout: 10000 });
        if (!account.rgOwnedApps?.length && !account.rgWishlist?.length && store.allApps.some(a => a.BIsOwned?.() && !a.BIsBorrowed?.())) {
          throw new Error('Steam Store returned an empty account. Open the Store and check that you are signed in.');
        }
        if (op === 'ownership') {
          if (!Array.isArray(account.rgOwnedApps)) throw new Error('Steam did not return account ownership.');
          data = account.rgOwnedApps;
        } else {
          if (!Array.isArray(account.rgWishlist)) throw new Error('Steam did not return your wishlist.');
          data = { ids: account.rgWishlist, steamId: friends.currentUserSteamID.ConvertTo64BitString() };
        }
      } else if (op === 'gift-history') {
        const account = friends.currentUserSteamID.ConvertTo64BitString();
        data = await giftHistory(account);
        if (account !== friends.currentUserSteamID.ConvertTo64BitString()) throw new Error('Steam account changed.');
      } else if (op === 'gifts' || (op === 'claim' && typeof giftId === 'string' && /^[1-9][0-9]{0,19}$/.test(giftId))) {
        const account = friends.currentUserSteamID.ConvertTo64BitString();
        const community = 'https://steamcommunity.com';
        const page = await client.steamAjaxRequest.get<string>(
          community + '/my/inventory/?l=english&t=' + Date.now(), { timeout: pending ? 10000 : 6000 });
        if (stopped || account !== friends.currentUserSteamID.ConvertTo64BitString()) throw new Error('Steam account changed.');
        const template = document.createElement('template');
        template.innerHTML = page;
        const tab = template.content.querySelector('#tabcontent_pendinggifts');
        if (!tab || page.match(/\bg_steamID\s*=\s*["'](\d+)["']/)?.[1] !== account) {
          throw new Error('Open your Steam Community inventory and check that you are signed in.');
        }
        const gifts: Gift[] = [];
        for (const item of tab.querySelectorAll('.pending_gift')) {
          const id = item.id.match(/^pending_gift_([1-9][0-9]{0,19})$/)?.[1];
          if (!id || item.matches('.pending_wallet_gift') || item.querySelector('.pending_giftcard_leftcol')) continue;
          const details = item.querySelector('.pending_gift_leftcol') ?? item;
          const icon = details.querySelector('.item_desc_icon img');
          const src = icon?.getAttribute('src') ?? '';
          const href = details.querySelector('a[href*="/app/"]')?.getAttribute('href');
          const app = href?.match(/\/app\/(\d+)/)?.[1] ?? src.match(/\/steam\/apps\/(\d+)\//)?.[1];
          const image = app ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${app}/header.jpg`
            : /^https:\/\/[a-z0-9.-]+\.steamstatic\.com\/[\w./%-]+$/i.test(src) ? src : null;
          const title = details.querySelector('.item_desc_name, .hover_item_name, h1, h2, h3, h4')?.textContent?.trim()
            || details.querySelector('a[href*="/app/"], a[href*="/sub/"]')?.textContent?.trim()
            || icon?.getAttribute('alt') || item.querySelector('.content b')?.textContent?.trim();
          const signature = item.querySelector('.signature_line');
          const from = signature?.querySelector('a:not(.playerAvatar):not(.playerAvatar a)')?.textContent?.trim()
            || signature?.textContent?.trim() || 'Unknown';
          const profile = signature?.querySelector('a[href*="/profiles/"], a[href*="/id/"]')?.getAttribute('href')
            ?.match(/^https:\/\/steamcommunity\.com\/(?:profiles\/\d+|id\/[\w-]+)\/?$/)?.[0];
          const note = [...item.querySelectorAll('.gift_msg_body')].map(message => {
            message.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
            return message.textContent?.trim();
          }).join('\n');
          gifts.push({ giftId: id, title, from, profile, note, image });
        }
        const history = gifts.length ? await giftHistory(account) : [];
        const before = JSON.stringify(history);
        const saved = new Map(history.map(g => [g.giftId, g]));
        const firstSeenAt = Math.floor(Date.now() / 1000);
        for (const gift of gifts) {
          const previous = saved.get(gift.giftId);
          if (previous) {
            if (previous.from === 'Unknown') previous.from = gift.from;
            previous.profile ||= gift.profile;
            previous.note ||= gift.note;
            previous.title ||= gift.title;
            previous.image ||= gift.image;
          } else {
            const entry = { ...gift, firstSeenAt };
            saved.set(gift.giftId, entry);
            history.unshift(entry);
          }
        }
        const updated = JSON.stringify(history);
        if (before !== updated && !await backend.saveGiftHistory(account, updated)) {
          throw new Error('Could not save gifts. Check the Library Reader data folder.');
        }
        if (!pending) return;
        if (account !== friends.currentUserSteamID.ConvertTo64BitString()) throw new Error('Steam account changed.');
        if (op === 'gifts') data = gifts;
        else {
          const gift = gifts.find(g => g.giftId === giftId);
          if (!gift?.title) throw new Error('Could not verify this pending gift. Check your Steam inventory.');
          const sessionid = page.match(/\bg_sessionID\s*=\s*["']([a-zA-Z0-9]+)["']/)?.[1];
          if (!sessionid) throw new Error('Steam Community session unavailable. Open your inventory and retry.');
          await confirmChange(`Add ${gift.title} from ${gift.from} to your library?\nGift ${giftId}`, 'Claim', account);
          const result = await client.steamAjaxRequest.post(community + '/gifts/' + giftId + '/acceptunpack',
            new URLSearchParams({ sessionid }), { timeout: 10000 }).catch(() => null);
          if (Number(result?.success) !== 1) throw new Error('Steam did not confirm the gift. Check your inventory.');
          data = { ...gift, claimed: true };
          saved.get(giftId)!.claimedAt = Math.floor(Date.now() / 1000);
          if (!await backend.saveGiftHistory(account, JSON.stringify(history)).catch(() => false)) {
            console.error('Gift claimed. Could not save the claim time.');
          }
        }
      } else if (op === 'edit' && validId && ['add', 'remove'].includes(action)) {
        const add = action === 'add';
        const item = custom.find(c => c.id === collection && !c.bIsDynamic);
        const app = store.GetAppOverviewByAppID(appId);
        let name = app?.display_name;
        const destination = target === 'collection' ? item?.displayName : target;
        if (target === 'wishlist') {
          const details = await client.steamAjaxRequest.get<Record<string, { data?: { name: string } }>>(
            storeUrl + '/api/appdetails?appids=' + appId, { timeout: 8000 });
          name = details[appId]?.data?.name;
        } else if (!app || !collections || !['favorite', 'hidden', 'collection'].includes(target)) {
          throw new Error('Select a library game and an editable collection.');
        }
        if (!name || !destination || stopped) throw new Error('Steam could not verify this change.');
        const account = friends.currentUserSteamID.ConvertTo64BitString();
        await confirmChange(`${add ? 'Add' : 'Remove'} ${name} (${appId}) ${add ? 'to' : 'from'} ${destination}?`,
          add ? 'Add' : 'Remove', account);
        if (target === 'wishlist') {
          const sessionid = document.cookie.match(/(?:^|;\s*)sessionid=([^;]+)/)?.[1];
          if (!sessionid) throw new Error('Steam Store session unavailable. Open the Store and retry.');
          const result = await client.steamAjaxRequest.post(
            storeUrl + '/api/' + (add ? 'addtowishlist' : 'removefromwishlist'),
            new URLSearchParams({ appid: String(appId), sessionid }), { timeout: 10000 });
          if (Number(result.success) !== 1) throw new Error('Steam declined the wishlist change.');
        } else {
          if (target === 'collection' && collections?.collectionsFromStorage.get(collection) !== item) {
            throw new Error('The collection changed. Try again.');
          }
          collections!.AddOrRemoveApp([appId], add, target === 'collection' ? collection : target);
        }
        data = { appId, action, destination, submitted: true };
      } else throw new Error('Invalid Library Reader request.');
      await backend.finishRead(JSON.stringify(op === 'library' ? data : { op, data }));
    } catch (error) {
      if (pending) await backend.finishRead(JSON.stringify({ error: error instanceof Error ? error.message : 'Steam request failed.' }));
      else console.error('Library request failed', error instanceof Error ? error.message : 'Steam request failed.');
    } finally {
      if (!stopped) timer = window.setTimeout(checkRequests, 1000);
    }
  }

  checkRequests();
  saleTimer = window.setTimeout(checkSales, 10000);
  return {
    title: 'Library Reader',
    icon: (
      <svg viewBox="0 0 16 16" fill="currentColor">
        <path d="M1 2h3v12H1zm5 0h3v12H6zm4 1 3-1 3 11-3 1z" />
      </svg>
    ),
    onDismount() {
      stopped = true;
      giftDialog?.unregister();
      window.clearTimeout(saleTimer);
      window.clearTimeout(timer);
      cancelApproval?.();
    },
  };
});
