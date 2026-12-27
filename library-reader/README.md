# Library Reader

Read games from the running Steam client and check Steam's public store for deals and similar games. No API key is needed.

## Install

Download `library-reader.zip` from [Releases](https://github.com/thororen1234/Millennium-Plugins/releases) and extract it. Keep the two `.mjs` files together. The helper requires Node.js 22 or later.

Copy `com.thororen.library-reader.star` into the Millennium plugins folder.

| System | Plugins folder |
| --- | --- |
| Windows | `<Steam>/millennium/plugins/` |
| Linux | `~/.local/share/millennium/plugins/` or `$XDG_DATA_HOME/millennium/plugins/` |
| macOS | `~/Library/Application Support/Millennium/plugins/` |

Restart Steam and enable **Library Reader** in Millennium Settings > Plugins.

## Queries

Run these from the extracted folder or the repo's `library-reader` directory. Results go to standard output as JSON.

```sh
node steam.mjs library
node steam.mjs library "Portal"
node steam.mjs search "Portal"
node steam.mjs details 620
node steam.mjs related 620
node steam.mjs deals
node steam.mjs deals "survival" --page 2 --cc US
```

`library` accepts a name or app ID. It returns game names, IDs, local install status, playtime in minutes and last played in Unix seconds. It includes uninstalled games and can include shared games. It excludes demos, tools, DLC and non-Steam shortcuts.

`deals` and `related` exclude library games by default. Add `--all` to include them and run without Steam. `search` and `details` always use the public store only. Prices default to the US storefront. Use `--cc` to change countries. Search and deals read one page of up to 50 results at a time.

## Local access

Run the helper as the same user as Steam. The plugin checks for requests once a second and reads the library only on request. Windows uses a temporary named pipe and an empty request file. Linux and macOS use a temporary Unix socket in `~/.library-reader/`. The directory must be private to your user (mode `700`).

The plugin saves no game list. Other processes running as your user can request the library. Store queries send search terms or app IDs to Steam. The helper filters results locally without uploading your library.

## Development

Run the tests with pnpm. Linux and macOS also need LuaJIT on the path.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
```

Run `pnpm run build` on x64 Windows or Linux to create the `.star` file for all three platforms. The bundled Starlight compiler has no macOS binary.

To publish a release, set the version in `millennium.toml` and push a matching tag such as `library-reader/v1.0.0`. The [release workflow](https://github.com/thororen1234/Millennium-Plugins/blob/main/.github/workflows/release.yml) tests each platform and publishes the ZIP and standalone plugin.
