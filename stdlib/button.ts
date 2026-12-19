// threefold:button — emits an event when used (props.event, default "button")
// and returns it as the result; no state.
import { defineScript, emit } from 'threefold/runtime';
import { Lock, unlocked } from './lock';

export default defineScript<{ event?: string; type?: string; lock?: Lock }, { unlocked?: boolean }>({
  onUse(self) {
    if (!unlocked(self)) return 'locked';
    const ev = self.props.event ?? self.props.type ?? 'button';
    emit(self, ev);
    return ev;
  },
});
