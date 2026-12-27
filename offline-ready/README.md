# Offline Ready

Copy `com.thororen.offline-ready.star` into Millennium's plugins folder, restart Steam and enable Offline Ready. Open it from Millennium Quick Access.

**Check Steam** lists installed games with pending updates, downloads, license issues, save conflicts or other launch warnings. **Launch online** means Steam has no local play date, even if you played on another device. **Test offline** lists games with a local play date and no confirmed test for this build.

Follow [Valve's Offline Mode instructions](https://help.steampowered.com/en/faqs/view/0E18-319B-E34B-B2C8). Try each game without a connection. After exiting, refresh the list, select the game and choose **I tested this build offline**. A build change requires another test.

**Tested** records your experience. Games, third-party launchers and online features may still require a connection. Refresh after updates or new installs. The panel checks detailed Cloud and build status when you select a game or have a saved test for it.

Only confirmed build IDs are saved, in local browser storage per Steam account and game. The plugin never changes Steam settings, launches games or sends your library anywhere.

## Development

Use Node.js 22.6 or later and pnpm. Build on x64 Windows or Linux.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm run build
```
