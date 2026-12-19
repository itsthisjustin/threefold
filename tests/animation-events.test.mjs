import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as THREE from 'three';
import { previewClips } from '../packages/preview/browser/clips.mjs';
import { normalize } from '../packages/scene/normalize.mjs';

function animations(events) {
  const root = new THREE.Group();
  const arm = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());
  arm.name = 'arm';
  root.add(arm);
  const clip = new THREE.AnimationClip('swing',1,[
    new THREE.VectorKeyframeTrack('arm.position',[0,1],[0,0,0,1,0,0]),
  ]);
  clip.userData = {threefold:{events}};
  root.animations = [clip];
  return normalize(root);
}

test('Three.js event markers are validated and sorted without changing the authored clip', () => {
  const events = [{name:'last',time:.75},{name:'start',time:0},{name:'end',t:1},{name:'first',time:.25}];
  const ir = animations(events);
  assert.deepEqual(ir.animations[0].events.map(e=>e.name),['start','first','last','end']);
  assert.equal(events[0].name,'last');
  for (const bad of [42,[null],[{name:' ',time:1}],[{name:'test',time:-1}],
      [{name:'test',time:1.1}],[{name:'test',time:NaN}]]) {
    const { diagnostics } = animations(bad);
    assert.ok(diagnostics.some(d=>d.level==='error' && d.code==='animation' && /event/.test(d.message)));
  }
});

test('a clip finishes on its exact last pose even between samples or on a discrete key', () => {
  for(const [duration,interpolation] of [[.015, THREE.InterpolateLinear], [.281, THREE.InterpolateLinear], [1, THREE.InterpolateDiscrete]]) {
    const root = new THREE.Group(), arm = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    arm.name = 'arm';
    root.add(arm);
    root.animations = [new THREE.AnimationClip('swing',duration,[
      new THREE.VectorKeyframeTrack('arm.position',[0,duration],[0,0,0,1,0,0],interpolation),
    ])];
    const [clip] = normalize(root).animations;
    const [track] = clip.tracks;
    assert.ok(Math.abs(clip.duration*clip.rate - (track.samples-1)) < 1e-9);
    assert.deepEqual(track.position.slice(-3),[1,0,0]);
    assert.equal(arm.position.x,0);
  }
});

test('markers work without any moving objects and ambiguous clips are diagnosed', () => {
  const root = new THREE.Group();
  const cue = new THREE.AnimationClip('cue',.21,[]);
  cue.userData = {threefold:{events:[{time:.12,name:'go'}]}};
  root.animations=[cue];
  const [clip] = normalize(root).animations;
  assert.deepEqual(clip.tracks,[]);
  assert.deepEqual(clip.events,[{time:.12,name:'go'}]);
  root.animations.push(new THREE.AnimationClip('cue',1,[]));
  assert.ok(normalize(root).diagnostics.some(d=>d.level==='error' && /Duplicate animation/.test(d.message)));
  root.animations=[cue];
  cue.duration=Infinity;
  assert.ok(normalize(root).diagnostics.some(d=>d.level==='error' && /duration/.test(d.message)));
});

test('the browser holds exact poses when different clips reuse a track', () => {
  const flag = new THREE.Group();
  flag.name = 'flag';
  const clips = ['low','high'].map((name,i)=>new THREE.AnimationClip(name,1,[
    new THREE.VectorKeyframeTrack('flag.position',[0,1],[0,0,0,i+1,0,0],THREE.InterpolateDiscrete),
  ]));
  const player = previewClips(flag,clips);
  for (const clip of ['low','high','low']) {
    player.command({clip,time:1});
    assert.equal(flag.position.x, clip === 'low' ? 1 : 2);
    assert.equal(player.update(1),false);
  }
  assert.deepEqual(player.state().events,[]);
  player.command({clip:'high'});
  assert.equal(flag.position.x,0);
  player.update(1);
  assert.equal(flag.position.x,2);
  assert.equal(player.state().events[0].type,'animation_finished');
});

