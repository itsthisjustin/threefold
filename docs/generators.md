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
| `gen.landscape` | `threefold/generators/landscape` | Terrain, water, foliage and light | Standalone landscape |
| `gen.deck` | `threefold/generators/deck` | Width, concave, kick, truck width, grip wear and three screen prints | `skate` |
| `gen.skyline` | `threefold/generators/skyline` | Three layers of buildings, roof profiles, palettes and lit windows | `skate` |
| `gen.street` | `threefold/generators/street` | Signs, boarded windows, parked cars, tree colors and lighting | `wave_shooter` |
| `gen.sprites` | `threefold/generators/sprites` | Ranger, guard, hound and bat poses, colors, scarf and blade length | `sidescroller` |
| `gen.interior` | `threefold/generators/interior` | Floor plans, stairs, furniture and personal effects | Standalone building |
| `gen.vehicle` | `threefold/generators/vehicle` | Bodywork, paint, signwriting, cargo, wear and damage | Standalone vehicle |
| `gen.weeds` | `threefold/generators/weeds` | Wildflowers, grass, crops, hedges and wetland plants | Standalone planting |
| `gen.tree` | `threefold/generators/tree` | EZ Tree species, shape, foliage, season and detail | Standalone tree |
| `gen.fracture` | `threefold/generators/fracture` | Three Piñata fragments and an animated ceramic panel | Standalone fracture |
| `gen.dispatch` | `threefold/generators/dispatch` | Radio housing, wear, dial, station list and work order | `bellwether` |
| `gen.railway` | `threefold/generators/railway` | Branches, stops, train paint, orchard density, season and orders | `railway` |

Use a source ID with `validate`, `inspect`, `render` or `compare`. The `starter.` prefix selects a whole game in the SDK checkout. Use `threefold list quickstarts --json` for the current controls.

```bash
threefold render gen.deck --views graphic,profile --set printStyle=signal
threefold render gen.street --views street,storefront --set shop=pharmacy --set time=night
threefold studio starter.skate --set sky=ember
threefold tour starter.skate --tour ollie --set seed=17
```

## Render a Silverscreen scene

