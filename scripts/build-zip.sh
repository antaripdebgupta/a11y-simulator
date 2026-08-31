#!/usr/bin/env bash
# build-zip.sh — Build the extension and package dist-chrome and dist-firefox into zips.
#
# Usage:
#   bash scripts/build-zip.sh
#
# Requirements: node, npm, jq, zip

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

cd "${ROOT_DIR}"

if ! command -v jq &>/dev/null; then
  echo "✗ ERROR: 'jq' is required but not installed. Install it with:" >&2
  echo "  sudo apt-get install jq   # Debian/Ubuntu" >&2
  echo "  brew install jq           # macOS" >&2
  exit 1
fi

build_target() {
  local target="$1"
  echo "=========================================="
  echo "▶ Building for target: ${target} …"
  echo "=========================================="
  
  npm run "build:${target}"

  local target_dir="dist-${target}"

  if [[ ! -f "${target_dir}/manifest.json" ]]; then
    echo "✗ ERROR: ${target_dir}/manifest.json not found — build may have failed." >&2
    exit 1
  fi
  echo "✓ ${target_dir}/manifest.json exists"

  if [[ ! -f "${target_dir}/content/index.js" ]]; then
    echo "✗ ERROR: ${target_dir}/content/index.js not found — content script was not built." >&2
    exit 1
  fi

  if grep -qE '^\s*import\s' "${target_dir}/content/index.js"; then
    echo "✗ ERROR: ${target_dir}/content/index.js contains 'import' statements." >&2
    echo "  This indicates the content script was not bundled as an IIFE." >&2
    echo "  Check vite.content.config.ts and ensure build.lib.formats = ['iife']." >&2
    exit 1
  fi
  echo "✓ ${target_dir}/content/index.js exists and contains no import statements"

  local version
  version="$(jq -r '.version' "${target_dir}/manifest.json")"

  if [[ -z "${version}" || "${version}" == "null" ]]; then
    echo "✗ ERROR: Could not read version from ${target_dir}/manifest.json" >&2
    exit 1
  fi
  echo "✓ Extension version: ${version}"

  local zip_name="a11y-simulator-${target}-v${version}.zip"
  local zip_path="${ROOT_DIR}/${zip_name}"
  [[ -f "${zip_path}" ]] && rm -f "${zip_path}"

  echo "▶ Creating ${zip_name} …"
  (cd "${ROOT_DIR}/${target_dir}" && zip -r "${zip_path}" . --quiet)
  
  local size_bytes
  size_bytes="$(wc -c < "${zip_path}")"
  local size_kb=$(( (size_bytes + 1023) / 1024 ))
  echo "✓ Done: ${zip_name} (${size_kb} KB)"
  echo "  Full path: ${zip_path}"
}

build_target "chrome"
build_target "firefox"

echo "=========================================="
echo "✓ All builds finished successfully!"
echo "=========================================="
