interface Display { rows: node[]; caption: node }

const names = ['Expanded', 'Instanced', 'All moving'];
const mint = vmath.vector4(0.36, 0.94, 0.8, 1);
const pale = vmath.vector4(0.85, 0.91, 1, 1);

function label(x: number, y: number, size: number, text: string) {
  const node = gui.new_text_node(vmath.vector3(x, y, 0), text);
  gui.set_font(node, 'metric');
  gui.set_scale(node, vmath.vector3(size, size, 1));
  gui.set_color(node, pale);
  return node;
}

export function init(self: Display) {
  const strip = gui.new_box_node(vmath.vector3(640, 660, 0), vmath.vector3(1220, 100, 0));
  gui.set_color(strip, vmath.vector4(0.04, 0.075, 0.135, 0.97));
  self.rows = [];
  for (let i = 0; i < names.length; i++) {
    label(240 + i * 400, 681, 0.68, names[i]);
    self.rows.push(label(240 + i * 400, 642, 0.6, 'Waiting'));
  }
  self.caption = label(640, 36, 0.64, 'ThreeFold');
}

export function on_message(self: Display, id: hash, data: { phase: number; count: number; ms: number; p95: number }) {
  const row = self.rows[data.phase];
  if (id === hash('phase')) {
    if (data.phase === 0) for (const n of self.rows) {
      gui.set_text(n, 'Waiting');
      gui.set_color(n, pale);
    }
    gui.set_text(row, 'Measuring...');
    gui.set_color(row, mint);
    gui.set_text(self.caption, 'ThreeFold   /   ' + data.count + ' columns   /   ' + names[data.phase]);
  }
  if (id === hash('result')) {
    gui.set_text(row, string.format('%.2f ms   p95 %.2f', data.ms, data.p95));
    if (data.phase === 2) gui.set_text(self.caption, 'ThreeFold   /   Tap to run again');
  }
}
