// threefold:inspectable — examined: event "inspect", result carries
// props.title and props.text for the game to show.
import { defineScript, emit } from 'threefold/runtime';

export default defineScript<{ title?: string; text?: string }, {}>({
  onUse(self) {
    emit(self, 'inspect');
    return { result: 'inspect', title: self.props.title, text: self.props.text };
  },
});
