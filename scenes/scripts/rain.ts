import { clock, defineScript, meshes } from 'threefold/runtime';

let pane:url;
export default defineScript({
  init(self) { pane=meshes(self)[0].url; },
  update() {
    // One scrolling wet-glass texture, independent of the static yard.
    go.set(pane,'uv_transform',vmath.vector4(1,1,0,(clock()*.22)%1));
  },
});
