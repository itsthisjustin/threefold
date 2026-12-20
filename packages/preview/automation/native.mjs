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
import { execFile, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const captureWindow = fileURLToPath(new URL('./window.swift', import.meta.url));
let capture;

// Compile once before the game starts. Invoking the Swift interpreter in
// the middle of a tour can run past a short mid-air input window.
function windowTool() {
  if (capture !== undefined) return capture;
  if (process.platform !== 'darwin' || spawnSync('/usr/bin/xcode-select', ['-p']).status !== 0)
    return capture = null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-window-'));
  process.once('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'window');
  const result = spawnSync('/usr/bin/swiftc', [captureWindow, '-o', file], { timeout: 30000 });
  return capture = result.status === 0 ? file : null;
}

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
export async function openNative(binary, { timeout = 60000, saveApp, screenshots = false } = {}) {
  if (screenshots) windowTool();
  const save = saveApp || `threefold-test-${process.pid}-${Date.now().toString(36)}`;
  const saveDir = path.join(os.homedir(), 'Library/Application Support', save);
  let proc, sock, buf = '', seq = 0;
  const log = [], errors = [], waiting = new Map();
  function failPending(reason) {
    for (const request of waiting.values()) request.reject(new Error(reason));
    waiting.clear();
  }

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
    buf = '';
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
    proc.on('error', e => { failed = e.message; });
    proc.on('exit', (code) => { failed ||= `the game exited (code ${code}) before it was ready`; });
    const deadline = Date.now() + timeout;
    function remaining() {
      if (failed) throw Object.assign(new Error(failed), { log });
      const ms = deadline - Date.now();
      if (ms <= 0) throw Object.assign(new Error(`native game did not become ready within ${timeout / 1000} s\n${log.slice(-20).join('\n')}`), { log });
      return ms;
    }
    // The release engine suppresses print(), including THREEFOLD_READY.
    // The bridge listens from the first update, before the scene is ready.
    while (!sock) {
      remaining();
      try {
        sock = await new Promise((ok, fail) => { const c = net.connect(port, '127.0.0.1', () => ok(c)); c.on('error', fail); });
      } catch (e) { if (e.code !== 'ECONNREFUSED') throw e; await sleep(50); }
    }
    const connection = sock;
    connection.once('close', () => {
      // A reload may already have opened a different game process.
      if (sock === connection) failPending('The native game closed its bridge');
    });
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const msg = JSON.parse(line);
        const w = waiting.get(msg.id);
        if (w) { waiting.delete(msg.id); w.resolve(msg.result); }
      }
    });
    // Match READY_AFTER_FRAMES in preview.script, including on reload.
    while (!ready) {
      const { frames } = await session.run({ cmd: 'ping' }, remaining());
      if (frames >= 5) ready = true;
    }
  }

  async function stop() {
    if (sock) { sock.destroy(); sock = null; }
    if (proc?.pid && proc.exitCode === null && proc.signalCode === null) {
      const exited = new Promise((ok) => proc.once('exit', ok));
      proc.kill('SIGTERM');
      let timer;
      await Promise.race([exited, new Promise(resolve => { timer = setTimeout(resolve, 3000); })]);
      clearTimeout(timer);
      if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
    }
    failPending('The native game closed');
  }

  const session = {
    native: true, page: null, log, errors,
    async run(cmd, ms = 60000) {
      if (!sock || sock.destroyed) throw new Error('The native game bridge is closed');
      const id = ++seq;
      let timer;
      try {
        const result = await new Promise((resolve, reject) => {
          timer = setTimeout(() => reject(new Error(`command ${cmd.cmd} timed out after ${ms} ms`)), ms);
          waiting.set(id, { resolve, reject });
          sock.write(JSON.stringify({ ...cmd, id }) + '\n');
        });
        if (errors.length) throw Object.assign(new Error(errors.join('\n')), { log });
        return result;
      } finally {
        clearTimeout(timer);
        waiting.delete(id);
      }
    },
    async screenshot(file) {
      const tool = windowTool();
      if (!tool)
        throw Object.assign(new Error('Native screenshots require macOS and the Swift command line tools'), { unsupported: true });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try {
        await exec(tool, [String(proc.pid), file], { timeout: 15000 });
      } catch (e) {
        if (e.code === 2) throw Object.assign(new Error(e.stderr.trim()), { unsupported: true });
        throw e;
      }
      return file;
    },
    /** Quit and start the game again with the same save folder: saved state survives. */
    async reload() { await stop(); await start(); },
    async close() {
      await stop();
      if (!saveApp) fs.rmSync(saveDir, { recursive: true, force: true });
    },
  };
  try {
    await start();
    return session;
  } catch (e) {
    await session.close();
    throw e;
  }
}
