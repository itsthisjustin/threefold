import test from 'node:test';
import assert from 'node:assert/strict';
import { inputBindings } from '../packages/scripts/resources.mjs';
import { actionBindings, keyAction, scriptInput } from '../packages/preview/tours/actions.mjs';
import { controllerInput } from '../packages/preview/tours/gamepad.mjs';
import { validateTour, matchPlayer, scriptFailures, tourCoverage, waitForState, captureTourFrame } from '../packages/preview/tours/run.mjs';
import { gesture, touchFrames, waitForHold } from '../packages/preview/tours/gesture.mjs';

test('tour screenshots preserve the gameplay frame and release it even when capture fails', async () => {
  let held = false, expired = false, watchdog;
  const session = {
    async run({cmd,hold,timeout}) {
      assert.equal(cmd,'capture_frame');
      if (hold) watchdog = timeout;
      else assert.equal(timeout, undefined);
      held = hold;
      return {frame:(!held && expired) ? 48 : 43, clock:2.15};
    },
    async screenshot(file) {
      assert.equal(held,true);
      if (file === 'bad') throw Error('capture failed');
      return file;
    },
  };
  assert.deepEqual(await captureTourFrame(session,'flip.png',true), {file:'flip.png',frame:43,clock:2.15});
  assert.equal(held,false);
  assert.equal(watchdog,undefined);
  for (const [screenshotTimeoutMs, expected] of [[90000,105],[90001,106],[5000,30],[1e6,180]]) {
    await captureTourFrame({...session,screenshotTimeoutMs},'slow.png',true);
    assert.equal(watchdog,expected);
    assert.equal(held,false);
  }
  await assert.rejects(captureTourFrame(session,'bad',true), /capture failed/);
  assert.equal(held,false);
  expired = true;
  await assert.rejects(captureTourFrame(session,'late.png',true), /advanced during screenshot/);
  assert.equal(held,false);
  assert.deepEqual(await captureTourFrame({screenshot:async file=>file},'old.png',false), {file:'old.png'});
});

test('clean builds count checks only in executed steps of the selected tour', () => {
  const definitions = {
    play: [{assert:{objects:{deck:{score:1}}}}],
    resume: [{reload:true},{assert:{objects:{deck:{score:1}}}},{assert:{audio:{level:[.1, .3]}}}],
  };
  const step = (step, kind, ok=true) => ({step,kind,ok});
  const reload = step(0,'reload');
  const play = {tour:'play',steps:[step(0,'assert')]};
  const resume = steps => ({tour:'resume',steps});
  const none = {persistence:false,audio:false};
  assert.deepEqual(tourCoverage(definitions, [play]),none);
  assert.deepEqual(tourCoverage(definitions, [resume([reload]),play]),none);
  assert.deepEqual(tourCoverage(definitions, [resume([reload,step(1,'assert',false)])]),none);
  assert.deepEqual(tourCoverage(definitions, [resume([reload,step(1,'assert')])]),{persistence:true,audio:false});
  assert.deepEqual(tourCoverage(definitions, [resume([reload,step(1,'assert'),step(2,'assert')])]),{persistence:true,audio:true});
});

const mapping = actionBindings(inputBindings({
  gamepad:{LSTICK_RIGHT:'walk',RSTICK_DOWN:'aim',RPAD_LEFT:'strike',LPAD_RIGHT:'walk',START:'pause',
    CONNECTED:'plug',DISCONNECTED:'unplug'},
  keys:{LEFT:'left',A:'left',LSHIFT:'dash',SPACE:'jump','7':'slot.7'}, mouse:{LEFT:'tap', WHEEL_UP:'in', WHEEL_DOWN:'out'}, touch:'fingers',
}));
function harness() {
  let clock = 2;
  const sent = [];
  const s = { run:async command => {
    clock+=.1;
    if (command.cmd === 'test_input') sent.push(structuredClone(command));
    return {ok:true, clock, player:{walking:false}};
  } };
  return {sent,play:(spec,wait) => scriptInput(s,spec,mapping,wait)};
}

test('desktop input reads actual actions and releases a chord on failed waits', async () => {
  assert.equal(keyAction(mapping,'ArrowLeft'),'left');
  assert.equal(keyAction(mapping,'Digit7'),'slot.7');
  assert.equal(keyAction(mapping,' '),'jump');
  assert.throws(() => keyAction(mapping,'x'), /No bound/);
  const {play,sent} = harness();
  await assert.rejects(play({hold:['KeyA','ArrowLeft','ShiftLeft'],until:{moved:true},timeout:2},
    async (_s,until,timeout) => {
      assert.deepEqual(until,{moved:true});
      assert.equal(timeout,2);
      throw Error('timeout');
    }),/timeout/);
  assert.deepEqual(sent.map(c=>c.held),[true,false]);
  assert.deepEqual(sent[0].actions.map(a=>a.name),['left','dash']);
  assert.ok(sent[0].actions.every(a=>a.pressed && !a.released && a.value===1));
  assert.ok(sent[1].actions.every(a=>!a.pressed && a.released && a.value===0));
  await play({hold:'a',seconds:.5});
  assert.equal(sent.length,4);
  await assert.rejects(play({hold:'a',seconds:2,until:{}}),/either seconds/);
  assert.equal(sent.length,4);
});

