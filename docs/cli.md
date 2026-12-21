# CLI Reference

[Install with your agent](https://threefold.build/#agents) or follow the [terminal instructions](getting-started.md#1-install-threefold-once). Use `threefold <command> [args] [--json]` on PATH, `npx threefold` inside an installed game, or `bin/threefold` for SDK development.

Use `--json` with commands such as `list`, `describe`, `validate`, `tour`, and `evidence`. Help and preview messages are plain text.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success |
| `1` | Validation, test, comparison, or tour failure |
| `2` | CLI usage error |
| `3` | Build or screenshot capture failure |
| `4` | Environment/toolchain error (run `threefold doctor`) |

## Project & Agent Setup

| Command | Description |
|---|---|
| `clean [--dry-run] [--json]` | Run from the SDK checkout or a game root. Preview with `threefold clean --dry-run`, then run `threefold clean` to remove compiler caches and Bob build intermediates. Keeps exported project sources, bundles, checkpoints, recordings and artifacts. |
| `init [dir] [--quickstart id] [--set key=value] [--force]` | Creates a project pinned to the installed SDK version. Bellwether is the default (`package.json`, `scenes/main.js`, `scenes/scripts/terminal.ts`, `AGENTS.md`, `CLAUDE.md`, `.agents/skills/threefold/SKILL.md`). |
| `skill [show\|install [dir]]` | Shows the Agent Skill path or installs `SKILL.md` (`--claude` for `~/.claude/skills/threefold`, `--project` for `.agents/skills/threefold`, default `~/.agents/skills/threefold`). |
| `--version` | Prints the SDK version. |
| `update [--check] [--project\|--global]` | Checks or updates the CLI and SDK together. Accepts `--json`. |
| `setup [--no-browser]` | Prepares the Defold builder and the matching Chromium for screenshots and tests. Use `--no-browser` to skip Chromium. |
| `doctor` | Checks Java 25+, the builder, Node.js, dependencies, headless Chromium and the preview project. |

### Update the CLI and SDK

The CLI and compiler ship as a single package. Use the global `threefold` command for updates. If your CLI predates 0.1.2, run `npm install -g https://threefold.build/downloads/threefold.tgz` once to get the update command.

```bash
threefold update --check       # read-only, shows the active scope and published version
threefold update --project     # update this npm game only
threefold update --global      # update the standalone install only
```

Inside an npm game, `threefold update` replaces its pinned ThreeFold archive in `package.json`, updates `package-lock.json` and installs the matching CLI and SDK. Review and commit both files together. Direct game commands such as `threefold build` prefer the installed project CLI. Run `npm install` after pulling changes from a teammate.

Outside a game, `threefold update` updates the global npm installation. Use `--project` in scripts to prevent falling back to the global install. The editor’s private CLI follows the editor release. Linked development SDKs, custom dependency sources and projects using another package manager retain their existing setup.

The updater reads [release metadata](https://threefold.build/downloads/threefold.json), verifies the versioned archive’s size and SHA-256 and checks npm’s integrity value before editing a game. It runs npm with lifecycle scripts disabled. It skips downgrades. Normal builds never check for updates. Run `threefold setup` if a release requires new build tools or Chromium.

With `--json`, inspect `scope`, `status` and `changed`. A successful check can report `current`, `available`, `ahead` or `skipped`. A completed installation reports `updated`. Network, verification and installation failures exit nonzero.

## Discovery

| Command | Description |
|---|---|
| `list quickstarts` | Lists the installed starter IDs. Add `--json` for controls. |
| `list generators` | Lists generated assets, their source IDs and related quickstarts. |
| `list assets` | Lists registered asset constructors (`assets/**` plus `THREEFOLD_ASSETS`). |
| `describe <asset-id>` | Prints parameter schema: type, default, min, max, allowed values, description. |
| `schema metadata` | Prints the `userData.threefold` JSON schema. |

## Studio and generated scenes

Use `threefold studio [generator|starter|scene] [--set key=value] [--port n]` to serve the [visual parameter editor](generators.md) on localhost. Use `--json` for the URL. Stop the server with Ctrl-C. The default generator is `deck`. An explicit scene path edits that scene alone. Three.js shows the artwork and baked clips. Gameplay requires the Defold build.

Commands that take a scene also accept `gen.<name>` for a generator or `starter.<name>` for a bundled game scene, for example `threefold validate gen.street --set time=night` and `threefold play starter.skate`. The legacy `room` scaffold is available through init. Repeat `--set` for multiple parameters. During init, values become editable defaults for the new project. The CLI validates them against the scene’s exported `params`.

## Validation & Inspection

| Command | Description |
|---|---|
| `validate <source>` | Normalizes, compiles, and type-checks gameplay scripts; exits `1` on errors. |
| `inspect <source>` | Reports compiled triangles, batches, [instance counts and representation](authoring.md#instanced-meshes), motion groups, collision bodies, interactive objects, lights, views, and tours. [Draw counts are estimates](roadmap.md#geometry-baseline). |
| `normalize <file.glb\|gltf> [--width m] [--pivot ...] [--out file]` | Validates a glTF model (units, handedness, bounds, normals, textures, hierarchy, collision fit) and writes a normalized copy without modifying the original. |
| `verify-geometry <source>` | Checks triangle equivalence, [shared shapes and ordered copies](instancing.md#verify-the-output), and the binary contents of `.buffer` and `.glb` resources. |
| `verify-resources [source]` | Checks compiled and bundled files against SHA-256 manifests. |
| `test` | Runs the ThreeFold test suite (`tests/*.test.mjs`). |

## Build, Render & Preview

Headless Chromium uses SwiftShader by default. On macOS, set `THREEFOLD_WEBGL=metal` to request Metal for hardware-accelerated WebGL during renders, comparisons and HTML5 tours. Use the same renderer for both sides of a visual comparison.

| Command | Description |
|---|---|
| `compile <source> [--force]` | Writes IR to `generated/<id>/` and Defold resources to `preview/`. The installed CLI puts both directories under the game’s `.threefold/work/`. Cached on source import graph, params, and compiler files. |
| `build [--target native\|html5] [--variant release\|debug] [--entry game\|debug] [--output dir]` | Build the game in `threefold.config.ts` for the host desktop or the browser. Defaults to a host desktop release unless the project specifies a target. |
| `build --project-only [--variant debug] [--entry game]` | Write the managed Defold project to `.build/project` and leave existing bundles alone. The editor can then run Bob for its selected platform. |
| `build <source>` | Compiles and bundles the Defold project for HTML5 with `bob.jar`. |
| `render <source> [--target defold\|browser] [--views a,b\|all\|orbit] [--output dir\|file.png] [--no-build]` | Captures screenshots to `artifacts/<id>/<target>/<view>.png` (default target: `defold`). |
| `play <scene> [--host h] [--port n]` | Builds and serves the playable HTML5 game on localhost by default. |
| `preview <source> [--port n]` | Starts a live Three.js visual preview without gameplay scripts (reload after edits). |

### Native iOS builds

From the game root, export the playable game with `threefold build --project-only --variant debug --entry game`. Run [Defold’s Bob](https://defold.com/manuals/bob/) in `.build/project`. Use the same value for `--platform` and `--architectures`.

- **Simulator on Apple silicon** — choose `arm64_sim-ios`. Install and launch with `xcrun simctl`.
- **Physical iPhone or iPad** — choose `arm64-ios`. Get approval before signing. Install and launch with `xcrun devicectl`.

Before installing, check that `CFBundleExecutable` names the Defold engine for the requested platform. Confirm `game.projectc`, `game.arci`, `game.arcd` and `game.dmanifest` are present and nonempty. After launch, inspect a running game frame. The [ThreeFold skill](../skills/threefold/SKILL.md) includes the commands in its **Native iOS** section.

Report simulator and device results separately. A web tour covers the browser only. If native packaging fails, report the blocker and get explicit approval before substituting a WebView.

### Debug a standalone game

Run these from the folder containing `threefold.config.ts`. Choose the first command when another tool will build the exported project.

```sh
npx threefold build --project-only --variant debug --entry game
npx threefold build --target html5 --variant debug --entry game
```

`--entry game` keeps the normal main and HUD even if the project configures a replay. A debug build without this flag still selects the configured debug overrides. Use `--entry debug` to require them explicitly. A release always uses the game entry.

`--project-only` skips Java, Bob and bundling. Its JSON result includes `project`, `projectOnly: true` and `dist: null`. Use a separate build command for an HTML5 bundle. Repeated exports of a [cached scene](components.md) can retain Bob’s incremental files when the entry, resource names and project settings match. The result reports this as `reusedBuild`. Pass `--force` for a fresh export.

## Playtest, Diff & Release Verification

| Command | Description |
|---|---|
| `tour <source> [--tour name\|all] [--target defold\|native\|browser] [--native-input actions] [--visual graybox\|final] [--fps n] [--viewport WxH]` | Runs each tour in a fresh game. For `--target native` use [bound actions](verification.md#native-action-tests) to test script input. |
| `compare <source> [--views a,b \| --tour name] [--max m --max-changed c]` | Renders both browser and Defold targets and writes `artifacts/<id>/comparison.html` or `artifacts/<id>/compare-<tour>/comparison.html` for tour comparisons. |
| `compare <source> --behavior [--tour name\|all]` | Runs tours with graybox and final visuals and diffs behaviour (`artifacts/<id>/behavior.json`). |
| `record <scene> [--drive tour] [--viewport WxH] [--fixed 60] [--host h --port n]` | Records keyboard, pointer, wheel and touch input with or without a first-person player (`F9` saves) or an input-only tour, frame-locked (`recordings/<scene>-*.json`). |
| `replay <recording.json> [--repeat n] [--video]` | Replays recorded input through the game's listeners; compares state/trace and reports frame timings. |
| `verify-build <scene> [--tour all\|name\|none] [--recording file\|none] [--native none\|--native-input actions] [--keep]` | Checks clean copies, hashes, and workspace paths. HTML5 runs offline with tours and replays. Native network access is unrestricted and native input tours can be skipped. Review unverified items. |
| `evidence <scene> [--reviewed "note"]` | Writes `artifacts/<id>/evidence.json`. For a passing exit status run the tours, `compare --behavior` and `verify-build` on the same source first. Review reported gaps separately. |
| `checkpoint save\|verify\|compare\|restore ...` | Saves/verifies/compares/restores verified playable builds in `.threefold/checkpoints/` and maintains `.threefold/NEXT.md`. |

Pass scene/asset parameters to any `<source>` command with `--set key=value`.
