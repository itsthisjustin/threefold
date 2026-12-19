import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { INPUT_SHIM, compareReplay } from '../packages/playtest/input.mjs';
import { setStandardPad } from '../packages/preview/tours/gamepad.mjs';

test('replay captures the final frame exactly, including just before a trace sample', async () => {
  for (const frames of [12, 29, 30, 31, 58, 59, 60]) {
    const callbacks = [], commands = [], changes = [], trace = [];
    const events = [
      {f:2, type:'gamepad', pad:{axes:[.7,0,0,0],buttons:Array(17).fill(0)}},
      {f:frames-1, type:'gamepad',pad:null},
    ];
    const window = {
      threefold_tape: {events, frames},
      threefold: {run: cmd => new Promise(resolve => commands.push({cmd,resolve}))},
      dispatchEvent: e => changes.push([e.type, window.threefold_frame]),
    };
    // The actual script is serialized into the page. Model Defold's end
    // of tick bridge, which only processes one command per frame.
    vm.runInNewContext(`(${INPUT_SHIM})('replay', ${setStandardPad})`, {
      window, navigator:{}, document:{getElementById:()=>({})}, performance, Event,
      requestAnimationFrame: cb => callbacks.push(cb),
    });
    for (let frame=1; frame<=frames+2; frame++) {
      for (const cb of callbacks.splice(0)) cb(frame*16);
      window.threefold_frame = frame;
      if (frame%30 === 0) trace.push({f:frame});
      const request = commands.shift();
      if (request?.cmd.cmd === 'state') {
        assert.equal(request.cmd.recording,true);
        request.resolve({frame});
      } else if (request) request.resolve({trace});
      await new Promise(resolve => setImmediate(resolve));
    }
    const result = await window.threefold_result;
    assert.equal(result.frames, frames);
    assert.equal(result.dispatched, 2);
    assert.equal(result.late, 0);
    assert.deepEqual(changes,[['gamepadconnected',2], ['gamepaddisconnected',frames-1]]);
    assert.deepEqual(Array.from(result.trace,s=>s.f), Array.from({length:Math.floor(frames/30)},(_,i)=>30*(i+1)));
  }
});

test('audio command changes and final gameplay divergence fail even between samples', () => {
  const events = [{type:'sound_started',sound:'bell'}, {type:'sound_finished',sound:'bell'}, {type:'signal'}];
  const sample = {f:30,objects:{train:{score:0}}};
  const rec = {events:[],frames:59,trace:[sample,{f:60}],final_state:{
    frame:59, objects:{train:{score:3}}, player:{position:[0,0,0],yaw:0,pitch:0},
    events, audio_commands:[{f:12,op:'play',id:'bell',speed:.97}],
  }};
  const run = {frames:59,dispatched:0,late:0,trace:[sample],final_state:structuredClone(rec.final_state)};
  run.final_state.events=[events[0],events[2],events[1]];
  const good = compareReplay(rec,run);
  assert.equal(good.equivalent, true);
  assert.equal(good.audio.commands, 1);
  assert.equal(good.audio.same_events, false);
  for (const change of [
    r => r.frames++, r => r.dispatched++, r => r.late++,
    r => r.final_state.audio_commands[0].speed++,
    r => r.final_state.audio_commands[0].f++,
    r => r.final_state.audio_commands = [],
    r => r.final_state.player.pitch++,
    r => r.final_state.events[0].sound='whistle',
    r => r.final_state.events.splice(1,1),
  ]) {
    const copy = structuredClone(run);
    change(copy);
    assert.equal(compareReplay(rec,copy).equivalent,false);
  }
  run.final_state.objects.train.score--;
  const bad = compareReplay(rec,run);
  assert.equal(bad.equivalent,false);
  assert.equal(bad.first_divergence.frame,59);
  assert.match(bad.first_divergence.differences[0],/score/);
});
