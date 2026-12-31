#!/usr/bin/env bash
# Put the Space together in a folder: the page of site/, and the robot app of app/ with its own copy of the
# files that it shares with the page. tools/deploy.sh uploads the result.
#   tools/build_space.sh <source tree> <destination>
set -euo pipefail
src="$1" out="$2" pkg="src/reachy_mini_safeshell_live/static"
mkdir -p "$out"
cp -R "$src/site/." "$out/"
cp "$src/app/pyproject.toml" "$out/"
cp -R "$src/app/src" "$out/"
mkdir -p "$out/$pkg/data"
cp -R "$src/site/vendor" "$src/site/public" "$src/site/stage.js" "$src/site/credits.js" "$src/site/style.css" "$out/$pkg/"
cp "$src/site/data/robot.glb" "$src/site/data/LICENSE.md" "$out/$pkg/data/"
for f in "$src"/site/data/*.json; do [[ "$f" == *.frames.json ]] || cp "$f" "$out/$pkg/data/"; done
find "$out" -name __pycache__ -prune -exec rm -rf {} + -o -name '*.egg-info' -prune -exec rm -rf {} + -o -name .DS_Store -exec rm -f {} +
