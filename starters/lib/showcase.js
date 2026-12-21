import * as THREE from 'three';
import { canvas } from 'threefold/authoring';

import { artwork, faceButton } from 'threefold/generators/paint';
export { artwork };

// Place painted layers in screen coordinates while keeping their depth in the scene.
export function layer(b, view, depth, material, scale = 1) {
  const height = 2 * depth * Math.tan(THREE.MathUtils.degToRad(view.fov / 2)) * scale;
  const camera = new THREE.PerspectiveCamera(view.fov);
  camera.position.fromArray(view.eye);
  camera.lookAt(...view.target);
  const center = camera.localToWorld(new THREE.Vector3(0, 0, -depth));
  b.panel(material, center.toArray(), (height * 16) / 9, height, { shadow: false }).quaternion.copy(
    camera.quaternion,
  );
}

// Expand texels before upload so mip filtering preserves the pixel grid.
export function pixelArt(draw, { cutout = false, transparent = false } = {}) {
  const source = canvas(640, 360);
  const g = source.getContext('2d');
  function box(x, y, w, h, c) {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function poly(c, ...points) {
    g.fillStyle = c;
    g.beginPath();
    for (let i = 0; i < points.length; i += 2) g.lineTo(points[i], points[i + 1]);
    g.closePath();
    g.fill();
  }
  function glow(x, y, r, c) {
    const light = g.createRadialGradient(x, y, 0, x, y, r);
    light.addColorStop(0, c);
    light.addColorStop(1, c + '00');
    g.save();
    g.globalCompositeOperation = 'lighter';
    box(x - r, y - r, r * 2, r * 2, light);
    g.restore();
  }
  draw(g, box, poly, glow);
  return artwork(
    1280,
    720,
    (ctx) => {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, 0, 0, 1280, 720);
    },
    { cutout, transparent },
  );
}

// Keep the HUD on the camera plane. Only the small progress marks change during play.
export function gameHud(b, view, depth, { title, count, controls, controller, accent, ink, clear, pad }) {
  const camera = new THREE.PerspectiveCamera(view.fov);
  camera.position.fromArray(view.eye);
  camera.lookAt(...view.target);
  const unit = (2 * depth * Math.tan(THREE.MathUtils.degToRad(view.fov / 2))) / 720;
  function card(id, x, y, w, h, paint, lift = 0, visible = id === 'controls') {
    const mat = artwork(w, h, paint, { cutout: true });
    const center = camera.localToWorld(new THREE.Vector3((x - 640) * unit, (360 - y) * unit, -depth + lift));
    const draw = () => b.panel(mat, center.toArray(), w * unit, h * unit, { shadow: false })
      .quaternion.copy(camera.quaternion);
    if (id) b.moving(id, [0, 0, 0], {}, draw).userData.previewHidden = !visible;
    else draw();
  }
  function frame(g, w, h) {
    g.fillStyle = ink;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(w, 0);
    g.lineTo(w, h - 12);
    g.lineTo(w - 12, h);
    g.lineTo(0, h);
    g.fill();
    g.fillStyle = accent;
    g.fillRect(0, 0, 5, h);
  }
  const spacing = 224 / count;
  card(null, 158, 63, 268, 78, g => {
    frame(g, 268, 78);
    g.font = 'bold 21px monospace';
    g.fillStyle = '#fff2d0';
    g.fillText(title, 22, 35);
    g.fillStyle = '#514856';
    for (let i = 0; i < count; i++) g.fillRect(22 + i * spacing, 50, spacing - 4, 10);
  });
  for (let i = 0; i < count; i++) {
    card('mark' + i, 44 + (i + 0.5) * spacing, 79, spacing - 4, 10, g => {
      g.fillStyle = accent;
      g.fillRect(0, 0, spacing - 4, 10);
    }, 0.005);
  }
  if (pad) {
    drawPad(card,pad,accent,ink);
    card('pauseButton', pad.pause.x, 720 - pad.pause.y, 76, 76, g => {
      frame(g, 76, 76);
      g.fillStyle = accent;
      g.fillRect(27, 23, 9, 30);
      g.fillRect(44, 23, 9, 30);
    }, 0, true);
    card('paused', 640, 360, 448, 148, g => {
      frame(g, 448, 148);
      g.textAlign = 'center';
      g.fillStyle = accent;
      g.font = 'bold 34px monospace';
      g.fillText('PAUSED', 224, 57);
      g.fillRect(36, 81, 376, 44);
      g.fillStyle = ink;
      g.font = 'bold 21px monospace';
      g.fillText('TAP, P OR START TO RESUME', 224, 110);
    }, .055);
    controls = [...controls, ['TAP','CONTROLS']];
  }
  // Face-button positions are consistent across controllers whose
  // printed labels differ. Light the button instead of naming a brand.
  function legend(id, entries) {
    const width = entries.length * 178 + 18;
    card(id, 640, 666, width, 54, g => {
      frame(g, width, 54);
      g.font = 'bold 17px monospace';
      entries.forEach(([key, label], i) => {
        const x = 22 + i * 178;
        let w = 42;
        if (typeof key === 'number') {
          faceButton(g,x+20,27,key,accent,'#817e8d');
        } else {
          w = Math.ceil(g.measureText(key).width) + 18;
          g.fillStyle = accent;
          g.fillRect(x, 12, w, 30);
          g.fillStyle = ink;
          g.fillText(key, x + 9, 33);
        }
        g.fillStyle = '#fff2d0';
        g.fillText(label, x + w + 12, 33);
      });
    });
  }
  legend('controls',controls);
  if (controller) legend('controllerControls',controller);
  for (const id of ['won', 'lost']) {
    card(id, 640, 360, 408, 112, g => {
      frame(g, 408, 112);
      g.textAlign = 'center';
      g.fillStyle = accent;
      g.font = 'bold 32px monospace';
      g.fillText(id === 'won' ? clear : 'TRY AGAIN', 204, 49);
      g.fillStyle = '#fff2d0';
      g.font = 'bold 17px monospace';
      g.fillText('TAP, F OR TOP BUTTON TO REPLAY', 204, 85);
    });
  }
  return card;
}

