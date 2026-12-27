import { definePlugin, type SteamAppOverview } from 'millennium';
import { useEffect, useMemo, useState } from 'react';
import { checklist, groups, type Details, type Tests } from './checklist';

const client = window as unknown as Window & {
  appStore: { m_bIsInitialized: boolean; allApps: SteamAppOverview[] };
  friendStore?: { currentUserSteamID?: { ConvertTo64BitString(): string } };
};

function currentAccount() {
  return client.friendStore?.currentUserSteamID?.ConvertTo64BitString() || client.App?.m_CurrentUser?.strSteamID;
}

function OfflineReady() {
  const [apps, setApps] = useState<SteamAppOverview[]>();
  const [account, setAccount] = useState('');
  const [tests, setTests] = useState<Tests>({});
  const [details, setDetails] = useState<Record<number, Details>>({});
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState(-1);
  const [limit, setLimit] = useState(20);
  const [selected, select] = useState(0);

  function refresh() {
    const id = currentAccount();
    setAccount(id || '');
    setApps(client.appStore?.m_bIsInitialized ? [...client.appStore.allApps] : undefined);
    setDetails({});
    setTests({});
    setError('');
    select(0);
    if (!id) return;
    try {
      const saved = JSON.parse(localStorage.getItem('com.thororen.offline-ready.' + id) ?? '{}');
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) setTests(saved);
    } catch {
      setError('Could not read saved tests.');
    }
  }

  useEffect(refresh, []);
  useEffect(() => {
    if (!apps) return;
    const ids = apps.filter(a => a.app_type === 1 && a.local_per_client_data?.installed &&
      (tests[a.appid] || a.appid === selected)).map(a => a.appid);
    let active = true;
    const subscriptions = ids.map(id => SteamClient.Apps.RegisterForAppDetails(id, info => {
      if (active && info) setDetails(prev => ({ ...prev, [id]: info }));
    }));
    return () => {
      active = false;
      for (const subscription of subscriptions) subscription.unregister();
    };
  }, [apps, selected, tests]);

  const games = useMemo(() => checklist(apps ?? [], tests, details), [apps, tests, details]);
  const term = query.trim().toLowerCase();
  const matches = games.filter(g => (group === -1 || group === g.group) && g.name.toLowerCase().includes(term));
  const offline = client.App?.m_CurrentUser?.bIsOfflineMode;

  return (
    <div className="offline-ready">
      <style>{`
        .offline-ready { display:grid; gap:10px; color:#dce5ee; color-scheme:dark; font-size:14px }
        .offline-ready :is(header,section) { display:flex; flex-wrap:wrap; align-items:center; gap:8px }
        .offline-ready header strong { flex:1 }
        .offline-ready :is(button,select,input) { min-width:0; padding:7px 10px; border:1px solid #ffffff21; border-radius:5px; background:#26394b; font:inherit; color:inherit }
        .offline-ready :is(button,select) { cursor:pointer }
        .offline-ready button:hover { background:#315a7f }
        .offline-ready article { display:grid; border-bottom:1px solid #ffffff19; padding-bottom:8px }
        .offline-ready article > button { text-align:left; overflow-wrap:anywhere; border:none; background:transparent }
        .offline-ready small { display:block; margin-top:3px; color:#acbfd1; font-size:13px }
        .offline-ready section { padding:4px 10px }
        .offline-ready section small { width:100% }
      `}</style>
      <header>
        <strong>{offline === undefined ? 'Steam mode unknown' : offline ? 'Steam Offline Mode' : 'Steam Online Mode'}</strong>
        <button onClick={refresh}>Refresh</button>
      </header>
      <small>Launch online first. Test offline before leaving, especially with third-party launchers.</small>
      {error && <span role="alert">{error}</span>}
      {!apps ? 'Refresh when Steam loads your library.' : <>
        <select aria-label="Checklist" value={group} onChange={e => {
          setGroup(Number(e.target.value));
          setLimit(20);
          select(0);
        }}>
          <option value={-1}>All installed ({games.length})</option>
          {groups.map((name, i) => <option key={name} value={i}>{name} ({games.filter(g => g.group === i).length})</option>)}
        </select>
        <input type="search" placeholder="Find a game" value={query} onChange={e => {
          setQuery(e.target.value);
          setLimit(20);
        }} />
        {!matches.length && <small>No matching games</small>}
        {matches.slice(0, limit).map(game => (
          <article key={game.id}>
            <button aria-expanded={selected === game.id} onClick={() => select(selected === game.id ? 0 : game.id)}>
              <strong>{game.name}</strong>
              <small>{game.reason}</small>
            </button>
            {selected === game.id && <section>
              {!game.tested && <small>{game.build ? 'Build ' + game.build : 'Build unavailable'}</small>}
              {!account ? <small>Steam account unavailable</small> :
                (game.canTest || !!tests[game.id]) &&
                  <button onClick={() => {
                    if (currentAccount() !== account) return refresh();
                    const next = { ...tests };
                    if (game.canTest) next[game.id] = game.build;
                    else delete next[game.id];
                    try {
                      localStorage.setItem('com.thororen.offline-ready.' + account, JSON.stringify(next));
                      setTests(next);
                      setError('');
                    } catch {
                      setError('Could not save test results.');
                    }
                  }}>{game.canTest ? 'I tested this build offline' : 'Clear test'}</button>}
            </section>}
          </article>
        ))}
        {matches.length > limit && <button onClick={() => setLimit(limit + 20)}>Show more</button>}
      </>}
    </div>
  );
}

export default definePlugin(() => ({
  title: 'Offline Ready',
  icon: <svg viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeWidth="1.6">
    <rect x="2" y="2" width="16" height="16" rx="3" />
    <path d="m5 10 3 3 7-7" />
  </svg>,
  content: <OfflineReady />,
}));
