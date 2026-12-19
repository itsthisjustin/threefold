// threefold:slider — moves props.distance metres along props.axis (local)
// over props.duration seconds; drawers, sliding doors.
// See moving.ts for blocking and events. Persists `open`.
import { defineScript } from 'threefold/runtime';
import * as m from './moving';

export default defineScript<m.MoveProps, m.MoveState>({
  persist: ['open'],
  init: (self) => m.init(self, 'slider'),
  onLoad: (self) => m.onLoad(self, 'slider'),
  onUse: (self) => m.use(self),
  update: (self, dt) => m.update(self, 'slider', dt),
});
