// Portable radio in plain Three.js (no ThreeFold helpers), as in the spec:
// any ordinary Three.js object tree compiles. Inspectable in the game.
//
//   threefold render electronics.radio --views all

import * as THREE from 'three';
import { meta } from 'threefold/authoring';

export const id = 'electronics.radio';
export const description = 'Portable radio: body, speaker grille, dial, knobs, antenna (plain Three.js).';
export const params = {
  color: { type: 'color', default: '#2b2b2b', description: 'Body color.' },
  antenna: { type: 'number', default: 0.32, min: 0, max: 0.6, description: 'Antenna length (m); 0 for none.' },
  id: { type: 'string', default: 'radio', description: 'Object id.' },
};

export default function radio({ color = '#2b2b2b', antenna = 0.32, id = 'radio' } = {}) {
  const radio = new THREE.Group();
  radio.name = 'radio';
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.17, 0.09), new THREE.MeshStandardMaterial({ name: 'radio_body', color, roughness: 0.55 }));
  body.position.y = 0.085;
  radio.add(body);
  const metal = new THREE.MeshStandardMaterial({ name: 'radio_metal', color: 0xb0b0b0, metalness: 0.85, roughness: 0.35 });
  for (const x of [0.07, 0.11]) {
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.015, 24), metal);
    knob.rotation.x = Math.PI / 2;
    knob.position.set(x, 0.05, 0.05);
    radio.add(knob);
  }
  const grille = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.004, 32), new THREE.MeshStandardMaterial({ name: 'radio_grille', color: 0x777777, metalness: 0.6, roughness: 0.5 }));
  grille.rotation.x = Math.PI / 2;
  grille.position.set(-0.06, 0.085, 0.046);
  radio.add(grille);
  const dial = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.035, 0.004), new THREE.MeshStandardMaterial({ name: 'radio_dial', color: 0xd8d2b8, emissive: 0x332a10, roughness: 0.4 }));
  dial.position.set(0.09, 0.12, 0.046);
  radio.add(dial);
  if (antenna > 0) {
    const a = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, antenna, 8), metal);
    // rooted at the top-right corner of the body, leaning right
    a.position.set(0.043 + Math.sin(0.5) * antenna / 2, 0.15 + Math.cos(0.5) * antenna / 2, -0.02);
    a.rotation.z = -0.5;
    radio.add(a);
  }
  meta(radio, { id, inspectable: { title: 'Radio', text: 'A battery radio, tuned to static.' } });
  return radio;
}
