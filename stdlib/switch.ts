// threefold:switch — toggles on/off (props.initial 'on'); props.controls names
// what it controls (a light group, a circuit) and travels with the event.
// Events switched_on / switched_off. Persists `on`.
import { defineScript, emit, save } from 'threefold/runtime';
import { Lock, unlocked } from './lock';

export default defineScript<{ initial?: string; controls?: string; lock?: Lock }, { on: boolean; unlocked?: boolean }>({
  persist: ['on'],
  init(self) { self.state.on = self.props.initial === 'on' || self.props.initial === 'open'; },
  onUse(self) {
    if (!unlocked(self)) return 'locked';
    self.state.on = !self.state.on;
    emit(self, self.state.on ? 'switched_on' : 'switched_off', { controls: self.props.controls });
    save();
    return self.state.on ? 'on' : 'off';
  },
});
