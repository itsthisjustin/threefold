// Run the scaffold and release pipeline a new game uses. The launcher is a
// local artifact. None of the bundles are copied into the public website.
import { stageBuild } from './stage-build.mjs';
import { covers } from './starter-covers.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { quickstarts } from '../packages/cli/starters.mjs';
import { findIndex, serve } from '../packages/preview/automation/session.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'artifacts/arcade');

export function stageArcade(projects, dest = output) {
  const entries = Object.entries(covers).map(([id, [image, genre]]) => {
    const { title, controls, controller } = quickstarts[id];
    const bundle = findIndex(path.join(projects,id,'dist/html5'));
    return { id, image, genre, title, controls, controller, bundle };
  });
  fs.cpSync(path.join(root, 'tools/arcade'), dest, {recursive:true});
  fs.mkdirSync(path.join(dest,'credits'), {recursive:true});
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(dest,'credits','ThreeFold.txt'));
  fs.cpSync(path.join(root, 'site/fonts'), path.join(dest,'fonts'), {recursive:true});
  fs.mkdirSync(path.join(dest,'images'), {recursive:true});
  for (const name of ['logo.webp','favicon.png']) fs.copyFileSync(path.join(root,'site',name === 'logo.webp' ? 'images' : '',name), path.join(dest,'images',name));
  for (const { id, image, bundle } of entries) {
    fs.copyFileSync(path.join(root,'site/images',image), path.join(dest,'images',image));
    fs.copyFileSync(path.join(root,'scenes/sounds',id,'CREDITS.md'), path.join(dest,'credits',id+'.md'));
    fs.cpSync(bundle, path.join(dest,id), {recursive:true,filter:file=>!path.basename(file).startsWith('.')});
  }
  fs.writeFileSync(path.join(dest,'games.json'), JSON.stringify(entries.map(({ bundle, ...entry }) => entry), null, 2)+'\n');
}

async function build() {
  const projects = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-arcade-'));
  try {
    for (const id of Object.keys(covers)) {
      const cwd = path.join(projects,id);
      execFileSync(process.execPath, [path.join(root,'packages/cli/threefold.mjs'), 'init',cwd,'--quickstart',id], {cwd:root,stdio:'inherit'});
      const npm = (...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args], {cwd,stdio:'inherit'});
      npm('install','--prefer-offline','--no-audit','--no-fund');
      npm('run','validate');
      npm('run','build','--','--target','html5');
    }
    await stageBuild(output, next => stageArcade(projects, next));
    console.log('Built '+output);
  } finally {
    fs.rmSync(projects, {recursive:true,force:true});
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--build')) await build();
  if (process.argv.includes('--serve')) {
    if (!fs.existsSync(path.join(output,'games.json'))) throw Error('Build the games with npm run arcade first.');
    const server = await serve([['/',output]], undefined, {port:Number(process.env.PORT ?? 0)});
    console.log('Play at http://127.0.0.1:' + server.address().port + '/ (Ctrl-C to stop)');
  }
}
