import * as THREE from 'three';

// One Three.js mixer per clip. A clamped action in a shared mixer would
// keep contributing weight to the next action on the same object. Defold
// holds the last pose, then lets the next clip take over those channels.
export function previewClips(root, clips, autoplay = []) {
  const players = new Map(), events = [];
  let clock = 0;
  function signal(p, marker) {
    const reversed = p.speed < 0;
    const e = { type:marker ? 'animation_event' : 'animation_finished', clip:p.clip.name,
      time:marker ? marker.time : reversed ? 0 : p.clip.duration, t:clock };
    if (marker) e.event = marker.name;
    if (reversed) e.reversed = true;
    events.push(e);
    if (events.length > 256) events.shift();
  }

  function cross(p, from, to, includeStart = false) {
    for (const marker of p.markers) {
      const t = marker.time;
      const crossed = p.speed < 0 ? t < from && t >= to : t > from && t <= to;
      if (crossed || (includeStart && t === from)) signal(p, marker);
    }
  }

  function player(name) {
    if (players.has(name)) return players.get(name);
    const clip = clips.find(c=>c.name === name);
    if (!clip) throw new Error(`no animation clip '${name}' (clips: ${clips.map(c=>c.name).join(', ') || 'none'})`);
    const mixer = new THREE.AnimationMixer(root);
    const markers = (clip.userData?.threefold?.events || []).map(e=>({ name:e.name, time:e.time ?? e.t }));
    markers.sort((a,b)=>a.time-b.time);
    const p = { clip, mixer, action:mixer.clipAction(clip), speed:1, loop:false, playing:false, markers };
    mixer.addEventListener('loop', e=>{ p.wraps = Math.abs(e.loopDelta); });
    mixer.addEventListener('finished', ()=>{ p.finished = true; });
    players.set(name,p);
    return p;
  }

  function pose(p,time) {
    const { action, mixer, clip } = p;
    // Seeking must be independent of the old playback speed. Clamp the
    // exact endpoint so a discrete key at duration is visible.
    // Rebind even for the same time. A different clip may have changed a
    // property since this mixer last cached its interpolated value.
    action.stop().setLoop(time === clip.duration ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    action.timeScale = 1;
    action.clampWhenFinished = true;
    action.play();
    mixer.setTime(time);
    action.setLoop(p.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.timeScale = p.speed;
    action.paused = !p.playing;
  }

  function command(cmd) {
    const p = player(cmd.clip);
    if (cmd.stop) {
      p.playing = false;
      p.action.paused = true;
    } else if (cmd.time !== undefined) {
      p.playing = !!cmd.play;
      pose(p, Math.min(p.clip.duration, Math.max(0, cmd.time)));
    } else {
      const speed = cmd.speed ?? 1;
      if ((speed < 0) !== (p.speed < 0)) p.markers.reverse();
      p.speed = speed;
      p.loop = !!cmd.loop;
      p.playing = true;
      const start = speed < 0 ? p.clip.duration : 0;
      pose(p, start);
      cross(p,start,start,true);
    }
  }

  function update(dt) {
    clock += dt;
    let moving = false;
    for (const p of players.values()) {
      if (!p.playing) continue;
      moving = true;
      const d = p.clip.duration, reverse = p.speed < 0;
      const start = reverse ? d : 0, end = reverse ? 0 : d;
      let from = p.action.time;
      p.wraps = 0;
      p.finished = false;
      if (d > 0) p.mixer.update(dt);
      else p.finished = !p.loop;
      // Three wraps reverse playback on time < 0. Game scripts observe the
      // boundary at zero itself, including the first marker of a new loop.
      if (reverse && d > 0 && p.action.time === 0) {
        if (p.loop) { p.wraps++; pose(p,d); }
        else p.finished = true;
      }
      if (p.wraps) {
        cross(p,from,end);
        for (let i=1;i<p.wraps && p.markers.length;i++) cross(p,start,end,true);
        from = start;
      }
      cross(p,from,p.action.time,p.wraps > 0);
      if (p.finished && !p.loop) {
        p.playing = false;
        signal(p);
      }
    }
    return moving;
  }

  function state() {
    const animations = Object.create(null);
    for (const [name,p] of players) animations[name] = {time:p.action.time,playing:p.playing,loop:p.loop};
    return {clock,events,animations};
  }
  for (const a of (Array.isArray(autoplay) ? autoplay : [autoplay])) {
    command(typeof a === 'string' ? {clip:a, loop:true} : {loop:true, ...a});
  }
  return { command, update, state };
}
