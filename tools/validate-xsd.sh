#!/usr/bin/env bash
#
# Validate the BPMN *core* of each file against the official OMG BPMN 2.0 XSD
# (Semantic / DI / DC), shipped with bpmn-moddle.
#
# SCOPE: this checks structural standard-conformance ONLY. The mappings (a FHIR
# ConceptMap) and fm: elements live in <extensionElements> and are accepted by
# the schema via processContents="lax" — i.e. a green XSD result does NOT mean
# the extensions are valid. The lint rules, tools/moddle-roundtrip.mjs and
# tools/validate-fhir-xml.mjs check those.
#
# Default mode is INFORMATIONAL: it prints per-file PASS/FAIL and a summary, then
# exits 0 even on failures (so it never blocks on the standard XSD's known
# limitations w.r.t. extensions). Pass --strict to make a schema-invalid core
# fail the run (exit 1).
#
# A path that does not exist or holds no diagram is an error in BOTH modes
# (exit 1): a run that skipped it would report on a file it never opened. A path
# is resolved against the directory the script is called from, as in the other
# conformance checks (tools/bpmn-files.mjs); the script does not change the
# working directory.
#
# Requires: node (to locate the XSD + file list) and xmllint (libxml2).
# Usage: tools/validate-xsd.sh [--strict] [file or directory ...]

set -uo pipefail

STRICT=0
FILE_ARGS=()
for arg in "$@"; do
  case "$arg" in
    --strict) STRICT=1 ;;
    -*)
      echo "validate-xsd: unknown option $arg" >&2
      echo "Usage: bash tools/validate-xsd.sh [--strict] [file or directory ...]  (write a path that starts with \"-\" as ./-name)" >&2
      exit 2
      ;;
    *) FILE_ARGS+=("$arg") ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "validate-xsd: node not found on PATH — skipping XSD validation (informational)."
  exit 0
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Resolve the file list (explicit args, else discovery) via the shared helper,
# before the informational skips below, so that a path that cannot be checked
# fails the run whether or not xmllint is installed. The helper's exit status
# is checked: read through a process substitution it would be lost. The helper
# prints the reasons itself.
if ! FILE_LIST="$(node "$SCRIPT_DIR/bpmn-files.mjs" "${FILE_ARGS[@]+"${FILE_ARGS[@]}"}")"; then
  echo "validate-xsd: could not resolve the file list — nothing was validated." >&2
  exit 1
fi
# (Plain `while read` loop — portable to bash 3.2 on macOS, which lacks `mapfile`.)
FILES=()
while IFS= read -r line; do
  [ -n "$line" ] && FILES+=("$line")
done <<< "$FILE_LIST"

if ! command -v xmllint >/dev/null 2>&1; then
  echo "validate-xsd: xmllint (libxml2) not found — skipping XSD validation (informational)."
  echo "             install it via: apt-get install libxml2-utils  /  brew install libxml2"
  exit 0
fi

# Locate the BPMN20.xsd shipped with bpmn-moddle. The package is a dependency
# of this repository, so it is looked up from the repository root, whatever
# the working directory is.
MODDLE_PKG="$(cd "$REPO_ROOT" && node -e "process.stdout.write(require.resolve('bpmn-moddle/package.json'))" 2>/dev/null)"
if [ -z "$MODDLE_PKG" ]; then
  echo "validate-xsd: bpmn-moddle not installed — skipping (run npm install --legacy-peer-deps)."
  exit 0
fi
XSD="$(dirname "$MODDLE_PKG")/resources/bpmn/xsd/BPMN20.xsd"
if [ ! -f "$XSD" ]; then
  echo "validate-xsd: BPMN20.xsd not found at $XSD — skipping."
  exit 0
fi

echo "validate-xsd: validating ${#FILES[@]} file(s) against BPMN20.xsd (core only)…"
echo

FAIL=0
for f in "${FILES[@]}"; do
  if out="$(xmllint --noout --schema "$XSD" "$f" 2>&1)"; then
    echo "✓ $f"
  else
    echo "✖ $f"
    echo "$out" | sed 's/^/    /' | head -8
    FAIL=$((FAIL + 1))
  fi
done

echo
if [ "$FAIL" -gt 0 ]; then
  echo "validate-xsd: $FAIL file(s) failed the BPMN-core schema."
  echo "validate-xsd: NOTE — extension content is not validated here (lax); see moddle-roundtrip."
  if [ "$STRICT" -eq 1 ]; then
    exit 1
  fi
  echo "validate-xsd: informational mode — not failing the run (use --strict to enforce)."
  exit 0
fi
echo "validate-xsd: OK (BPMN core is schema-valid)."
