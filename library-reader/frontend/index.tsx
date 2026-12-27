import { ConfirmModal, definePlugin, showModal, type AppDetails, type SteamAppOverview } from 'millennium';

type Game = SteamAppOverview & {
  m_setStoreCategories?: Set<number>;
  BIsOwned?(): boolean;
  BIsBorrowed?(): boolean;
  GetStoreTags?(): Set<number>;
};

type Collection = { id: string; displayName: string; bIsDynamic: boolean; apps: Set<number> };
type Request = { op: string; appId: number; friendId: number; action: string; target: string; collection: string };

const client = window as unknown as {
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
  let stopped = false;
  let cancelApproval: (() => void) | undefined;

  async function checkRequests() {
    let pending = false;
    try {
      const { appStore: store, collectionStore: collections, friendStore: friends } = client;
      if (!store?.m_bIsInitialized) return;
      const raw = await backend.beginRead();
      if (!raw || stopped) return;
      pending = true;
      const { op, appId, friendId, action, target, collection } = JSON.parse(raw) as Request;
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
        const approved = await new Promise<boolean>(resolve => {
          const modal = showModal(
            <ConfirmModal strTitle="Library Reader"
              strDescription={`${add ? 'Add' : 'Remove'} ${name} (${appId}) ${add ? 'to' : 'from'} ${destination}?`}
              strOKButtonText={add ? 'Add' : 'Remove'} strCancelButtonText="Cancel"
              onOK={() => resolve(true)} onCancel={() => resolve(false)} onEscKeypress={() => resolve(false)} />
          );
          cancelApproval = () => { resolve(false); modal.Close(); };
          timer = window.setTimeout(cancelApproval, 45000);
        });
        window.clearTimeout(timer);
        cancelApproval = undefined;
        if (!approved || stopped || account !== friends.currentUserSteamID.ConvertTo64BitString()) {
          throw new Error('Change cancelled.');
        }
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
      else console.error('Library request failed', error);
    } finally {
      if (!stopped) timer = window.setTimeout(checkRequests, 1000);
    }
  }

  checkRequests();
  return {
    title: 'Library Reader',
    icon: (
      <svg viewBox="0 0 16 16" fill="currentColor">
        <path d="M1 2h3v12H1zm5 0h3v12H6zm4 1 3-1 3 11-3 1z" />
      </svg>
    ),
    onDismount() {
      stopped = true;
      window.clearTimeout(timer);
      cancelApproval?.();
    },
  };
});
