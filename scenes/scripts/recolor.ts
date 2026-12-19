// Recolours a translated ShaderMaterial from a script (setUniform), the way a
// Three.js game sets material.uniforms.tint.value in its own code.
import { defineScript, emit, setUniform } from 'threefold/runtime';

export default defineScript<Record<string, never>, { warm: boolean }>({
  init(self) {
    self.state.warm = false;
  },
  onUse(self) {
    self.state.warm = !self.state.warm;
    setUniform(self, 'tint', self.state.warm ? vmath.vector3(0.95, 0.35, 0.08) : vmath.vector3(0.1, 0.45, 0.95));
    // one element of an array uniform (0-based, as in Three.js)
    setUniform(self, 'bands', vmath.vector4(self.state.warm ? 1 : 0.2, 0.9, 0.2, 1), 1);
    emit(self, self.state.warm ? 'warm' : 'cool');
    return self.state.warm ? 'warm' : 'cool';
  },
});
