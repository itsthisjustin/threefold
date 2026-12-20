# ThreeFold

**Build in Three.js and TypeScript. Ship native games for desktop, mobile, and consoles with no web runtime or web dependencies.**

[Quick start](#quick-start-humans) · [For coding agents](#for-coding-agents) · [ThreeFold vs. ThreeRT](#why-choose-threefold-over-threert)

![ThreeFold gameplay montage with Bellwether on a TV beside an Xbox, Last Stop on a MacBook, Orchard Line on an iPad, After Hours on an iPhone, and Pixel Vale on a Nintendo Switch](https://threefold.build/docs/media/showcase.gif)

Start with one of [five playable games](docs/starters.md) or build your own.
Design the world in Three.js and write the rules in TypeScript. You or a
coding agent can build the game, play through a level and check the result
from the terminal.

ThreeFold converts your scenes into game resources and compiles TypeScript
to Lua for [Defold](https://defold.com/), the native engine that runs your
game. Native builds need no browser, WebView or JavaScript engine. Three.js
and Node.js stay on your development machine. You can also share a web
version from the same project.

## Why choose ThreeFold over ThreeRT?

**ThreeFold gives you a playable game, the source code to make it your
own, and automated playtests you can run after every change.**

- **Design a level on your first day.** Pick a platformer, a skate game or
  another [starter](docs/starters.md). Keyboard, controller and touch
  controls already work. Tune a jump or add doors, pickups and inventory
  with [built-in behaviors](docs/scripting.md#standard-library-stdlib).
- **Let your coding agent check its own work.** Ask it to redesign a room
  and check that the player can still finish the puzzle. In the
  [Bellwether starter](scenes/quickstart_bellwether.js), `npm run tour`
  runs a scripted playtest in the actual game. It opens a drawer, picks
  up a fuse, checks the inventory and tunes the radio. If the new layout
  puts the fuse out of reach, the test tells you which step failed.
- **Keep one project as you add platforms.** Share a browser build with
  playtesters, then package native versions for computers and phones
  without rewriting your levels or game rules. Approved developers can
  take the same project to [Xbox, PlayStation and Nintendo Switch](https://defold.com/2026/10/12/Defold-adds-support-for-Microsoft-Xbox/).

**[ThreeRT](https://github.com/meshy-dev/ThreeRT) is a better fit if you
already have a Three.js game and want to keep its JavaScript game loop.**
It lets you create new geometry and manipulate the Three.js
scene directly during play. It also offers real-time ray tracing on
supported hardware. With ThreeFold, you write [gameplay in TypeScript](docs/scripting.md)
and the compiler translates it to Lua. Check [what can be converted](docs/components.md#what-can-be-converted)
before porting a game.

### Where the engines overlap

Both support glTF models, physically based materials, skeletal animation,
morph targets, GPU instancing, shadows and native desktop and mobile games.
The details depend on the [ThreeFold compiler](docs/authoring.md) and the
[ThreeRT renderer](https://github.com/meshy-dev/ThreeRT/blob/main/docs/RENDERING-METHODS.md) you target.

| Capability | ThreeFold | ThreeRT |
|---|---|---|
| Native runtime | Defold runs compiled gameplay and loads game resources directly. No web runtime or web dependencies. | Standalone native apps keep a JavaScript engine to run Three.js code. See the [desktop renderers](https://github.com/meshy-dev/ThreeRT/blob/main/docs/RENDERING-METHODS.md). |
| Animated characters | Samples [clips](docs/authoring.md#gltf-animation-rigs-skinning-and-morphs) at build time. Defold interpolates the tracks and runs skinning and morphs on the GPU. | Runs Three.js animation code live. The path tracer also tracks skeletal and morph deformation. |
| Runtime objects | [Spawn, clone, reparent and destroy](docs/spawning.md) objects from TypeScript. Defold factories carry the template’s scripts, collision and picking into each copy. | Create, clone and reparent live Three.js objects. The [path tracer](https://github.com/meshy-dev/ThreeRT/blob/main/packages/three/README.md#supported-threejs-surface) tracks scene graph changes. |
| Repeated scenery | [Automatically share](docs/instancing.md#automatic-sharing) eligible groups of ordinary `Mesh` objects in lit and shadow passes. `inspect` reports the choice and fallback reasons. | Supports `InstancedMesh`. Its [Android renderer](https://github.com/meshy-dev/ThreeRT/blob/main/docs/RENDERING-METHODS.md#android-native-rasterization) can also pack opaque geometry and merge adjacent instances. |
| Changing copies | [Edit transforms, tints and visibility](docs/instancing.md#edit-individual-copies) by index or use pool handles that expire on release or reset. | Keep [`setMatrixAt`, `setColorAt` and `needsUpdate`](https://github.com/meshy-dev/ThreeRT/blob/main/webgpu/HYBRID.md#instance-change-tracking) in your JavaScript loop. |
| Materials | Compiles [metalness and roughness maps](docs/authoring.md#materials-uvs-and-textures). Warns on clearcoat, transmission and sheen. | The [path tracer](https://github.com/meshy-dev/ThreeRT/blob/main/packages/three/README.md#supported-threejs-surface) supports those additional `MeshPhysicalMaterial` properties. |
| Lighting | Uses [environment lighting and baked probes](docs/authoring.md#lighting-and-light-probes) with shadow maps for the sun and one dynamic spotlight. | Offers WebGPU rasterization, hardware path tracing and [experimental hybrid lighting](https://github.com/meshy-dev/ThreeRT/blob/main/webgpu/HYBRID.md) on supported GPUs. |
| Color output | Built-in materials use Three.js ACES filmic and sRGB by default. Compare against the browser reference with [`threefold compare`](docs/verification.md). | The [path tracer](https://github.com/meshy-dev/ThreeRT/blob/main/packages/three/README.md#the-pictures-look) reads Three.js tone mapping and exposure at runtime, including ACES filmic, AgX and Neutral. |
| Custom rendering | Translates supported [GLSL shaders and declared passes](docs/authoring.md#custom-shaders-and-render-passes) into Defold materials and render targets. | Runs `WebGPURenderer` and Three.js Shading Language (TSL) node materials on the WebGPU path. |
| Gameplay | Use [TypeScript](docs/scripting.md) for input, positional audio, HUDs and saves. You can also [extend an existing Defold game](docs/components.md#integrating-an-existing-defold-collection). | Keep your JavaScript loop or use [`@threert/gameplay`](https://github.com/meshy-dev/ThreeRT/blob/main/packages/gameplay/README.md) for state, event handlers, input and HUDs. |
| Testing and replay | [Compare Three.js and Defold frames](docs/verification.md), run gameplay tours in Defold and replay recorded input through the HTML5 game's own listeners. | Replay and verify state changes from gameplay event logs. The [hybrid material audit](https://github.com/meshy-dev/ThreeRT/blob/main/cli/README.md#desktop-webgpurenderer) reports rendering compatibility. |

### What we measured in ThreeFold

ThreeFold prepares the world at build time. In the Bellwether starter it
groups **1,473 meshes into 83 batches** (`threefold inspect starter.bellwether`)
while keeping the drawer and fuse independently movable. In the
[pine forest](docs/instancing.md#automatic-sharing), automatic sharing
cuts stored vertices from **65,724 to 1,235** while keeping six batches.

In the [10,000-box test](docs/instancing.md#automatic-sharing-of-ordinary-meshes)
on an Apple M4 Pro, switching ordinary meshes from merged geometry to
automatic sharing cut uncompressed native resources from **22.05 MB to
1.62 MB** and resident memory from **184.8 to 127.1 MiB**. Median frame
interval improved from 2.20 to 2.05 ms, while the 95th percentile rose
from 13.30 to 14.88 ms. Both builds ran at about 16.67 ms on WebGL 2.
These numbers compare two ThreeFold builds. We haven’t benchmarked
ThreeRT on this scene.

In the [probe room](docs/roadmap.md#light-probe-interpolation), the mean
RGB difference between Defold and the Three.js browser reference fell
from **3.82% to 0.11%** across three poses with the new color transform.

### Building and shipping

In a ThreeFold project, `npm run build` produces a desktop game and
`npm run build -- --target html5` produces a web bundle. For console work,
[`threefold build --project-only`](docs/cli.md#debug-a-standalone-game)
exports `.build/project/game.project` for Defold's platform tools.
[ThreeFold Editor](https://threefold.build/#editor) deploys to iOS and Android.
ThreeRT's [mobile CLI](https://github.com/meshy-dev/ThreeRT/blob/main/cli/README.md#android-and-ios)
builds standalone apps and reloads edits on Android or the iOS Simulator.

For approved console developers, Defold provides platform integrations
such as [Xbox users and saves](https://defold.com/manuals/microsoft-xbox/).
[ThreeRT's experimental console backends](https://github.com/meshy-dev/ThreeRT/blob/main/console/README.md)
target PS3, PS Vita and Nintendo 3DS.

Run [`threefold verify-build`](docs/verification.md#5-clean-room-builds-evidence-and-checkpoints)
to test a clean copy of the game outside the development folder.
The [full Bellwether acceptance test](tools/test-bellwether.sh) runs
separately from the SDK tests and requires the sibling game checkout.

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
- **[Runtime objects](docs/spawning.md)** covers TypeScript factories, collision, picking and parenting.
- **[Scripting Guide](docs/scripting.md)** — TypeScript-to-Lua gameplay scripts, `defineScript`, [animation events](docs/scripting.md#animation-events), hooks, runtime API, and `stdlib/`.
- **[Game and GUI components](docs/components.md)** covers full game builds with `threefold.config.ts` and adding TypeScript to a Defold project.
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

The CLI and SDK ship in one versioned npm archive. Inside a game, `threefold update --check` compares the installed package, the pin and the lockfile with the published release. Run `threefold update` to update that game, or `threefold update --global` for the standalone CLI. A global update leaves existing games on their pinned versions. [See how updates work](docs/cli.md#update-the-cli-and-sdk).

For source contributions, follow the [checkout instructions](AGENTS.md#setup-a-fresh-clone). Commands starting with `bin/threefold` run in that checkout.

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