test('pointer motion, clicks and touches use the logical game coordinates', async () => {
  const {play,sent}=harness();
  await play({click:[.25,.25],mouse:[-24,8],steps:2});
  const [move,down,up,delta,last]=sent.map(c=>c.actions[0]);
  assert.deepEqual([move.x,move.y,move.dx,move.dy],[320,540,0,0]);
  assert.ok(down.pressed && up.released && down.name==='tap');
  assert.deepEqual([delta.dx,delta.dy,last.x,last.y],[-12,-4,296,532]);
  await play({touch:[[.5,.5],[.5,.25]]});
  const [start,drag,end]=sent.slice(5).map(c=>c.actions);
  assert.equal(start[0].name,'tap');
  assert.equal(start[1].name,'fingers');
  assert.ok(start[1].touch[0].pressed && end[1].touch[0].released);
  assert.deepEqual([drag[1].touch[0].dy,drag[1].touch[0].y],[180,540]);
  await assert.rejects(play({point:[1,-.5]}),/normalized/);
});

test('two fingers maintain identity across a move, a lift and a cancelled hold', async () => {
  const {play,sent}=harness();
  const fingers=[[[.2,.7],[.7,.6]],[[.2,.7],[.6,.1]],[null,[.6,.1]]];
  await assert.rejects(play({fingers,until:{x:2}},async()=>{throw Error('timeout');}),/timeout/);
  const frames=sent.map(c=>c.actions.find(a=>a.name==='fingers').touch);
  assert.deepEqual(frames[0].map(p=>[p.id,p.pressed]),[[0,true],[1,true]]);
  assert.deepEqual(frames[1].map(p=>p.dy),[0,360]);
  assert.deepEqual(frames[2].map(p=>[p.id,p.released]),[[1,false],[0,true]]);
  assert.ok(!frames[3][0].pressed && !frames[3][0].released);
  assert.deepEqual(frames[4].map(p=>[p.id,p.released]),[[1,true]]);
  assert.equal(sent[4].held,false);
  assert.equal(sent[4].actions.length,1);
});

test('invalid gesture paths fail before the first event',async()=>{
  for(const spec of [{touch:[]},{fingers:[]},{touch:[[.1,NaN]]},{touch:[null]},
      {fingers:[[[.2,.7]],[[.3,1.2]]]},{fingers:[[null]]},{touch:[[0,0]],fingers:[]},
      {touch:[[0,0]],seconds:-1}]) {
    let sent=false;
    await assert.rejects(gesture(spec,async()=>{sent=true;}));
    assert.equal(sent,false);
  }
  assert.deepEqual(touchFrames({touch:[[0,1]]}),[[{id:0,x:0,y:1}]]);
});

test('player checks share inclusive bounds, position tolerance and ordinary fields', async () => {
  const pose = {position:[1, .01, -2], yaw:90};
  assert.deepEqual(matchPlayer({x_min:1, x_max:1, z_max:-2, near:[1,0,-2], within:.01, yaw:90}, pose), []);
  assert.equal(matchPlayer({x_max:.9, z_min:-1, near:[2,.01,-2], yaw:89}, pose).length, 4);
  assert.deepEqual(matchPlayer({x_min:1}, undefined), ['Expected a player position']);
  assert.equal(matchPlayer({x_min:1}, {position:[NaN,0,0]}).length, 1);
  for (const pattern of [null, [], {x_min:NaN}, {x_min:2, x_max:1}, {within:2},
                         {near:[1,2]}, {near:[1,2,3], within:-1}])
    assert.throws(() => matchPlayer(pattern, pose), /player/);
  let clock = 0;
  const fixture = { run: async () => ({clock:clock++,player:pose,ready:clock >= 2}) };
  assert.deepEqual(await waitForState(fixture,{player:{x_min:1},ready:true}), {waited:1});
  await assert.rejects(waitForState(fixture,{player:{z_max:-3}},1), /Timed out.*player.z/);
  await assert.rejects(waitForState(fixture,{},1), /state pattern/);
});

test('slow rendering keeps the game timeout while a stopped clock still fails', async t => {
  t.mock.timers.enable({ apis:['Date'], now:1 });
  let frame = 0;
  const slow = {run:async () => {
    t.mock.timers.tick(40000);
    return {clock:frame++ / 30, ready:frame === 6};
  }};
  assert.deepEqual(await waitForState(slow,{ready:true},8), {waited:0.167});
  await waitForHold(slow,{seconds:0.15},.2);
  const stuck = {run:async () => {
    t.mock.timers.tick(30000);
    return {clock:2, ready:false};
  }};
  await assert.rejects(waitForState(stuck,{ready:true},8),/clock stalled/);
  await assert.rejects(waitForHold(stuck,{seconds:1},2),/clock stalled/);
});

