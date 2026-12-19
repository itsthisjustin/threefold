// A floor plate that is pressed while the player stands on it.
// Publishes { pressed }; events "pressed" / "released". The plate sinks a little.
import { defineScript, emit, player } from 'threefold/runtime';

interface Props { size: [number, number]; travel?: number }
interface State { pressed: boolean }

export default defineScript<Props, State>({
  init(self) {
    self.state.pressed = false;
    go.set_position(self.base_pos, self.go);
  },
  update(self) {
    const p = player();
    if (!p) return;
    const c = go.get_world_position(self.go);
    const [w, d] = self.props.size;
    const on = math.abs(p.position.x - c.x) <= w / 2 && math.abs(p.position.z - c.z) <= d / 2 && math.abs(p.position.y - c.y) < 0.3;
    if (on === self.state.pressed) return;
    self.state.pressed = on;
    emit(self, on ? 'pressed' : 'released');
    go.set_position(self.base_pos.add(vmath.vector3(0, on ? -(self.props.travel ?? 0.012) : 0, 0)), self.go);
  },
});
