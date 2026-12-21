import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Box3, Mesh, PlaneGeometry } from 'three';
import { artwork, selectCell } from 'threefold/generators/paint';
import { builtInSource, studioEntries } from '../packages/cli/starters.mjs';
import { parseParameters } from '../packages/authoring/params.mjs';
import { dispatchPlan, params as radio } from 'threefold/generators/dispatch';
import { railwayPlan } from 'threefold/generators/railway';
import { builder } from 'threefold/authoring';
import { applePose, tippingWagon } from '../packages/generators/railway-cargo.mjs';
import { palette as railwayPalette } from '../packages/generators/railway-art.mjs';
import { streetPlan } from 'threefold/generators/street';
import { encounter } from '../starters/showcase_wave_shooter.js';
import { spriteSheet, sheet } from 'threefold/generators/sprites';
import { deck } from 'threefold/generators/deck';
import { skyline } from 'threefold/generators/skyline';
import { polyline } from 'threefold/stdlib/arc-length';
import { segmentBox, separateCircle } from 'threefold/stdlib/clearance';

test('painted rows isolate canvas state and UVs select the same row as the runtime', () => {
  const mat=artwork(24,16,(g,row)=>{
    // Overdraw both edges. The next row starts with a fresh transform and style.
    assert.equal(g.globalAlpha, 1);
    g.translate(row,0);
    g.fillStyle=['#ff0000','#00ff00','#0000ff'][row];
    g.fillRect(-10,-4,54,28);
    g.globalAlpha=.5;
  },{rows:3,cutout:true});
  const canvas=mat.map.image;
  assert.equal(mat.emissiveMap,mat.map);
  assert.deepEqual([canvas.width,canvas.height],[24,48]);
  const pixels=canvas.getContext('2d');
  for (let i=0;i<48;i++) {
    const rgb=[0,0,0,255];
    rgb[Math.floor(i/16)]=255;
    assert.deepEqual([...pixels.getImageData(0,i,1,1).data],rgb);
  }
  const card = selectCell(new Mesh(new PlaneGeometry(1,1),mat),1,3,2);
  const uv = card.geometry.attributes.uv;
  assert.ok(Math.abs(uv.getY(0)-1/3)<1e-6);
  assert.equal(uv.getY(2),0);
  assert.throws(()=>selectCell(card,1,3,3),/outside/);
  for (const rows of [0,-1,1.3]) assert.throws(()=>artwork(32,32,()=>{},{rows}),/row count/);
});

const seeds = [1, 17, 683, 999999];
test('the printed assignment refers to a station the player must tune to', () => {
  for (const seed of seeds) for (const band of radio.band.values) for (const channels of [4, 6, 8]) {
    const a = dispatchPlan({ seed, band, channels });
    assert.deepEqual(dispatchPlan({ seed, band, channels }), a);
    assert.equal(a.call, a.stations[a.target]);
    assert.ok(a.target > 0 && a.target < channels);
    assert.equal(new Set(a.stations.map(s => s.name)).size, channels);
    for (const [i, s] of a.stations.entries()) {
      assert.ok(s.name && Number.isFinite(s.khz));
      if (i) assert.ok(s.khz > a.stations[i-1].khz && s.x > a.stations[i-1].x);
    }
  }
});

test('the eight apples stay separate and settle within the receiving bin before the receipt', () => {
  const b = builder();
  tippingWagon(b,railwayPalette(railwayPlan()),true);
  const [clip] = b.root.animations;
  const receipt = clip.userData.threefold.events.find(e => e.name==='fruit_settled').time;
  assert.ok(receipt < clip.duration);
  assert.equal(clip.tracks.length,18);
  const fruit = Array.from({ length: 8 }, (_,i) => i);
  for (let frame=0; frame<=clip.duration*60; frame++) {
    const poses = fruit.map(i => applePose(i,frame/60));
    for (const [i,p] of poses.entries()) {
      assert.ok(Object.values(p).every(Number.isFinite));
      assert.ok(p.y >= .191 - 1e-6);
      for(const q of poses.slice(0,i)) assert.ok(Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z) >= .354);
    }
  }
  for (const i of fruit) {
    const end = applePose(i,clip.duration);
    assert.deepEqual(applePose(i,receipt), end);
    assert.ok(Math.abs(end.y - .191) < 1e-6 && Math.abs(end.z) < .609);
    assert.ok(end.x >= -1.862 && end.x <= -1.161);
  }
});

