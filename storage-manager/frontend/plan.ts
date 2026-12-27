import type { AppInfo, SteamInstallFolder } from 'millennium';

type Folder = SteamInstallFolder & { nFreeSpace?: number };
type Entry = AppInfo & { nUsedSize?: number; nWorkshopSize?: number; nShaderSize?: number };
type Game = { id: number; name: string; bytes: number; minutes: number; lastPlayed: number; cost: number };
type Choice = { bytes: number; game?: Game; previous?: Choice };

export function inventory(folders: Folder[], store: Window['appStore'], now: number) {
  return folders.filter(folder => folder.bIsMounted).map(folder => {
    const games: Game[] = [];
    const extras = [];
    for (const entry of folder.vecApps as Entry[]) {
      const id = entry.nAppID;
      const app = store.GetAppOverviewByAppID(id);
      const local = app?.local_per_client_data;
      if (!app || app.app_type !== 1 || !local) continue;

      const name = app.display_name || entry.strAppName;
      const workshop = Number(entry.nWorkshopSize ?? entry.strWorkshopSize ?? 0);
      const shaders = entry.nShaderSize ?? 0;
      if (workshop > 0 || (local.installed === false && shaders > 0)) {
        extras.push({ id, name, workshop, shaders, uninstalled: local.installed === false });
      }

      if (!local.installed || (local.display_status >= 1 && local.display_status <= 8)) continue;
      const bytes = Number(entry.nUsedSize ?? entry.strUsedSize) - workshop - shaders;
      if (!Number.isSafeInteger(bytes) || bytes <= 0) continue;

      const minutes = Math.max(0, app.minutes_playtime_forever || 0);
      const lastPlayed = Math.max(entry.rtLastPlayed || 0, app.rt_last_time_played || 0);
      const days = (now - lastPlayed) / 86400;
      const recency = app.minutes_playtime_last_two_weeks || days < 14 ? 16 : days < 90 ? 6 : days < 365 ? 2 : 0;
      const cost = 1 + recency + Math.min(4, Math.floor(Math.log2(1 + minutes / 60)));
      games.push({ id, name, bytes, minutes, lastPlayed, cost });
    }
    games.sort((a, b) => a.cost / a.bytes - b.cost / b.bytes || a.id - b.id);
    extras.sort((a, b) => Number(b.uninstalled) - Number(a.uninstalled) || b.workshop - a.workshop);
    return {
      index: folder.nFolderIndex,
      name: folder.strFolderPath,
      free: Number(folder.nFreeSpace ?? folder.strFreeSpace),
      games,
      extras,
    };
  });
}

export function plan(games: Game[], target: number) {
  if (!Number.isSafeInteger(target) || target <= 0) return { bytes: 0, games: [] };
  const total = games.reduce((sum, game) => sum + game.bytes, 0);
  if (total <= target) return { bytes: total, games };

  const best: Choice[] = [{ bytes: 0 }];
  let limit = Infinity;
  for (const game of games) {
    for (let cost = Math.min(best.length - 1, limit - game.cost); cost >= 0; cost--) {
      const previous = best[cost];
      if (!previous) continue;
      const next = cost + game.cost;
      const bytes = previous.bytes + game.bytes;
      const current = best[next]?.bytes ?? 0;
      if (current >= target) {
        if (bytes < target || bytes >= current) continue;
      } else if (bytes <= current) continue;
      best[next] = { bytes, game, previous };
      if (bytes >= target) limit = next;
    }
  }
  const selected = [];
  for (let choice = best[limit]; choice.game; choice = choice.previous!) selected.push(choice.game);
  return { bytes: best[limit].bytes, games: selected.reverse() };
}
