# ThreeFold

**Three.js in, native Defold games out, built and verified by coding agents.**

![Bellwether gameplay built with ThreeFold](https://threefold.build/docs/media/bellwether.gif)

ThreeFold is a toolchain for making 3D games with a coding agent (Claude Code,
Codex, Antigravity and others). You describe the world in ordinary
**Three.js**: models, materials, lights, cameras, animation and sound.
ThreeFold compiles it into native **Defold** resources: meshes, collision,
lighting, skinning and morph targets. Gameplay is written as **TypeScript
scripts** and compiled to Lua. Then the tools check the result from the command
line: they render it in the real Defold engine, compare it with a Three.js
preview, and drive a player through the game with scripted tours that walk,
look, use and assert.

Three.js, Node and TypeScript are development tools only. The shipped game is
a plain Defold project: native binaries for desktop, mobile and (with Defold's
console SDKs) consoles.

Check [what TypeScript can be converted](docs/components.md#what-can-be-converted) before porting gameplay.
For complete game builds with `threefold.config.ts`, see [TypeScript game and GUI components](docs/components.md).
The [full Bellwether acceptance test](tools/test-bellwether.sh) runs separately from the SDK tests and requires the sibling game checkout.

## For coding agents

[Copy the install prompt](https://threefold.build/#agents) into Codex, Claude Code, Antigravity or your coding agent. It checks for an existing CLI, installs the tools and reports any missing prerequisites. The [plain text prompt](https://threefold.build/install.txt) works in any agent with terminal access.

1. **Create a standalone game with the installed CLI**

   ```bash
   threefold init my-game
   cd my-game && npm install
   npm run build
   ```
   Point any coding agent at `my-game/` — it immediately has `AGENTS.md`, `CLAUDE.md`, and `.agents/skills/threefold/SKILL.md`.
2. **Portable Agent Skill (works across any folder):**
   ```bash
   threefold skill install                   # installs to ~/.agents/skills/threefold/SKILL.md
   threefold skill install --claude          # installs to ~/.claude/skills/threefold/SKILL.md
   ```
   The skill source lives at [`skills/threefold/SKILL.md`](skills/threefold/SKILL.md).
3. **Inside this repository:**
   **Read [`AGENTS.md`](AGENTS.md).** It is the complete manual: setup, every command, the authoring API, metadata, gameplay scripts, tours and what is not implemented yet. Claude Code loads `AGENTS.md` automatically through `CLAUDE.md`.

A good first prompt in a fresh clone:

> Read AGENTS.md, do the setup until `bin/threefold doctor` passes, then
> render and tour `scenes/quickstart_bellwether.js` and show me the screenshots.

## Documentation & Website

- **[Getting Started](docs/getting-started.md)** — Setup, first render/tour, and starting your own standalone game project (`threefold init`).
- **[Agent Guide](docs/agent-guide.md)** — How coding agents work with ThreeFold (skills, `AGENTS.md`, JSON output, exit codes, and the verification loop).
- **[Authoring Guide](docs/authoring.md)** — Three.js scenes, `builder()`, PBR materials & UVs, lights & probes, glTF, rigs, skinning, morphs, viewmodels, sound, and functional contracts.
- **[GPU instancing](docs/instancing.md)** covers shared Defold Models, editable copies, automatic fallback and measured performance.
- **[Scripting Guide](docs/scripting.md)** — TypeScript-to-Lua gameplay scripts, `defineScript`, [animation events](docs/scripting.md#animation-events), hooks, runtime API, and `stdlib/`.
- **[Verification Guide](docs/verification.md)** — Renders, browser vs Defold diffs, scripted tours, paired runs, record/replay, `verify-build`, `evidence`, and `checkpoint`.
- **[CLI Reference](docs/cli.md)** — Every command, flag, and exit code.
- **[Diagnostics](docs/diagnostics/README.md)** — Symptom-by-symptom troubleshooting recipes.
- **[Design Decisions](docs/decisions.md)** — Architecture notes and engineering findings.
- **[SDK roadmap](docs/roadmap.md)** — Current capabilities, triangle and batch counts from Studio and the starter games, and next steps for rendering performance and lighting.
- **[Starter games](docs/starters.md)** — Build and play all five games with `npm run arcade`. Run `npm run arcade:check` for controls and phone layouts, then `npm run arcade:tours` for full walkthroughs of the built games.
- **[Studio and generators](docs/generators.md)** — Author seeded assets, save recipes and start a project with the same parameters.
- **Website** — [threefold-site](https://github.com/itsthisjustin/threefold-site) contains the public site, screenshots, and publishing instructions. It builds the online Studio and guides from a pinned SDK revision. Local Studio and Arcade run from this checkout.

## Quick start (humans)

Use Node.js 23.6+ and Java 25+. On Apple silicon, [ThreeFold Editor](https://threefold.build/#editor)
can install Java through **Help → Game Tools…**. The CLI checks that runtime automatically.
You can also set `JAVA=/path/to/java` or use a JDK on your PATH. The stock Defold
editor is optional. We verify desktop builds on Apple silicon. Linux HTML5 builds are untested.

```bash
npm install -g https://threefold.build/downloads/threefold.tgz
threefold setup
threefold doctor
threefold init my-game
cd my-game && npm install
npm run play
```

The CLI installs from a versioned npm archive. Each new game pins its SDK in `package.json`. For source contributions, follow the [checkout instructions](AGENTS.md#setup-a-fresh-clone). Commands starting with `bin/threefold` run in that checkout.

The default quickstart is **Bellwether**. Read the terminal’s work order, find a fuse, tune the radio and report back. Run `threefold list quickstarts` or try `threefold init after-hours --quickstart skate`. [See all quickstarts and controls](docs/getting-started.md#3-choose-a-quickstart).

All five games support [controller input](docs/starters.md#playing-with-a-controller). Try `bin/threefold tour starter.wave_shooter --tour controller` to test twin-stick aiming, disconnect and restart with a simulated browser gamepad.

## Design a variation

Open [ThreeFold Studio](docs/generators.md) to [furnish a building](docs/generators.md#furnish-a-building), [plant a meadow](docs/generators.md#plant-a-meadow), [build a fleet and grow trees](docs/generators.md#build-a-roadside-scene), [fracture a mesh](docs/generators.md#fracture-a-mesh), shape a deck, light a skyline, build a street, paint a sprite sheet, tune a radio or lay out a railway. Keep variations, export the visible art as a GLB or copy the command to create a playable project with your settings.

[WeedsJS by maxliebscher](https://github.com/maxliebscher/WeedsJS) supplies [Studio’s wildflowers, grasses and crops](https://threefold.build/studio#item=gen.weeds). Daniel Greenheck’s [EZ Tree](https://github.com/dgreenheck/ez-tree) and [Three Piñata](https://github.com/dgreenheck/three-pinata) power tree growth and mesh fracture. Studio uses the upstream packages at authoring time. See the [project credits and licenses](THIRD_PARTY_NOTICES.md) and [Bellwether’s before and after views](https://threefold.build/bellwether).

```bash
bin/threefold list generators
bin/threefold studio deck
# In another terminal in the SDK checkout
bin/threefold init ../after-hours --quickstart skate --set seed=17 --set printStyle=tide
```

Each tool also works as a Three.js import. The [starter games](docs/starters.md) show how to use the same data for artwork, gameplay and tests. The optional [AstrobotanyJS greenhouse](examples/astrobotany) demonstrates converting generated plants, baked growth and swaying leaves to Defold.

## What a source looks like

```js
import * as THREE from 'three';
import { builder } from 'threefold/authoring';

export const id = 'crate';
export default function crate() {
  const b = builder();
  const pine = new THREE.MeshStandardMaterial({ color: 0xc29a6b, roughness: 0.75 });
  b.box(pine, [0, 0.2, 0], 0.6, 0.4, 0.4, { bevel: 0.01, solid: true });
  b.moving('lid', [0, 0.4, -0.2],
    { interaction: { type: 'hinge', axis: [1, 0, 0], angle: -100, pivot: [0, 0, 0] } },
    () => b.box(pine, [0, 0.015, 0.2], 0.62, 0.03, 0.42, { bevel: 0.006 }));
  return b.root;
}
```

Plain Three.js works too: `MeshStandardMaterial`, textures, glTF via
`GLTFLoader`, `AnimationClip`s, skinned meshes, point and spot lights, light
probes. `scenes/` has a reference scene for each feature, with sample tours for gameplay and animation.

## Repository layout

| Path | What it is |
|---|---|
| `bin/threefold` | The CLI (`bin/threefold help`). |
| `packages/` | The tooling, all JavaScript: `authoring` (builder, rigs, sound, probes), `generators` (optional scene and asset tools), `scene` (Three.js → IR), `compiler` (IR → Defold resources), `scripts` (TypeScript → Lua), `playtest` (tours, record and replay), `preview` (browser preview), `cli`. |
| `preview/` | The Defold project that compiled scenes are built into, with the runtime core (`preview/threefold/runtime/`) and renderer. |
| `main/` | Shaders and Defold render materials shared by the Defold project. |
| `stdlib/` | Standard gameplay scripts (player, hinge, slider, collectible…) written in TypeScript; read them as examples. |
| `assets/`, `scenes/` | Asset constructors and reference scenes. |
| `skills/` | Portable Agent Skill (`skills/threefold/SKILL.md`) for Claude Code, Codex, Antigravity, etc. |
| `tests/` | The test suite (`bin/threefold test`). |
| `docs/` | Guides, CLI reference, design decisions, and diagnostics. |

## Status

ThreeFold is young and moving quickly. `AGENTS.md` documents only what is
implemented and lists what is not yet. Native verification is exercised on
macOS (Apple Silicon). Other desktop platforms build but are not yet verified.

## License and third-party components

ThreeFold is MIT licensed (see [`LICENSE`](LICENSE)).
See [Third-party notices](THIRD_PARTY_NOTICES.md) for bundled fonts, Three.js,
and the Mulberry32 implementation.

- **Defold**: games are built with Defold's `bob.jar`, which is downloaded by
  `tools/fetch-bob.sh` and not redistributed here. Defold is distributed under
  the [Defold License](https://defold.com/license/).
- npm dependencies (Three.js, Playwright, TypeScriptToLua, @ts-defold/types)
  are under their own licenses.

## Acknowledgements

ThreeFold's design learned from
[Swingverse](https://github.com/earthtojake/swingverse),
[Kowloon](https://github.com/Nailai-AI-DLL/kowloon),
[Frostline](https://github.com/Toltecs101/frostline),
[Slop Hill](https://github.com/SchroederNathan/slop-hill),
[Defold BRDF Deferred Rendering V2](https://github.com/martianovdev/Defold-BRDF-Deferred-Rendering-V2),
and PJ Accetturo's
[GAME.md](https://gist.github.com/theatlas-hub/3b0c9acff4ae13ce65025151faa184ae)
(playable-first grayboxing, interchangeable art and paired input tests).
