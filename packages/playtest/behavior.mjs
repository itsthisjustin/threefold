// Behaviour comparison for art substitution: the same tours run with
// graybox and with final visuals must end the same way. Differences in player
// position beyond POS_TOLERANCE, object state, inventory, event sequence or any
// step's result are reported; the first divergence is named.

export const POS_TOLERANCE = 0.05; // m

export function behaviourOf(r) {
  const st = r.final_state || {};
  const objects = {};
  for (const [id, o] of Object.entries(st.objects || {})) objects[id] = { open: o.open, t: Math.round((o.t ?? 0) * 1000) / 1000, collected: o.collected, on: o.on, position: o.position };
  const events = (Array.isArray(st.events) ? st.events : Object.values(st.events || {})).map((e) => `${e.type}:${e.object ?? ''}`);
  return { ok: r.ok, failures: r.failures.map((f) => `${f.step} ${f.kind}: ${f.error}`), player: st.player?.position, inventory: st.inventory || {}, objects, events,
    steps: r.steps.map((s) => ({ kind: s.kind, ok: s.ok, result: s.result && (s.result.result ?? s.result.reached ?? s.result.object) })) };
}

export function diffBehaviour(a, b) {
  const d = [];
  if (a.ok !== b.ok) d.push(`outcome: graybox ${a.ok ? 'passed' : 'failed'}, final ${b.ok ? 'passed' : 'failed'}`);
  if (a.player && b.player) {
    const dist = Math.hypot(...a.player.map((v, i) => v - b.player[i]));
    if (dist > POS_TOLERANCE) d.push(`player ends ${dist.toFixed(3)} m apart (tolerance ${POS_TOLERANCE})`);
  }
  if (JSON.stringify(a.inventory) !== JSON.stringify(b.inventory)) d.push(`inventory: ${JSON.stringify(a.inventory)} vs ${JSON.stringify(b.inventory)}`);
  for (const id of new Set([...Object.keys(a.objects), ...Object.keys(b.objects)])) {
    const x = a.objects[id], y = b.objects[id];
    if (!x || !y) { d.push(`object ${id} exists only with ${x ? 'graybox' : 'final'} visuals`); continue; }
    for (const k of ['open', 't', 'collected', 'on']) if (x[k] !== y[k]) d.push(`${id}.${k}: ${x[k]} vs ${y[k]}`);
    if (x.position && y.position) {
      const dist = Math.hypot(...x.position.map((v, i) => v - y.position[i]));
      if (dist > 0.001) d.push(`${id} position differs by ${dist.toFixed(4)} m`);
    }
  }
  if (a.events.join() !== b.events.join()) {
    const i = a.events.findIndex((e, k) => e !== b.events[k]);
    d.push(`events diverge at #${i}: ${a.events[i] ?? '(end)'} vs ${b.events[i] ?? '(end)'}`);
  }
  a.steps.forEach((s, i) => { const t = b.steps[i]; if (t && (s.ok !== t.ok || JSON.stringify(s.result) !== JSON.stringify(t.result))) d.push(`step ${i} ${s.kind}: ${JSON.stringify(s.result)} (${s.ok ? 'ok' : 'failed'}) vs ${JSON.stringify(t.result)} (${t.ok ? 'ok' : 'failed'})`); });
  return d;
}