// Author hit areas and artwork from one layout. Game input uses a bottom-left
// origin. Only the canvas painter flips Y. The joystick moves in the HUD plane.
export function touchPad(view, depth, actions, stick = false) {
  const pause = { x:858, y:657 };
  const buttons = actions.map((action, i) => ({action, x:820+i*166, y:92}));
  if (!stick) {
    buttons.push({action:'left',x:113,y:92},{action:'right',x:279,y:92});
    return { buttons, pause };
  }
  const cam = new THREE.PerspectiveCamera(view.fov);
  cam.position.fromArray(view.eye);
  cam.lookAt(...view.target);
  const unit = (depth-.032)*2*Math.tan(THREE.MathUtils.degToRad(view.fov/2))/720;
  const axis = (x,y) => new THREE.Vector3(x,y,0).applyQuaternion(cam.quaternion).multiplyScalar(unit).toArray();
  return { buttons, pause, stick:{ x:154, y:139, radius:88, right:axis(1,0), up:axis(0,1) } };
}

function drawPad(card, pad, accent, ink) {
  function paint(g, action, held) {
    const text = held ? ink : accent;
    g.fillStyle = held ? accent : ink;
    g.strokeStyle = accent;
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(-72,-52,144,104,23);
    g.fill();
    g.stroke();
    g.fillStyle = g.strokeStyle = text;
    g.lineCap = g.lineJoin = 'round';
    g.lineWidth = 6;
    function stroke(...p) {
      g.beginPath();
      for (let i=0;i<p.length;i+=2) g.lineTo(p[i],p[i+1]);
      g.stroke();
    }
    if (action === 'right' || action === 'left') {
      g.scale(action==='right' ? 1 : -1,1);
      g.lineWidth = 10;
      stroke(-14,-23,12,0,-14,23);
      return;
    }
    if (action === 'jump') {
      stroke(-20,-12,0,-32,20,-12);
      stroke(0,-29,0,3);
    } else if (action === 'strike') {
      stroke(-18,5,15,-28);
      stroke(-20,-12,-4,4);
      stroke(2,-23,19,-32,11,-14);
    } else if (action === 'reload') {
      g.beginPath(); g.arc(0,-15,17,0,5.1); g.stroke();
      stroke(6,-19,16,-30,24,-18);
    } else if (action === 'fire') {
      g.beginPath(); g.arc(0,-15,15,0,Math.PI*2); g.stroke();
      stroke(-22,-15,-11,-15);
      stroke(11,-15,22,-15);
      stroke(0,-35,0,-28);
    } else {
      stroke(-18,-31,-3,-15,-18,1);
      stroke(4,-31,20,-15,4,1);
    }
    g.textAlign='center';
    g.font='bold 22px monospace';
    g.fillText(action.toUpperCase(),0,33);
  }
  const h = pad.stick ? 270 : 172;
  card('touchControls',640,720-h/2,1280,h,g => {
    for (const {x,y,action} of pad.buttons) {
      g.save(); g.translate(x,h-y); paint(g,action,false); g.restore();
    }
    if (pad.stick) {
      const {x,y,radius} = pad.stick;
      g.beginPath(); g.arc(x,h-y,radius+14,0,Math.PI*2);
      g.fillStyle=ink; g.fill(); g.lineWidth=3; g.strokeStyle=accent; g.stroke();
      g.lineWidth=7;
      for (let i=0;i<8;i++) {
        g.save(); g.translate(x,h-y); g.rotate(i*Math.PI/4);
        g.beginPath(); g.moveTo(0,-88); g.lineTo(0,-72); g.stroke(); g.restore();
      }
    }
  });
  for (const {x,y,action} of pad.buttons) {
    card('pad_'+action,x,720-y,154,114,g=>{
      g.translate(77,57);
      paint(g,action,true);
    },.026);
  }
  if (pad.stick) card('pad_stick',pad.stick.x,720-pad.stick.y,86,86,g=>{
    g.fillStyle=accent; g.beginPath(); g.arc(43,43,39,0,Math.PI*2); g.fill();
    g.strokeStyle=ink; g.lineWidth=5; g.beginPath(); g.arc(43,43,29,0,Math.PI*2); g.stroke();
  },.032);
}
