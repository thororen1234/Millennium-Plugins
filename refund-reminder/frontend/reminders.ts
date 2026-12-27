import type { SteamAppOverview } from 'millennium';

type App = SteamAppOverview & {
  BIsOwned?(): boolean;
  BIsUnreleased?(): boolean;
};
type Entry = { acquired: number; start?: number; dismissed?: boolean; timeSent?: boolean; dateSent?: boolean };
type Session = { since: number; initial: number; minutes: number; running: boolean };

export const fortnight = 14 * 86400;

export class Reminders {
  hours = 48;
  minutes = 15;
  entries: Record<number, Entry> = {};
  sessions = new Map<number, Session>();
  storageError = false;
  private key: string;

  constructor(account: string) {
    this.key = 'com.thororen.refund-reminder.' + account;
    try {
      const data = JSON.parse(localStorage.getItem(this.key) ?? '{}');
      if ([0, 12, 24, 48, 72].includes(data.hours)) this.hours = data.hours;
      if ([0, 5, 10, 15, 30].includes(data.minutes)) this.minutes = data.minutes;
      if (data.entries && typeof data.entries === 'object') this.entries = data.entries;
    } catch {
      this.storageError = true;
    }
  }

  save() {
    try {
      const { hours, minutes, entries } = this;
      localStorage.setItem(this.key, JSON.stringify({ hours, minutes, entries }));
      this.storageError = false;
    } catch {
      this.storageError = true;
    }
  }

  scan(apps: App[], now: number) {
    const games = [];
    for (const app of apps) {
      if (app.app_type !== 1 || app.owner_account_id || app.BIsOwned?.() === false || app.BIsUnreleased?.()) continue;
      const id = app.appid;
      const acquired = app.rt_purchased_time || 0;
      const saved = this.entries[id];
      const entry: Entry = saved?.acquired === acquired ? saved : { acquired };
      const start = entry.start ?? acquired;
      const seconds = start + fortnight - now;
      const active = start > 0 && start <= now && seconds > 0;
      const running = app.local_per_client_data?.display_status === 4;
      const reported = app.minutes_playtime_forever || 0;
      let session = this.sessions.get(id);
      if (active && running && reported < 120) {
        if (!session?.running) {
          const initial = Math.max(reported, session?.minutes ?? 0);
          session = { since: now, initial, minutes: initial, running: true };
          this.sessions.set(id, session);
        }
        session.minutes = Math.max(reported, session.minutes, session.initial + Math.floor((now - session.since) / 60));
      } else if (session) {
        session.running = false;
        if (!active || reported >= session.minutes) this.sessions.delete(id);
      }
      const played = Math.max(reported, session?.minutes ?? 0);
      games.push({
        id, name: app.display_name || String(id), start, entry, seconds, played,
        estimated: played > reported, running, tracking: active && played < 120,
      });
    }
    return games;
  }

  alert(games: ReturnType<Reminders['scan']>, send: (body: string) => void) {
    const due = [];
    for (const game of games) {
      if (!game.tracking || game.entry.dismissed) continue;
      const time = !game.entry.timeSent && 120 - game.played <= this.minutes;
      const date = !game.entry.dateSent && game.seconds <= this.hours * 3600;
      if (time || date) due.push({ game, time, date });
    }
    if (!due.length) return;
    const { game, time, date } = due.find(d => d.time && d.game.running) ?? due.find(d => d.time) ?? due[0];
    const message = [game.name];
    if (time) message.push(game.played + ' of 120 min played');
    if (date) message.push(Math.ceil(game.seconds / 3600) + ' h until 14 days');
    send(message.join(' · ') + ' (estimate)');
    if (time) game.entry.timeSent = true;
    if (date) game.entry.dateSent = true;
    this.entries[game.id] = game.entry;
    this.save();
  }
}
