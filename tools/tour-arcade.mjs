// Run the starter walkthroughs against delivered game files. No compilation
// or copying here. A bad release must not be rescued by rebuilding a preview.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseParameters } from '../packages/authoring/params.mjs';
import { builtInSource, quickstarts } from '../packages/cli/starters.mjs';
import { launch, serve } from '../packages/preview/automation/session.mjs';
import { runTour } from '../packages/preview/tours/run.mjs';

const dir = process.argv[2] ? path.resolve(process.argv[2]) : fileURLToPath(new URL('../artifacts/arcade', import.meta.url));
const out = path.resolve(dir, '../arcade-check/tours');
const games = Object.keys(quickstarts).filter(id => builtInSource('starter.' + id));
for (const id of games)
  if (!fs.existsSync(path.join(dir,id,'index.html'))) throw Error('Missing '+id+' release. Run npm run arcade:build first.');

fs.mkdirSync(out, {recursive:true});
const summary = path.join(out,'results.json');
fs.rmSync(summary, {force:true});
const results = [];
const browser = await launch({offline:true});
const server = await serve([['/',dir]]);
try {
  for (const id of games) {
    const scene = await import(pathToFileURL(builtInSource('starter.' + id)));
    const params = parseParameters(scene.params);
    const url = `http://127.0.0.1:${server.address().port}/${id}/index.html`;
    const viewport = id === 'skate' ? {width:390,height:844} : {width:1280,height:720};
    for (const [name, make] of Object.entries(scene.tours)) {
      const outDir = path.join(out,id,name);
      fs.mkdirSync(outDir, {recursive:true});
      let run;
      try {
        const steps = typeof make === 'function' ? make(params) : make;
        run = await runTour(browser,url,steps,{target:'defold',viewport,outDir,fps:20});
      } catch (err) {
        run = {ok:false,steps:[],failures:[{error:err.message}],log:err.log};
      }
      for (const step of run.steps) {
        if (step.file) step.file = path.relative(outDir,step.file);
        if (step.skipped) run.failures.push({step:step.step, error:step.skipped});
      }
      const ok = run.ok === true && run.steps.length > 0 && !run.failures.length && !run.unverified?.length;
      const result = {id,tour:name,viewport,ok,steps:run.steps.length,ms:run.ms};
      results.push(result);
      fs.writeFileSync(path.join(outDir,'tour.json'), JSON.stringify({id,tour:name,viewport,...run,ok},null,2)+'\n');
      console.log(`${ok?'PASS':'FAIL'} ${id}/${name} (${result.steps} steps)`);
      for (const failure of [...run.failures,...(run.unverified ?? [])]) console.error(failure.error ?? failure);
    }
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(summary, JSON.stringify(results,null,2)+'\n');
const passed = results.filter(r=>r.ok).length;
console.log(`${passed}/${results.length} release tours passed. Reports in ${out}`);
if (passed !== results.length || !games.every(id=>results.some(r=>r.id === id))) process.exitCode = 1;
