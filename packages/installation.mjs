// Immutable SDK resources may be installed globally or alongside a game.
// Never assume npm placed a dependency in this package's own node_modules.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

export const SDK = path.resolve(import.meta.dirname, '..');
export const manifest = JSON.parse(fs.readFileSync(path.join(SDK, 'package.json'), 'utf8'));
export const installed = !!manifest.threefoldDistribution;
const require = createRequire(import.meta.url);

export function dependency(name) {
  const base = require.resolve.paths(name)?.find(p => fs.existsSync(path.join(p, name, 'package.json')));
  if (!base) throw Error(`Missing package ${name}. ${installed ? 'Reinstall the ThreeFold CLI.' : 'Run npm install in the SDK directory.'}`);
  return path.join(base, name);
}

// Artifacts and recordings remain relative to the game. Generated preview
// resources belong to this game alone, even when a global CLI is shared.
export const work = installed ? path.join(process.cwd(), '.threefold', 'work') : SDK;

// A global or managed package can be read-only. Copy just the project
// template with the user's normal creation modes. fs.cpSync also preserves
// read-only directory permissions, preventing compilation and cleanup.
export function copyPreview(project) {
  const source = path.join(SDK, 'preview');
  const copy = name => {
    const src = path.join(source, name);
    const dest = path.join(project, name);
    if (fs.statSync(src).isDirectory()) {
      fs.mkdirSync(dest, {recursive: true});
      for (const child of fs.readdirSync(src)) copy(path.join(name, child));
    } else {
      fs.mkdirSync(path.dirname(dest), {recursive: true});
      fs.writeFileSync(dest, fs.readFileSync(src));
    }
  };
  for (const name of ['game.project', 'threefold.texture_profiles', 'input', 'threefold', 'main/renderer', 'main/preview.script']) copy(name);
}

// Use the same package boundary for project commands and for explicit updates.
export function nearestPackage(cwd) {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    const file = path.join(dir, 'package.json');
    const entry = fs.lstatSync(file, {throwIfNoEntry: false});
    if (entry) {
      if (!entry.isFile()) throw Error('Expected a regular package.json file.');
      const text = fs.readFileSync(file, 'utf8');
      return {dir, file, text, pkg: JSON.parse(text)};
    }
    if (path.dirname(dir) === dir) return;
  }
}

// Only commands that already execute the game's code can load its CLI.
// In particular, setup, update, doctor, init and --version stay independent.
export function gameCLI(cwd, [command, ...args]) {
  if (args.includes('--help') || !['validate', 'inspect', 'compile', 'build', 'play', 'render', 'tour',
    'compare', 'record', 'replay', 'verify-build', 'verify-resources', 'verify-geometry', 'preview', 'studio',
    'checkpoint', 'evidence'].includes(command)) return;
  const game = nearestPackage(cwd);
  if (!game || !(game.pkg.dependencies?.threefold || game.pkg.devDependencies?.threefold)) return;
  const root = path.join(game.dir, 'node_modules/threefold');
  if (!fs.existsSync(path.join(root, 'bin/threefold'))) return;
  const local = fs.realpathSync(root);
  const cli = path.join(local, 'bin/threefold');
  const pin = game.pkg.dependencies?.threefold || game.pkg.devDependencies?.threefold;
  if (typeof pin === 'string' && pin.startsWith('https://threefold.build/downloads/threefold-')) {
    const pkg = JSON.parse(fs.readFileSync(path.join(local, 'package.json'), 'utf8'));
    if (pkg.name !== 'threefold' || pkg.threefoldDistribution !== pin)
      throw Error('The installed SDK differs from the game’s pin. Run npm install in the game folder.');
  }
  if (local !== SDK && fs.lstatSync(cli).isFile()) return cli;
}
