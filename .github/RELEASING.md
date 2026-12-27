# Releasing a plugin

Keep each plugin in a top-level folder with its own `millennium.toml`, `package.json` and `pnpm-lock.yaml`. The folder name selects the plugin. Its display name and version come from `[plugin]` in `millennium.toml`.

The workflow runs `pnpm run build` on Linux. Use Starlight's default output or set `compiler.output_path` to a `.star` file inside the plugin folder. If the package defines a `test` script, it must pass on Windows, Linux and macOS.

Each release includes the standalone `.star` file and a ZIP containing the plugin, the repo license and the plugin's README if present. To include more files, list their paths relative to the plugin folder in `package.json`.

```json
{
  "releaseFiles": ["cli.mjs", "assets/defaults.json"]
}
```

Push a tag matching `<folder>/v<version>` on the commit to release. For example, `library-reader/v1.0.0` releases only Library Reader and requires version `1.0.0`.