[Open Silverscreen in Studio](https://threefold.build/studio?silverscreen=ocean&t=3) or run `bin/threefold studio silverscreen`. Studio loads [Gökay Aydoğan’s Silverscreen](https://github.com/gokayfem/silverscreen) engine, shaders and textures from the [original site](https://gokayfem.github.io/silverscreen/) in an isolated frame. The hosted Studio requires an internet connection. Both modes require WebGL 2 with floating-point textures for the preview. Some scenes contain flashing light.

Select a scene and a shot, then use the timeline to choose a frame. The counter shows seconds and frames at 24 fps. **Copy link** records the current scene and time. **Save PNG** renders a 1920 × 1080 still regardless of preview resolution. **Open original** opens the author's player with sound controls.

### Run the same film in Defold

In the SDK checkout, import the pinned upstream revision once. This keeps the original code and artwork in the ignored local cache. Reload local Studio after importing to use the offline engine. The hosted Studio continues to use the author's live version.

```sh
node tools/import-silverscreen.mjs
bin/threefold studio silverscreen --set film=karst --set time=8
```

Choose **Silverscreen · Live shaders**. In the Defold section, choose **Still frame** or **Playable deck**. **Copy command** includes the film and playhead. Run the command from the SDK root, or try these examples.

```sh
bin/threefold render scenes/silverscreen.js --set film=karst --set time=8 --set live=false --views shot
bin/threefold play scenes/silverscreen.js --set film=ocean --set pier=true
bin/threefold tour scenes/silverscreen.js --set film=ocean --set pier=true --tour deck --target native
```

The scene runs the original procedural shaders, ocean FFT and lens response in declared passes. A TypeScript clock loops the four shots over 30 seconds. On the optional deck, use the brass button to hold the second shot and use it again to resume. The deck and rails have collision. The film uses its own camera and stays fixed on screen as you turn. For editable terrain, height data or GLB export, choose **Landscapes**.

The Defold adapter renders a single sample at 640 × 360. It packs the 3D mist into a 2D texture and builds mipmaps for the ocean and lens effects. Fine water detail can differ from the author's player because the adapter omits temporal foam history. The score is available in the original player only. See [third-party notices](https://github.com/itsthisjustin/threefold/blob/release/THIRD_PARTY_NOTICES.md#silverscreen) before distributing a build.

## Generate a landscape

Open **Landscapes** with `threefold studio landscape`. Start at the shoreline and switch to **Overlook** or **Aerial** to see the drainage basin. Choose a fjord, canyon or islands. Change the seed for a new layout or adjust mountain height. Water level, tree density, cloud cover and lighting leave the terrain grid intact.

```js
import landscape, { landscapePlan } from 'threefold/generators/landscape';

const settings = { terrain: 'canyon', seed: 42, water: 1, light: 'day' };
const { root, views } = landscape(settings);
const { heights, size, divisions } = landscapePlan(settings);
```

**Save plan** exports the settings and 241 × 241 elevation samples in metres. Rows run from −Z to +Z and columns from −X to +X. The square spans 160 m around the origin. At column `i` and row `j`, read `heights[j * (divisions + 1) + i]`. Use **Save recipe** for a small file you can load back into Studio.

The generator makes static scenery with a sky dome and a reflection panorama sampled from one point on the lake. GLB viewers supply their own environment lighting. Add collision and gameplay separately if you want a playable level.

## Furnish a building

Open **Building interiors** with `threefold studio interior`. Try **Apartment** for four rooms around a central hall, **Railroad** for three rooms off a side hall or **Residence** for six rooms per floor. Choose one to three storeys. Width and depth control the nominal size of each room in metres. The seed changes partitions, room order and furniture placement.

- Set **Show floors** to **Exploded** to inspect the building, **Ground**, **Second** or **Top** to isolate a floor, or **Stacked** to assemble it. The second-floor option falls back to the only floor in a one-storey building.
- Use **Room assignments** to pin a kitchen, bedroom, lounge, study or hallway to a slot on a visible floor. Numbers run from the rear to the entrance. Pins survive seed changes. **Auto** releases one pin. **Reset all rooms** also clears pins on hidden floors.
- Change **Furniture density** to adjust the furniture list. **Personal effects**, **Personal belongings** and **Belongings seed** change surface props without moving furniture. Choose mixed residents or a botanist, photographer, writer or watchmaker.
- Choose a single room under **Floor plan** to furnish it on its own. Use the camera selector for the overhead plan or a doorway view. Full walls are useful for eye-level views.
- **Save recipe** keeps the controls for Studio. **Save plan** exports every floor as JSON, including hidden floors, room centres, clear areas, furniture, small props and any pieces that did not fit. **Export GLB** saves only the visible geometry in its current arrangement. For a building at real-world heights choose **Stacked** and **Full** before exporting.

The full, stacked building includes the standard first-person player. The upstairs tour enters a room on each floor, climbs the stairs and checks the actual player height. A door is an open passage. Window panels are decorative. Stairs use an inclined collision box under the visible steps.

```bash
threefold studio interior --set floors=2 --set rooms=1L1:kitchen,2R2:bedroom
threefold play gen.interior --set floors=2 --set walls=full --set display=stacked
threefold tour gen.interior --set floors=2 --set walls=full --set display=stacked --tour upstairs --target native
```

### Keep an existing room

Import the planner in a Three.js source. This example leaves a workbench and its interaction space clear. The room origin is the centre of its floor. Front is +Z. A side entrance is centred on the specified wall. Add rectangles to reserve off-centre doors, quest props and paths. The planner skips pieces that cannot fit. Check `room.skipped` before relying on a particular piece.

```js
import { roomPlan, furnishings } from 'threefold/generators/interior';

export default function study() {
  const room = roomPlan({
    kind: 'study', width: 5, depth: 4.6, door: 'right', seed: 84,
    resident: 'watchmaker', density: 3, clutter: 2,
    reserved: [{ x: -1.5, z: -1.6, w: 1.8, d: 1.3 }],
  });
  return furnishings(room, 'heritage');
}
```

Add the returned group to an existing scene at its room centre. It includes furniture collision, decorative props and desk lights. The caller supplies the shell and gameplay. For a whole building, import the default function from the same module and return its result from your source. Call `buildingPlan(options)` for layout data alone. Each level has a physical elevation `y`. Each room has a building-relative `x,z` centre. Furniture and clear rectangles use room-local `x,z` and axis-aligned `w,d` in metres. Furniture yaw is in degrees. Surface items use furniture-local offsets.

The planner pairs nightstands with the headboard wall and reserves 75 cm along each side of the bed beyond the stands and 84 cm at the foot. Set `bedSize` to `auto`, `double` or `single`. Auto tries a smaller bed in a narrow space. Set `wallInset` on `roomPlan` to change the default 11 cm offset from the wall centreline. Place coffee tables with a sofa or chair, and stools with a desk or dining table. When the companion has no usable spot it appears in `skipped`.

`room.access` lists the rectangles reserved for walking and opening furniture. Each carries an `owner` id and a `face`. Two pieces can share an aisle. Keep these areas clear when adding your own props. The building planner also records `room.windows` by exterior wall. Each `u` gives the centre along the wall, in the local frame of the inward-facing panel. The `span` includes the curtains. The planner looks for a gap clear of tall furniture and lets low seats sit under the sill.

For a part-furnished room, set `pieces` on `roomPlan` to an ordered list. It replaces the default kit and density limit. Repeat a name for multiple copies. Available pieces are `bed`, `nightstand`, `wardrobe`, `chest`, `sofa`, `coffee`, `chair`, `desk`, `stool`, `bookcase`, `sink`, `stove`, `fridge`, `dining` and `fern`.

Use `supportWalls: ['back', 'right']` when a kitchen opens into another room. Beds, nightstands, wardrobes, desks, bookcases, chests and appliances can only back onto the listed sides. The other pieces can stand freely. A reservation with `maxHeight` allows low furniture beneath a window, for example `{ x: 0, z: -2, w: 2, d: 1, maxHeight: 0.84 }`. The height check uses the piece's planned height, excluding loose belongings. Without a height limit the rectangle stays clear. Reserve through routes and the full swing of doors in the same coordinates. These rules check placement. Verify paths with the game's own controller.

```js
import * as THREE from 'three';
import { roomPlan, furnishings, personalEffect } from 'threefold/generators/interior';

const oak = new THREE.MeshStandardMaterial({ color: 0x905d40, roughness: 0.85 });
const room = roomPlan({ pieces: ['desk', 'chair', 'chair'], resident: 'writer' });
const options = {
  material: (color, role) => role === 'wood' ? oak : undefined,
  lights: false,
  collision: false,
};
const furniture = furnishings(room, 'coastal', options);
const camera = personalEffect('camera', 'coastal', options);
camera.position.set(0, 0.84, 0); // On an existing 84 cm high counter in its own local frame
```

Use `lights: false` when the game owns the lighting circuits. With `collision: false` a custom controller can use each planned footprint and height (`h`) directly. A material callback receives an sRGB colour and a role from `wood`, `darkWood`, `primary`, `accent`, `trim`, `ink`, `ivory`, `brass`, `leaf`, `clay` or `detail`. Return a shared material or leave it undefined for the default. Printed artwork retains its own texture.

`personalEffect` returns a single decorative object at surface height. Choose `journal`, `books`, `portrait`, `camera`, `film`, `tools`, `clock`, `tea` or `plant`.

## Plant a meadow

Open [WeedsJS in Studio](https://threefold.build/studio#item=gen.weeds)
or run `threefold studio weeds`. The generator calls
[WeedsJS by maxliebscher](https://github.com/maxliebscher/WeedsJS) at build time.
The pinned version includes 174 species. Try `wildflowers`, `fieldMargin`
or `waterside` for a mixture. Use **Detail** to inspect the petals and
**Overhead** to check spacing. For a single plant, set **Plants** to one.

```bash
threefold render gen.weeds --views border,detail --set species=wildflowers
threefold render gen.weeds --views overhead --set species=wheat --set layout=rows --set count=25
```

```js
import { plant, stand, weeds } from 'threefold/generators/weeds';

const materials = new Map();
const heightAt = (x, z) => 0.08 * x - 0.05 * z;
const patch = weeds({ species: 'wildflowers', seed: 418, count: 16 }, { materials, heightAt });
const iris = plant('yellowIris', { seed: 7, lod: 'near' }, { materials });
iris.position.set(1, heightAt(1, 0), 0);
const reeds = stand('cattail', {
  seed: 43, lod: 'mid', heightAt,
  roots: [{ x: 1.4, z: 0 }, { x: 1.52, z: .33, yaw: .8, scale: .86 }],
}, { materials });
patch.add(iris, reeds);
```

`plant` returns one mesh. `stand` combines roots of one species in one
indexed mesh. Coordinates and spacing are in metres and yaw is in radians.
Use `surfaceAt(x, z)` returning `{ height, normal }` to follow slopes.
`weedsPlan(options)` returns the seeded `roots` plus the shorter `cover`
that grows beneath mixed patches. Rows and single specimens have no cover.
Changing `detail`, `growth`, `maturity` or `drought` preserves the planting layout.

Use `near` for close views of flowers, `mid` for stands and `far` for distant
plants. The SDK bakes the upstream CPU geometry, vertex colours and tissue
masks into static meshes with a shared colour, normal and roughness atlas.
Original UVs remain in `geometry.attributes.plantUv`. `plantTextures()`
returns the shared textures. Pass the same `materials` map to batch nearby
plants. Growth is a build parameter. The upstream WebGPU simulation and
dynamic wind are outside this export. The meshes have no colliders.

Studio includes author credit in the GLB. The [MIT notice](https://github.com/itsthisjustin/threefold/blob/release/THIRD_PARTY_NOTICES.md#weedsjs)
is also in the SDK.

## Build a roadside scene

Open [Road vehicles](https://threefold.build/studio#item=gen.vehicle) or [EZ Tree](https://threefold.build/studio#item=gen.tree) in Studio. These tools and the fracture example are standalone. The full Bellwether campaign uses them alongside its own level data. The public Bellwether starter is the smaller dispatch scene.

```js
import * as THREE from 'three';
import { vehicle } from 'threefold/generators/vehicle';
import { tree } from 'threefold/generators/tree';

export default function roadside() {
  const root = new THREE.Group();
  const materials = new Map();
  const van = vehicle({ body: 'van', lettering: 'FIELD SURVEY', seed: 6 }, { materials });
  root.add(van);
  for (let i = 0; i < 3; i++) {
    const oak = tree({
      species: 'oak', height: 6, detail: 'street', season: 'autumn', seed: 41 + i,
    }, { materials });
    oak.position.set(-3, 0, 5 * i - 5);
    root.add(oak);
  }
  return root;
}
```

`vehiclePlan(options)` returns nominal dimensions in metres, axle positions, registration, damage choices and a body-sized collision box. Mirrors and loads can extend beyond it. `vehicle(options, settings)` places the tyres at ground level and the grille towards +Z. Choose `van`, `estate`, `hatch`, `saloon` or `pickup`. Set `condition` to `parked`, `flat` or `wrecked`. A wreck includes a broken lens. Use `{ detail: 'street' }` in the second argument for simpler trim. Add your own controller for a drivable vehicle.

`treePlan(options)` selects an EZ Tree preset. `tree(options, settings)` returns textured branches and seasonal leaf cutouts. Choose `oak`, `ash`, `aspen`, `pine` or `bush`. Use `form` for growth habit, `height` for metres and `spread` for horizontal scale. For trees, `detail: 'street'` belongs to the first argument and reduces branching and leaf geometry. Winter removes deciduous foliage. Both generators accept a shared `materials` Map and `collision: false` in the second argument. The default tree collider covers the lower trunk.

## Fracture a mesh

[Three Piñata in Studio](https://threefold.build/studio#item=gen.fracture) breaks a glazed panel. Click or tap the panel to move the impact and play the break. Drag to orbit. Change the seed and select **Play impact** to replay it. **Undo** restores the previous impact point. The progress control sets the initial pose. Export the GLB to keep the 1.5-second `impact` clip. The motion is precomputed. In a game you can trigger the clip with [playAnimation](scripting.md) or animate your own pieces.

```js
import * as THREE from 'three';
import { fractureMesh } from 'threefold/generators/fracture';

export default function crackedPanel() {
  const tile = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 0.8, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x315964 }),
  );
  tile.position.y = 0.45;
  return fractureMesh(tile, {
    mode: 'pane', seed: 12, pieces: 16, impact: [0.2, 0.1, 0], radius: 0.32,
    inside: new THREE.MeshStandardMaterial({ color: 0xc88859 }),
  });
}
```

Use a closed, static, single-material mesh with thickness and the complete draw range. `pane` projects cuts through the thin axis and `solid` uses three-dimensional Voronoi cells. `impact` and `radius` use the geometry’s local units before scaling. The point must be inside the local bounding box. `pieces` is a target. Inspect the returned group’s children for the actual count. It keeps the original transform and each piece has its own pivot. The helper leaves the original mesh untouched. Replace the original under the same parent to avoid drawing it twice. It creates geometry at build time. Collision, movement and when a break occurs are up to the game.

Daniel Greenheck created [EZ Tree](https://github.com/dgreenheck/ez-tree) and [Three Piñata](https://github.com/dgreenheck/three-pinata), both under the MIT license. Find the original listings on Three.js Roadmap for [EZ Tree](https://threejsroadmap.com/assets/ez-tree) and [Three Piñata](https://threejsroadmap.com/assets/three-pinata).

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

`deck(options)` returns a group centered on the board. It is 0.86 m long on local X. Put the center 0.086 m above the ground for wheel contact. `width`, `concave` and `kick` are in meters. Pass a Three.js texture as `gripMap` to print the top instead of the generated grip label. The underside still uses `printStyle`. After Hours uses its original falcon mural for the grip and two banks.

`skyline(options)` returns a plan in a 2048 × 768 design space. Pass it to `skylineTexture(plan, { lights: 0.4 })` for a complete panorama, or add `layer: 0`, `1` or `2` for separate transparent layers from back to front. Window brightness and palette changes preserve the building layout. Add `extraSky: 512` to extend the canvas above the city for a portrait view. The default is zero, and the limit is 1280 additional rows. After Hours wraps the three building layers around the roof beneath a single sunset.

`streetPlan(options)` returns the vehicle transforms, oriented boxes in `cover`, shop palette and tree placements. Pass that plan to `street(plan)` for the geometry and `streetLights(root, plan)` for the sky and sun. Use `street(plan, { extended: true })` to continue the road and verges past the corners of a wide camera. Last Stop uses this with [camera fitting](components.md#responsive-layouts). Use the same plan in gameplay props to match movement to the parked cars. The boxes describe positions in the street's local XZ plane.

### Draw and animate a character

Choose **Sprite sheet** in Studio for Pixel Vale or the character generator. `spriteSheet(options)` returns the same transparent 1920 × 1280 canvas. The sheet holds 192 frames in 12 columns and 16 rows. Each frame measures 160 × 80 pixels. Read left to right, starting at the top.

| Character | First frame | Clips |
| --- | --- | --- |
| Ranger | `poses.ranger` (0) | idle, run, rise, fall, land, dash, cut, lift, thrust, hurt |
| Bat | `poses.bat` (96) | flap, dive, batHit |
| Hound | `poses.hound` (120) | gallop, crouch, pounce, houndHit |
| Guard | `poses.guard` (156) | march, brace, jab, guardHit |

Use the exported `clips` and `poses` names to select frames. Each clip has a zero-based `first` and a `count`. Clips can span multiple rows.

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

Use a separate moving object for each actor so a pose change affects only that actor. To animate this hound, pass `sheet.cell`, `clips.gallop` and `poses.hound` through the script's props as in the [atlas example](scripting.md#sprite-atlases). `spriteMaterial` pads the image to 2048 × 2048 and uses nearest filtering. The cell size accounts for that padding. Omit it when sampling an unpadded export.

Pixel Vale uses separate `'upper'` and `'boots'` layers for its ranger. The upper body can swing the sword while the legs continue their stride. For a single-panel character, keep the default full-body sheet.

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
