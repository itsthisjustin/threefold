#!/usr/bin/env bash
# Use the npm archive and a clean prefix. Never resolve threefold via the checkout.
set -euo pipefail
dir="$(cd "${1:?Expected a release directory}" && pwd -P)"
archive="$(node --input-type=module -e 'import {artifact} from "./tools/release-cli.mjs"; console.log(artifact(process.argv[1]).info.file)' "$dir")"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
unset NODE_PATH THREEFOLD_ROOT THREEFOLD_CWD
cd "$scratch"
npm install --ignore-scripts --no-audit --no-fund --prefix "$scratch/tools" --global "$dir/$archive"
export PATH="$scratch/tools/bin:$PATH"
test "$(command -v threefold)" = "$scratch/tools/bin/threefold"
threefold setup --no-browser
threefold doctor
threefold init test-game
cd test-game
node -e 'const info = require(process.argv[1]); if (require("./package.json").dependencies.threefold !== info.url) throw Error("Incorrect game pin")' "$dir/cli.json"
# The versioned public URL only exists after the publish job.
npm install --ignore-scripts --no-audit --no-fund "$dir/$archive"
node -e 'const info = require(process.argv[1]), pkg = require("./node_modules/threefold/package.json"); if (pkg.version !== info.version || pkg.threefoldDistribution !== info.url) throw Error("Incorrect local SDK")' "$dir/cli.json"
npm run validate
npm run build -- --project-only --variant debug --entry game
threefold verify-geometry node_modules/threefold/scenes/pines.js
threefold tour node_modules/threefold/scenes/instance_pool.js --tour reuse
threefold tour node_modules/threefold/scenes/freight.js --tour delivery
