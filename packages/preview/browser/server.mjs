// Browser preview server. Serves the preview app, three, the ThreeFold
// packages and the authored source straight from disk (reload the page to see
// edits; no build step). TypeScript sources are type-stripped on the fly with
// Node's own stripper, like `node` does when it runs them.
//
//   GET /                       the preview app
//   GET /api/config             { source, params }
//   GET /api/compiled           collision shapes and motion groups from the compiler (overlays)

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripTypeScriptTypes, createRequire } from 'node:module';
import { serve } from '../automation/session.mjs';
import { dependency } from '../../installation.mjs';

export async function startPreviewServer({ root, source, sets = {}, port = 0, visual = 'final', studio }) {
  // A standalone quickstart keeps its imports beside the scene. Serve just
  // that directory under /src/ and keep the SDK packages under /packages/.
  const sourceRoot = path.relative(root, source).startsWith('..') ? path.dirname(source) : root;
  const rel = path.relative(sourceRoot, source);
  const silver = path.join(root, '.cache/silverscreen-port/web');
  const optional = [];
  // Resolve the plant library next to the game. The SDK itself has no
  // dependency on its WebGPU renderer, studio, or dev tools.
  try {
    optional.push(['/astrobotany/', path.dirname(createRequire(source).resolve('astrobotanyjs'))]);
  } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  const json = (res, obj) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };

  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const library = /^\/stdlib\/(atlas|heightfield|clearance|picking|arc-length)$/.exec(p);
    if (library) {
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
      res.end(stripTypeScriptTypes(fs.readFileSync(path.join(root, 'stdlib', library[1] + '.ts'), 'utf8')));
      return true;
    }
    if (/^\/generators\/[\w-]+$/.test(p)) {
      res.writeHead(302, { Location: '/packages' + p + '.mjs' });
      res.end();
      return true;
    }
    if (studio && p === '/logo.webp') {
      res.writeHead(200, { 'Content-Type': 'image/webp' });
      res.end(fs.readFileSync(path.join(root, 'packages/preview/browser/logo.webp')));
      return true;
    }
    if (studio && p === '/studio') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(path.join(root, 'packages/preview/browser/studio.html')));
      return true;
    }
    // The sandbox has an opaque origin. Only expose these imported public files to it.
    if (studio && /^\/silverscreen\/(build\/(engine|common)\.js|src\/films\.json|films\/[a-z0-9_-]+\.glsl|assets\/((geology|evergreen|deciduous)\.png|mist\.bin))$/.test(p)) {
      const file = path.join(silver, p.slice('/silverscreen/'.length));
      if (!fs.existsSync(file)) return false;
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*',
        'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
      return true;
    }
    if (studio && p === '/api/studio.json') {
      json(res, { ...studio, localSilver: fs.existsSync(path.join(silver, 'src/films.json')), entries: studio.entries.map(({ file, ...entry }) => ({
        ...entry, source: '/src/' + path.relative(sourceRoot, file).split(path.sep).join('/'),
      })) });
      return true;
    }
    if (p === '/' || p === '/index.html' || (studio && p === '/preview.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(path.join(root, 'packages/preview/browser/index.html')));
      return true;
    }
    if (p === '/api/config') { json(res, { source: `/src/${rel}`, params: sets, visual }); return true; }
    if (p === '/api/compiled') {
      const { normalize } = await import('../../scene/index.mjs');
      const { compile } = await import('../../compiler/compile.mjs');
      const mod = await import(pathToFileURL(source).href + `?v=${Date.now()}`);
      const params = { ...Object.fromEntries(Object.entries(mod.params || {}).map(([k, s]) => [k, s.default])), ...sets };
      const obj = typeof mod.default === 'function' ? await mod.default(params) : mod.default;
      const c = compile(normalize(obj.isObject3D ? obj : obj.root, { id: 'preview' }));
      json(res, {
        stats: c.stats,
        groups: [...c.groups.values()].map((g) => ({ id: g.id, world: g.world })),
        bodies: c.bodies.map((b) => ({ group: b.group, type: b.type, collision_group: b.collision_group, shapes: b.shapes })),
        diagnostics: c.diagnostics,
      });
      return true;
    }
    if (p.startsWith('/src/') && p.endsWith('.ts')) {
      const f = path.join(sourceRoot, p.slice(5));
      if (!f.startsWith(sourceRoot + path.sep) || !fs.existsSync(f)) return false;
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
      res.end(stripTypeScriptTypes(fs.readFileSync(f, 'utf8')));
      return true;
    }
    return false;
  };
  const server = await serve([
    ...optional,
    ...(studio ? [['/fonts/', path.join(root, 'packages/preview/browser/fonts')]] : []),
    ...['three', 'weedsjs', '@dgreenheck/ez-tree', '@dgreenheck/three-pinata']
      .map(name => ['/node_modules/' + name + '/', dependency(name)]),
    ['/packages/', path.join(root, 'packages')],
    ['/stdlib/', path.join(root, 'stdlib')],
    ['/src/', sourceRoot],
  ], handler);
  if (port) { server.close(); await new Promise((ok) => server.listen(port, '127.0.0.1', ok)); }
  return server;
}
