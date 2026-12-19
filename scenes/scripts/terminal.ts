import { defineScript, object, setEnabled, setLight } from 'threefold/runtime';

function power(on: boolean) {
  setEnabled(object('display')!, on);
  setLight('phosphor', on ? 0.009 : 0);
}

export default defineScript<{}, { on: boolean }>({
  init(self) {
    self.state.on = true;
    power(true);
  },
  onUse(self) {
    self.state.on = !self.state.on;
    power(self.state.on);
    return self.state.on ? 'online' : 'standby';
  },
});
