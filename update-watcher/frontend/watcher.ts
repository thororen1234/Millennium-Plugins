import type { AppDetails, Unregisterable } from 'millennium';

type Build = { id: number; date: number };
type Note = { gid: string; title: string; date: number; contents: string; tags?: string[] };
type Feed = { notes: Note[]; oldest: number };
type Game = {
  builds: Build[];
  installed?: number;
  feed?: Feed;
  retryAt: number;
  failed?: boolean;
  subscription?: Unregisterable;
};

export function patchNotes(raw: string, id: number): Feed {
  const data = JSON.parse(raw).appnews;
  if (data?.appid !== id || !Array.isArray(data.newsitems)) throw Error('Invalid Steam news.');
  const posts: Note[] = data.newsitems;
  const notes = posts.filter(post => post.tags?.includes('patchnotes') && /^\d+$/.test(post.gid))
    .sort((a, b) => b.date - a.date);
  const oldest = data.count > posts.length && posts.length ? Math.min(...posts.map(p => p.date)) : 0;
  return { notes, oldest };
}

export function buildStatus(game: Game, date: number) {
  if (!game.feed || game.failed) return '';
  const nearby = 2 * 86400;
  if (game.feed.notes.some(note => Math.abs(note.date - date) <= nearby)) return 'Notes within 2 days';
  return game.feed.oldest && date - nearby < game.feed.oldest ? 'Outside feed' : 'No nearby notes';
}

export class Watcher {
  watched = new Set<number>();
  games = new Map<number, Game>();
  selected = 0;
  storageError = false;
  private pending = false;
  private key: string;
  private notify: () => void;

  constructor(account: string, notify: () => void) {
    this.key = 'com.thororen.update-watcher.' + account;
    this.notify = notify;
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) ?? '[]');
      for (const [id, builds] of saved) {
        if (!Number.isSafeInteger(id) || id < 1 || !Array.isArray(builds)) continue;
        this.watched.add(id);
        this.games.set(id, { builds, retryAt: 0 });
      }
    } catch {
      this.storageError = true;
    }
    this.sync();
  }

  private save() {
    try {
      const entries = Array.from(this.watched, id => [id, this.games.get(id)?.builds ?? []]);
      localStorage.setItem(this.key, JSON.stringify(entries));
      this.storageError = false;
    } catch {
      this.storageError = true;
    }
  }

  toggle(id: number) {
    if (!this.watched.delete(id)) this.watched.add(id);
    this.save();
    this.sync();
  }

  select(id: number) {
    this.selected = id;
    this.sync();
  }

  private sync() {
    for (const [id, game] of this.games) {
      if (!this.watched.has(id) && id !== this.selected) {
        game.subscription?.unregister();
        this.games.delete(id);
      }
    }
    for (const id of new Set([this.selected, ...this.watched])) {
      if (!id) continue;
      const game: Game = this.games.get(id) ?? { builds: [], retryAt: 0 };
      if (game.subscription) continue;
      this.games.set(id, game);
      game.subscription = SteamClient.Apps.RegisterForAppDetails(id, (details: AppDetails) => {
        if (this.games.get(id) !== game || !details) return;
        game.installed = details.iInstallFolder === -1 ? undefined : details.nBuildID;
        if (game.installed && game.installed > 0 && game.builds[0]?.id !== game.installed) {
          game.builds.unshift({ id: details.nBuildID, date: details.rtLastUpdated || Math.floor(Date.now() / 1000) });
          if (game.builds.length > 50) game.builds.pop();
          if (this.watched.has(id)) this.save();
          game.retryAt = 0;
        }
        this.notify();
      });
    }
    this.notify();
  }

  async check() {
    if (this.pending) return;
    const id = [this.selected, ...this.watched].find(id => id && this.games.get(id)!.retryAt <= Date.now());
    if (!id) return;
    const game = this.games.get(id)!;
    this.pending = true;
    game.retryAt = Date.now() + 3600000;
    try {
      game.feed = patchNotes(await backend.getNews(id), id);
      game.failed = false;
    } catch {
      game.failed = true;
      game.retryAt = Date.now() + 300000;
    } finally {
      this.pending = false;
      if (this.games.get(id) === game) this.notify();
    }
  }

  dispose() {
    for (const game of this.games.values()) game.subscription?.unregister();
    this.games.clear();
  }
}
