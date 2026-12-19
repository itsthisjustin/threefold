// threefold:hinge — rotates about props.axis (local) through props.pivot by
// props.angle degrees over props.duration seconds; doors, lids, flaps.
// See moving.ts for blocking and events. Persists `open`.
import { defineScript } from 'threefold/runtime';
import * as m from './moving';

export default defineScript<m.MoveProps, m.MoveState>({
  persist: ['open'],
  init: (self) => m.init(self, 'hinge'),
  onLoad: (self) => m.onLoad(self, 'hinge'),
  onUse: (self) => m.use(self),
  update: (self, dt) => m.update(self, 'hinge', dt),
});
