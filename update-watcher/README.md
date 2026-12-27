# Update Watcher

Copy `com.thororen.update-watcher.star` to Millennium's plugins folder and enable Update Watcher. Open it in Quick Access, search for a game and select **Watch**. Select a patch note to open the full post in your browser.

The watch list shows patch notes published after Steam's last played time. For unplayed games it shows all available notes. A plus sign means older announcements may be missing. Steam's public news feed supplies the latest 100 official announcements per game. Only posts tagged `patchnotes` count.

Update Watcher sends the selected and watched game IDs to Steam's public news API. It refreshes watched games hourly and when it sees a new installed build. No API key is needed.

The watch list and last 50 observed builds per watched game stay in Steam's local browser storage, separate for each account. Unwatching removes that game's saved history. Builds installed between observations can be missed. Steam's news feed doesn't link posts to build IDs. The history flags notes published within two days of the local update time, which can differ from the release date.

## Development

Use Node.js 22.6 or newer and pnpm. The Starlight compiler runs on x64 Windows and Linux.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm run build
```
