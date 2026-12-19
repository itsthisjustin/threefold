// Sets a morph target weight on a mesh when used (threefold/runtime setMorph).
import { defineScript, emit, setMorph, getMorph } from 'threefold/runtime';
export default defineScript<{ mesh: string; target: string; weight: number }, Record<string, never>>({
  onUse(self) {
    const on = getMorph(self.props.mesh, self.props.target) < self.props.weight;
    setMorph(self.props.mesh, self.props.target, on ? self.props.weight : 0);
    emit(self, on ? 'morphed' : 'restored');
    return on ? 'morphed' : 'restored';
  },
});
