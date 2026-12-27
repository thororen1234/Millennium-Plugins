# Smart Storage Manager

Choose a Steam library and enter how many additional GiB to free. **Keep** excludes a game and recalculates the suggestions. **Refresh** reads the latest sizes. Use Steam Settings > Storage to uninstall games yourself.

The planner minimizes a combined score for the suggested games. Each game costs one point, plus up to four for total playtime. Games played in the past year, 90 days or two weeks add 2, 6 or 16 points respectively. If the target is out of reach, the panel shows the shortfall.

Only mounted libraries and locally installed games count. Games launching, running, syncing or undergoing installation work are skipped. Steam's reported Workshop and shader sizes are excluded from the estimate. The panel lists Workshop content and flags data Steam still reports for uninstalled games. It cannot detect loose files outside Steam's inventory.

The plugin reads the Steam client locally. It never scans folders, deletes files, changes subscriptions or sends your game list anywhere.

## Install

Copy `com.thororen.storage-manager.star` from [Releases](https://github.com/thororen1234/Millennium-Plugins/releases) into Millennium's plugins folder. Restart Steam and enable Smart Storage Manager in Millennium Settings > Plugins. Open it from Millennium Quick Access.

## Development

Use Node.js 22.6 or later and pnpm. Build on x64 Windows or Linux.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm run build
```
