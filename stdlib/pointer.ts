/** Logical game coordinates (origin at the bottom left). Contact IDs stay
 * stable for one gesture. Use frame.touch to distinguish the mouse. */
export type Contact = {
  id: number; x: number; y: number; dx: number; dy: number;
  pressed: boolean; released: boolean;
};
export type PointerFrame = { touch: boolean; contacts: Contact[] };

/** Feed the bound mouse button and MULTI touch actions to push() in
 * onInput. Read once per update. Defold can also emit a mouse action for
 * the first finger, in either order. Prefer the real contacts, which
 * preserve taps even when both edges occur between two rendered frames. */
export function pointerInput() {
  let pending: PointerFrame | undefined;
  function clear() { pending = undefined; }
  return {
    push(action: go.input_message) {
      if (action.touch) {
        if (action.touch.length > 0) pending = { touch: true, contacts: action.touch };
      } else if (!pending?.touch && action.x !== undefined && action.y !== undefined) {
        pending = { touch: false, contacts: [{
          id: 0, x: action.x, y: action.y, dx: action.dx ?? 0, dy: action.dy ?? 0,
          pressed: action.pressed === true, released: action.released === true,
        }] };
      }
    },
    read(): PointerFrame | undefined {
      const frame = pending;
      clear();
      return frame;
    },
    clear,
  };
}
