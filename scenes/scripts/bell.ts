// A bell button: using it plays a sound emitter (props.sound) once.
import { defineScript, emit, playSound } from 'threefold/runtime';

export default defineScript<{ sound: string }, { rung: number }>({
  init(self) { self.state.rung = 0; },
  onUse(self) {
    self.state.rung += 1;
    playSound(self.props.sound);
    emit(self, 'rang');
    return 'rang';
  },
});
