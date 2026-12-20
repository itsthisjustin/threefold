// Used by .github/workflows/release-cli.yml. Only the publish job receives
// an OIDC identity. It reads and validates the tested artifact as data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
const base = 'https://threefold.build/downloads/';
const endpoint = 'https://threefold.build/updates/cli/publish';
const repo = 'itsthisjustin/threefold';
const versionPattern = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/;
const digest = data => createHash('sha256').update(data).digest('hex');

function compare(a, b) {
  if (!versionPattern.test(a) || !versionPattern.test(b)) throw Error('Invalid release version');
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

function descriptor(info) {
  if (typeof info?.version !== 'string' || !versionPattern.test(info.version) ||
      info.file !== `threefold-${info.version}.tgz` || info.url !== base + info.file ||
      !Number.isSafeInteger(info.bytes) || info.bytes <= 0 || info.bytes > 32 * 1024 ** 2 ||
      typeof info.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(info.sha256)) throw Error('Invalid ThreeFold release descriptor');
  return info;
}

export function artifact(dir) {
  const info = descriptor(JSON.parse(fs.readFileSync(path.join(dir, 'cli.json'))));
  const file = path.join(dir, info.file);
  if (!fs.lstatSync(file).isFile() || fs.statSync(file).size !== info.bytes) throw Error('Wrong archive size');
  const data = fs.readFileSync(file);
  if (digest(data) !== info.sha256) throw Error('Archive SHA-256 mismatch');
  return {info, data};
}

async function download(info, fetcher) {
  const res = await fetcher(info.url, {redirect:'error', signal:AbortSignal.timeout(90000)});
  if (!res.ok) throw Error(`Cannot download the published archive (HTTP ${res.status})`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length !== info.bytes || digest(bytes) !== info.sha256)
    throw Error('Published archive differs from its descriptor');
  return bytes;
}

// Compare at the installed version first. Updating only a test or CI configuration
// doesn't create a new SDK. A deliberate version bump in package.json wins.
export async function selectPackage(minimum, live, pack, fetcher = fetch) {
  const order = compare(minimum, live.version);
  if (order > 0) return pack(minimum);
  const candidate = pack(live.version);
  if (candidate.info.sha256 === live.sha256) return candidate;
  // npm on different CPUs can encode the very same tar stream differently.
  // If only gzip changed, test the exact published bytes and keep their URL.
  const previous = await download(live, fetcher);
  const unpack = bytes => gunzipSync(bytes, {maxOutputLength:128 * 1024 ** 2});
  if (unpack(candidate.data).equals(unpack(previous))) return {info:live, data:previous};
  const [major, minor, patch] = live.version.split('.').map(Number);
  if (patch >= 999999999) throw Error('Choose a new minor version in package.json');
  return pack(`${major}.${minor}.${patch + 1}`);
}

async function getLatest(fetcher) {
  const response = await fetcher(base + 'threefold.json', {redirect:'error', signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw Error(`Cannot read the current release (HTTP ${response.status})`);
  return descriptor(await response.json());
}

export async function prepare(dir, fetcher = fetch) {
  const live = await getLatest(fetcher);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(),'threefold-pack-check-'));
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root,'package.json')));
    const {info,data} = await selectPackage(pkg.version,live,version => {
      execFileSync(process.execPath,['tools/pack-cli.mjs',scratch,version],{cwd:root,stdio:['ignore','ignore','inherit']});
      return artifact(scratch);
    },fetcher);
    fs.mkdirSync(dir, {recursive:true});
    if (fs.readdirSync(dir).length) throw Error('Use an empty release output directory');
    fs.writeFileSync(path.join(dir,info.file),data,{flag:'wx'});
    fs.writeFileSync(path.join(dir,'cli.json'), JSON.stringify(info,null,2) + '\n',{flag:'wx'});
    console.log(`Verified candidate ${info.version} (public version ${live.version}). SHA-256 ${info.sha256}`);
    return info;
  } finally { fs.rmSync(scratch,{recursive:true,force:true}); }
}

async function promote(info, data, env, fetcher) {
  if (!env.ACTIONS_ID_TOKEN_REQUEST_URL || !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)
    throw Error('Missing GitHub identity for a new release');
  const tokenUrl = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  if (tokenUrl.protocol !== 'https:' || !tokenUrl.hostname.endsWith('.actions.githubusercontent.com'))
    throw Error('Unexpected GitHub identity endpoint');
  tokenUrl.searchParams.set('audience', endpoint + '/' + info.version + '/' + info.sha256);
  const credentials = await fetcher(tokenUrl, {
    headers:{Authorization:'Bearer ' + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}, redirect:'error', signal:AbortSignal.timeout(20000),
  });
  if (!credentials.ok) throw Error(`Could not obtain a workflow identity (HTTP ${credentials.status})`);
  const {value} = await credentials.json();
  if (typeof value !== 'string' || !value) throw Error('No workflow identity returned');
  const promotion = await fetcher(endpoint, {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(90000),
    headers:{Authorization:'Bearer ' + value, 'Content-Type':'application/gzip',
      'X-ThreeFold-Version':info.version, 'X-ThreeFold-SHA256':info.sha256},
    body:data,
  });
  if (!promotion.ok) throw Error(`Promotion failed (HTTP ${promotion.status})`);
}

export async function publish(dir, env = process.env, fetcher = fetch) {
  const {info,data} = artifact(dir);
  if (env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== 'refs/heads/release' || env.GITHUB_EVENT_NAME !== 'push'
    || !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA) || !env.GITHUB_TOKEN) throw Error('Expected the release push job');
  const head = await fetcher(`https://api.github.com/repos/${repo}/git/ref/heads/release`, {
    headers:{Authorization:'Bearer ' + env.GITHUB_TOKEN}, redirect:'error', signal:AbortSignal.timeout(20000),
  });
  if (!head.ok) throw Error(`Could not verify the release branch (HTTP ${head.status})`);
  const revision = (await head.json()).object?.sha;
  if (!revision) throw Error('Missing release revision');
  if (revision !== env.GITHUB_SHA) {
    console.log('A newer push is on release. Skipping this build.');
    return 'superseded';
  }
  const before = await getLatest(fetcher);
  if (compare(info.version, before.version) < 0 ||
    (info.version === before.version && info.sha256 !== before.sha256)) throw Error('The release changed. Rebuild from the current branch.');
  if (info.version !== before.version) await promote(info, data, env, fetcher);
  const current = await getLatest(fetcher);
  if (current.version !== info.version || current.sha256 !== info.sha256 || current.bytes !== data.length)
    throw Error('Published descriptor differs from the tested package');
  const stable = await fetcher(base + 'threefold.tgz', {redirect:'manual', signal:AbortSignal.timeout(30000)});
  if (stable.status !== 302 || stable.headers.get('location') !== info.url) throw Error('Wrong stable download target');
  await download(info, fetcher);
  const status = before.version === info.version ? 'Verified existing' : 'Published';
  const message = `${status} ThreeFold CLI and SDK ${info.version} from ${revision}. SHA-256 ${info.sha256}`;
  console.log(message);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, message + '\n');
  return info.version;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , command, dest] = process.argv;
  if (!dest || !['prepare','publish'].includes(command)) throw Error('Usage: node tools/release-cli.mjs prepare|publish <directory>');
  await (command === 'prepare' ? prepare : publish)(path.resolve(dest));
}
