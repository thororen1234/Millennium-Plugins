import { definePlugin, type SteamAppOverview } from 'millennium';

const gameType = 1;

export default definePlugin(() => {
  let timer: number;
  let stopped = false;

  async function checkRequests() {
    try {
      const store = window.appStore as typeof window.appStore & {
        m_bIsInitialized: boolean;
        allApps: SteamAppOverview[];
      };
      if (!store?.m_bIsInitialized || !(await backend.beginRead()) || stopped) return;

      const games = store.allApps
        .filter(app => app.app_type === gameType)
        .map(app => ({
          appId: app.appid,
          name: app.display_name,
          installed: !!app.local_per_client_data?.installed,
          playtimeMinutes: app.minutes_playtime_forever,
          lastPlayed: app.rt_last_time_played || null,
        }));

      await backend.finishRead(JSON.stringify(games));
    } catch (error) {
      console.error('Library request failed', error);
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
    },
  };
});
