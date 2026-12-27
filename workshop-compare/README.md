# Workshop Compare

Copy `com.thororen.workshop-compare.star` into Millennium's plugins folder. Restart Steam, enable Workshop Compare and open it in Millennium Quick Access.

Select a game and click **Copy my list**. Send the text to a friend who has the plugin. They can select the same game and paste it to see what's missing on either PC. Click an item to open its Workshop page. **Refresh** reads subscriptions again without clearing the pasted list.

The list contains the game ID, Workshop item IDs, installed manifest IDs and local enabled states. Steam supplies the subscriptions and item names. The plugin never sends a list to friends or changes subscriptions.

Versions are compared only when both lists have a manifest ID. A subscription alone does not confirm a completed download. Steam's enabled state may differ from a game's own mod settings. Load order and manually installed mods aren't compared.

## Development

Use Node.js 22.6 or later and pnpm. Build on x64 Windows or Linux.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm run build
```
