# Game Night

Copy `com.thororen.game-night.star` into Millennium's plugins folder, restart Steam and enable Game Night. Open Millennium Quick Access, select friends and click **Compare libraries**. Steam must share each selected friend's library.

**All own** and **One missing** count separate copies. **Group cost** ranks games with missing copies by estimated total US price. **Remote Play** shows games one owner can stream to the group. Online co-op and PvP filters price separate copies. **Pick random** uses the current results.

Local results appear first. The Steam check sends app IDs from the selected tab to Valve in batches of 50 to look up games outside your library, US prices and player counts. **Check all** waits a second between batches. No friend names or account IDs go to the store. Missing prices sort last. Regional prices, taxes and bundles can change the total.

Player counts are estimates from the English store description. **Fits group** excludes unknown limits. Check the game's specific mode before buying.

To compare installations, enable **Compare install lists**. Each person can copy their installed game IDs and share them manually. Paste each list under its owner's name to enable the **Everyone** filter. Lists stay in memory and can go stale.

## Development

Use Node.js 22.6 or later and pnpm. Build on x64 Windows or Linux.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm run build
```