test('the browser and game agree on autoplay, reverse markers, loops, stops and seeks', () => {
  const clip = new THREE.AnimationClip('swing',1,[]);
  clip.userData = {threefold:{events:[
    {time:0,name:'a'},{time:.25,name:'b'},{time:.75,name:'c'},{t:1,name:'d'},
  ]}};
  const player = previewClips(new THREE.Group(),[clip],'swing');
  const markers = () => player.state().events.map(e=>(e.reversed ? '-' : '+')+(e.event || 'end')).join(' ');
  player.update(1.25);
  assert.equal(markers(),'+a +b +c +d +a +b');
  player.command({clip:'swing',stop:true});
  player.update(1);
  assert.deepEqual(player.state().animations.swing,{time:.25,loop:true,playing:false});
  player.command({clip:'swing',speed:-1,loop:true});
  player.update(2);
  assert.equal(player.state().animations.swing.time,1);
  player.update(.25);
  const expected = '+a +b +c +d +a +b -d -c -b -a -d -c -b -a -d -c';
  assert.equal(markers(),expected);
  player.command({clip:'swing',time:.25});
  player.update(.75);
  assert.equal(markers(),expected);
  player.command({clip:'swing',speed:-1});
  player.update(1);
  assert.equal(markers(),expected+' -d -c -b -a -end');
  assert.equal(player.state().animations.swing.playing,false);
});

test('scene animation hooks handle direction, exact loop boundaries, reentrant clips, reset and focus', t => {
  const cmd=['luajit','lua5.1','lua'].find(c=>spawnSync(c,['-v']).status===0);
  if(!cmd) return t.skip('Lua is optional. The greenhouse and railway tours also exercise these hooks in Defold.');
  // Load the actual runtime. Trackless clips isolate event scheduling from
  // rendering. Only the Defold globals unrelated to event delivery are stubbed.
  const input=`
    unpack = unpack or table.unpack
    hash = function(s) return s end
    package.path = "preview/?.lua;" .. package.path
    package.loaded["threefold.runtime.api"] = {}
    package.loaded["threefold.runtime.morph"] = {reset=function() end}
    local animation = require("threefold.runtime.animation")
    local host = require("threefold.runtime.interact")
    local state = require("threefold.runtime.state")
    animation.init({animations={
      {name="swing",duration=1,rate=30,tracks={},events={{time=0,name="a"},{time=.25,name="b"},{time=.75,name="c"},{time=1,name="d"}}},
      {name="follow",duration=1,rate=30,tracks={},events={{time=0,name="link"}}},
    }})
    local seen = {}
    local listener = {script={onAnimation=function(self,e)
      seen[#seen+1]=(e.reversed and "-" or "+") .. (e.event or "end")
      if e.type=="animation_finished" and e.clip=="swing" then animation.play("follow") end
    end}}
    host.animation_listeners = {
      {script={onAnimation=function(self,e) e.event="edited" end}},
      {disabled=true,script={onAnimation=function() error("disabled") end}},
      listener
    }
    host.focus = {}
    local function tick(dt, expected)
      animation.update(dt)
      host.update(dt)
      assert(table.concat(seen," ") == expected, table.concat(seen," ") .. " expected " .. expected)
      seen={}
      for _,e in ipairs(state.events) do assert(e.type~="script_error" and e.event~="edited") end
    end
    animation.play("swing")
    tick(1,"+a +b +c +d +end")
    tick(.1,"+link")
    animation.stop("follow")
    animation.play("swing",{speed=-1})
    tick(.8,"-d -c -b")
    tick(.3,"-a -end")
    animation.reset()
    tick(1,"")
    animation.play("swing",{loop=true,speed=-1})
    tick(2,"-d -c -b -a -d -c -b -a -d")
    tick(.25,"-c")
    animation.seek("swing",.25)
    tick(.75,"")
    animation.play("swing",{loop=true})
    tick(1.25,"+a +b +c +d +a +b")
    animation.stop("swing")
    tick(1,"")
  `;
  const result=spawnSync(cmd,['-'],{cwd:new URL('../',import.meta.url),input,encoding:'utf8',timeout:4000});
  assert.equal(result.status,0,result.stderr+result.stdout);
});
