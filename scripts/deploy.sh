#!/usr/bin/env bash
# Upload the current commit to the Hugging Face Space. GitHub is the source: the commit must be pushed first.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
[[ -z "$(git status --porcelain)" ]] || { echo "error: uncommitted changes" >&2; exit 1; }
git fetch --quiet origin main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || { echo "error: HEAD is not origin/main; push first" >&2; exit 1; }
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git archive HEAD README.md LICENSE pyproject.toml index.html style.css site reachy_mini_safeshell_live | tar -x -C "$work"
hf upload cpoisson/reachy_mini_safeshell_live "$work" . --repo-type space --delete '*' --commit-message "Deploy $(git rev-parse --short HEAD)"
