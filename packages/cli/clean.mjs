// Only the caller's compiler scratch space is disposable. Other directories
// (notably .threefold/checkpoints, dist and artifacts) can contain unique work.
import fs from 'node:fs';
import path from 'node:path';
import { SDK, installed } from '../installation.mjs';

function stat(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false });
}

// Check each path component before descending. Never follow a link out of a
// project, including a link in an intermediate directory such as .threefold.
function directory(root, relative) {
  let dir = root;
  for (const part of relative.split('/')) {
    dir = path.join(dir, part);
    const entry = stat(dir);
    if (!entry) return;
    if (!entry.isDirectory()) throw Error('Expected a real directory: ' + dir);
  }
  return dir;
}

function measure(dir, accepts, prefix = '') {
  let bytes = 0, files = 0;
  for (const item of fs.readdirSync(dir, {withFileTypes:true})) {
    const file = path.join(dir, item.name);
    const name = prefix + item.name;
    if (item.isDirectory()) {
      const sub = measure(file, accepts, name + '/');
      bytes += sub.bytes;
      files += sub.files;
    } else {
      if (!item.isFile() || !accepts(name)) throw Error('Unexpected file in build cache: ' + file);
      bytes += fs.statSync(file).size;
      files++;
    }
  }
  return {bytes, files};
}

export function clean(cwd, dryRun) {
  const root = fs.realpathSync(cwd);
  const checkout = !installed && root === fs.realpathSync(SDK);
  const game = stat(path.join(root, 'threefold.config.ts'))?.isFile();
  if (!checkout && !game) throw Error('Run threefold clean in the SDK checkout or a game with threefold.config.ts.');
  const targets = [];
  function add(relative, accepts) {
    const dir = directory(root, relative);
    if (dir) targets.push({path:relative, ...measure(dir, accepts)});
  }
  const work = checkout ? '' : '.threefold/work/';
  add(work + 'generated', name => /^[\w-]+\/(?:compile\.json|manifest\.json|scene\.ir\.(?:bin|json))$/.test(name));
  add(work + '.cache/scripts', name => /^(?:[\w-]+\.lua(?:\.map)?|[a-f0-9]{16}\/(?:defold-flat\.d\.ts|entry\.ts|scripts\.lua(?:\.map)?))$/.test(name));
  function bob(relative) {
    const dir = directory(root, relative + '/default');
    if (dir && stat(path.join(dir, '_BobBuildState_'))?.isFile())
      add(relative, name => /^(?:default\/|[\w-]+\/manifests\/|bob\.log$)/.test(name));
  }
  bob(work + 'preview/build');
  if (game) {
    const project = directory(root, '.build/project');
    if (project && stat(path.join(project, '.threefold-project.json'))?.isFile()) bob('.build/project/build');
  }
  // Validate every target before deleting any of them.
  if (!dryRun) for (const target of targets) fs.rmSync(path.join(root, target.path), {recursive:true});
  return {ok:true, root, dryRun, targets, bytes:targets.reduce((n,t) => n + t.bytes, 0)};
}
