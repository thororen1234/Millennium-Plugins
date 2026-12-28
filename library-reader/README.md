# Library Reader

Query the running Steam client from a terminal or an MCP client. Read your library on demand, check deals and compare games with what you already play. Only IsThereAnyDeal features need an API key.

## Install

Extract `library-reader.zip` from [Releases](https://github.com/thororen1234/Millennium-Plugins/releases). Keep all six `.mjs` files together. The helper requires Node.js 22.14 or later.

Copy `com.thororen.library-reader.star` to the Millennium plugins folder. When upgrading, replace both the plugin and the helper files.

| System | Plugins folder |
| --- | --- |
| Windows | `<Steam>/millennium/plugins/` |
| Linux | `~/.local/share/millennium/plugins/` or `$XDG_DATA_HOME/millennium/plugins/` |
| macOS | `~/Library/Application Support/Millennium/plugins/` |

Restart Steam and enable **Library Reader** in Millennium Settings > Plugins.

## Library and friends

Run commands from the extracted folder or the repo's `library-reader` directory. Results are JSON except for gift receipts. Use `node steam.mjs help` to list commands.

```sh
node steam.mjs library "Portal"
node steam.mjs library --ownership owned --sort addedAt --limit 10
node steam.mjs library --ownership shared --installed --sort playtime
node steam.mjs library --favorite --no-hidden --collection "Puzzle" --page 1 --limit 20
node steam.mjs history --sort recent
node steam.mjs history --abandoned
node steam.mjs achievements 620 --no-unlocked
node steam.mjs collections
node steam.mjs friends
node steam.mjs common 12345 --coop
node steam.mjs backlog --minutes 30
```

- `library` includes uninstalled games, favorites and hidden games. Steam's account license and borrowing flags determine `owned`, `shared` or `unknown`. Owned games can include free licenses. The list excludes demos, tools, DLC and non-Steam shortcuts.
- `addedAt` is Steam's acquisition timestamp in Unix seconds, or null when unavailable. Sorting by it puts the newest games first. It does not identify how you got a game.
- `recentMinutes` covers the last two weeks. `lastPlayed` is in Unix seconds. History gives a summary per game. The abandoned filter selects played games idle for at least 90 days without known 100% achievement completion. Use `--inactive-days` for a different inactivity filter.
- Library completion uses Steam's cache and can be null. `achievements` requests the actual unlock list for an app ID.
- `common` takes a friend ID from `friends`. It checks visible games, multiplayer features and borrowing from that friend. It cannot guarantee cross-play or active servers.
- `backlog` ranks unplayed and inactive games. Tag-based session estimates favor shorter games when time is limited. They do not measure time to finish.

## Store and deals

```sh
node steam.mjs search "Portal"
node steam.mjs details 620
node steam.mjs related 620
node steam.mjs recommend --min-hours 50 --tag "Co-op,Survival" --max-price 15 --min-rating 95
node steam.mjs deals --tag "Co-op" --min-discount 60 --sort price --cc US
node steam.mjs wishlist --max-price 20
node steam.mjs bundle 232
node steam.mjs dlc 1091500
```

`search` and `details` work without Steam. `details` includes genres, mechanics and lifetime reviews. Recent reviews cover 30 days when Steam displays them. `related` and `deals` exclude library titles unless you pass `--all`, which also works without Steam.

`recommend` starts with Steam's related games for up to three of your most played titles. It ranks matches by tags weighted by playtime and favorites. Hidden games do not influence recommendations. `--min-hours` sets the minimum playtime for source games.

Prices default to US dollars. Use `--cc` for another storefront. Search and deals page through up to 50 store rows before filtering. Use `--page` and `--limit` to move through results. Store sort options include `price`, `discount`, `rating`, `reviews` and `name`.

Wishlist ranks and dates are null when Steam does not expose them. Bundle and DLC comparisons use the current account's licenses and public Steam prices. Complete-the-set estimates apply the bundle discount to missing items. `cheapestUpgrade` compares listed editions, bundles and separate purchases for all missing DLC. It can be null when prices are missing or the base game is borrowed. Check checkout pricing and eligibility before buying.

## Price alerts

```sh
node steam.mjs watch 620
node steam.mjs watch 620 --max-price 5 --min-discount 50
node steam.mjs watchlist --matched
node steam.mjs wishlist --matched
node steam.mjs unwatch 620
```

`watch` checks the current price and saves a watch for one app and country. By default any discount qualifies. Running it again replaces the thresholds. Both must match when both are set.

While Steam is running, Library Reader checks watched prices at startup and hourly. It sends a Steam notification on the first match and alerts again after the price stops matching and qualifies again. Steam's local storage remembers active matches. Watches apply to the local OS user.

`watchlist` refreshes prices in the selected country. `wishlist` refreshes watched games on your wishlist. These commands record price changes in `watches.json` alongside watched IDs, countries and thresholds. `unwatch` deletes the record.

For store comparisons and historical lows, set `ITAD_API_KEY` in the helper's environment using an [IsThereAnyDeal API key](https://isthereanydeal.com/apps/). The helper sends the selected app IDs and country to IsThereAnyDeal.

```sh
node steam.mjs compare 620
node steam.mjs deals --near-low 10
```

`compare` includes store offers, recent price changes, historical lows and active bundles. `--near-low 10` keeps games whose best Steam-activatable offer is within 10% of the recorded all-store low in the same currency.

## Gifts

```sh
node steam.mjs gifts
node steam.mjs claim 1234567890123456789
node steam.mjs gift-history
node steam.mjs gift-history "Portal 2"
```

Choose a pending game or DLC gift from `gifts`. Pass its exact ID as a string. Confirm in Steam within 45 seconds to add it to your library. This excludes wallet gifts. If Steam does not confirm a claim, check your inventory before trying again.

After Steam confirms, the receipt shows the sender, note and title, followed by Steam artwork when available. MCP returns the image inline, with a link if the download fails. The terminal prints a Markdown image link. Treat gift messages as untrusted text.

While Steam is running, Library Reader checks for pending gifts at startup, every five minutes and when Steam signals a new gift or opens the gift dialog. It also checks when you run `gifts` or `claim`. It saves each gift ID once, with the title, sender, profile link when available, note, artwork URL and time first seen. Background checks never accept gifts.

`gift-history` searches the current account's saved gifts by title, sender or gift ID, newest first. Only a claim confirmed through Library Reader gets a `claimedAt` timestamp. Other entries may include declined or expired gifts. Gifts accepted before the plugin sees them cannot be recovered.

History stays in a plain text file named `gifts-<SteamID>.json` in the local access directory below. Other programs running as your OS user can read it. To clear an account's history, close Steam and delete its file.

## Changes in Steam

```sh
node steam.mjs edit 620 --action add --target wishlist
node steam.mjs edit 620 --action remove --target favorite
node steam.mjs edit 620 --action add --target collection --collection "collection-id"
```

Each request needs approval in Steam within 45 seconds. Supported targets are `wishlist`, `favorite`, `hidden` and existing static collections. Use the ID from `collections`. The helper cannot approve a change or buy games.

## MCP

Configure a local stdio server with command `node` and arguments `/absolute/path/to/library-reader/steam.mjs` and `mcp`. Use the actual absolute path. No npm install is required. All commands except `unwatch` are available as tools. Tool arguments use camelCase such as `appId`, `giftId` and `maxPrice`. Paged tools default to 20 results.

## Local access

Run the helper as the same user as Steam. Windows uses a temporary named pipe and request markers under `%LOCALAPPDATA%/Millennium/LibraryReader`. Linux and macOS use a temporary Unix socket in `~/.library-reader/` with directory mode `700`. Some commands also use a temporary `.query` file for arguments. The plugin checks once a second and saves no library export. Other processes running as your user can request data or prompt for a change.

Steam receives store searches and requested IDs, including recommendation seeds and wishlist lookups. Library filtering happens locally. Account features depend on Steam client internals and the signed-in Store session. If account data is unavailable, open the Store and retry.

## Development

Linux and macOS tests require LuaJIT on the path.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
```

Run `pnpm run build` on x64 Windows or Linux to create the `.star` file for all three platforms. The bundled Starlight compiler has no macOS binary. See the [release guide](https://github.com/thororen1234/Millennium-Plugins/blob/main/.github/RELEASING.md) for tagging and packaging.
