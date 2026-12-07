#!/usr/bin/env bash
# Prepare a fresh clone of this repository for use outside Lovable.
#
# The checked-in bun.lock points at Lovable's private package store, which
# only works inside Lovable. This script removes the one Lovable-only
# dependency, deletes that lock file, and installs everything from the
# public npm registry instead. Run it once after cloning:
#
#   ./scripts/install-public.sh
#
# Requires bun (https://bun.sh).
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v bun >/dev/null 2>&1; then
  echo "bun is required. Install it from https://bun.sh and re-run." >&2
  exit 1
fi

# Drop the Lovable-only build helper; vite.config.ts falls back to the same
# plugin stack assembled from public packages when it is absent.
bun -e '
  const fs = require("fs");
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) {
    if (pkg[section]) delete pkg[section]["@lovable.dev/vite-tanstack-config"];
  }
  fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
'

# The checked-in lock file references Lovable's private store; regenerate it
# against the public npm registry.
rm -f bun.lock

bun install --registry=https://registry.npmjs.org

echo
echo "Done. You can now run: bun run dev"
