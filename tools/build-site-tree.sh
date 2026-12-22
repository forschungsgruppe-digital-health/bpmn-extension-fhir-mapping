#!/usr/bin/env bash
#
# Build the published tree of ONE checkout: documentation site, API reference
# and demo, assembled into one directory.
#
#   tools/build-site-tree.sh <source-dir> <base-path> <output-dir> [--skip-install]
#
#   <source-dir>  a checkout of this repository (any branch)
#   <base-path>   URL path the tree is served from, without a trailing slash,
#                 e.g. /bpmn-extension-fhir-mapping or
#                 /bpmn-extension-fhir-mapping/preview/dev
#   <output-dir>  directory to assemble into (created; must be empty or absent)
#
# GitHub Pages serves one site per repository and every deployment replaces
# the whole site. The release site (main) and the preview (dev) therefore have
# to be in the same artifact, which means a workflow running on one branch also
# builds the tree of the other. This script is that one build recipe: the
# workflows call it once per tree. It runs the npm scripts of <source-dir>, so
# each branch is built by its own toolchain; only this wrapper comes from the
# branch the workflow runs on.
#
# Exit status:
#   0  tree built and link-checked
#   3  <source-dir> has no documentation site (nothing was built)
#   *  the build or one of its gates failed
#
# Not part of `npm run verify`: it installs the documentation site's
# dependencies and runs a full site build.
set -euo pipefail

if [ "$#" -lt 3 ]; then
  echo "Usage: $0 <source-dir> <base-path> <output-dir> [--skip-install]" >&2
  exit 2
fi

tools_dir="$(cd "$(dirname "$0")" && pwd)"
source_dir="$(cd "$1" && pwd)"
base_path="/$(printf '%s' "$2" | sed -e 's#^/*##' -e 's#/*$##')"
mkdir -p "$3"
output_dir="$(cd "$3" && pwd)"
skip_install="${4:-}"

if [ -n "$(ls -A "$output_dir")" ]; then
  echo "Output directory $output_dir is not empty." >&2
  exit 2
fi

group() { if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::group::$1"; else echo "== $1"; fi; }
endgroup() { if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::endgroup::"; fi; }

cd "$source_dir"

if [ ! -f docs-site/package.json ] || ! node -e '
  const scripts = require("./package.json").scripts || {};
  for (const name of ["docs:types", "docs:gate", "docs:namespace:stage", "docs:versions", "build"]) {
    if (!scripts[name]) process.exit(1);
  }
'; then
  echo "No documentation site in $source_dir; nothing to build."
  exit 3
fi

if [ "$skip_install" != "--skip-install" ]; then
  group "Install package dependencies"
  npm ci --legacy-peer-deps
  endgroup

  group "Install documentation site dependencies"
  npm ci --prefix docs-site
  endgroup
fi

group "Check documentation types"
npm run docs:types
endgroup

group "Check API documentation coverage"
npm run docs:gate
endgroup

group "Stage namespace artifacts"
npm run docs:namespace:stage
endgroup

group "Generate version matrix"
npm run docs:versions
endgroup

group "Build documentation site (base $base_path)"
# docs:gate has already generated the TypeDoc output for the sidebar.
DOCS_BASE_PATH="$base_path" npm --prefix docs-site run build
endgroup

group "Build demo application (base $base_path/demo/)"
BASE_PATH="$base_path/demo/" BUILD_SOURCEMAP=false npm run build
endgroup

group "Assemble the tree"
cp -R docs-site/dist/. "$output_dir/"
mkdir -p "$output_dir/demo"
cp -R demo/dist/. "$output_dir/demo/"
echo "Assembled $(find "$output_dir" -type f | wc -l | tr -d ' ') files, $(du -sh "$output_dir" | cut -f1)."
endgroup

group "Check internal links"
# The checker of the branch the workflow runs on, applied to this tree.
node "$tools_dir/check-site-links.mjs" "$output_dir" --base "$base_path" --repo-root "$source_dir"
endgroup
