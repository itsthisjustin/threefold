import { defineScript, setUniform } from 'threefold/runtime';

type Props = { live: boolean; start: number; film: string; water: boolean };
function seek(props: Props, t: number) {
  const shot = Math.min(3, Math.floor(t / 7));
  setUniform(props.film, 'filmTime', t);
  setUniform(props.film, 'iTime', t * .4);
  setUniform(props.film, 'shotIndex', shot);
  setUniform(props.film, 'shotProgress', (t - shot * 7) / (shot === 3 ? 9 : 7));
  if (props.water) setUniform('sea1_pass1', 'uTime', 43 + t * .4);
}

export default defineScript<Props, { time: number; cued: boolean; playing: boolean; advanced: boolean }>({
  init(self) {
    self.state.time = self.props.start;
    self.state.playing = self.props.live;
    self.state.cued = false;
  },
  onUse(self) {
    self.state.cued = !self.state.cued;
    self.state.playing = !self.state.cued;
    if (self.state.playing) return 'resumed';
    self.state.advanced = false;
    self.state.time = 7;
    seek(self.props, 7);
    return 'cued';
  },
  update(self, dt) {
    if (!self.state.playing) return;
    self.state.time = (self.state.time + dt) % 30;
    self.state.advanced = true;
    seek(self.props, self.state.time);
  },
});
