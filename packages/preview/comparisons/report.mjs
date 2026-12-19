// Standalone comparison report: side-by-side and a draggable before/after
// slider per view, a difference overlay, image difference statistics, the
// compile summary and its diagnostics. Images are embedded (data URLs), so
// the HTML works offline and can be attached anywhere.
// Differences are computed in headless Chromium (canvas) to avoid native
// image dependencies. Different renderers never match pixel for pixel: the
// numbers are for spotting large discrepancies (missing geometry, wrong
// material, wrong transform), not a pass/fail threshold.

import fs from 'node:fs';
import path from 'node:path';
import { launch } from '../automation/session.mjs';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataUrl = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;

async function diffImages(pairs) {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    return await page.evaluate(async (pairs) => {
      const load = (src) => new Promise((ok, err) => { const i = new Image(); i.onload = () => ok(i); i.onerror = err; i.src = src; });
      const out = [];
      for (const [a, b] of pairs) {
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const w = Math.min(ia.width, ib.width), h = Math.min(ia.height, ib.height);
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const g = c.getContext('2d');
        g.drawImage(ia, 0, 0, w, h); const da = g.getImageData(0, 0, w, h).data;
        g.drawImage(ib, 0, 0, w, h); const db = g.getImageData(0, 0, w, h).data;
        const diff = g.createImageData(w, h);
        let sum = 0, changed = 0;
        for (let i = 0; i < da.length; i += 4) {
          const d = (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2])) / 765;
          sum += d; if (d > 0.1) changed++;
          const v = Math.min(255, d * 4 * 255);
          diff.data[i] = v; diff.data[i + 1] = v * 0.3; diff.data[i + 2] = 255 - v; diff.data[i + 3] = 255;
        }
        g.putImageData(diff, 0, 0);
        out.push({ mean: sum / (w * h), changed: changed / (w * h), diff: c.toDataURL('image/png') });
      }
      return out;
    }, pairs);
  } finally { await browser.close(); }
}

export async function writeReport({ dir, title, left, right, summary }) {
  fs.mkdirSync(dir, { recursive: true });
  const views = left.files.map((f) => f.view).filter((v) => right.files.some((g) => g.view === v));
  const pairs = views.map((v) => [dataUrl(left.files.find((f) => f.view === v).file), dataUrl(right.files.find((f) => f.view === v).file)]);
  const diffs = await diffImages(pairs);
  const rows = views.map((v, i) => `
  <section id="${esc(v)}"><h2>${esc(v)} <small>mean difference ${(diffs[i].mean * 100).toFixed(1)}% · ${(diffs[i].changed * 100).toFixed(1)}% of pixels differ by &gt;10%</small></h2>
    <div class="slider" style="--x:50%"><img src="${pairs[i][1]}" alt="${esc(right.label)}"><img class="top" src="${pairs[i][0]}" alt="${esc(left.label)}">
      <div class="bar"></div><span class="l">${esc(left.label)}</span><span class="r">${esc(right.label)}</span>
      <input type="range" min="0" max="100" value="50" oninput="this.parentNode.style.setProperty('--x', this.value + '%')"></div>
    <div class="row"><figure><img src="${pairs[i][0]}"><figcaption>${esc(left.label)}</figcaption></figure><figure><img src="${pairs[i][1]}"><figcaption>${esc(right.label)}</figcaption></figure><figure><img src="${diffs[i].diff}"><figcaption>difference (blue = same, red = different)</figcaption></figure></div>
  </section>`).join('\n');
  const s = summary?.stats || {};
  const diag = (summary?.diagnostics || []).map((d) => `<li class="${d.level}">${esc(d.level)} [${esc(d.code)}] ${esc(d.node || '')}: ${esc(d.message)}</li>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
<style>
body{font:14px/1.45 system-ui,sans-serif;margin:24px;background:#16181c;color:#ddd}h1{font-size:20px}h2{font-size:16px;margin:28px 0 8px}small{color:#999;font-weight:normal}
nav a{color:#9cf;margin-right:12px}.slider{position:relative;max-width:1280px;aspect-ratio:16/9;overflow:hidden;border-radius:6px}
.slider img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.slider img.top{clip-path:inset(0 calc(100% - var(--x)) 0 0)}
.slider .bar{position:absolute;top:0;bottom:0;left:var(--x);width:2px;background:#fff;box-shadow:0 0 4px #000}
.slider input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:ew-resize;margin:0}
.slider span{position:absolute;top:8px;padding:2px 8px;background:#000a;border-radius:4px}.slider .l{left:8px}.slider .r{right:8px}
.row{display:flex;gap:8px;max-width:1280px;margin-top:8px}.row figure{margin:0;flex:1}.row img{width:100%}figcaption{color:#999;font-size:12px}
table{border-collapse:collapse}td{padding:2px 12px 2px 0}li.error{color:#f88}li.warning{color:#fc6}
</style>
<h1>${esc(title)}</h1>
<p>Generated ${new Date().toISOString()} · compiler ${esc(summary?.compiler || '')} · source ${esc(summary?.source || '')}</p>
<nav>${views.map((v) => `<a href="#${esc(v)}">${esc(v)}</a>`).join('')}</nav>
<table>${Object.entries(s).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
${rows}
<h2>Compiler diagnostics</h2><ul>${diag || '<li>none</li>'}</ul>`;
  const file = path.join(dir, 'comparison.html');
  fs.writeFileSync(file, html);
  const result = views.map((v, i) => ({ view: v, mean: diffs[i].mean, changed: diffs[i].changed }));
  fs.writeFileSync(path.join(dir, 'diagnostics.json'), JSON.stringify({ views: result, stats: s, diagnostics: summary?.diagnostics || [] }, null, 1));
  return { html: file, diffs: result };
}
