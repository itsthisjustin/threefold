// The player's inventory (item id -> count), shared by the standard scripts
// (collectible, lock) and importable by a game's own:
//   import { inventory } from 'threefold/stdlib/inventory';
// It is held in the player object's published state (`objects.player.inventory`;
// tours assert it as `inventory`), so it is saved with the player when the scene
// has persistent objects and emptied by reset, like any script state.
// A game without the standard player keeps its items however it likes.
import { object } from 'threefold/runtime';

export const HOLDER = 'player';

function bag(): { [item: string]: number } {
  const p = object<any, { inventory?: { [item: string]: number } }>(HOLDER);
  if (!p) throw `inventory: no '${HOLDER}' object (export const player = { ... } in the scene)`;
  if (!p.state.inventory) p.state.inventory = {};
  return p.state.inventory;
}

export const inventory = {
  /** Add items; returns the new count. */
  add(this: void, item: string, count = 1): number {
    const b = bag();
    b[item] = (b[item] ?? 0) + count;
    return b[item];
  },
  /** Take items if there are enough; false (and nothing taken) otherwise. */
  remove(this: void, item: string, count = 1): boolean {
    const b = bag();
    const have = b[item] ?? 0;
    if (have < count) return false;
    if (have - count > 0) b[item] = have - count; else delete b[item];
    return true;
  },
  count(this: void, item: string): number {
    const p = object<any, { inventory?: { [item: string]: number } }>(HOLDER);
    return p?.state.inventory?.[item] ?? 0;
  },
};
