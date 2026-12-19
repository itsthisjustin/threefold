import assert from 'node:assert/strict';
import test from 'node:test';
import { launch } from '../packages/preview/automation/session.mjs';
import { observeAudioOutput } from '../packages/preview/automation/audio.mjs';

test('audio output detects a right-only signal, silence after it drains and fresh PCM on resume', async t => {
  const browser = await launch({offline:true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addInitScript(observeAudioOutput);
  await page.goto('data:text/html,<button>play</button>');
  await assert.rejects(page.evaluate(() => window.threefoldAudioOutput()), /No Web Audio buffers/);
  await page.click('button');
  const play = amplitude => page.evaluate(async amplitude => {
    const ctx = window.ctx ??= new AudioContext();
    await ctx.resume();
    const node = ctx.createBufferSource();
    node.buffer = ctx.createBuffer(2, 1024, ctx.sampleRate);
    node.buffer.getChannelData(1).fill(amplitude);
    node.connect(ctx.destination);
    node.start();
    return window.threefoldAudioOutput();
  }, amplitude);
  assert.deepEqual(await play(.25), {source:'Web Audio buffers', submitted:1, level:.25});
  await page.waitForFunction(() => window.threefoldAudioOutput().level === 0, undefined, {timeout:4000});
  assert.equal((await play(0)).level,0);
  assert.deepEqual(await play(.125), {source:'Web Audio buffers', submitted:3, level:.125});
  await page.evaluate(() => window.ctx.suspend());
  await assert.rejects(page.evaluate(() => window.threefoldAudioOutput()), /suspended/);
});
