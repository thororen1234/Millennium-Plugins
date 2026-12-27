import { definePlugin, type SteamAppOverview } from 'millennium';
import { useEffect, useState } from 'react';
import { compare, parse, share, subscriptions } from './compare';

const client = window as unknown as { appStore?: { allApps: SteamAppOverview[]; m_bIsInitialized: boolean } };

function Workshop({ appId }: { appId: number }) {
  const [refresh, reload] = useState(0);
  const [items, setItems] = useState<ReturnType<typeof subscriptions>>();
  const [names, setNames] = useState(new Map<string, string>());
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState('');
  const [text, setText] = useState('');
  const [limit, setLimit] = useState(30);

  useEffect(() => {
    let closed = false;
    setItems(undefined);
    setFailed(false);
    setCopied('');
    setNames(new Map());
    (async () => {
      const list = subscriptions(await SteamClient.Apps.GetSubscribedWorkshopItems(appId));
      if (closed) return;
      setItems(list);
      if (!list.size) return;
      const details = await SteamClient.Apps.GetSubscribedWorkshopItemDetails(appId, [...list.keys()]);
      if (!closed && Array.isArray(details)) {
        setNames(new Map(details.map(item => [item.publishedfileid, item.title])));
      }
    })().catch(() => { if (!closed) setFailed(true); });
    return () => { closed = true; };
  }, [appId, refresh]);

  if (!items && !failed) return <span>Reading subscriptions...</span>;
  const exported = items ? share(appId, items) : '';
  let result;
  let error;
  if (items && text.trim()) {
    try {
      result = compare(items, parse(appId, text));
    } catch (e) {
      error = e instanceof Error ? e.message : 'Invalid list.';
    }
  }
  const rows = result?.differences ?? Array.from(items ?? [], ([id, item]) => ({
    id, label: item.state === 'off' ? 'Disabled' : '',
  }));
  return <>
    <div className="wc-row">
      {items && <strong>{items.size} subscribed</strong>}
      <button onClick={() => reload(refresh + 1)}>Refresh</button>
    </div>
    {!items ? <span role="alert">Steam could not read subscriptions.</span> : <>
      {failed && <small>Item names unavailable</small>}
      <button onClick={async e => {
        try {
          await e.currentTarget.ownerDocument.defaultView!.navigator.clipboard.writeText(exported);
          setCopied('Copied');
        } catch {
          setCopied('Copy manually');
        }
      }}>{copied || 'Copy my list'}</button>
      {copied === 'Copy manually' &&
        <textarea aria-label="My list" readOnly value={exported} onFocus={e => e.target.select()} />}
      <textarea aria-label="Friend's list" placeholder="Paste a friend's list" value={text} onChange={e => {
        setText(e.target.value);
        setLimit(30);
      }} />
      {text && <button onClick={() => { setText(''); setLimit(30); }}>Clear</button>}
      {error && <span role="alert">{error}</span>}
      {result && <>
        <strong>{result.shared} in common · {rows.length} {rows.length === 1 ? 'difference' : 'differences'}</strong>
        {result.unknown > 0 && <small>{result.unknown} with unknown versions</small>}
      </>}
      {!error && <>
        {rows.slice(0, limit).map(({ id, label }) => <button key={id} className="wc-item"
          onClick={() => SteamClient.System.OpenInSystemBrowser('https://steamcommunity.com/sharedfiles/filedetails/?id=' + id)}>
          {names.get(id) || 'Item ' + id}
          {label && <small>{label}</small>}
        </button>)}
        {rows.length > limit && <button onClick={() => setLimit(limit + 30)}>Show more</button>}
      </>}
    </>}
  </>;
}

function Panel() {
  const [game, setGame] = useState<SteamAppOverview>();
  const [search, setSearch] = useState('');
  const [games, setGames] = useState<SteamAppOverview[]>();
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!client.appStore?.m_bIsInitialized) return;
      setGames(client.appStore.allApps.filter(app => app.app_type === 1 && app.display_name)
        .sort((a, b) => b.rt_last_time_played - a.rt_last_time_played));
      window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, []);
  const term = search.trim().toLowerCase();
  const matches = games?.filter(app => app.display_name.toLowerCase().includes(term) || String(app.appid) === term);
  return <div className="wc-panel">
    <style>{`
      .wc-panel { display:grid; gap:8px; padding:12px; font-size:14px; color:#dce5ef }
      .wc-panel > * { min-width:0; overflow-wrap:anywhere }
      .wc-panel .wc-row { display:flex; gap:10px; align-items:center; justify-content:space-between }
      .wc-panel button, .wc-panel input, .wc-panel textarea { color:inherit; font:inherit; padding:8px; border-radius:4px; border:1px solid #ffffff24; background:#16222f }
      .wc-panel textarea { height:60px; resize:vertical }
      .wc-panel button { background:#30475d; cursor:pointer }
      .wc-panel button:hover { background:#25659c }
      .wc-panel .wc-item { text-align:left }
      .wc-panel small { display:block; color:#a3d5fa }
    `}</style>
    {game ? <>
      <div className="wc-row">
        <strong>{game.display_name}</strong>
        <button onClick={() => setGame(undefined)}>Back</button>
      </div>
      <Workshop appId={game.appid} />
    </> : <>
      <input type="search" aria-label="Search library" placeholder="Search library" value={search}
        onChange={e => setSearch(e.target.value)} />
      {!matches ? 'Waiting for Steam' : matches.length ? matches.slice(0, 30).map(app =>
        <button key={app.appid} className="wc-item" onClick={() => setGame(app)}>{app.display_name}</button>
      ) : 'No matches'}
    </>}
  </div>;
}

export default definePlugin(() => ({
  title: 'Workshop Compare',
  icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path d="M1 5h13m-4-4 4 4-4 4M15 11H2m4 4-4-4 4-4"/>
  </svg>,
  content: <Panel />,
}));
