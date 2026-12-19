# Verification Guide

ThreeFold treats verification as a first-class engineering loop. A scene that compiles is not proven until you have inspected its renders, verified its match against Three.js, and proven its gameplay in the real Defold engine.

## 1. Visual verification (`render` and `compare`)

Render any scene or asset in Defold (HTML5 bundle in headless Chromium):

```bash
threefold render scenes/room.js --views all
```

Always open and visually inspect the PNGs in `artifacts/<id>/defold/`. To compare Defold directly against Three.js on the same views (or on animation poses held by a tour):

```bash
threefold compare scenes/room.js
threefold compare scenes/skinning.js --tour pose --max-changed 0.005
```

The first command writes `artifacts/room/comparison.html`. The pose comparison writes `artifacts/skinning_test/compare-pose/comparison.html` with an interactive before/after slider, pixel-difference map, and statistics.

Use `--max` to limit mean pixel difference and `--max-changed` to limit the fraction of pixels differing by more than 10%. Either limit can fail the command with exit code 1. Choose limits per scene after reviewing the renders.

For an example of a failing check, run `threefold compare scenes/room.js --max 0.05 --max-changed 0.02`. In the Apple Silicon audit, seven of eleven views exceeded the 5% mean limit. The corner view also exceeded the 2% changed-pixel limit. The comparison report is still written on failure.

## 2. Scripted gameplay tours (`tour`)

Tours drive the player in a fresh Defold instance. Use `--target defold` for HTML5 or `--target native` for a desktop bundle. On macOS, native input needs Accessibility permission and native screenshots need Screen Recording permission. Review any skipped steps. This example uses the SDK fixture `scenes/room.js`. Add the following entry inside its existing `tours` object, where `enter` opens the door and walks inside.

```js
  collect: [
    ...enter,
    { walk: AT_CABINET },
    { look: { object: 'drawer_2' } },
    { use: true, expect: { object: 'drawer_2', result: 'opening' } },
    { settle: true },
    { look: { object: 'cassette' } },
    { use: true, expect: { result: 'collected' } },
    { assert: { inventory: { cassette_tape: 1 }, objects: { drawer_2: { open: true } } } },
    { screenshot: 'collected' },
  ],
```

### Tour steps

| Step | Purpose |
|---|---|
| `walk: [x, z]` | Moves the player through real physics (`expect: { reached: false }` tests collision). |
| `look: { object }` | Aims the crosshair at a visible face of the object. |
| `use: true` | Interacts with whatever the crosshair ray hits; reports hit details on failure. |
| `input: { press \| hold \| mouse }` | Dispatches real keyboard/mouse events through Defold's `on_input`. |
| `settle: true` | Waits for moving parts to finish (fails if blocked unless `expect: { blocked: [...] }`). |
| `wait: seconds` | Waits in game clock seconds. |
| `assert: { ... }` | Checks `inventory`, `objects`, `lights`, `player`, `events`, `no_events`, `counts`, `animations`, `morphs`, `sounds`, `audio`. |
| `animation: { clip, time \| loop \| stop }` | Holds, plays, or stops an animation clip. |
| `reload: true` / `reset: true` | Tests persistence across reload, or resets world/inventory/player. |
| `screenshot`, `view`, `camera`, `flashlight`, `fps` | Captures images, controls views/flashlight, or locks frame rate. |
| `player`, `interact` | Setup/inspection shortcuts only — do **not** use these to prove gameplay. |

### Paired runs (proving tests can fail)

For every feature, author paired tours:
1. **Intended path** (happy path)
2. **Alternative path**
3. **Failure cases** (locked door, wrong drawer, closed container, blocked wall)
4. **Recovery** (player blocking a swinging door, stepping back, resuming)
5. **Reset & persistence** (`reset`, `reload`)

Temporarily break the mechanic (e.g. remove `solid` or disable occlusion) and confirm the tour fails before trusting it.

## 3. Art substitution (`compare --behavior`)

When using `functional.*` contracts, verify that swapping graybox stand-ins for final art produces identical gameplay outcomes, inventory, object states, positions, and event sequences:

```bash
threefold compare scenes/room.js --behavior
```

## 4. Frame-locked record & replay

Record real human play (press `F9` to save) or an input-only tour at a fixed frame rate, then replay it deterministically through the game's own input listeners:

```bash
threefold record scenes/room.js --fixed 60 --output recordings/session.json
threefold replay recordings/session.json --repeat 3
```

`replay` compares the final state and game trace frame-by-frame, reports the first divergence in the recorded trace when one is found, and outputs frame-time percentiles (`median`, `p95`, `p99`, `max`).

## 5. Clean-room builds, evidence, and checkpoints

- **`threefold verify-build <scene>`** — Copies the HTML5 and native bundles outside the workspace, checks SHA-256 manifests, scans for leaked workspace paths, and runs HTML5 tours and recordings with external network access blocked. Native runs do not block network access. Native input tours need macOS Accessibility permission. Check the unverified list for skipped coverage.
- **`threefold verify-resources [scene]` & `verify-geometry <scene>`** — Verifies SHA-256 manifests and lossless triangle-by-triangle batching.
- **`threefold evidence <scene>`** — Writes a unified `artifacts/<id>/evidence.json` aggregating structural, visual, behavioural, replay, and clean-launch proof. Rerun tours, `compare --behavior`, and `verify-build` after edits. Check the missing and stale entries even when the command succeeds.
- **`threefold checkpoint save <scene>`** — Snapshots the last two verified builds (exact source, patch, recordings, tours, evidence, screenshots) into `.threefold/checkpoints/` and writes `.threefold/NEXT.md` for seamless handoff to the next session.
