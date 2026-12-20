// Light probes: the CPU bake (packages/authoring/probes.mjs) against analytic
// answers and an independent reference integrator, the grid's atlas against
// Three.js's own lookup, the translation (normalize -> lighting data) and
// the lit fragment shader's interpolation of that data.
//
// The reference integrator below shares no code with the baker: it integrates
// over the emitting/reflecting surfaces (area sampling, dω = cos θ dA / r²) with
// its own visibility tests, where the baker traces rays from the probe through a
// BVH. A bug in one is not shared by the other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { probeGrid, bakeProbes } from '../packages/authoring/index.mjs';
import { irradianceAt, sampleGrid } from '../packages/authoring/probes.mjs';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';
import { buildProbeData } from '../packages/compiler/lighting.mjs';
import { launch } from '../packages/preview/automation/session.mjs';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (tolerance ${tol})`);
const coeffs = (probe) => probe.sh.coefficients.flatMap((c) => [c.x, c.y, c.z]);
const mat = (color, emissive = 0x000000, emissiveIntensity = 1) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity, roughness: 1 });
const plane = (w, h, m, pos, rotX = 0) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.set(...pos); o.rotation.x = rotX; return o; };

test('probe bake: a uniform sky gives irradiance pi x radiance in every direction', () => {
  const s = new THREE.Scene(); s.background = new THREE.Color(0.5, 0.25, 1);
  const p = new THREE.LightProbe(); s.add(p);
  bakeProbes(p, s, { samples: 512, bounces: 0 });
  for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    const e = irradianceAt(coeffs(p), n);
    near(e[0], Math.PI * 0.5, 0.005, `red ${n}`); near(e[1], Math.PI * 0.25, 0.005, `green ${n}`); near(e[2], Math.PI, 0.005, `blue ${n}`);
  }
});

test('probe bake: a sky over a black ground gives pi(1 + cos)/2, which L2 reproduces exactly', () => {
  const s = new THREE.Scene(); s.background = new THREE.Color(1, 1, 1);
  s.add(plane(4000, 4000, mat(0x000000), [0, -0.5, 0], -Math.PI / 2));
  const p = new THREE.LightProbe(); s.add(p);
  bakeProbes(p, s, { samples: 4096, bounces: 0, maxDistance: 1e5 });
  near(irradianceAt(coeffs(p), [0, 1, 0])[0], Math.PI, 0.03, 'up');
  near(irradianceAt(coeffs(p), [1, 0, 0])[0], Math.PI / 2, 0.03, 'side');
  near(irradianceAt(coeffs(p), [0, -1, 0])[0], 0, 0.03, 'down');
});

// a closed box of six inward-facing planes, every face emitting Le with albedo rho
function furnace(Le, rho, size = 2) {
  const s = new THREE.Scene();
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(rho, rho, rho), emissive: new THREE.Color(Le, Le, Le), roughness: 1 });
  const h = size / 2;
  const faces = [[[0, -h, 0], [-Math.PI / 2, 0, 0]], [[0, h, 0], [Math.PI / 2, 0, 0]], [[0, 0, -h], [0, 0, 0]], [[0, 0, h], [0, Math.PI, 0]],
    [[-h, 0, 0], [0, Math.PI / 2, 0]], [[h, 0, 0], [0, -Math.PI / 2, 0]]];
  for (const [p, r] of faces) { const o = new THREE.Mesh(new THREE.PlaneGeometry(size, size), m); o.position.set(...p); o.rotation.set(...r); s.add(o); }
  return s;
}

test('probe bake: the furnace (emitting, reflecting closed box): each bounce adds rho^k through the grid', () => {
  const Le = 0.2, rho = 0.5;
  for (const bounces of [0, 1, 3]) {
    const s = furnace(Le, rho);
    const g = probeGrid({ size: [1.6, 1.6, 1.6], resolution: [3, 3, 3] }); s.add(g);
    const stats = bakeProbes(g, s, { samples: 256, bounces });
    assert.equal(stats.inside, 0);
    let L = 0; for (let k = 0; k <= bounces; k++) L += Le * rho ** k;
    for (const [pos, n] of [[[0, 0, 0], [0, 1, 0]], [[0.5, -0.4, 0.3], [1, 0, 0]], [[-0.5, 0.5, -0.5], [0, 0, -1]]]) {
      near(sampleGrid(g, pos, n)[1], Math.PI * L, Math.PI * L * 0.01, `bounces ${bounces} at ${pos}`);
    }
  }
});

// --- the independent reference integrator ----------------------------------------

const Y = (x, y, z) => [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
/** Does segment a->b cross the axis-aligned horizontal square {y = h, |x - cx|, |z - cz| <= r}? */
function crossesSquare(a, b, sq) {
  if ((a[1] - sq.y) * (b[1] - sq.y) >= 0) return false;
  const t = (sq.y - a[1]) / (b[1] - a[1]);
  const x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t;
  return Math.abs(x - sq.x) <= sq.r && Math.abs(z - sq.z) <= sq.r;
}
/**
 * SH coefficients (one channel) at point P of a horizontal rectangle (centre c, half
 * sizes hx, hz, facing +y or -y) with radiance radiance(x, z), seen past occluders:
 * a midpoint rule over the surface, dω = cos θ_surface dA / r².
 */
function referenceSH(P, rect, radiance, occluders = [], n = 400) {
  const out = new Array(9).fill(0);
  const dA = (2 * rect.hx / n) * (2 * rect.hz / n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = rect.c[0] - rect.hx + (i + 0.5) * 2 * rect.hx / n, z = rect.c[2] - rect.hz + (j + 0.5) * 2 * rect.hz / n;
    const q = [x, rect.c[1], z];
    const d = [q[0] - P[0], q[1] - P[1], q[2] - P[2]], r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, r = Math.sqrt(r2);
    const cos = -rect.ny * d[1] / r;   // the surface faces ny
    if (cos <= 0 || occluders.some((o) => crossesSquare(P, q, o))) continue;
    const L = radiance(x, z);
    if (!L) continue;
    const w = L * cos * dA / r2, y = Y(d[0] / r, d[1] / r, d[2] / r);
    for (let k = 0; k < 9; k++) out[k] += y[k] * w;
  }
  return out;
}

test('probe bake vs the reference integrator: an emissive ceiling panel, with and without an occluder', () => {
  const Le = 2;
  for (const blocked of [false, true]) {
    const s = new THREE.Scene();
    s.add(plane(1.2, 0.8, mat(0x000000, 0xffffff, Le), [0.3, 1.5, -0.2], Math.PI / 2));   // facing down
    const occ = { y: 0.8, x: 0.35, z: -0.1, r: 0.25 };
    if (blocked) s.add(plane(0.5, 0.5, new THREE.MeshStandardMaterial({ color: 0x000000, side: THREE.DoubleSide }), [occ.x, occ.y, occ.z], Math.PI / 2));
    const p = new THREE.LightProbe(); p.position.set(0.1, 0, 0.2); s.add(p);
    bakeProbes(p, s, { samples: 8192, bounces: 0 });
    // THREE.Color is linear: emissive 0xffffff x Le = Le per channel
    const ref = referenceSH([0.1, 0, 0.2], { c: [0.3, 1.5, -0.2], hx: 0.6, hz: 0.4, ny: -1 }, () => Le, blocked ? [occ] : []);
    const got = coeffs(p).filter((_, i) => i % 3 === 0);
    const scale = Math.abs(ref[0]);
    for (let k = 0; k < 9; k++) near(got[k], ref[k], 0.03 * scale + 1e-4, `${blocked ? 'blocked' : 'open'} c${k}`);
    if (blocked) assert.ok(ref[0] < 0.8 * referenceSH([0.1, 0, 0.2], { c: [0.3, 1.5, -0.2], hx: 0.6, hz: 0.4, ny: -1 }, () => Le)[0], 'the occluder must matter');
  }
});

test('probe bake vs the reference integrator: a point light on a coloured floor, shadowed by a square (bounce colour)', () => {
  const s = new THREE.Scene();
  const albedo = [0.7, 0.2, 0.1];
  s.add(plane(3, 3, mat(new THREE.Color(...albedo)), [0, 0, 0], -Math.PI / 2));
  const light = new THREE.PointLight(0xffffff, 5, 0, 2); light.position.set(0.2, 1.2, 0.1); s.add(light);
  const occ = { y: 0.6, x: 0.5, z: 0.1, r: 0.2 };
  s.add(plane(0.4, 0.4, new THREE.MeshStandardMaterial({ color: 0x000000, side: THREE.DoubleSide }), [occ.x, occ.y, occ.z], Math.PI / 2));
  const P = [-0.3, 0.4, -0.2];
  const p = new THREE.LightProbe(); p.position.set(...P); s.add(p);
  bakeProbes(p, s, { samples: 8192, bounces: 0 });
  // floor radiance: albedo / pi x I cos / d^2, where the light is visible past the square
  const lp = light.position.toArray();
  const radiance = (ch) => (x, z) => {
    const q = [x, 0, z];
    if (crossesSquare(q, lp, occ)) return 0;
    const d2 = (lp[0] - x) ** 2 + lp[1] ** 2 + (lp[2] - z) ** 2;
    return albedo[ch] / Math.PI * 5 * (lp[1] / Math.sqrt(d2)) / d2;
  };
  const got = coeffs(p);
  for (const ch of [0, 1, 2]) {
    const ref = referenceSH(P, { c: [0, 0, 0], hx: 1.5, hz: 1.5, ny: 1 }, radiance(ch), [occ], 500);
    for (let k = 0; k < 9; k++) near(got[k * 3 + ch], ref[k], 0.03 * Math.abs(ref[0]) + 1e-4, `channel ${ch} c${k}`);
  }
  // the bounce carries the floor's colour: irradiance from below is red
  const e = irradianceAt(got, [0, -1, 0]);
  assert.ok(e[0] > 3 * e[1] && e[1] > e[2], `bounce colour ${e}`);
});

test('probe bake vs the reference integrator: a spot light\'s cone and penumbra on a white floor', () => {
  const s = new THREE.Scene();
  s.add(plane(4, 4, mat(0xffffff), [0, 0, 0], -Math.PI / 2));
  const angle = 0.7, penumbra = 1, I = 8;   // all penumbra: the falloff shape matters everywhere
  const spot = new THREE.SpotLight(0xffffff, I, 0, angle, penumbra, 2);
  spot.position.set(0.3, 1.5, 0); spot.target.position.set(0.9, 0, 0.2); s.add(spot, spot.target);
  const P = [-0.4, 0.5, -0.3];
  const p = new THREE.LightProbe(); p.position.set(...P); s.add(p);
  bakeProbes(p, s, { samples: 8192, bounces: 0 });
  const lp = spot.position.toArray(), axis = new THREE.Vector3(0.6, -1.5, 0.2).normalize();
  const cosO = Math.cos(angle), cosI = Math.cos(angle * (1 - penumbra));
  const radiance = (x, z) => {
    const v = new THREE.Vector3(x - lp[0], -lp[1], z - lp[2]); const d2 = v.lengthSq(); v.normalize();
    const u = Math.min(1, Math.max(0, (v.dot(axis) - cosO) / (cosI - cosO)));
    return (1 / Math.PI) * I * (u * u * (3 - 2 * u)) * (lp[1] / Math.sqrt(d2)) / d2;
  };
  const ref = referenceSH(P, { c: [0, 0, 0], hx: 2, hz: 2, ny: 1 }, radiance, [], 600);
  const got = coeffs(p).filter((_, i) => i % 3 === 0);
  for (let k = 0; k < 9; k++) near(got[k], ref[k], 0.03 * Math.abs(ref[0]) + 1e-4, `spot c${k}`);
});

// --- the grid's atlas, read the way Three.js's shader reads it -------------------

/** Three.js getLightProbeGridIrradiance over the Data3DTexture, with hardware trilinear filtering (clamp to edge). */
function threeLookup(grid, pos, n) {
  const img = grid.texture.image, res = grid.resolution.toArray();
  const mn = grid.boundingBox.min.toArray(), mx = grid.boundingBox.max.toArray();
  const sp = [0, 1, 2].map((a) => (mx[a] - mn[a]) / res[a]);
  const s = [0, 1, 2].map((a) => pos[a] + n[a] * sp[a] * 0.5);
  const uvw = [0, 1, 2].map((a) => Math.min(1 - 0.5 / res[a], Math.max(0.5 / res[a], (s[a] - mn[a]) / (mx[a] - mn[a]))));
  const fetch = (u, v, w) => {   // linear filtering in all three axes
    const dims = [img.width, img.height, img.depth], f = [u, v, w].map((c, a) => c * dims[a] - 0.5);
    const i0 = f.map(Math.floor), t = f.map((c, a) => c - i0[a]), out = [0, 0, 0, 0];
    for (let c = 0; c < 8; c++) {
      const d = [c & 1, (c >> 1) & 1, (c >> 2) & 1];
      const idx = d.map((o, a) => Math.min(dims[a] - 1, Math.max(0, i0[a] + o)));
      const wt = d.reduce((acc, o, a) => acc * (o ? t[a] : 1 - t[a]), 1);
      const at = ((idx[2] * img.height + idx[1]) * img.width + idx[0]) * 4;
      for (let k = 0; k < 4; k++) out[k] += img.data[at + k] * wt;
    }
    return out;
  };
  const nz = res[2], padded = nz + 2, depth = 7 * padded, base = uvw[2] * nz + 1;
  const S = [0, 1, 2, 3, 4, 5, 6].map((t) => fetch(uvw[0], uvw[1], (base + t * padded) / depth));
  const c = [...S[0].slice(0, 3), S[0][3], ...S[1].slice(0, 2), ...S[1].slice(2), S[2][0], ...S[2].slice(1), ...S[3].slice(0, 3), S[3][3], ...S[4].slice(0, 2),
    ...S[4].slice(2), S[5][0], ...S[5].slice(1), ...S[6].slice(0, 3)];
  return irradianceAt(c, n).map((v) => Math.max(0, v));
}

test('probe grid atlas: Three.js\'s lookup of the 3D texture equals the CPU sampler', () => {
  const g = probeGrid({ size: [3, 2, 4], position: [0.5, 1, -0.5], resolution: [4, 3, 5] });
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const r = g.resolution;
  for (let iz = 0; iz < r.z; iz++) for (let iy = 0; iy < r.y; iy++) for (let ix = 0; ix < r.x; ix++) g.setProbe(ix, iy, iz, Array.from({ length: 27 }, () => rnd() * 2 - 0.5));
  // round trip
  const probe = Array.from({ length: 27 }, (_, i) => i / 10);
  g.setProbe(2, 1, 4, probe);
  assert.deepEqual(Array.from(g.getProbe(2, 1, 4)).map((v) => +v.toFixed(5)), probe.map((v) => +v.toFixed(5)));
  for (let i = 0; i < 300; i++) {
    const pos = [-1.2 + rnd() * 3.4, -0.1 + rnd() * 2.2, -2.9 + rnd() * 4.8];
    const n = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().toArray();
    const a = sampleGrid(g, pos, n), b = threeLookup(g, pos, n);
    if (a === null) continue;
    for (let ch = 0; ch < 3; ch++) near(a[ch], b[ch], 1e-4, `lookup at ${pos.map((v) => v.toFixed(2))}`);
  }
});

test('lit fragment shader blends probes continuously across all three axes', async (t) => {
  // After the half-cell normal offset, the probe centres span [0, 1] on each
  // axis. Use red and green ramps and a single blue corner. Its contribution
  // depends on the product of all three interpolation weights.
  const grid = probeGrid({ size: [2, 2, 2], position: [0.5, 1, 0.5], resolution: [2, 2, 2] });
  for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++)
    grid.setProbe(x, y, z, [x, y, x * y * z, ...Array(24).fill(0)]);
  const probes = buildProbeData(normalize(new THREE.Group().add(grid), { id: 'gradient' }).lights);
  // Run just the lookup so tone mapping and material settings cannot hide a bad weight.
  const shader = readFileSync(new URL('../main/shaders/threefold.fp', import.meta.url), 'utf8');
  const lookup = shader.match(/uniform highp sampler2D probe_data;.*?vec3 probe_irradiance\(.*?^}/ms)?.[0];
  assert.ok(lookup, 'Could not locate the light probe lookup in threefold.fp');
  const browser = await launch({ offline: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const pixels = await page.evaluate(({ lookup, probes }) => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) throw Error('The light probe shader test requires WebGL 2');
    const program = gl.createProgram();
    function attach(type, code) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    attach(gl.VERTEX_SHADER, `#version 300 es
      void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0, 1); }`);
    attach(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      uniform vec4 probe_layout;
      out vec4 out_fragColor;
      ${lookup}
      void main() {
        float t = (gl_FragCoord.x - 0.5) / 8.0;
        vec3 p = vec3(t, 1.0 - t, 0.25 + 0.5 * t);
        out_fragColor = vec4(probe_irradiance(p, vec3(0, 1, 0)), 1);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.uniform4fv(gl.getUniformLocation(program, 'probe_layout'), probes.layout);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const data = new Float32Array(probes.width * probes.height * 4);
    data.set(probes.data);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, probes.width, probes.height, 0, gl.RGBA, gl.FLOAT, data);
    gl.viewport(0, 0, 9, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Uint8Array(9 * 4);
    gl.readPixels(0, 0, 9, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return Array.from(pixels);
  }, { lookup, probes });
  for (let i = 0; i < 9; i++) {
    const f = i / 8;
    const expected = threeLookup(grid, [f, 1 - f, 0.25 + 0.5 * f], [0, 1, 0]);
    for (let c = 0; c < 3; c++) near(pixels[i * 4 + c] / 255, expected[c], 1 / 255, `sample ${i}, channel ${c}`);
  }
});

test('probes translate: LightProbe sums with intensity, grids keep their probes in order, priority picks the last', () => {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  const a = new THREE.LightProbe(); a.sh.coefficients[0].set(1, 2, 3); a.intensity = 2; root.add(a);
  const b = new THREE.LightProbe(); b.sh.coefficients[0].set(0.5, 0, 0); b.sh.coefficients[8].set(0, 0, 1); root.add(b);
  const g1 = probeGrid({ size: [2, 2, 2], resolution: [2, 1, 3], name: 'high' }); g1.priority = 5;
  const g2 = probeGrid({ size: [4, 4, 4], resolution: [1, 1, 1], name: 'low' });
  g1.setProbe(1, 0, 2, Array.from({ length: 27 }, (_, i) => i));
  g2.setProbe(0, 0, 0, Array.from({ length: 27 }, () => 7));
  root.add(g1, g2);
  const ir = normalize(root, { id: 'probes_t' });
  assert.equal(ir.diagnostics.filter((d) => d.level === 'error').length, 0, JSON.stringify(ir.diagnostics));
  const P = buildProbeData(ir.lights);
  assert.deepEqual(P.layout, [2, 1, 256, 0]);
  const texel = (i) => P.data.slice(i * 4, i * 4 + 4);
  assert.deepEqual(texel(0), [2.5, 4, 6, 0]);
  assert.deepEqual(texel(8), [0, 0, 1, 0]);
  // headers: the low-priority grid first, so the high one is "last" and wins
  assert.deepEqual(texel(11), [1, 1, 1, 0]);
  assert.deepEqual(texel(14), [2, 1, 3, 0]);
  const base2 = texel(12)[3];
  assert.equal(base2, 9 + 6 + 9);
  const p = 1 + 2 * (0 + 1 * 2);            // ix + nx (iy + ny iz)
  assert.deepEqual(texel(base2 + 9 * p + 4), [12, 13, 14, 0]);
  // compiled into the lighting block
  const c = compile(ir);
  assert.ok(c.ir.lights.some((l) => l.type === 'probe_grid'));
});

test('probes: errors for a grid without CPU data and for bad bake options', () => {
  const root = new THREE.Group();
  const fake = new THREE.Light(); fake.isLightProbeGrid = true; fake.type = 'LightProbeGrid'; fake.texture = null;
  fake.boundingBox = new THREE.Box3(); fake.resolution = new THREE.Vector3(1, 1, 1);
  root.add(fake);
  const ir = normalize(root, { id: 'probes_e' });
  assert.ok(ir.diagnostics.some((d) => d.level === 'error' && d.code === 'light-probe-grid'));
  const s = new THREE.Scene();
  assert.throws(() => bakeProbes(new THREE.LightProbe(), s, { samples: 4 }), /samples/);
  assert.throws(() => bakeProbes(new THREE.Mesh(), s), /target/);
  assert.throws(() => probeGrid({ resolution: [0, 1, 1] }), /resolution/);
});