test('wheel actions carry the pointer and use Defold wheel codes', async () => {
  const {play, sent} = harness();
  await play({wheel:'up'});
  await play({point:[.25,.25],wheel:'down'});
  assert.deepEqual(sent.map(({actions:[a]})=>[a.name,a.x,a.y,a.value]), [
    ['in',640,360,1],['in',640,360,0],[undefined,320,540,undefined],['out',320,540,1],['out',320,540,0],
  ]);
  await assert.rejects(play({wheel:0}),/direction/);
  await assert.rejects(scriptInput({}, {wheel:'down'}, actionBindings('')),/No bound action/);
});

test('a handled gameplay exception still fails verification after reset or reload', () => {
  const line = 'DEBUG:SCRIPT: THREEFOLD_SCRIPT_ERROR train onWindow lost input';
  const event = {type:'script_error',object:'train',hook:'onWindow',message:'lost input'};
  assert.deepEqual(scriptFailures([line,line],[]), ['train onWindow lost input']);
  assert.deepEqual(scriptFailures([], {1:event}), ['train onWindow lost input']);
  assert.deepEqual(scriptFailures([line],[event]), ['train onWindow lost input']);
  assert.deepEqual(scriptFailures(['THREEFOLD_READY player'],[{type:'sound_started'}]), []);
});

test('standard gamepad buttons and both sticks map to Web Gamepad axes and named Defold actions', async () => {
  const spec = {gamepad:{buttons:['RPAD_LEFT'],left:[.68,0],right:[0,-.85]},until:{ready:true}};
  const {snapshot} = controllerInput(spec);
  assert.deepEqual(snapshot.axes,[.68,-0,0,.85]);
  assert.equal(snapshot.buttons.length,17);
  assert.equal(snapshot.buttons[2],1);
  assert.equal(snapshot.buttons.reduce((a,b)=>a+b),1);
  const {play,sent} = harness();
  await assert.rejects(play(spec, async () => {throw Error('timeout');}), /timeout/);
  assert.equal(sent[0].actions[0].name,'plug');
  assert.equal(sent[1].held,true);
  assert.deepEqual(sent[1].actions.map(a=>[a.name,a.value,a.gamepad]),[['strike',1,0],['walk',.68,0],['aim',.85,0]]);
  assert.ok(sent[2].actions.every(a=>a.released && !a.pressed && a.value===0 && a.gamepad===0));
  await play({gamepad:{buttons:['LPAD_RIGHT'],left:[.7,0],disconnect:true}});
  assert.deepEqual(sent[3].actions.map(a=>[a.name,a.value]),[['walk',1]]);
  assert.deepEqual(sent[4].actions,[{name:'unplug',gamepad:0}]);
  await play({gamepad:{buttons:['START']}});
  assert.deepEqual(sent.slice(5).map(c=>c.actions[0].name),['plug','pause','pause']);
  await assert.rejects(play({gamepad:{buttons:['RPAD_DOWN']}}), /No bound gamepad/);
});

test('tour validation rejects ignored checks and bad controller values before launch', () => {
  for (const gamepad of [null, {}, {left:[1]}, {left:[NaN,1]}, {right:[0,-1.2]},
    {buttons:['SOUTH']}, {buttons:'START'}, {buttons:['START'],disconnect:1}, {button:['START']}])
    assert.throws(() => validateTour([{wait:.1},{input:{gamepad}}]), /step 1/);
  for (const step of [
    {input:{gamepad:{buttons:['START']},hold:'a'}}, {input:{click:[.4,.7],seconds:1}},
    {assert:{audio:{level:[1,0]}}}, {assert:{audio:{output:[0]}}}, {assert:{audio:{rms:[0,1]}}},
    {assert:{flashlight:'false'}}, {assert:{object:{}}}, {assert:{objects:null}}, {assert:{}},
    {wait:1,assert:{inputFocus:false}}, {input:{pres:'e'}}, {input:{hold:'x',secnds:2}},
  ]) assert.throws(() => validateTour([step]), /step 0/);
  assert.doesNotThrow(()=> validateTour([{input:{gamepad:{buttons:['RPAD_DOWN']}}},
    {assert:{inputFocus:'radio',flashlight:false,objects:{radio:{powered:true}}}}]));
});

test('held input can stop at a camera angle or height, including zero', () => {
  const pose = {position:[0,.2,0],pitch:0,yaw:-17};
  assert.deepEqual(matchPlayer({yaw_min:-17,yaw_max:-17,pitch_min:0,y_max:.2},pose),[]);
  assert.equal(matchPlayer({yaw_min:0,pitch_max:-1,y_max:0},pose).length,3);
  assert.match(matchPlayer({pitch_max:0},{position:[0,0,0]}).join(),/finite player.pitch/);
  assert.throws(()=>matchPlayer({yaw_min:20,yaw_max:10},pose),/Inverted/);
});
