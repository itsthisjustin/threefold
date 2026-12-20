import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { openNative } from '../packages/preview/automation/native.mjs';

// A release binary can answer commands before the fifth frame without
// emitting the debug READY line. Use a loopback fixture on desktop CI.
function silentGame(t, disconnect = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-native-'));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));
  const file = path.join(root, 'game.cjs');
  fs.writeFileSync(file, [
    '#!/usr/bin/env node',
    'const net = require("node:net");',
    'let frames = 0;',
    'net.createServer(socket => {',
    '  require("node:readline").createInterface({ input: socket }).on("line", line => {',
    '    const { cmd, id } = JSON.parse(line);',
    disconnect ? '    return socket.end();' : '',
    '    if (cmd === "ping") frames++;',
    '    const result = { frames, save: process.env.THREEFOLD_SAVE_APP };',
    '    socket.write(JSON.stringify({ id, result }) + "\\n");',
    '  });',
    '}).listen(Number(process.env.THREEFOLD_BRIDGE_PORT), "127.0.0.1");',
  ].join('\n'), { mode:0o755 });
  return file;
}

const options = { skip: process.platform === 'win32' };
test('native release waits for the first usable frame on launch and reload', options, async t => {
  const game = await openNative(silentGame(t), { timeout:5000 });
  try {
    const first = await game.run({ cmd:'state' });
    assert.equal(first.frames, 5);
    assert.ok(first.save);
    await game.reload();
    assert.deepEqual(await game.run({ cmd:'state' }), first);
  } finally {
    await game.close();
  }
});

test('a bridge that closes during startup fails the pending ping', options, async t => {
  await assert.rejects(openNative(silentGame(t, true), { timeout:5000 }), /closed.*bridge|bridge.*closed/i);
});
