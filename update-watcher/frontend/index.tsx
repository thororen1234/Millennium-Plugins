import { Button, definePlugin, Field, PanelSection, TextField, type SteamAppOverview } from 'millennium';
import { useEffect, useState } from 'react';
import { buildStatus, Watcher } from './watcher';

const client = window as unknown as Window & {
  appStore: { m_bIsInitialized: boolean; allApps: SteamAppOverview[] };
  friendStore: { currentUserSteamID: { ConvertTo64BitString(): string } };
};

function date(seconds: number) {
  return new Date(seconds * 1000).toLocaleDateString();
}

export default definePlugin(() => {
  let account = '';
  let watcher: Watcher | undefined;
  const listeners = new Set<() => void>();

  function notify() {
    for (const update of listeners) update();
  }

  const timer = window.setInterval(() => {
    const steamId = client.friendStore?.currentUserSteamID?.ConvertTo64BitString() ?? '';
    if (account !== steamId || !client.appStore?.m_bIsInitialized) {
      watcher?.dispose();
      account = steamId;
      watcher = undefined;
      notify();
    }
    if (!steamId || !client.appStore?.m_bIsInitialized) return;
    if (!watcher) {
      watcher = new Watcher(steamId, notify);
      notify();
    }
    void watcher.check();
  }, 1000);

  function Panel() {
    const [query, search] = useState('');
    const [, render] = useState(0);
    useEffect(() => {
      function update() { render(n => n + 1); }
      listeners.add(update);
      return () => {
        listeners.delete(update);
        if (!listeners.size) watcher?.select(0);
      };
    }, []);

    const list = watcher;
    if (!list) return <Field label="Waiting for Steam" />;
    const store = client.appStore;
    const id = list.selected;
    const game = list.games.get(id);
    const term = query.trim().toLowerCase();
    const warning = list.storageError && <Field label="Watch list storage unavailable" />;

    if (!game) {
      const ids = term ? store.allApps.filter(a => a.app_type === 1 &&
        (a.display_name.toLowerCase().includes(term) || String(a.appid) === term)).map(a => a.appid)
        : Array.from(list.watched);
      return <PanelSection title={term ? 'Library' : 'Watching'}>
        {warning}
        <TextField label="Search library" value={query} onChange={e => search(e.target.value)} />
        {!ids.length && <Field label={term ? 'No matches' : 'No watched games'} />}
        {ids.slice(0, term ? 30 : ids.length).map(id => {
          const app = store.GetAppOverviewByAppID(id);
          const entry = list.games.get(id);
          const since = app?.rt_last_time_played || 0;
          const count = entry?.feed?.notes.filter(n => n.date > since).length;
          const more = (entry?.feed?.oldest ?? 0) > since;
          return <Field key={id} label={app?.display_name || String(id)} onClick={() => list.select(id)}
            description={entry && (entry.failed ? 'News unavailable' : count == null ? 'Checking' :
              `${count}${more ? '+' : ''} patch ${count === 1 && !more ? 'note' : 'notes'}${since ? ' since last played' : ''}`)}>
            {entry && <span style={{ color: '#66c0f4' }}>★</span>}
          </Field>;
        })}
        {term && ids.length > 30 && <Field label={`Showing 30 of ${ids.length} matches`} />}
      </PanelSection>;
    }

    const app = store.GetAppOverviewByAppID(id);
    const since = app?.rt_last_time_played || 0;
    const notes = game.feed?.notes.filter(n => n.date > since);
    return <>
      <PanelSection title={app?.display_name || String(id)}>
        {warning}
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={() => list.select(0)}>Back</Button>
          <Button onClick={() => list.toggle(id)}>{list.watched.has(id) ? 'Unwatch' : 'Watch'}</Button>
        </div>
        <Field label="Installed build" description={app?.local_per_client_data?.installed ?
          String(game.installed || 'Unknown') : 'Not installed'} />
      </PanelSection>
      <PanelSection title={since ? 'Since ' + date(since) : 'Recent patch notes'}>
        {game.failed && <Button onClick={() => { game.retryAt = 0; void list.check(); }}>Retry Steam news</Button>}
        {!notes && !game.failed && <Field label="Checking Steam news" />}
        {notes?.length === 0 && <Field label="No patch notes found" />}
        {notes?.map(note => <Field key={note.gid} label={note.title} description={date(note.date)}
          childrenLayout="below" onClick={() => SteamClient.System.OpenInSystemBrowser(
            'https://store.steampowered.com/news/externalpost/steam_community_announcements/' + note.gid
          )}>
          <div style={{ overflowWrap: 'anywhere', fontSize: 13 }}>
            {note.contents.replace(/\{STEAM_CLAN_IMAGE\}\/\S+/g, '').trim().slice(0, 240)}
          </div>
        </Field>)}
        {game.feed && game.feed.oldest > since && <Field label={'Feed starts ' + date(game.feed.oldest)} />}
      </PanelSection>
      {!!game.builds.length && <PanelSection title="Build history">
        {game.builds.map((build, i) => <Field key={i} label={'Build ' + build.id}
          description={[date(build.date), buildStatus(game, build.date)].filter(Boolean).join(' · ')} />)}
      </PanelSection>}
    </>;
  }

  return {
    title: 'Update Watcher',
    icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M2 8a6 6 0 1 1 2 4.5M2 3v5h5M8 4v4l3 2" />
    </svg>,
    content: <Panel />,
    onDismount() {
      window.clearInterval(timer);
      watcher?.dispose();
      listeners.clear();
    },
  };
});
