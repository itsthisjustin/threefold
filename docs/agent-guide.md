# Agent Guide

ThreeFold is designed from the ground up for coding agents (Claude Code, Codex, Antigravity, Gemini CLI, and similar tools). Every step — authoring, compiling, rendering, inspecting, and playtesting — can run from the command line without a GUI editor.

## Install ThreeFold

[Copy the installation prompt](https://threefold.build/#agents) into your agent or [read it directly](https://threefold.build/install.txt). It checks the current installation, installs the CLI if needed, runs `threefold setup` and checks the result with `threefold doctor --json`. See [Getting Started](getting-started.md) for the terminal commands.

Use `threefold update --check --json` to compare the installed SDK with the published release on CLI 0.1.2 or later. When asked to upgrade a game, run `threefold update --project` from its folder and review both npm files. Use `threefold update --global` only for the standalone installation. Preserve local development links. [Update details](cli.md#update-the-cli-and-sdk).

## Game source

Build the world in Three.js (JS or TS). Write all new game behavior in TypeScript,
including input, camera behavior, menus, HUD, saves and level flow. Use
`defineScript` from `threefold/runtime` and attach the entry point through
`userData.threefold.script` or `player.script`. Paths are relative to the scene.
Use supported Defold APIs from TypeScript.

Do not handwrite game Lua, Defold `.script`, `.gui_script` or `.render_script`
files, replace the SDK host, patch generated resources or bypass script compilation.
This applies even when a game already has a custom Lua host. Keep legacy behavior
working and identify the integration needed to run TypeScript before adding features.

If a capability is missing, describe the gap. When SDK changes are in scope,
implement reusable support in the SDK with a test and expose it to game authors.
Otherwise report the limitation before taking a native approach. Keep engine Lua
and shader implementation in the SDK unless the user explicitly requests a custom host.

Choose the shipping platform first. From the game root, run
`threefold build --target native` for the host desktop or
`threefold build --target html5` for the browser.

For iPhone or iPad, use `threefold build --project-only` and run
Bob on `.build/project` with `arm64_sim-ios` for Simulator or `arm64-ios` for a
device. Follow the [iOS instructions](cli.md#native-ios-builds)
to check the Defold executable and archives and launch the app on the requested
target. A web tour proves browser behavior only. Report native blockers and get
explicit approval before substituting a WebView.

Declare the scene and title in `threefold.config.ts` at the game root.
Use scene scripts by default.
Configure HUD, assets, input and effects there as needed. A custom TypeScript
`main` replaces player and object script dispatch. Let the SDK generate the
collection and resources. See `docs/components.md` in the SDK.

For a project that already owns a Defold collection, use `buildComponents`
from `threefold/components` for TypeScript game and GUI entry points.
See `docs/components.md` in the SDK checkout. Verify these callbacks in the
actual project bundle. Scene validation only covers scene scripts.

For scene scripts, run `threefold validate <scene> --json` and check the expected entry points in
`scripts`. Built-in scripts alone can pass validation. Prove the behavior with a
tour in Defold.

## How agents learn ThreeFold (without pointing them at this repo)

There are **three** ways an agent can work with ThreeFold from any project directory:

### 1. Standalone project scaffolding (`threefold init`)

When you run `threefold init my-game`, ThreeFold writes:
- `AGENTS.md` — concise project-level workflow and CLI commands.
- `CLAUDE.md` — `@AGENTS.md`, loaded automatically by Claude Code.
- `.agents/skills/threefold/SKILL.md` — the full portable Agent Skill, discovered automatically by skill-aware agents.

Run `cd my-game && npm install`. The new game pins its own SDK dependency. Edit `scenes/main.js` and scripts under `scenes/scripts/` (`scripts/` in the room quickstart). Use `npm run render` and `npm run tour` to capture and check the result.

The [starter guide](starters.md) pairs each game with its source files, controls and tests. In the SDK checkout, run `npm run arcade` for a local menu of all five HTML5 releases. Use the [arcade checks](verification.md#testing-a-shared-arcade) on a shared build. All five games have a [controller tour](verification.md#testing-controller-input). Test interruption while a control is held and verify release, pause or recovery in the script.

To reproduce a variation, keep the chosen `--set` values with the project. Run `threefold list generators` for source IDs and `threefold studio scenes/main.js` to inspect the current project. Check [generator limits](generators.md) and test the authored scene in Defold.

### 2. Global Agent Skill (`threefold skill install`)

If you want your coding agent to know ThreeFold across *all* workspaces (even before running `threefold init`), install the portable Agent Skill (`skills/threefold/SKILL.md`):

```bash
threefold skill install            # -> ~/.agents/skills/threefold/SKILL.md
threefold skill install --claude   # -> ~/.claude/skills/threefold/SKILL.md
threefold skill install --project  # -> ./.agents/skills/threefold/SKILL.md
```

Each installation copies `SKILL.md` from the CLI you run. To refresh an older game's copy after updating its SDK, review local edits first, then run `npx threefold skill install --project` in the game root. This replaces the skill and leaves your game instructions in `AGENTS.md` intact.

### 3. Machine-readable web docs (`llms.txt`)

The [website repository](https://github.com/itsthisjustin/threefold-site) builds Studio and the HTML guides from a pinned SDK revision. [llms.txt](https://threefold.build/llms.txt) links to the original Markdown so agents can read the workflow, examples and API directly.

## Machine-friendly CLI design

Every `threefold` command is designed for programmatic agent use:

- **Structured JSON output:** pass `--json` to `list`, `describe`, `inspect`, or `validate` for parseable output.
- **Live schema discovery:**
  - `threefold help` — text overview of commands and flags.
  - `threefold schema metadata` — exact JSON schema for `userData.threefold`.
  - `threefold list assets` & `threefold describe <asset-id>` — registered procedural assets and their typed parameter schemas.
- **Deterministic exit codes:**
  - `0` — success
  - `1` — validation, test, tour, or assertion failure
  - `2` — CLI usage error
  - `3` — build or screenshot capture failure
  - `4` — environment/toolchain problem (run `threefold doctor`)

## The agent verification loop

A disciplined agent loop in ThreeFold follows four rules:

1. **Always check `.threefold/NEXT.md` first** if it exists in an existing project, and run `threefold checkpoint verify` before making changes.
2. **A successful build is not visual success.** Run `threefold render <scene> --views all` and **open the PNGs** with an image-reading tool. Compare against Three.js with `threefold compare <scene>`. Choose thresholds for the scene after reviewing the differences.
3. **Screenshots are not gameplay.** Prove every interactive mechanic with `threefold tour <scene> --tour all` using `walk`, `look`, `use`, and real `input` steps — not `player` teleports or `interact` shortcuts.
4. **Prove your tests can fail.** Write paired tours (intended path, alternative path, blocked/failure cases, recovery, reset, persistence across `reload`), then temporarily break the mechanic to confirm the tour fails before trusting it.

## Recommended starter prompts

**Starting a brand-new game:**
> Use the ThreeFold skill to scaffold a new project in `./my-game` with `threefold init`, install dependencies, verify `npx threefold doctor`, and build a small interactive puzzle room with a locked door, a key inside a drawer, and paired tours proving both the happy path and locked-door failure. Render all views and show me the screenshots.

**Working inside the ThreeFold repo:**
> Read `AGENTS.md`, run `bin/threefold doctor`, then render and tour `starter.bellwether` and show me the screenshots.
