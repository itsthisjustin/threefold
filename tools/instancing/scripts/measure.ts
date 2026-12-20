import { defineScript, getInstance, object, setEnabled, setInstanceTransform } from 'threefold/runtime';

interface Settings { count: number; shape: string; mode: string }
interface State {
  frame: number;
  phase: number;
  last: number;
  elapsed: number[];
  done: boolean;
}

const warmup = tonumber(sys.get_config_string('threefold.bench_warmup', '40'))!;
const samples = tonumber(sys.get_config_string('threefold.bench_samples', '180'))!;
const phases = ['expanded', 'model', 'moving'];
const initialScale: vmath.vector3[] = [];

function begin(p: Settings, s: State) {
  s.frame = 0;
  s.elapsed = [];
  s.done = false;
  if (p.mode === 'compare') {
    setEnabled(object('columns')!, s.phase !== 0);
    setEnabled(object('expanded')!, s.phase === 0);
    msg.post('/hud#gui', 'phase', { phase: s.phase, count: p.count });
  }
}

export default defineScript<Settings, State>({
  init(self) {
    self.state.phase = 0;
    if (self.props.mode === 'compare') {
      for (let i = 0; i < self.props.count; i++) initialScale[i] = getInstance('columns', i).scale;
    }
    // Request uncapped presentation on desktop. iOS and browsers own their frame loop.
    sys.set_vsync_swap_interval(0);
    begin(self.props, self.state);
  },
  onInput(self, actionId, action) {
    const s = self.state;
    if (s.done && self.props.mode === 'compare' && actionId === hash('use') && action.pressed) {
      for (let i = 0; i < self.props.count; i++) setInstanceTransform('columns', i, { scale: initialScale[i] });
      s.phase = 0;
      begin(self.props, s);
    }
  },
  update(self) {
    const s = self.state, p = self.props;
    if (s.done) return;
    const now = socket.gettime();
    if (s.frame >= warmup) s.elapsed.push(1000 * (now - s.last));
    s.last = now;
    s.frame++;
    if (s.phase === 2 || p.mode === 'moving') {
      // Change every local transform. Keep positions and authored colors.
      for (let i = 0; i < p.count; i++) {
        const y = 1.75 + 1.5 * math.sin(i * 0.42 + s.frame * 0.07);
        setInstanceTransform('columns', i, { scale: vmath.vector3(1, y, 1) });
      }
    }
    if (s.elapsed.length !== samples) return;
    let sum = 0;
    for (const ms of s.elapsed) sum += ms;
    s.elapsed.sort((a, b) => a - b);
    const mode = p.mode === 'compare' ? phases[s.phase] : p.mode;
    const result = {
      mode, count: p.count, shape: p.shape, samples, warmup, meanMs: sum / samples,
      p50Ms: s.elapsed[math.ceil(samples * 0.50) - 1], p95Ms: s.elapsed[math.ceil(samples * 0.95) - 1],
      memoryBytes: profiler.get_memory_usage(),
    };
    print('THREEFOLD_BENCH ' + json.encode(result));
    if (p.mode === 'compare') {
      msg.post('/hud#gui', 'result', { phase: s.phase, ms: result.meanMs, p95: result.p95Ms });
      if (++s.phase < phases.length) { begin(p, s); return; }
    }
    s.done = true;
    if (sys.get_config_string('threefold.bench_exit') === '1') sys.exit(0);
  },
});
