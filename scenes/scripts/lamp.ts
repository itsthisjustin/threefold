// A lamp on a circuit: lit while the pressure plate is pressed AND the fuse
// box holds its fuse. Drives a point light (props.light) and the glow of the
// bulb's material (props.glow). Publishes { on }; events "lamp_on" / "lamp_off".
import { defineScript, emit, meshes, object, setLight } from 'threefold/runtime';

interface Props { light: string; intensity: number; glow: string; glowColor: [number, number, number]; plate: string; fuseBox: string }
interface State { on: boolean }

export default defineScript<Props, State>({
  init(self) {
    self.state.on = false;
    show(self.props, false, self);
  },
  update(self) {
    const plate = object<unknown, { pressed: boolean }>(self.props.plate);
    const box = object<unknown, { fuse: boolean }>(self.props.fuseBox);
    const powered = !!plate && plate.state.pressed && !!box && box.state.fuse;
    if (powered === self.state.on) return;
    self.state.on = powered;
    show(self.props, powered, self);
    emit(self, powered ? 'lamp_on' : 'lamp_off');
  },
});

function show(props: Props, on: boolean, self: Parameters<typeof meshes>[0]) {
  setLight(props.light, on ? props.intensity : 0);
  const [r, g, b] = props.glowColor;
  for (const m of meshes(self)) {
    if (m.material === props.glow) go.set(m.url, 'emissive', on ? vmath.vector4(r, g, b, 0) : vmath.vector4(0, 0, 0, 0));
  }
}