test('both trains share the incoming track and each stop meets its platform', () => {
  for (const seed of seeds) for (const spread of [3.4, 4, 4.6]) {
    const plan = railwayPlan({ seed, spread });
    assert.deepEqual(railwayPlan({ seed, spread }), plan);
    assert.deepEqual(new Set(plan.orders), new Set([0, 1]));
    assert.equal(plan.slide.heights.length, 9);
    assert.ok(plan.slide.heights.every(n => Number.isInteger(n) && n >= 1 && n <= 3));
    const paths = plan.routes.map(route => polyline(route.knots));
    for (const distance of [plan.home, plan.fork]) {
      const [a, b] = paths.map(p => p.sample(distance));
      assert.equal(a.x, b.x);
      assert.equal(a.z, b.z);
    }
    for (const [i, route] of plan.routes.entries()) {
      assert.ok(plan.home < plan.fork && plan.fork < route.crossing && route.crossing < route.farBank);
      assert.ok(route.farBank < route.stop && route.stop < paths[i].length);
      const wagon = paths[i].sample(route.stop - plan.coupler);
      assert.ok(Math.abs(wagon.x - (plan.end - plan.coupler)) < 1e-6);
      assert.ok(Math.abs(wagon.z - (i ? spread : -spread)) < 1e-6);
      assert.ok(Math.abs(wagon.dx - 1) < 1e-6);
      const stop = paths[i].sample(route.stop);
      assert.ok(Math.abs(stop.x - plan.end) < 1e-6);
      assert.ok(Math.abs(stop.z - (i ? spread : -spread)) < 1e-6);
    }
  }
});

test('maximum crowds start outside vehicles with clear approach paths in both waves', () => {
  for (const seed of seeds) for (let traffic = 0; traffic <= 3; traffic++) {
    const plan = streetPlan({ seed, traffic });
    assert.equal(plan.cover.length, traffic);
    assert.deepEqual(streetPlan({ seed, traffic, time: 'night' }).cover, plan.cover);
    for (const [wave, [x, z]] of [[-1.45, 1.08], [.62, -.99]].entries()) {
      const spawns = encounter(plan, wave, 18);
      assert.equal(spawns.length, 18);
      for (const [i, point] of spawns.entries()) {
        for (const vehicle of plan.cover) {
          assert.ok(!separateCircle(vehicle, point.x, point.z, .52));
          assert.equal(segmentBox(vehicle, point.x, point.z, x, z, .21), undefined);
        }
        for (const next of spawns.slice(i+1)) assert.ok(Math.hypot(point.x-next.x, point.z-next.z) >= 1.26);
      }
    }
  }
});

test('every painted pose has a silhouette and transparent padding', () => {
  const { rows, columns, width, height } = sheet;
  for (const options of [{}, { seed: 999999, trail: 76, blade: 58 }]) {
    const surface = spriteSheet(options);
    assert.equal(surface.width, width * columns);
    assert.equal(surface.height, height * rows);
    const ctx = surface.getContext('2d');
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
      const { data } = ctx.getImageData(x*width, y*height, width, height);
      let opaque = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]) opaque++;
      assert.ok(opaque > 32 && opaque < width*height/2, 'empty or flooded frame ' + (x + y * columns));
    }
  }
});

test('board dimensions change geometry and a palette change preserves the skyline', () => {
  for (const width of [.18, .27]) {
    const box = new Box3().setFromObject(deck({ width }), true);
    assert.ok(!box.isEmpty() && Math.abs(box.max.z - box.min.z - width) < .012);
  }
  for (const seed of seeds) {
    const dusk = skyline({ seed, sky: 'dusk' });
    assert.equal(dusk.layers.length, 3);
    assert.deepEqual(dusk.layers, skyline({ seed, sky: 'midnight' }).layers);
    assert.ok(dusk.layers.every(layer => layer.length > 10));
  }
});

test('Studio accepts typed settings and CLI strings without coercing malformed recipes', async () => {
  for (const {schema} of await studioEntries()) {
    const values = parseParameters(schema);
    const flags = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)]));
    assert.deepEqual(parseParameters(schema, flags), values);
    assert.deepEqual(parseParameters(schema, values), values);
  }
  for (const bad of [null, false, [], true, ' ', 'NaN', {}, [1]])
    assert.throws(() => parseParameters(radio, { wear:bad }));
  for (const bad of [null, [], 'foo', JSON.parse('{"__proto__":"anything"}')])
    assert.throws(() => parseParameters(radio, bad));
});

test('each starter guide command builds a tour from its documented parameters', async () => {
  const guide = fs.readFileSync(new URL('../docs/starters.md', import.meta.url), 'utf8');
  const seen = new Set();
  for (const [,source,name,args] of guide.matchAll(/^threefold tour (starter\.\w+) --tour (\w+)(.*)$/gm)) {
    const scene = await import(pathToFileURL(builtInSource(source)));
    const sets = Object.fromEntries([...args.matchAll(/ --set (\w+)=([^ ]+)/g)].map(([, k, v]) => [k, v]));
    const values = parseParameters(scene.params, sets);
    const tour = scene.tours[name];
    const steps = typeof tour === 'function' ? tour(values) : tour;
    assert.ok(Array.isArray(steps) && steps.some(step => step.assert), source + ' ' + name);
    seen.add(source);
  }
  const starters = (await studioEntries()).filter(e => e.id.startsWith('starter.'));
  assert.deepEqual(seen, new Set(starters.map(e => e.id)));
});
