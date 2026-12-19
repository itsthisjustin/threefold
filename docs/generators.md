# ThreeFold Studio and generators

Studio lets you change a Three.js model or scene, keep a few variations side by side, and use the chosen settings in a game. The same seed and settings reproduce the same layout. Each generator is a small authoring module. You can import one without opening Studio.

## Start with a deck

After [installing the SDK](getting-started.md#1-install-threefold-once), run these commands from the checkout.

```bash
bin/threefold list generators
bin/threefold studio deck
```

Open the printed local URL. Choose a print, change the width and orbit under the board to check the trucks. **New seed** changes only the seed. **Vary settings** also changes dimensions and colors. Choose **Keep variation** to save a thumbnail for this session. Click the thumbnail to restore its parameters. **Undo** and **Redo** move through parameter changes.

- **Save recipe** downloads JSON. Use **Load recipe** to bring it back into a Studio with the same generator. Custom project recipes are for the scene you opened.
- **Copy link** includes the generator and parameters. A localhost link works while that server is running. Use a recipe file to move between computers.
- **Save PNG** captures the current Three.js view at the viewport resolution.
- **Export GLB** saves the visible artwork and compatible animation clips. Game scripts, input mappings, Defold collision behavior and renderer effects stay with the game. For a runtime screenshot, use `threefold render` or a tour.

Studio prints a command you can run in a terminal. Once you have linked the CLI with `npm link`, try this example.

```bash
threefold init my-game --quickstart skate --set seed=17 --set printStyle=tide --set sky=midnight
cd my-game
npm install
npm run studio
```

The visual preview runs in Three.js. Stop it with Ctrl-C, then run `npm run play` for the playable Defold build or `npm run tour` for the scripted checks. A customized project keeps the recipe in `scenes/main.js` and the editable scene in `scenes/starter.js`. A plain init places the scene directly in `scenes/main.js`. Keep the SDK checkout in place.

## Generator library

| Source | Import | What changes | Starter |
|---|---|---|---|
| `gen.deck` | `threefold/generators/deck` | Width, concave, kick, truck width, grip wear and three screen prints | `skate` |
| `gen.skyline` | `threefold/generators/skyline` | Three layers of buildings, roof profiles, palettes and lit windows | `skate` |
| `gen.street` | `threefold/generators/street` | Signs, boarded windows, parked cars, tree colors and lighting | `wave_shooter` |
| `gen.sprites` | `threefold/generators/sprites` | Ranger, guard, hound and bat poses, colors, scarf and blade length | `sidescroller` |
| `gen.dispatch` | `threefold/generators/dispatch` | Radio housing, wear, dial, station list and work order | `bellwether` |
| `gen.railway` | `threefold/generators/railway` | Branches, stops, train paint, orchard density, season and orders | `railway` |

Use a source ID with `validate`, `inspect`, `render` or `compare`. The `starter.` prefix selects a whole game in the SDK checkout. Use `threefold list quickstarts --json` for the current controls.

```bash
threefold render gen.deck --views graphic,profile --set printStyle=signal
threefold render gen.street --views street,storefront --set shop=pharmacy --set time=night
threefold studio starter.skate --set sky=ember
threefold tour starter.skate --tour ollie --set seed=17
```

## Use the parts in a Three.js source

Save this module as `scenes/display.js` in an installed project. Run `npx threefold studio scenes/display.js` to edit its own parameters or `npx threefold render scenes/display.js --views graphic` to check the result in Defold.

```js
import * as THREE from 'three';
import { deck, deckParams, views } from 'threefold/generators/deck';

export { views };
export const stage = false;
export const params = deckParams;

export default function display(options) {
  const root = new THREE.Group();
  root.add(deck({ ...options, title: 'NIGHT BUS', gripLabel: 'NB / 12' }));
  root.add(new THREE.HemisphereLight(0xcceaff, 0xffdeb0, 2));
  const key = new THREE.DirectionalLight(0xffecd0, 2);
  key.position.set(-2, -3, 1);
  root.add(key);
  return root;
}
```

`deck(options)` returns a group centered on the board. It is 0.86 m long on local X. Put the center 0.086 m above the ground for wheel contact. `width`, `concave` and `kick` are in meters.

`skyline(options)` returns a plan in a 2048 × 768 design space. Pass it to `skylineTexture(plan, { lights: 0.4 })` for a complete panorama, or add `layer: 0`, `1` or `2` for separate transparent layers from back to front. Window brightness and palette changes preserve the building layout. Add `extraSky: 512` to extend the canvas above the city for a portrait view. The default is zero, and the limit is 1280 additional rows. In After Hours each extra 256 rows add a meter to the top of the panel.

`streetPlan(options)` returns the vehicle transforms, oriented boxes in `cover`, shop palette and tree placements. Pass that plan to `street(plan)` for the geometry and `streetLights(root, plan)` for the sky and sun. Use the same plan in gameplay props to match movement to the parked cars. The boxes describe positions in the street's local XZ plane.

### Draw and animate a character

`spriteSheet(options)` returns a transparent 640 × 512 canvas. Studio offers **Sprite sheet** for Pixel Vale and the character generator. Four columns and eight rows hold 32 frames, numbered left to right from the top. Each actor has eight poses with a shared pivot. The first frames are `poses.ranger` (0), `poses.bat` (8), `poses.hound` (16) and `poses.guard` (24).

```js
import { builder } from 'threefold/authoring';
import { actorPanel, spriteMaterial, poses } from 'threefold/generators/sprites';

export default function cast() {
  const b = builder();
  const material = spriteMaterial({ scarf: 'frost', armor: 'cobalt' });
  b.moving('hound', [0, 0.5, 0], {}, () => actorPanel(b, material, 0.02, poses.hound));
  return b.root;
}
```

Pass `poses.hound` as the authored frame to [setFrame](scripting.md#sprite-atlases) to change the pose in gameplay. Keep one moving object per actor so changing its UVs leaves the rest of the cast alone.

### Paint control prompts

Draw all three versions of a hint into one texture. The optional `rows` setting calls the painter once per row, from the top. Each call starts at the top left of its own tile and clips to the tile bounds. `faceButton` highlights a position on the controller. Positions zero through three are bottom, right, left and top.

```js
import { builder } from 'threefold/authoring';
import { artwork, faceButton, selectCell } from 'threefold/generators/paint';

export const bindings = {
  keys: { SPACE: 'brake' }, mouse: { LEFT: 'brake' }, touch: 'fingers',
  gamepad: { RPAD_DOWN: 'brake', DISCONNECTED: 'unplug' },
};

export default function prompt() {
  const b = builder();
  const sign = artwork(320, 64, (g, row) => {
    g.fillStyle = '#101b23';
    g.fillRect(0, 0, 320, 64);
    g.font = 'bold 24px sans-serif';
    g.fillStyle = '#fff2d0';
    g.fillText(['Space to brake', 'Tap to brake', 'Brake'][row], 68, 40);
    if (row === 2) faceButton(g, 36, 32, 0, '#ffc15a', '#618580');
  }, { rows: 3 });
  b.moving('sign', [0, 1, 0], { script: './scripts/prompt.ts' }, () => {
    selectCell(b.panel(sign, [0, 0, 0], 1.5, 0.3), 1, 3);
  });
  return b.root;
}
```

`selectCell(mesh, columns, rows, index = 0)` sets the initial tile by editing the mesh UVs. Use it once on fresh geometry. Save the [input example](scripting.md#switching-control-prompts) as `scripts/prompt.ts` beside the scene to switch rows during play. Orchard Line uses the same technique for switches, brakes and digging.

### Share a plan between art and gameplay

`dispatchPlan({ seed: 37, band: 'harbor', channels: 6 })` generates the station list. `plan.target` indexes `plan.stations` and `plan.call` contains that station’s name and frequency in kHz. Pass the plan to `receiver(plan)` to build the radio. Use a unique second argument as an ID prefix for multiple receivers. Bellwether reads the same plan to print its work order and check the call.

```js
import { railwayPlan, railway } from 'threefold/generators/railway';
import { polyline } from 'threefold/stdlib/arc-length';

export default function valley() {
  const plan = railwayPlan({ seed: 683, season: 'harvest', livery: 'teal' });
  const track = polyline(plan.routes[0].knots);
  const stop = track.sample(plan.routes[0].stop);
  const world = railway(plan);
  world.userData.millStop = [stop.x, stop.y, stop.z];
  return world;
}
```

`railway(plan)` builds the scenery and train. Each route has a list of points and distances to the crossing, far bank and stop. Both routes share the approach to the switch. The [Orchard Line starter](starters.md#orchard-line) adds controls, terrain editing, a cab camera and an animated tipping wagon. Both bins line up with the wagon at `route.stop - plan.coupler`. The playable scene puts the wagon clip on the root and uses [animation events](scripting.md#animation-events) to score deliveries. To preview the railway asset use `threefold studio gen.railway`. For the scene with the HUD use `threefold studio starter.railway`.

## Expose your own parameters

Any scene can export a `params` object. Each entry has a `type` and `default`. Use `integer` or `number` with `min` and `max` for a slider, `boolean` for a checkbox, or `string` with `values` for a list. A `description` becomes the field label. Pass the resolved values to the default scene function. Use `rng(seed).child('layout')` from `threefold/authoring` to keep gameplay placements independent of decorative randomness.

A tour can be an array or a function that returns steps for the resolved parameters. See [testing generated layouts](verification.md#testing-generated-layouts).

## Optional AstrobotanyJS integration

[AstrobotanyJS](https://github.com/AdamJSturrock/AstrobotanyJS) by Adam Sturrock is a separate authoring dependency. The [greenhouse example](https://github.com/itsthisjustin/threefold/tree/release/examples/astrobotany) pins the tested revision and installs it only inside the example. From the SDK checkout, run the following.

```bash
cd examples/astrobotany
npm ci
npm test
npm run tour
npm run studio
```

Use G, a click, a tap or the bottom controller button in `npm run play` to regrow the central specimen. Change `growth` to vary the duration in seconds. The plaque and the transition back to swaying follow [animation events](scripting.md#animation-events). For an animated plant in your own source, use the same dependency version as the example.

```js
import * as THREE from 'three';
import { grow } from 'astrobotanyjs';
import { bakeLoop } from 'astrobotanyjs/three/export';
import { plantMesh } from 'threefold/astrobotany';

export const autoplay = ['fern_sway'];
export default function garden() {
  const root = new THREE.Group();
  const data = grow({ family: 'jadefrill', seed: 25 }, { detail: 0.12 });
  const animation = bakeLoop(data, { frames: 12, seconds: 4, normals: true });
  const plant = plantMesh(data, { id: 'fern', height: 1.2, glow: 1, animation });
  root.add(plant);
  root.animations.push(...plant.animations);
  return root;
}
```

The adapter maps vertex color, ambient occlusion and surface groups to standard materials. It approximates glow in three bands. Use `lamp: true` to include a plant's point light when available. Omit `animation` for static plants. Baked sway and optional growth share the 64-target limit per mesh. Setting `grow: 2` in `bakeLoop` adds a two-second growth clip named `<id>_grow`. Animated glass renders opaque and glossy. Static glass uses transparency. The upstream WebGPU renderer and interactive plant simulation stay outside the shipped game.
