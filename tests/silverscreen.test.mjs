import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';
import { passesData } from '../packages/compiler/backends/defold.mjs';

const imported = existsSync(new URL('../.cache/silverscreen-port/index.mjs', import.meta.url));
test('Silverscreen films compile with their original shader chains', {
  skip: imported ? false : 'Run node tools/import-silverscreen.mjs to test the local import',
}, async () => {
  const { default: scene, params } = await import('../scenes/silverscreen.js');
  assert.equal(params.film.values.length, 50);
  for (const film of params.film.values) {
    const { root, passes } = scene({ film, pier: true, time: 14 });
    const props = root.getObjectByName('projector').userData.threefold.props;
    const ir = normalize(root, { id: film, passes });
    const { batches, diagnostics } = compile(ir);
    assert.deepEqual(diagnostics.filter(d => d.level === 'error'), [], film);
    const shader = ir.materials[props.film].shader;
    assert.equal(shader.pass, props.water ? 31 : 0);
    // An optimized-out texture would shift every subsequent Defold mesh binding.
    const samplers = shader.samplers.map(s => s.name);
    if (film === 'squall') assert.deepEqual(samplers, ['deciduous', 'airVolume']);
    if (film === 'eclipse') assert.deepEqual(samplers, ['geology']);
    if (['crossing', 'nightfall', 'plume', 'orbit'].includes(film)) {
      assert.deepEqual(samplers, ['airVolume'], film);
    }
    // Keep every box from the pinned films while bounding the number of
    // intersection routines the Defold shader compiler has to inline.
    if (film === 'armada') {
      assert.equal(shader.fragment.match(/ssPart\(/g)?.length, 39);
      assert.equal(shader.fragment.match(/hull\(/g)?.length, 9);
    }
    if (film === 'crossing') {
      assert.equal(shader.fragment.match(/ssQueue\(/g)?.length, 29);
      assert.equal(shader.fragment.match(/panel\(/g)?.length, 2);
    }
    if (shader.fragment.includes('ssAir(')) {
      assert.ok(samplers.includes('airVolume'), film);
      assert.doesNotMatch(shader.fragment, /ssAir\(vec2/);
    }
    const plan = passesData(ir, batches, []);
    assert.ok(plan.passes.slice(0, -1).every(p => p.opaque_quad_side), film);
    assert.equal(plan.passes.at(-1).kind, 'main');
    assert.equal(plan.passes.at(-1).clear_color, undefined);
    if (props.water) {
      assert.ok(plan.passes[0].once);
      const inputs = plan.passes[22].inputs.map(input => input.sampler);
      if (film === 'ice') assert.deepEqual(inputs, ['slope2', 'slope3']);
      else assert.equal(inputs.length, ['ocean', 'aurora', 'breach'].includes(film) ? 7 : 4, film);
      const atlas = plan.passes[30];
      assert.equal(atlas.inputs.length, 8);
      assert.deepEqual(plan.passes[shader.pass].inputs.map(i => [i.sampler, i.target]), [['waveMap', atlas.target]]);
      assert.doesNotMatch(shader.fragment, /ssWave\(-1\.|textureLod\((disp|slope)/);
      assert.ok(ir.materials.sea1_pass1);
    }
  }
});
