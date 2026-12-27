import json
import os
import re
import shutil
import subprocess
import tomllib
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

tag = os.environ["GITHUB_REF_NAME"]
match = re.fullmatch(r"([A-Za-z0-9][A-Za-z0-9._-]*)/v([^/]+)", tag)
if not match:
    raise SystemExit("Use a tag like plugin-name/v1.0.0")

folder, version = match.groups()
root = Path(folder).absolute()
manifest = Path(folder) / "millennium.toml"
if root.is_symlink() or not manifest.is_file():
    raise SystemExit(f"Missing plugin manifest at {manifest}")

config = tomllib.loads(manifest.read_text())
plugin = config["plugin"]
if plugin["version"] != version:
    raise SystemExit(f"Tag must match {manifest}. Expected {folder}/v{plugin['version']}")

package = json.loads((root / "package.json").read_text())
temp = Path(os.environ["RUNNER_TEMP"]).resolve()
build_env = os.environ.copy()
output = config.get("compiler", {}).get("output_path", "auto")
if output == "auto":
    build_env["XDG_DATA_HOME"] = str(temp / "data")
    build_dir = temp / "data/millennium/plugins"
    star = build_dir / f"{plugin['id']}.star"
else:
    build_dir = root
    star = root / output
if star.suffix != ".star" or not star.resolve().is_relative_to(build_dir):
    raise SystemExit(f"Invalid plugin output path in {manifest}")

subprocess.run(["pnpm", "install", "--frozen-lockfile", "--ignore-scripts"], cwd=root, check=True)
subprocess.run(["pnpm", "run", "build"], cwd=root, env=build_env, check=True)

if not star.is_file():
    raise SystemExit(f"Build did not create {star}")

release = temp / "release"
release.mkdir()
shutil.copyfile(star, release / star.name)
with ZipFile(release / f"{folder}.zip", "w", ZIP_DEFLATED) as archive:
    archive.write(star, star.name)
    archive.write("LICENSE")
    if (root / "README.md").is_file():
        archive.write(root / "README.md", "README.md")
    for name in package.get("releaseFiles", []):
        path = (root / name).resolve()
        if not path.is_file() or not path.is_relative_to(root):
            raise SystemExit(f"Invalid release file in {folder}/package.json: {name}")
        archive.write(path, path.relative_to(root))

with open(os.environ["GITHUB_OUTPUT"], "a") as outputs:
    print(f"plugin={folder}", file=outputs)
    print(f"title={plugin['name']} v{version}", file=outputs)
    print("tests=true" if package["scripts"].get("test") else "tests=false", file=outputs)
