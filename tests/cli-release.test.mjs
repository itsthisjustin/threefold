import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { artifact, publish, selectPackage } from '../tools/release-cli.mjs';

const base = 'https://threefold.build/downloads/';
const endpoint = 'https://threefold.build/updates/cli/publish';
const data = Buffer.from('test archive');
const sha256 = createHash('sha256').update(data).digest('hex');
const env = {
  GITHUB_REPOSITORY:'itsthisjustin/threefold', GITHUB_REF:'refs/heads/release', GITHUB_SHA:'a'.repeat(40),
  GITHUB_EVENT_NAME:'push', GITHUB_TOKEN:'repo-test',
  ACTIONS_ID_TOKEN_REQUEST_URL:'https://example.actions.githubusercontent.com/oidc?request=example',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN:'identity-test',
};

function release(version) {
  const file = `threefold-${version}.tgz`;
  return {version,file,url:base+file,bytes:data.length,sha256};
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'release-cli-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const info = release('0.10.0');
  fs.writeFileSync(path.join(dir,'cli.json'), JSON.stringify(info));
  fs.writeFileSync(path.join(dir,info.file),data);
  return {dir, info};
}

test('version allocation compares numeric patches, respects higher manual versions and deduplicates identical packages', () => {
  const live = release('0.9.9'), changed = v => ({...release(v),sha256:'e'.repeat(64)});
  assert.equal(selectPackage('0.1.1',live,release).version,'0.9.9');
  assert.equal(selectPackage('0.9.9',live,changed).version,'0.9.10');
  assert.equal(selectPackage('0.1.2',live,changed).version,'0.9.10');
  assert.equal(selectPackage('0.10.0',live,changed).version,'0.10.0');
  assert.equal(selectPackage('1.0.0',live,release).version,'1.0.0');
  assert.throws(() => selectPackage('main',live,release), /Invalid release/);
});

test('the publish job checks the original artifact before requesting an identity', async t => {
  const {dir,info} = fixture(t);
  assert.deepEqual(artifact(dir).data,data);
  fs.writeFileSync(path.join(dir,info.file), Buffer.alloc(data.length));
  await assert.rejects(publish(dir,env,assert.fail), /SHA-256/);
  fs.writeFileSync(path.join(dir,'cli.json'), JSON.stringify({...info,file:'../another.tgz'}));
  assert.throws(() => artifact(dir),/descriptor/);
});

test('a fork, a PR and a superseded push cannot obtain publish credentials', async t => {
  const {dir} = fixture(t);
  for (const changes of [{GITHUB_REPOSITORY:'example/fork'}, {GITHUB_EVENT_NAME:'pull_request'}, {GITHUB_REF:'refs/heads/dev'}])
    await assert.rejects(publish(dir,{...env,...changes},assert.fail),/release push/);
  let calls = 0;
  assert.equal(await publish(dir,env, async url => {
    assert.equal(++calls,1);
    assert.equal(url,'https://api.github.com/repos/itsthisjustin/threefold/git/ref/heads/release');
    return Response.json({object:{sha:'b'.repeat(40)}});
  }),'superseded');
});

test('the isolated publisher binds OIDC to the archive then reads the public pointer and immutable bytes back', async t => {
  const {dir,info} = fixture(t);
  let current = release('0.9.9'), posts = 0, corrupt = false;
  async function route(url, init) {
    const u = new URL(url);
    if (u.hostname === 'api.github.com') {
      assert.equal(init.headers.Authorization,'Bearer repo-test');
      return Response.json({object:{sha:env.GITHUB_SHA}});
    }
    if (u.hostname === 'example.actions.githubusercontent.com') {
      assert.equal(init.headers.Authorization,'Bearer identity-test');
      assert.equal(u.searchParams.get('audience'), endpoint + '/' + info.version + '/' + info.sha256);
      return Response.json({value:'signed-test'});
    }
    if (url === endpoint) {
      assert.equal(init.method,'POST');
      assert.equal(init.redirect,'error');
      assert.equal(init.headers.Authorization,'Bearer signed-test');
      assert.deepEqual(init.body,data);
      current = info; posts++;
      return Response.json({message:'OK'});
    }
    assert.equal(init.headers,undefined);
    if (url === base+'threefold.json') return Response.json(current);
    if (url === base+'threefold.tgz') return Response.redirect(current.url,302);
    assert.equal(url,current.url);
    return new Response(corrupt ? 'wrong' : data);
  }
  assert.equal(await publish(dir,env,route),info.version);
  assert.equal(posts,1);
  corrupt = true;
  await assert.rejects(publish(dir,env,route), /archive differs/);
  current = release('0.10.1');
  await assert.rejects(publish(dir,env,route),/release changed/);
  assert.equal(posts,2);
});
