#!/usr/bin/env bash
# Deploy the page and the robot app to one of their Hugging Face Spaces, as in reachy-mini-santa-factory:
#
#   tools/deploy.sh staging         # main           -> cpoisson/reachy-mini-safeshell-live-staging (private)
#   tools/deploy.sh staging <ref>   # another ref, such as origin/<branch>, staging only
#   tools/deploy.sh prod            # latest v* tag  -> cpoisson/reachy-mini-safeshell-live (public)
#
# Run it yourself, logged in with `hf auth login`. It fetches GitHub and works on a temporary copy of the chosen ref:
# the files of this checkout are neither read nor changed. Every file not in the upload is deleted from the Space.
# Staging gets a pre-release of the next patch (0.1.1.dev<UTC minute> after v0.1.0) and says "(staging)" in its title;
# prod takes the tag's version.
set -euo pipefail

target="${1:-}"
ref="${2:-}"
cd "$(dirname "${BASH_SOURCE[0]}")/.."

case "$target" in
  staging) space="cpoisson/reachy-mini-safeshell-live-staging" ;;
  prod) space="cpoisson/reachy-mini-safeshell-live" ;;
  *) echo "usage: $0 staging [<ref>] | prod" >&2; exit 2 ;;
esac
if [[ "$target" == prod && -n "$ref" ]]; then
  echo "error: prod deploys only the latest release tag" >&2
  exit 2
fi

git fetch --quiet --tags --prune --prune-tags origin
latest="$(git tag -l 'v[0-9]*' --sort=-v:refname | head -1)"
if [[ "$target" == staging ]]; then
  ref="${ref:-origin/main}"
else
  ref="$latest"
  [[ -n "$ref" ]] || { echo "error: no release tag v*" >&2; exit 1; }
fi
sha="$(git rev-parse --short "$ref^{commit}")"
git cat-file -e "$sha:app/pyproject.toml" 2>/dev/null || { echo "error: $ref ($sha) has no app/" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/src"
git archive "$sha" site app tools | tar -x -C "$work/src"
"$work/src/tools/build_space.sh" "$work/src" "$work/space"
space_dir="$work/space"

if [[ "$target" == staging ]]; then
  sed -i.bak -e '1,/^---$/!b' -e 's/^title: \(.*\)$/title: \1 (staging)/' "$space_dir/README.md"
  grep -q '^title: .*(staging)$' "$space_dir/README.md" || { echo "error: README.md has no title to mark" >&2; exit 1; }
  # Above the public release, so that a robot offers it, and below the next one.
  latest="${latest:-v0.0.0}"
  IFS=. read -r major minor patch <<<"${latest#v}"
  version="$major.$minor.$((patch + 1)).dev$(date -u +%Y%m%d%H%M)"
  message="Staging $version: $ref $sha"
else
  version="${ref#v}"
  message="Release $ref: $sha"
fi
sed -i.bak -e "s/^version = \"[^\"]*\"/version = \"$version\"/" "$space_dir/pyproject.toml"
grep -q "^version = \"$version\"" "$space_dir/pyproject.toml" || { echo "error: pyproject.toml has no version to set" >&2; exit 1; }
rm -f "$space_dir"/*.bak

echo "$message -> $space"
if [[ "$target" == staging ]]; then
  hf repos create "$space" --repo-type space --space-sdk static --private --exist-ok >/dev/null
fi
hf upload "$space" "$space_dir" . --repo-type space --delete '*' --commit-message "$message"
