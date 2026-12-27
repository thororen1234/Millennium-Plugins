import { definePlugin } from 'millennium';
import { useEffect, useMemo, useState } from 'react';
import { inventory, plan } from './plan';

const GiB = 1024 ** 3;

function size(bytes: number) {
  if (bytes < GiB) return Math.ceil(bytes / 1024 ** 2) + ' MiB';
  return (bytes / GiB).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' GiB';
}

function StorageManager() {
  const [folders, setFolders] = useState<ReturnType<typeof inventory>>([]);
  const [status, setStatus] = useState<string>();
  const [index, setIndex] = useState<number>();
  const [amount, setAmount] = useState('50');
  const [keep, setKeep] = useState<number[]>([]);

  async function refresh() {
    setStatus(undefined);
    try {
      const list = await SteamClient.InstallFolder.GetInstallFolders();
      const libraries = inventory(list, window.appStore, Date.now() / 1000);
      setFolders(libraries);
      setStatus(libraries.length ? '' : 'No mounted Steam libraries.');
    } catch {
      setStatus('Could not read Steam libraries. Refresh when Steam is ready.');
    }
  }

  useEffect(() => { refresh(); }, []);
  const folder = folders.find(item => item.index === index) ?? folders[0];
  const target = Math.ceil(Number(amount) * GiB);
  const valid = Number.isSafeInteger(target) && target > 0;
  const result = useMemo(() => plan(folder?.games.filter(game => !keep.includes(game.id)) ?? [], target),
    [folder, keep, target]);

  return (
    <div className="thororen-storage">
      <style>{`
        .thororen-storage { display:grid; gap:12px; color:#dce5ee; font-size:14px; color-scheme:dark }
        .thororen-storage > * { min-width:0 }
        .thororen-storage :is(header,label,article) { display:flex; gap:10px; align-items:center }
        .thororen-storage :is(button,select,input) { border:1px solid #ffffff25; border-radius:4px; font:inherit; padding:6px 9px; color:inherit; background:#26384b }
        .thororen-storage :is(button,summary,select) { cursor:pointer }
        .thororen-storage button:hover { background:#285e86 }
        .thororen-storage select { flex:1; min-width:0 }
        .thororen-storage input { width:80px }
        .thororen-storage small { display:block; color:#a6bace; font-size:12px; margin-top:3px }
        .thororen-storage article { padding:9px 0; border-bottom:1px solid #ffffff14 }
        .thororen-storage article div { flex:1; overflow-wrap:anywhere }
        .thororen-storage section { background:#182737; padding:12px; border:1px solid #ffffff18; border-radius:5px }
        .thororen-storage strong { color:#77caff; font-size:18px }
      `}</style>
      <header>
        {folder && <select aria-label="Steam library" value={folder.index} onChange={e => setIndex(Number(e.target.value))}>
          {folders.map(item => <option key={item.index} value={item.index}>{item.name}</option>)}
        </select>}
        <button onClick={refresh} disabled={status === undefined}>Refresh</button>
      </header>
      {status === undefined ? 'Reading libraries...' : status || <>
        <label>Free up <input type="number" min="0" step="any" value={amount}
          onChange={e => setAmount(e.target.value)} /> GiB</label>
        <section aria-live="polite">
          {!valid ? 'Enter a positive amount.' : <>
            <strong>{size(result.bytes)}</strong> from {result.games.length} {result.games.length === 1 ? 'game' : 'games'}
            {result.bytes < target && <small>{size(target - result.bytes)} short of target</small>}
            {Number.isFinite(folder.free) && <small>{size(folder.free)} free now, about {size(folder.free + result.bytes)} after</small>}
          </>}
        </section>
        <div>
          {result.games.map(game => (
            <article key={game.id}>
              <div>{game.name}
                <small>{(game.minutes / 60).toFixed(1)} h · {game.lastPlayed
                  ? 'Last played ' + new Date(game.lastPlayed * 1000).toLocaleDateString() : 'No play date'}</small>
              </div>
              {size(game.bytes)}
              <button onClick={() => setKeep([...keep, game.id])}>Keep</button>
            </article>
          ))}
          {result.games.length > 0 && <small>Estimates only. Manage games in Steam Settings &gt; Storage.</small>}
        </div>
        {keep.length > 0 && <button onClick={() => setKeep([])}>Reset kept games ({keep.length})</button>}
        {folder.extras.length > 0 && <details>
          <summary>Workshop and leftover data ({folder.extras.length})</summary>
          <small>Excluded from estimates</small>
          {folder.extras.map(item => (
            <article key={item.id}>
              <div>{item.name}{item.uninstalled && <small>Not installed</small>}</div>
              <span>
                {item.workshop > 0 && <small>Workshop {size(item.workshop)}</small>}
                {item.uninstalled && item.shaders > 0 && <small>Shaders {size(item.shaders)}</small>}
              </span>
            </article>
          ))}
        </details>}
      </>}
    </div>
  );
}

export default definePlugin(() => ({
  title: 'Smart Storage Manager',
  icon: <svg viewBox="0 0 16 16" fill="currentColor">
    <path fillRule="evenodd" d="M1 2h14v5H1zm0 7h14v5H1zM3 4v1h5V4zm0 7v1h5v-1zm9-7v1h1V4zm0 7v1h1v-1z" />
  </svg>,
  content: <StorageManager />,
}));
