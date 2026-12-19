// Staging for single assets.
//
// A scene brings its own floor and lights. An asset (a radio, a cabinet) is
// just the object, so to look at it ThreeFold puts it on a neutral ground
// under a default sun and sky, the way a turntable shot would. Cameras and the
// sun's shadow map are fitted to the asset, not to the ground.
//
// Used by the CLI (compile, render) and by the browser preview, so both stage
// an asset identically. A source can opt out with `export const stage = false`.

import * as THREE from 'three';

/** True when the object tree has no lights (an asset, not a scene). */
// An asset is staged unless it lights its surroundings itself (a directional,
// ambient or hemisphere light). Lights that are part of the object (a lamp's
// bulb, a flashlight's or a drone's beam) don't make a stage: the object still
// needs a sun and a ground to be seen. `export const stage = false` opts out.
export function needsStage(root) {
  let lit = false;
  root.traverse((o) => { if (o.isDirectionalLight || o.isAmbientLight || o.isHemisphereLight) lit = true; });
  return !lit;
}

/**
 * Add ground + lights around `root` (in place). Returns the asset's bounds
 * (THREE.Box3), measured before the ground was added, for framing.
 */
export function stage(root, opts = {}) {
  root.updateMatrixWorld(true);
  const frame = new THREE.Box3().setFromObject(root);
  if (frame.isEmpty()) frame.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
  const size = frame.getSize(new THREE.Vector3());
  const center = frame.getCenter(new THREE.Vector3());
  const r = Math.max(0.25, size.length() / 2);

  const g = new THREE.Group();
  g.name = 'stage';
  g.isThreeFoldStage = true;
  // Framing, floor and lights below are defined in world coordinates.
  g.matrixAutoUpdate = false;
  g.matrix.copy(root.matrixWorld).invert();
  g.userData.threefold = { id: 'stage', zone: 'stage' };
  if (opts.ground !== false) {
    const side = Math.max(4, r * 12);
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(side, 0.02, side),
      new THREE.MeshStandardMaterial({ color: 0x8c8b87, roughness: 0.92, metalness: 0 }),
    );
    ground.name = 'stage_ground';
    ground.position.set(center.x, Math.min(0, frame.min.y) - 0.01, center.z);
    ground.castShadow = false;
    g.add(ground);
  }
  const sun = new THREE.DirectionalLight(0xfff4e6, 2.6);
  sun.name = 'stage_sun';
  sun.position.set(-0.45, 0.78, 0.55).multiplyScalar(10).add(center);
  sun.castShadow = true;
  g.add(sun);
  const sky = new THREE.HemisphereLight(0xc4d4ea, 0x6b625a, 1.4);
  sky.name = 'stage_sky';
  g.add(sky);
  root.add(g);
  root.updateMatrixWorld(true);
  return frame;
}
