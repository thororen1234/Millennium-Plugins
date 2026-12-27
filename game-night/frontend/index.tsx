import { useEffect, useMemo, useRef, useState } from 'react';
import { definePlugin, type SteamAppOverview } from 'millennium';
import { compare, describe, type Friend, type StoreGame } from './matches';

const client = window as unknown as {
  appStore: { m_bIsInitialized: boolean; allApps: SteamAppOverview[] };
  friendStore: {
    allFriends: { persona: { GetAccountID(): number }; display_name: string }[];
    FetchOwnedGames(id: number): Promise<{ bAccessDenied: boolean; setApps: Set<number> } | undefined>;
  };
};

function GameNight() {
  const [selected, setSelected] = useState<Friend[]>([]);
  const [search, setSearch] = useState('');
  const [sharing, setSharing] = useState(false);
  const [games, setGames] = useState<ReturnType<typeof compare>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scope, setScope] = useState('All own');
  const [mode, setMode] = useState('All modes');
  const [install, setInstall] = useState('Any install');
  const [fits, setFits] = useState(false);
  const [limit, setLimit] = useState(20);
  const [store, setStore] = useState(new Map<number, StoreGame | undefined>());
  const [pick, setPick] = useState<number>();
  const active = useRef(true);
  const stop = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; stop.current = true; };
  }, []);

  const friends = (client.friendStore?.allFriends ?? [])
    .map(f => ({ id: f.persona.GetAccountID(), name: f.display_name || String(f.persona.GetAccountID()) }))
    .filter(f => !selected.some(s => s.id === f.id) && f.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const pool = useMemo(() => games?.filter(g => {
    if (scope === 'All own') return !g.missing.length;
    if (scope === 'One missing') return g.missing.length === 1;
    if (scope === 'Group cost') return g.missing.length > 0;
    const categories = g.app?.store_category ?? g.app?.m_setStoreCategories;
    return !categories || new Set(categories).has(44) || store.get(g.id)?.categories?.feature_categoryids?.includes(44);
  }) ?? [], [games, scope, store]);
  const pending = pool.filter(g => !store.has(g.id));
  const results = useMemo(() => pool.map(g => describe(g, store.get(g.id), selected.length + 1, mode === 'All modes'))
    .filter(g => g && (!fits || g.fits)
      && (mode !== 'Online co-op' || g.coop) && (mode !== 'Online PvP' || g.pvp)
      && (scope !== 'Remote Play' || g.remote)
      && (install !== 'On this PC' || g.installed) && (install !== 'Everyone' || g.everywhere))
    .filter(g => g !== undefined)
    .sort((a, b) => a.cost - b.cost || Number(b.everywhere) - Number(a.everywhere)
      || Number(b.installed) - Number(a.installed) || a.name.localeCompare(b.name)),
  [pool, store, selected.length, mode, install, fits, scope]);
  const chosen = results.find(g => g.id === pick);
  const visible = chosen ? [chosen] : results.slice(0, limit);

  async function checkStore(count: number) {
    setBusy(true);
    setError('');
    stop.current = false;
    const checked = new Map(store);
    try {
      for (let offset = 0; offset < count; offset += 50) {
        if (offset) await new Promise(resolve => window.setTimeout(resolve, 1000));
        if (stop.current) break;
        const ids = pending.slice(offset, offset + 50).map(g => g.id);
        const raw = await backend.storeGames(ids.join(','));
        const items: StoreGame[] = JSON.parse(raw).response?.store_items;
        if (!Array.isArray(items) || !items.length) throw new Error();
        for (const id of ids) checked.set(id, items.find(item => item.appid === id && item.success === 1));
        setStore(new Map(checked));
      }
    } catch {
      setError('Steam store data unavailable. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="game-night">
      <style>{`
        .game-night { display:grid; gap:10px; padding:12px; color:#dde6ed; font-size:14px; min-width:0 }
        .game-night * { box-sizing:border-box; min-width:0 }
        .game-night .row { display:flex; gap:6px; flex-wrap:wrap; align-items:center }
        .game-night input:not([type=checkbox]), .game-night textarea { width:100%; background:#151e27; color:white; padding:8px; border:1px solid #526477; border-radius:4px }
        .game-night button, .game-night select { flex:auto; font:inherit; color:white; background:#364a5e; border:none; padding:7px; border-radius:4px; cursor:pointer }
        .game-night button:hover, .game-night button[aria-pressed=true], .game-night button.primary { background:#176a9e }
        .game-night button:disabled { opacity:.55; cursor:default }
        .game-night label { display:flex; align-items:center; gap:4px }
        .game-night .list { display:grid; gap:5px; max-height:145px; overflow:auto }
        .game-night .list button { text-align:left; overflow-wrap:anywhere }
        .game-night small { color:#acbfce; font-size:12px }
        .game-night a { color:#77ceff; font-weight:600; overflow-wrap:anywhere }
        .game-night article { display:grid; gap:4px; padding:10px; border:1px solid #394b5b; border-radius:6px; background:#202f3c }
      `}</style>
      {!games ? <>
        <strong>Players · {selected.length + 1}</strong>
        <input type="search" placeholder="Find friends" value={search} onChange={e => setSearch(e.target.value)} />
        <div className="list">
          {friends.slice(0, 50).map(f => <button key={f.id} disabled={busy} onClick={() => {
            setSelected([...selected, f]);
            setSearch('');
            setError('');
          }}>+ {f.name}</button>)}
          {!friends.length && <small>No available friends</small>}
        </div>
        {selected.map(f => <div key={f.id}>
          <div className="row">
            <strong>{f.name}</strong>
            <button disabled={busy} onClick={() => {
              setSelected(selected.filter(s => s.id !== f.id));
              setError('');
            }}>Remove</button>
          </div>
          {sharing && <input aria-label={f.name + ' installed games'} placeholder="Paste install list (optional)"
            disabled={busy} defaultValue={f.installed && [...f.installed].join(',')} onChange={e => {
              const value = e.target.value.trim();
              const valid = /^\d{1,10}(,\d{1,10})*$/.test(value);
              e.target.setCustomValidity(!value || valid ? '' : 'Paste comma-separated Steam app IDs.');
              setSelected(selected.map(s => s !== f ? s : { ...f, installed: valid ? new Set(value.split(',').map(Number)) : undefined }));
            }}/>}
        </div>)}
        <label><input type="checkbox" checked={sharing} disabled={busy} onChange={e => setSharing(e.target.checked)}/>Compare install lists</label>
        {sharing && <>
          <small>Share this list of your installed Steam game IDs manually with friends.</small>
          <textarea readOnly aria-label="My install list" onFocus={e => e.target.select()}
            value={client.appStore?.allApps?.filter(a => a.app_type === 1 && a.local_per_client_data?.installed).map(a => a.appid).join(',') ?? ''}/>
        </>}
        <button className="primary" disabled={!selected.length || busy} onClick={async () => {
          setBusy(true);
          setError('');
          try {
            if (!client.appStore?.m_bIsInitialized) throw new Error('Steam is still loading your library.');
            const party = [];
            for (const f of selected) {
              const data = await client.friendStore.FetchOwnedGames(f.id);
              if (!active.current) return;
              if (!data?.setApps || data.bAccessDenied) throw new Error('Steam did not share the library for ' + f.name + '.');
              party.push({ ...f, installed: sharing ? f.installed : undefined, games: data.setApps });
            }
            setGames(compare(client.appStore.allApps, party));
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Steam could not load friend libraries.');
          } finally {
            setBusy(false);
          }
        }}>{busy ? 'Comparing...' : 'Compare libraries'}</button>
      </> : <>
        <div className="row">
          <strong>{selected.length + 1} players</strong>
          <button disabled={busy} onClick={() => {
            setGames(undefined);
            setPick(undefined);
            setError('');
            setScope('All own');
            setFits(false);
            setMode('All modes');
            setInstall('Any install');
          }}>Edit group</button>
        </div>
        <div className="row">
          {['All own', 'One missing', 'Group cost', 'Remote Play'].map(tab => <button key={tab} aria-pressed={tab === scope} disabled={busy}
            onClick={() => { setScope(tab); setMode('All modes'); setPick(undefined); setError(''); }}>{tab}</button>)}
        </div>
        <div className="row">
          {scope !== 'Remote Play' && <select aria-label="Mode" value={mode} onChange={e => { setMode(e.target.value); setPick(undefined); }}>
            {['All modes', 'Online co-op', 'Online PvP'].map(m => <option key={m}>{m}</option>)}
          </select>}
          <select aria-label="Installed" value={install} onChange={e => { setInstall(e.target.value); setPick(undefined); }}>
            <option>Any install</option><option>On this PC</option>
            {sharing && selected.every(f => f.installed) && <option>Everyone</option>}
          </select>
        </div>
        {pending.length > 0 && <>
          <small>Send app IDs to Steam for titles, modes, US prices and player counts. {pending.length} unchecked.</small>
          {busy ? <button onClick={() => { stop.current = true; }}>Stop after this batch</button> : <div className="row">
            <button onClick={() => checkStore(Math.min(50, pending.length))}>Check {Math.min(50, pending.length)} on Steam</button>
            {pending.length > 50 && <button onClick={() => checkStore(pending.length)}>Check all {pending.length}</button>}
          </div>}
        </>}
        <label><input type="checkbox" checked={fits} onChange={e => { setFits(e.target.checked); setPick(undefined); }}/>
          Fits group per store text</label>
        <div className="row">
          <strong>{results.length} matches</strong>
          <button disabled={!results.length} onClick={() => setPick(results[Math.floor(Math.random() * results.length)].id)}>Pick random</button>
          {chosen && <button onClick={() => setPick(undefined)}>Show all</button>}
        </div>
        {visible.map(g => <article key={g.id}>
          <a href={'steam://store/' + g.id}>{g.name}</a>
          {(scope === 'One missing' || scope === 'Group cost') && <>
            <span>Missing · {g.missing.join(', ')}</span>
            {g.remote ? <small>Per copy · {g.price ?? 'Price unknown'}</small>
              : <span>{Number.isFinite(g.cost) ? '$' + (g.cost / 100).toFixed(2) + ' total' : 'Price unknown'}
                {g.missing.length > 1 && g.price && ' · ' + g.missing.length + ' × ' + g.price}</span>}
          </>}
          {g.remote && scope !== 'All own' && <span>Remote Play · Host: {g.host} · $0 extra</span>}
          <small>{[g.everywhere ? 'Installed by all' : g.installed ? 'Installed here' : 'Not installed here',
            g.coop && 'Online co-op', g.pvp && 'Online PvP', g.capacity ?? 'Player limit unknown'].filter(Boolean).join(' · ')}</small>
        </article>)}
        {!chosen && limit < results.length && <button onClick={() => setLimit(limit + 20)}>Show more</button>}
      </>}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

export default definePlugin(() => ({
  title: 'Game Night',
  icon: <svg viewBox="0 0 24 24" fill="currentColor">
    <circle cx="9" cy="7" r="4"/><circle cx="18" cy="8" r="3"/>
    <path d="M1 21v-3a8 6 0 0 1 16 0v3zm18 0v-3q0-3-2-5 6 0 6 5v3z"/>
  </svg>,
  content: <GameNight/>,
}));
