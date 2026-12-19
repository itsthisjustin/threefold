// Calibration fixture: a matte white box and a mid-grey box under the default
// stage lights. Browser and Defold renders of it should match closely.
import * as THREE from 'three';
export const id = 'white_box';
export default function () {
  const g = new THREE.Group();
  const white = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }));
  white.position.set(-0.35, 0.25, 0);
  const grey = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0x808080, roughness: 1, metalness: 0 }));
  grey.position.set(0.35, 0.25, 0);
  g.add(white, grey);
  return g;
}
