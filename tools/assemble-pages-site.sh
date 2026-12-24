#!/usr/bin/env bash
#
# Assemble the complete GitHub Pages site: the release site and the preview of
# the development branch, in one directory.
#
#   tools/assemble-pages-site.sh --release <dir> --preview <dir> \
#       --required release|preview [--out _site] [--skip-install]
#
#   --release <dir>   checkout of the release branch (main)
#   --preview <dir>   checkout of the development branch (dev)
#   --required <t>    the tree of the branch this workflow run is for. It must
#                     build, or the script fails. If the other branch has no
#                     documentation site yet, a placeholder page takes its
#                     place and a warning is printed. If the other branch has
#                     a site and its build fails, the script fails as well:
#                     a deployment replaces the whole site, so a placeholder
#                     would take a site that is live offline.
#   --out <dir>       output directory (default: _site); replaced if present
#   --skip-install    do not run `npm ci` in the required tree (local use)
#
# Result:
#   <out>/                release site
#   <out>/preview/dev/    preview of the development branch
#
# Why both in one run: GitHub Pages serves one site per repository and every
# deployment replaces the whole site, so a deployment for one branch has to
# carry the tree of the other branch along. See docs/arc42/07_deployment_view.md.
set -euo pipefail

SITE_BASE="${SITE_BASE:-/bpmn-extension-fhir-mapping}"
PREVIEW_SUBPATH="preview/dev"

release_dir=""; preview_dir=""; required=""; out="_site"; skip_install=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --release) release_dir="$2"; shift 2 ;;
    --preview) preview_dir="$2"; shift 2 ;;
    --required) required="$2"; shift 2 ;;
    --out) out="$2"; shift 2 ;;
    --skip-install) skip_install="--skip-install"; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

if [ -z "$release_dir" ] || [ -z "$preview_dir" ] || { [ "$required" != "release" ] && [ "$required" != "preview" ]; }; then
  echo "Usage: $0 --release <dir> --preview <dir> --required release|preview [--out <dir>] [--skip-install]" >&2
  exit 2
fi

tools_dir="$(cd "$(dirname "$0")" && pwd)"
# The builder of one tree; replaceable in the tests of this script only.
build_tree="${ASSEMBLE_PAGES_BUILD_TREE:-$tools_dir/build-site-tree.sh}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

warn() { if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::warning::$1"; else echo "WARNING: $1" >&2; fi; }

# placeholder <target-dir> <title> <text> <link-href> <link-text>
placeholder() {
  mkdir -p "$1"
  cat > "$1/index.html" <<HTML
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>$2</title>
<style>body{font-family:system-ui,sans-serif;max-width:40rem;margin:4rem auto;padding:0 1rem;line-height:1.5}</style>
</head>
<body>
<h1>$2</h1>
<p>$3</p>
<p><a href="$4">$5</a></p>
</body>
</html>
HTML
}

# build <name> <source-dir> <base-path> <tree-dir>; sets status_<name> to built | absent, exits when the build failed
build() {
  local name="$1" source="$2" base="$3" tree="$4" install="" status=0
  if [ "$name" = "$required" ]; then install="$skip_install"; fi
  set +e
  bash "$build_tree" "$source" "$base" "$tree" $install
  status=$?
  set -e
  case "$status" in
    0) eval "status_$name=built" ;;
    3) eval "status_$name=absent" ;;
    *) eval "status_$name=failed" ;;
  esac
  if [ "$name" = "$required" ] && [ "$status" -ne 0 ]; then
    echo "The $name tree is required and did not build (status $status)." >&2
    exit 1
  fi
  if [ "$status" -ne 0 ] && [ "$status" -ne 3 ]; then
    echo "The $name tree has a documentation site and did not build (status $status)." >&2
    echo "Nothing is assembled: deploying a placeholder would replace the $name site that is live." >&2
    exit 1
  fi
}

status_release=""; status_preview=""
build release "$release_dir" "$SITE_BASE" "$work/release"
build preview "$preview_dir" "$SITE_BASE/$PREVIEW_SUBPATH" "$work/preview"

rm -rf "$out"
mkdir -p "$out"

if [ "$status_release" = "built" ]; then
  cp -R "$work/release/." "$out/"
else
  warn "The release branch has no documentation site yet; publishing a placeholder at the site root."
  text="No release of the documentation has been published yet."
  placeholder "$out" "BPMN FHIR Mapping" "$text" "$SITE_BASE/$PREVIEW_SUBPATH/" "Open the preview of the development branch"
fi

if [ -e "$out/preview" ]; then
  echo "The release tree already contains a top-level 'preview' entry; it would collide with the preview site." >&2
  exit 1
fi

if [ "$status_preview" = "built" ]; then
  mkdir -p "$out/$PREVIEW_SUBPATH"
  cp -R "$work/preview/." "$out/$PREVIEW_SUBPATH/"
else
  warn "The development branch has no documentation site; publishing a placeholder for the preview."
  text="The development branch has no documentation site."
  placeholder "$out/$PREVIEW_SUBPATH" "BPMN FHIR Mapping — preview" "$text" "$SITE_BASE/" "Open the release site"
fi

echo "Release tree: $status_release. Preview tree: $status_preview."
echo "Assembled $(find "$out" -type f | wc -l | tr -d ' ') files, $(du -sh "$out" | cut -f1) in $out."

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Pages site"
    echo ""
    echo "| Tree | Path | Result |"
    echo "| --- | --- | --- |"
    echo "| Release | \`$SITE_BASE/\` | $status_release |"
    echo "| Preview | \`$SITE_BASE/$PREVIEW_SUBPATH/\` | $status_preview |"
    echo ""
    echo "- Pages: $(find "$out" -name '*.html' | wc -l | tr -d ' ')"
    echo "- Files: $(find "$out" -type f | wc -l | tr -d ' ')"
    echo "- Size: $(du -sh "$out" | cut -f1)"
  } >> "$GITHUB_STEP_SUMMARY"
fi
