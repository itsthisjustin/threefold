// A separate, untimed process for Apple Silicon. Observe calls at the Metal
// encoder boundary and delimit frames by presentation. No game code changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function traceMetal(binary, args, result, count, detail) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64')
    throw Error('The Metal trace requires Apple Silicon and Xcode command-line tools');
  const selectors = [
    'presentDrawable:', 'presentDrawable:atTime:', 'presentDrawable:afterMinimumDuration:',
    'drawPrimitives:vertexStart:vertexCount:',
    'drawPrimitives:vertexStart:vertexCount:instanceCount:',
    'drawPrimitives:vertexStart:vertexCount:instanceCount:baseInstance:',
    'drawIndexedPrimitives:indexCount:indexType:indexBuffer:indexBufferOffset:',
    'drawIndexedPrimitives:indexCount:indexType:indexBuffer:indexBufferOffset:instanceCount:',
    'drawIndexedPrimitives:indexCount:indexType:indexBuffer:indexBufferOffset:instanceCount:baseVertex:baseInstance:',
  ];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-metal-'));
  const input = path.join(tmp, 'trace.lldb');
  const registers = 'register read x2 x3 x4 x5 x7';
  fs.writeFileSync(input, [
    'settings set auto-confirm true',
    'breakpoint set ' + selectors.map(s => '--selector ' + s).join(' '),
    'run ' + args.join(' '), registers,
    ...Array(24).fill('continue\n' + registers), 'quit', '',
  ].join('\n'));
  let log;
  try {
    log = execFileSync('xcrun', ['lldb', '--batch', '-s', input, '--', binary],
      { encoding: 'utf8', timeout: 90000, maxBuffer: 4 << 20 });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  const frames = [];
  let calls = [];
  for (const stop of log.split(/frame #0: /).slice(1)) {
    const method = stop.split('\n')[0].match(/ (\w+(?::\w+)*:)\]/)?.[1];
    if (!method) continue;
    if (method.startsWith('presentDrawable')) {
      if (calls.length) frames.push(calls);
      calls = [];
      continue;
    }
    // Objective-C method arguments after self and _cmd start at x2.
    const regs = Object.fromEntries([...stop.matchAll(/\bx([23457]) = (0x[\da-f]+)/gi)].map(m => [m[1], Number(m[2])]));
    const indexed = method.startsWith('drawIndexed');
    calls.push({ method, type: regs[2], count: regs[indexed ? 3 : 4],
      copies: method.includes('instanceCount:') ? regs[indexed ? 7 : 5] : 1 });
  }
  assert.ok(frames.length >= 5, 'Missing Metal frames. Check the Xcode debugger and local GPU adapter.');
  const sampled = frames.slice(-5);
  for (const frame of sampled) {
    assert.equal(frame.length, 2, JSON.stringify(frame));
    for (const [i, draw] of frame.entries()) {
      assert.equal(draw.type, 3); // MTLPrimitiveTypeTriangle
      if (result.mode === 'expanded') {
        assert.match(draw.method, /^drawPrimitives:/);
        assert.equal(draw.count, result.triangles * 3);
        assert.equal(draw.copies, 1);
      } else {
        assert.match(draw.method, /^drawIndexedPrimitives:/);
        assert.equal(draw.count, result.indexCount);
        if (detail && i === 1 && count >= 100) assert.ok(draw.copies > 0 && draw.copies < count);
        else assert.equal(draw.copies, count);
      }
    }
  }
  return sampled;
}
