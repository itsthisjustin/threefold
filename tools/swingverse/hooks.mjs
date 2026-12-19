// Node module hooks for Swingverse's modules: Vite's `x?raw` imports give the file's text, and
// `three` resolves to ThreeFold's copy (one Three.js in the process; the version ThreeFold tests).
import fs from 'node:fs';
const THREE_DIR = new URL('../../node_modules/three/', import.meta.url);
export async function resolve(specifier, context, next) {
  if (specifier.endsWith('?raw')) {
    const r = await next(specifier.slice(0, -4), context);
    return { url: r.url + '?raw', shortCircuit: true, format: 'module' };
  }
  if (specifier === 'three' || specifier.startsWith('three/')) return next(specifier, { ...context, parentURL: THREE_DIR.href });
  return next(specifier, context);
}
export async function load(url, context, next) {
  if (url.endsWith('?raw')) {
    const text = fs.readFileSync(new URL(url.slice(0, -4)), 'utf8');
    return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(text)};` };
  }
  return next(url, context);
}
