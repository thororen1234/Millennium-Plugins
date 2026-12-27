import { definePlugin, toaster } from 'millennium';
import { useEffect, useState } from 'react';
import { Reminders } from './reminders';

const client = window as unknown as {
  appStore: { m_bIsInitialized: boolean; allApps: Parameters<Reminders['scan']>[0] };
  friendStore: { currentUserSteamID: { ConvertTo64BitString(): string } };
};

export default definePlugin(() => {
  let account = '';
  let reminders: Reminders | undefined;
  let games: ReturnType<Reminders['scan']> = [];
  const listeners = new Set<() => void>();

  function refresh() {
    const steamId = client.appStore?.m_bIsInitialized && client.friendStore?.currentUserSteamID?.ConvertTo64BitString() || '';
    if (account !== steamId) {
      account = steamId;
      reminders = account ? new Reminders(account) : undefined;
    }
    games = reminders?.scan(client.appStore.allApps, Math.floor(Date.now() / 1000)) ?? [];
    for (const update of listeners) update();
  }

  async function check() {
    refresh();
    const list = reminders;
    if (!list) return;
    const running = games.filter(game => game.tracking && game.running && !game.entry.dismissed);
    if (running.length) {
      await Promise.allSettled(running.map(async game => {
        const session = list.sessions.get(game.id);
        const data = await SteamClient.Apps.GetPlaytime(game.id);
        if (session && data) session.minutes = Math.max(session.minutes, data.nPlaytimeForever || 0);
      }));
      if (reminders !== list) return;
      refresh();
      if (reminders !== list) return;
    }
    list.alert(games, body => {
      toaster.toast({ title: 'Refund Reminder', body, duration: 10000 });
    });
  }

  function Panel() {
    const [, render] = useState(0);
    const [search, setSearch] = useState('');
    const [hidden, setHidden] = useState(false);
    useEffect(() => {
      function update() { render(n => n + 1); }
      listeners.add(update);
      refresh();
      return () => { listeners.delete(update); };
    }, []);

    const list = reminders;
    if (!list) return <div>Waiting for Steam</div>;
    const term = search.trim().toLowerCase();
    const visible = games.filter(game => term ? game.name.toLowerCase().includes(term) || String(game.id) === term
      : game.tracking && Boolean(game.entry.dismissed) === hidden);
    if (term) visible.sort((a, b) => a.name.localeCompare(b.name));
    else visible.sort((a, b) => Number(b.running) - Number(a.running) || a.seconds - b.seconds);
    return <div className="refund-reminder">
      <style>{`
        .refund-reminder { display:grid; gap:10px; color:#dce5ee; font-size:14px; color-scheme:dark; padding:12px }
        .refund-reminder * { min-width:0; box-sizing:border-box }
        .refund-reminder label, .refund-reminder header { display:flex; align-items:center; justify-content:space-between; gap:6px }
        .refund-reminder :is(input,select,button) { font:inherit; color:inherit; background:#26384b; border:1px solid #ffffff26; border-radius:4px; padding:6px }
        .refund-reminder :is(button,select,summary) { cursor:pointer }
        .refund-reminder button:hover { background:#285e86 }
        .refund-reminder :is(small,summary) { color:#b7cadc; font-size:12px }
        .refund-reminder article { display:grid; gap:6px; border:1px solid #ffffff1c; border-radius:6px; background:#192937; padding:10px }
        .refund-reminder strong { overflow-wrap:anywhere }
        .refund-reminder input { width:100% }
        .refund-reminder :is(form,details button) { margin-top:6px }
      `}</style>
      <label>Before two weeks
        <select value={list.hours} onChange={e => {
          list.hours = Number(e.target.value);
          list.save();
          refresh();
        }}>
          {[0, 12, 24, 48, 72].map(h => <option key={h} value={h}>{h ? h + ' h' : 'Off'}</option>)}
        </select>
      </label>
      <label>Before two hours played
        <select value={list.minutes} onChange={e => {
          list.minutes = Number(e.target.value);
          list.save();
          refresh();
        }}>
          {[0, 5, 10, 15, 30].map(m => <option key={m} value={m}>{m ? m + ' min' : 'Off'}</option>)}
        </select>
      </label>
      <small>Estimates only. Library dates and playtime can differ from purchase records.</small>
      {list.storageError && <span role="alert">Could not access saved reminders.</span>}
      <input type="search" placeholder="Find a game to adjust its date" value={search} onChange={e => setSearch(e.target.value)} />
      {!term && <header>
        <strong>{hidden ? 'Dismissed' : 'Tracking'} · {visible.length}</strong>
        <button onClick={() => setHidden(!hidden)}>{hidden ? 'Back' : 'Dismissed'}</button>
      </header>}
      {term && !visible.length && <small>No matching games</small>}
      {visible.slice(0, term ? 20 : visible.length).map(game => {
        const { id, start, entry, tracking, played } = game;
        const date = new Date(start * 1000);
        const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
        return <article key={account + '.' + id}>
          <header>
            <strong>{game.name}</strong>
            {tracking && <button onClick={() => {
              entry.dismissed = !entry.dismissed;
              list.entries[id] = entry;
              list.save();
              refresh();
            }}>{entry.dismissed ? 'Restore' : 'Dismiss'}</button>}
          </header>
          <div>{game.estimated ? '~' : ''}{played} min played · {tracking
            ? Math.ceil(game.seconds / 3600) + ' h to 14 days' : 'Outside tracking window'}</div>
          <details>
            <summary>{entry.start ? 'Custom' : 'Library'} date · {start ? date.toLocaleString() : 'Unknown'}</summary>
            <form key={start} onSubmit={e => {
              e.preventDefault();
              const value = new FormData(e.currentTarget).get('start');
              if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return;
              list.entries[id] = { acquired: entry.acquired, start: Math.floor(Date.parse(value) / 1000) };
              list.save();
              refresh();
            }}>
              <input type="datetime-local" name="start" required aria-label={'Purchase time for ' + game.name}
                defaultValue={start ? local.toISOString().slice(0, 16) : ''} />
              <button type="submit">Save date</button>
            </form>
            {entry.start && <button onClick={() => {
              delete list.entries[id];
              list.save();
              refresh();
            }}>Use library date</button>}
          </details>
        </article>;
      })}
      <button onClick={() => SteamClient.System.OpenInSystemBrowser('https://store.steampowered.com/steam_refunds/')}>Steam refund policy</button>
    </div>;
  }

  void check();
  const timer = window.setInterval(check, 15000);
  return {
    title: 'Refund Reminder',
    icon: <svg viewBox="0 0 16 16" stroke="currentColor" fill="none" strokeWidth="1.5">
      <circle cx="8" cy="8" r="6.5"/><path d="M8 4v4l3 2"/>
    </svg>,
    content: <Panel/>,
    onDismount() {
      window.clearInterval(timer);
      reminders = undefined;
      listeners.clear();
    },
  };
});
