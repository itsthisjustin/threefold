// Automation sessions for both targets.
//
// Browser preview and the Defold HTML5 build expose the same interface:
//   window.threefold_ready        set when the first frame of the requested view is drawn
//   window.threefold_error        set on a fatal error
//   window.threefold.run(cmd)     -> Promise<result>  (camera, view, walk, look, use, activate, state, ...)
// For Defold, run() is a queue the Lua runtime polls each frame
// (preview/threefold/runtime/bridge.lua); this file installs it.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { observeAudioOutput } from './audio.mjs';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.ts': 'text/javascript', '.bin': 'application/octet-stream' };

/** Serve files: routes is [[urlPrefix, dir], ...]; handler(req,res) for dynamic routes returns true if handled. */
export function serve(routes, handler, { host = '127.0.0.1', port = 0 } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      if (handler && (await handler(req, res))) return;
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      for (const [prefix, dir] of routes) {
        if (!urlPath.startsWith(prefix)) continue;
        const rel = urlPath.slice(prefix.length) || 'index.html';
        const file = path.join(dir, rel);
        if (!file.startsWith(dir)) continue;
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (!stat?.isFile()) continue;
        const type = MIME[path.extname(file)] || 'application/octet-stream';
        const headers = { 'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Length': stat.size };
        // WebKit probes bytes 0-1 before it starts streaming an MP4.
        if (type === 'video/mp4') {
          headers['Accept-Ranges'] = 'bytes';
          const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
          if (req.method === 'GET' && range && (range[1] || range[2])) {
            const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
            const end = range[1] && range[2] ? Math.min(stat.size - 1, Number(range[2])) : stat.size - 1;
            if (start > end) {
              res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size });
              res.end();
              return;
            }
            res.writeHead(206, { ...headers, 'Content-Length': end - start + 1,
              'Content-Range': `bytes ${start}-${end}/${stat.size}` });
            fs.createReadStream(file, { start, end }).pipe(res);
            return;
          }
        }
        res.writeHead(200, headers);
        if (req.method === 'HEAD') res.end();
        else fs.createReadStream(file).pipe(res);
        return;
      }
      res.writeHead(404); res.end('not found');
    } catch (e) {
      res.writeHead(500); res.end(String(e.stack || e));
    }
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

export function findIndex(dist) {
  if (fs.existsSync(path.join(dist, 'index.html'))) return dist;
  for (const e of fs.readdirSync(dist, { withFileTypes: true })) if (e.isDirectory() && fs.existsSync(path.join(dist, e.name, 'index.html'))) return path.join(dist, e.name);
  throw new Error(`no index.html under ${dist}`);
}

export const BRIDGE_SHIM = () => {
  if (window.threefold_bridge) return;
  const b = { q: [], waiting: {}, seq: 0 };
  b.next = () => { const c = b.q.shift(); return c ? JSON.stringify(c) : ''; };
  b.done = (id, json) => { const w = b.waiting[id]; delete b.waiting[id]; if (w) w(JSON.parse(json)); };
  window.threefold_bridge = b;
  window.threefold = window.threefold || {};
  window.threefold.run = (cmd) => new Promise((resolve) => { const id = ++b.seq; b.waiting[id] = resolve; b.q.push({ ...cmd, id }); });
};

/** offline: no network except localhost (clean-build verification). */
export async function launch({ offline = false, webglMetal = process.platform === 'darwin' && process.env.THREEFOLD_WEBGL === 'metal' } = {}) {
  // audio runs without a user gesture, so the game's mixer (and sound.get_rms) works headless
  const args = webglMetal ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  args.push('--autoplay-policy=no-user-gesture-required');
  if (offline) args.push('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
  return chromium.launch({ headless: true, args });
}

/** Open a page and wait for readiness. target: 'defold' | 'browser'. */
export async function open(browser, url, { target, width = 1280, height = 720, timeout = 90000, video, audioOutput, controller, replay } = {}) {
  // video: a directory; the page is recorded uncut (webm) until it closes
  const page = await browser.newPage({ viewport: { width, height }, ...(video ? { recordVideo: { dir: video, size: { width, height } } } : {}) });
  const log = [], errors = [];
  page.on('console', (m) => {
    const t = m.text(); log.push(t);
    if (/^(ERROR|THREEFOLD_ERROR)/m.test(t) || /\bERROR:SCRIPT\b/.test(t)) errors.push(t);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  if (target === 'defold') await page.addInitScript(BRIDGE_SHIM);
  if (replay) await page.addInitScript(tape => { window.threefold_tape = tape; }, replay);
  if (target === 'defold' && controller) await page.addInitScript(controller, null);
  if (target === 'defold' && audioOutput) await page.addInitScript(observeAudioOutput);
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()} (${r.failure()?.errorText})`));
  await page.goto(url);
  try {
    await page.waitForFunction(() => window.threefold_ready !== undefined || window.threefold_error !== undefined, null, { timeout, polling: 100 });
  } catch (e) {
    // say why the page never became ready: its errors, then the console tail
    throw Object.assign(new Error(`${url} did not become ready within ${timeout / 1000} s` +
      (errors.length ? `\n${errors.slice(0, 10).join('\n')}` : '\n(no page errors; console tail follows)')), { log });
  }
  const err = await page.evaluate(() => window.threefold_error);
  if (err) throw Object.assign(new Error(err), { log });
  return {
    page, log, errors, screenshotTimeoutMs: timeout,
    async run(cmd, ms = 60000) {
      let timer;
      try {
        const result = await Promise.race([
          page.evaluate((c) => window.threefold.run(c), cmd),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`command ${cmd.cmd} timed out after ${ms} ms`)), ms);
          }),
        ]);
        if (errors.length) throw Object.assign(new Error(errors.join('\n')), { log });
        return result;
      } finally {
        // A long tour can issue thousands of short state queries.
        clearTimeout(timer);
      }
    },
    async screenshot(file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const canvas = await page.$('canvas');
      await (canvas || page).screenshot({ path: file, timeout });
      return file;
    },
    /** Reload the game in the same browser context: saved state (sys.save) survives. */
    async reload() {
      await page.evaluate(() => { window.threefold_ready = undefined; });
      await page.reload();
      await page.waitForFunction(() => window.threefold_ready !== undefined || window.threefold_error !== undefined, null, { timeout, polling: 100 });
      const err = await page.evaluate(() => window.threefold_error);
      if (err) throw Object.assign(new Error(err), { log });
    },
    async close() { await page.close(); },
  };
}
