// Native (desktop) game sessions for automation: the same interface as a
// browser session (run, screenshot, reload, close), over the bridge's TCP
// transport (preview/threefold/runtime/bridge.lua, THREEFOLD_BRIDGE_PORT).
//
// Desktop tours can send bound actions to the script host. OS input
// injection is not implemented. Screenshots use ScreenCaptureKit on
// macOS and are marked unverified without Screen Recording permission.
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

/** The engine binary inside a macOS bundle directory (or the binary itself). */
export function findNativeBinary(dist) {
  if (fs.statSync(dist).isFile()) return dist;
  for (const e of fs.readdirSync(dist)) {
    if (e.endsWith('.app')) {
      const dir = path.join(dist, e, 'Contents/MacOS');
      const bin = fs.readdirSync(dir)[0];
      if (bin) return path.join(dir, bin);
    }
  }
  throw new Error(`no native application under ${dist}`);
}

function freePort() {
  return new Promise((ok, fail) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
    s.on('error', fail);
  });
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Launch the native game and connect to its bridge.
 * saveApp: the save-folder name for this session (fresh by default, removed on close).
 */
export async function openNative(binary, { timeout = 60000, saveApp } = {}) {
  const save = saveApp || `threefold-test-${process.pid}-${Date.now().toString(36)}`;
  const saveDir = path.join(os.homedir(), 'Library/Application Support', save);
  let proc, sock, buf = '', seq = 0;
  const log = [], errors = [], waiting = new Map();

  // after a crash, macOS asks whether to reopen the app's windows at the next
  // launch, and the game waits behind that modal dialog: turn window
  // restoration off for the test app's bundle (macOS only)
  if (process.platform === 'darwin') {
    const plist = path.join(path.dirname(path.dirname(binary)), 'Info.plist');
    const id = fs.existsSync(plist) && spawnSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleIdentifier', plist], { encoding: 'utf8' }).stdout.trim();
    if (id) spawnSync('defaults', ['write', id, 'ApplePersistenceIgnoreState', '-bool', 'YES']);
  }

  async function start() {
    const port = await freePort();
    proc = spawn(binary, [], { env: { ...process.env, THREEFOLD_BRIDGE_PORT: String(port), THREEFOLD_SAVE_APP: save }, stdio: ['ignore', 'pipe', 'pipe'] });
    let ready = false, failed = null;
    const onLine = (line) => {
      log.push(line);
      if (/THREEFOLD_READY/.test(line)) ready = true;
      if (/THREEFOLD_ERROR|ERROR:SCRIPT/.test(line)) { errors.push(line); if (!ready) failed = line; }
    };
    for (const stream of [proc.stdout, proc.stderr]) {
      let rest = '';
      stream.on('data', (d) => { rest += d; const lines = rest.split('\n'); rest = lines.pop(); lines.forEach(onLine); });
    }
    proc.on('exit', (code) => { if (!ready) failed = failed || `the game exited (code ${code}) before it was ready`; });
    const t0 = Date.now();
    while (!ready && !failed) {
      if (Date.now() - t0 > timeout) throw Object.assign(new Error(`native game did not become ready within ${timeout / 1000} s\n${log.slice(-20).join('\n')}`), { log });
      await sleep(50);
    }
    if (failed) throw Object.assign(new Error(failed), { log });
    // the bridge starts listening at its first poll after init
    for (let i = 0; ; i++) {
      try {
        sock = await new Promise((ok, fail) => { const c = net.connect(port, '127.0.0.1', () => ok(c)); c.on('error', fail); });
        break;
      } catch (e) { if (i > 100) throw e; await sleep(50); }
    }
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const msg = JSON.parse(line);
        const w = waiting.get(msg.id);
        if (w) { waiting.delete(msg.id); w(msg.result); }
      }
    });
  }

  async function stop() {
    if (sock) { sock.destroy(); sock = null; }
    if (proc && proc.exitCode === null) {
      const exited = new Promise((ok) => proc.once('exit', ok));
      proc.kill('SIGTERM');
      await Promise.race([exited, sleep(3000)]);
      if (proc.exitCode === null) proc.kill('SIGKILL');
    }
    for (const [, w] of waiting) w({ ok: false, error: 'the game closed' });
    waiting.clear();
  }

  await start();
  return {
    native: true, page: null, log, errors,
    async run(cmd, ms = 60000) {
      const id = ++seq;
      let timer;
      try {
        const result = await new Promise((resolve, reject) => {
          timer = setTimeout(() => reject(new Error(`command ${cmd.cmd} timed out after ${ms} ms`)), ms);
          waiting.set(id, resolve);
          sock.write(JSON.stringify({ ...cmd, id }) + '\n');
        });
        if (errors.length) throw Object.assign(new Error(errors.join('\n')), { log });
        return result;
      } finally {
        clearTimeout(timer);
        waiting.delete(id);
      }
    },
    async screenshot() {
      throw Object.assign(new Error('native screenshots need Screen Recording permission for this process (System Settings > Privacy & Security); not available'), { unsupported: true });
    },
    /** Quit and start the game again with the same save folder: saved state survives. */
    async reload() { await stop(); await start(); },
    async close() {
      await stop();
      if (!saveApp) fs.rmSync(saveDir, { recursive: true, force: true });
    },
  };
}
