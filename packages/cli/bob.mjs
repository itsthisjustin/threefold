import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { SDK, installed } from '../installation.mjs';

export const DEFOLD_VERSION = '1.14.2';
const BOB_SHA256 = '360254ced485cd1ed35c56143acefc3954ee3753745e110699643c9fc9cdf7c9';
const URL = `https://github.com/defold/defold/releases/download/${DEFOLD_VERSION}/bob.jar`;
const EDITOR_JAR = 'defold-6e41e89fcfe6b560631b4387edbe3740c398f73c.jar';

// Ignore unmarked, incomplete or redirected toolchains.
export function gameToolsPackages(env = process.env) {
  const base = env.THREEFOLD_EDITOR_TOOLS_DIR ?? path.join(env.HOME || '', 'Library/Application Support/ThreeFold Editor/Toolchains');
  if (!path.isAbsolute(base)) return null;
  const tools = path.join(base, `defold-${DEFOLD_VERSION}-arm64-macos`);
  try {
    const packages = path.join(tools, 'packages');
    if (!fs.lstatSync(tools).isDirectory() || !fs.lstatSync(packages).isDirectory()) return null;
    const marker = fs.readFileSync(path.join(tools, '.threefold-game-tools'), 'utf8');
    if (marker !== '429bbbf0906d92274707b842eabdc3379c6e47e4be79c12573f961a18236bf7f') return null;
    return packages;
  } catch { return null; }
}

export function builder() {
  const file = installed ? path.join(os.homedir(), '.threefold', 'tools', DEFOLD_VERSION, 'bob.jar') : path.join(SDK, 'tools/bob.jar');
  if (process.platform === 'darwin' && process.arch === 'arm64' && (installed || !fs.existsSync(file))) {
    const packages = gameToolsPackages();
    const jar = packages && path.join(packages, EDITOR_JAR);
    if (jar && fs.lstatSync(jar, {throwIfNoEntry: false})?.isFile()) {
      return { file: jar, args: ['-cp', jar, 'com.dynamo.bob.Bob'], managed: true };
    }
  }
  return { file, args: ['-jar', file], managed: false };
}

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const bytes of fs.createReadStream(file)) hash.update(bytes);
  return hash.digest('hex');
}

// A failed, interrupted or corrupt transfer must leave the previous builder
// usable. Stage beside the destination for an atomic rename on one volume.
export async function installBuilder({ file, managed } = builder(), download = fetch) {
  if (managed) return 'Game Tools';
  if (fs.existsSync(file) && await sha256(file) === BOB_SHA256) return 'already installed';
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const stage = fs.mkdtempSync(path.join(path.dirname(file), '.bob-'));
  const temp = path.join(stage, 'bob.jar');
  try {
    const res = await download(URL, { signal: AbortSignal.timeout(600_000) });
    if (!res.ok || !res.body) throw Error(`Downloading Defold ${DEFOLD_VERSION} failed (HTTP ${res.status}).`);
    await pipeline(res.body, fs.createWriteStream(temp, {flags: 'wx'}));
    if (await sha256(temp) !== BOB_SHA256) throw Error(`SHA-256 mismatch for Defold ${DEFOLD_VERSION}. Discarded the download.`);
    fs.renameSync(temp, file);
    return 'installed';
  } finally { fs.rmSync(stage, {recursive: true, force: true}); }
}
