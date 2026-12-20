# Spawning objects from TypeScript

A parcel needs its own label, collision shape and pick target. A hundred
sparks need only a position, color and lifetime. Use a **factory** for the
parcel and an [instance pool](instancing.md#reuse-pool-slots) for the sparks.

The [freight scene](../scenes/freight.js) is a working example. Press E or
click to load two parcels, move the wagon, unload one, return, stack the
parcels and remove them together.

```sh
bin/threefold inspect scenes/freight.js --json
bin/threefold tour scenes/freight.js --tour delivery
bin/threefold tour scenes/freight.js --tour delivery --target native
```

## Make a template

Mark a rigid mesh or group as `spawnable`. The compiler generates a Defold
factory that reuses its mesh resources and carries its collision, interaction
shapes and script relay. The original stays on the loading dock. Use
`setEnabled(object('parcel')!, false)` to hide it if the game only needs
the copies.

```js
const parcel = new THREE.Mesh(
  new THREE.BoxGeometry(.6, .6, .6),
  new THREE.MeshStandardMaterial({ color: 0xf4ac5b }),
);
parcel.userData.threefold = {
  id: 'parcel',
  spawnable: { capacity: 24 },
  collision: { type: 'bounds' },
  script: './scripts/parcel.ts',
  props: { label: 'original' },
};
root.add(parcel);
```

The capacity counts simultaneous copies, excluding the original. `inspect`
reports the total capacity, mesh components and physics bodies. The SDK
reserves room for one complete replacement in a frame because Defold
defers physical deletion. For very frequent recycling, use a pool.

## Load and unload the wagon

Call these functions from the wagon's [scene script](../scenes/scripts/wagon.ts).
Positions are in metres. Rotations are unit quaternions. The example places
the centre of each box above the wagon's deck.

```ts
import { spawnObject, cloneObject, reparentObject, destroyObject } from 'threefold/runtime';

const first = spawnObject<{ label: string }>('parcel', 'front', {
  parent: 'wagon', position: vmath.vector3(-.35, .72, 0), props: { label: 'red' },
});
const second = cloneObject(first, 'rear', {
  position: vmath.vector3(.35, .72, 0), props: { label: 'blue' },
});
```

Each call runs `init` with fresh state and returns a live `Obj`. Its
`template` is the authored id. The [parcel script](../scenes/scripts/parcel.ts)
counts uses independently. `object`, `objects`, `send`, `meshes`,
`setEnabled`, picking, focus and tour assertions work on the live id.

| Operation | Effect |
| --- | --- |
| `spawnObject('parcel', 'a', options)` | Starts at the origin with identity rotation unless given a pose. Coordinates are local to the optional parent. |
| `cloneObject(first, 'b', options)` | Starts with the source's current local pose, parent and props. Overrides replace individual props. State and runtime children start fresh. |
| `reparentObject(second)` | Detaches the copy while keeping its world pose. |
| `reparentObject(second, first.id, false)` | Attaches the second parcel to the first and keeps its local pose. |
| `destroyObject(first)` | Runs `onDestroy` on attached spawned children and then the parent. Their ids are immediately reusable. A previously detached copy stays alive. |

Defold applies parent changes through messages. Let the engine advance
before reading back world transforms or testing physics. A tour can use
`until` to wait for the new position or pick result. Duplicate live ids,
stale references, parent cycles, invalid poses and capacity overruns raise
errors. Use ids containing letters, digits, underscores or hyphens.

## Scope and lifetime

- Use the scene script host. A custom TypeScript `main` replaces object
  dispatch. It can still use instance pools.
- Keep a template in one motion group. Use ordinary rigid meshes, static
  children and unit scale on the template and its parents. Scale geometry
  inside the group. Spawn moving children separately and attach them.
  The compiler diagnoses unsupported templates such as rigs, animated
  transforms, instance sets, custom shaders, lights or audio emitters.
- Only spawned copies can be reparented or destroyed. Authored objects can
  be parents. Use `go.set_position` and `go.set_rotation` on `copy.go` for motion.
- Copies are transient. Store a list of desired items on a persistent
  owner and recreate them from `onLoad`. A reset calls `onDestroy` on live
  copies before rerunning authored `init` hooks. Release resources there.
- Automatic camera and sun framing use the authored scene. Set an explicit
  [shadow volume](authoring.md#lighting-and-light-probes) for travel outside it.
