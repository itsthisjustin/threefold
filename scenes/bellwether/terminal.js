import * as T from 'three';
import { canvas } from 'threefold/authoring';
import { selectCell } from 'threefold/generators/paint';
export function consoleFace(b, box, rod, plan) {
  const black = 0x1b2325,
    steel = 0x303d42,
    cream = 0xa9a690;
  box(cream, 0, 0.46, -0.06, 1.12, 0.94, 0.53, 0.046);
  box(steel, 0, 0.487, 0.203, 1.023, 0.673, 0.047, 0.023);
  box(black, 0, 0.487, 0.226, 0.998, 0.644, 0.047, 0.023);
  const sheet = canvas(2048, 1280),
    c = sheet.getContext('2d');
  const glow = c.createRadialGradient(512, 300, 10, 512, 300, 570);
  glow.addColorStop(0, '#133a34');
  glow.addColorStop(1, '#071917');
  c.fillStyle = glow;
  c.fillRect(0, 0, 1024, 640);
  c.fillStyle = '#a8ffd7';
  c.strokeStyle = '#92d1b3';
  c.font = 'bold 24px monospace';
  c.fillText('MUNICIPAL SERVICES', 58, 72);
  c.fillText('DEPOT   /   03', 749, 72);
  c.fillRect(58, 97, 907, 2);
  c.save();
  c.translate(160, 253);
  c.lineWidth = 5;
  for (const r of [86, 76]) {
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.stroke();
  }
  for (let i = -3; i <= 3; i++) c.fillRect(i * 14 - 4, -48 + Math.abs(i) * 11, 8, 78 - Math.abs(i) * 11);
  c.fillRect(-52, 39, 104, 5);
  c.restore();
  c.font = 'bold 84px serif';
  c.fillText('BELLWETHER', 293, 260, 661);
  c.font = 'bold 27px monospace';
  c.fillText('P R O P E R T Y   R E C O V E R Y', 298, 312);
  c.fillStyle = '#76ffc7';
  c.font = 'bold 66px monospace';
  c.fillText('INCOMING DISPATCH', 164, 474);
  c.font = 'bold 24px monospace';
  c.fillStyle = '#669e8c';
  c.fillText('NIGHT SHIFT    /    STANDING BY', 58, 575);
  c.fillText(plan.serial, 846, 575);
  for (let index=1; index<4; index++) {
    c.save();
    c.translate((index % 2)*1024,Math.floor(index/2)*640);
    c.fillStyle='#081c19'; c.fillRect(0,0,1024,640);
    c.fillStyle='#97edc4'; c.font='bold 31px monospace';
    c.fillText('BELLWETHER    /    '+plan.ticket,58,76);
    c.fillText(plan.serial,811,76);
    c.fillRect(58,103,907,3);
    c.fillStyle='#caffde'; c.font='bold 66px monospace';
    c.fillText(index===3 ? 'REPORT FILED' : plan.call.name,58,205);
    c.fillStyle='#ffd791'; c.font='bold 58px monospace';
    c.fillText(plan.call.khz+' kHz',58,282);
    c.font='bold 39px monospace'; c.fillStyle='#a8ffd7';
    const lines = index===3 ? ['Signal restored at '+plan.call.name+'.','Night shift complete.']
      : index===2 ? ['Use the radio past the red vise.','Tune to this frequency and call.']
      : ['Take the fuse below the right mug.','Fit it to the radio past the vise.'];
    lines.forEach((line,i)=>c.fillText(line,58,380+i*57,918));
    c.fillRect(58,498,907,2);
    c.font='bold 32px monospace';
    c.fillText(['','01   /   PARTS REQUIRED','02   /   AWAITING SIGNAL','03   /   REPORT FILED'][index],58,573);
    c.restore();
  }
  c.fillStyle = '#06140e44';
  for (let j = 0; j < 1280; j += 4) c.fillRect(0, j, 2048, 1);
  const map = new T.CanvasTexture(sheet);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  const phosphor = new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0x89aa9c, roughness: 0.69 });
  b.moving('display', [0, 0.487, 0.251], () => selectCell(b.panel(phosphor, [0, 0, 0], 0.932, 0.581),2,2));
  for (let j = 0; j < 13; j++) box(black, -0.467 + j * 0.017, 0.092, 0.208, 0.009, 0.048, 0.009, 0.003);
  for (let i = 0; i < 3; i++) {
    rod(black, [0.318 + 0.067 * i, 0.094, 0.204], [0.318 + 0.067 * i, 0.094, 0.224], 0.023);
    box(cream, 0.318 + 0.067 * i, 0.1, 0.225, 0.003, 0.016, 0.002);
  }
  box(steel, -0.122, 0.093, 0.208, 0.213, 0.049, 0.009, 0.003);
  for (let i = 0; i < 24; i++)
    box(cream, -0.215 + i * 0.0078, 0.093, 0.214, i % 3 ? 0.002 : 0.005, 0.032, 0.002);
  for (const side of [-1, 1]) {
    for (const y of [0.07, 0.881]) {
      rod(steel, [side * 0.52, y, 0.199], [side * 0.52, y, 0.211], 0.011);
      box(black, side * 0.52, y, 0.211, 0.017, 0.003, 0.003).rotation.z = 0.41;
    }
    for (let j = 0; j < 9; j++) box(black, side * 0.561, 0.55 + j * 0.026, -0.06, 0.005, 0.01, 0.31);
  }
  box(steel, 0, 0.86, 0.208, 0.27, 0.026, 0.011, 0.003);
}
