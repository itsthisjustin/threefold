// The asset registry: every constructor under assets/ (and any extra folders
// listed in THREEFOLD_ASSETS, separated by ':') that exports an `id`.
//
// An asset module looks like any other ThreeFold source:
//   export const id = 'furniture.cabinet';
//   export const description = 'Chest of drawers with sliding drawers';
//   export const params = { drawers: { type: 'integer', default: 3, min: 1, max: 8, description: '...' } };
//   export default function cabinet(params) { ...; return group; }
// so it can be rendered by id (threefold render furniture.cabinet --set drawers=4),
// by path, or imported by a scene and called like a function.
//
// Parameter schema fields: type (number | integer | boolean | string | color),
// default, min, max, values (allowed strings), description.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const EXT = /\.(m?js|ts|mts)$/;

export function assetDirs(root) {
  const extra = (process.env.THREEFOLD_ASSETS || '').split(':').filter(Boolean);
  return [path.join(root, 'assets'), ...extra].filter((d) => fs.existsSync(d));
}

function files(dir) {
  return fs.readdirSync(dir, { recursive: true })
    .filter((f) => EXT.test(f) && !path.basename(f).startsWith('_'))
    .map((f) => path.join(dir, f)).sort();
}

/** [{ id, description, file, params }] for every registered asset. */
export async function listAssets(root) {
  const out = [];
  const seen = new Map();
  for (const dir of assetDirs(root)) {
    for (const file of files(dir)) {
      const text = fs.readFileSync(file, 'utf8');
      if (!/export\s+const\s+id\s*=/.test(text)) continue; // helpers, not assets
      const mod = await import(pathToFileURL(file).href);
      if (!mod.id) continue;
      if (seen.has(mod.id)) throw new Error(`asset id '${mod.id}' is defined twice: ${seen.get(mod.id)} and ${file}`);
      seen.set(mod.id, file);
      out.push({ id: mod.id, description: mod.description || '', category: mod.id.split('.')[0], file, params: mod.params || {} });
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** The file that defines asset `id`, or null. */
export async function findAsset(root, id) {
  return (await listAssets(root)).find((a) => a.id === id) || null;
}
