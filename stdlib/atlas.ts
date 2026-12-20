/** Normalized tile dimensions for an atlas padded on the right and bottom. */
export type AtlasCell = { u: number; v: number };

// Frame indices run left to right from the top row. Texture coordinates
// have their origin at the lower left. Shared by Three.js and gameplay.
export function atlasFrame(
  columns: number,
  rows: number,
  index: number,
  authored?: number,
  cell?: AtlasCell
) {
  if (!(columns > 0 && columns % 1 === 0 && rows > 0 && rows % 1 === 0))
    throw new Error('An atlas requires positive integer dimensions');
  const count = columns * rows;
  if (
    !(index >= 0 && index < count && index % 1 === 0) ||
    (authored !== undefined && !(authored >= 0 && authored < count && authored % 1 === 0))
  )
    throw new Error('Frame index outside the atlas');
  const scaleX = cell?.u ?? 1 / columns;
  const scaleY = cell?.v ?? 1 / rows;
  if (cell && !(scaleX > 0 && scaleY > 0 && scaleX <= 1 / columns && scaleY <= 1 / rows))
    throw new Error('Atlas cells must fit the texture');
  const u = (index % columns) * scaleX;
  const row = Math.floor(index / columns);
  if (authored === undefined) return { scaleX, scaleY, u, v: 1 - (row + 1) * scaleY };
  // The compiler already baked the initial frame into the mesh UVs.
  return {
    scaleX: 1,
    scaleY: 1,
    u: u - (authored % columns) * scaleX,
    v: (Math.floor(authored / columns) - row) * scaleY,
  };
}

/** Sample a horizontal sequence that can wrap across rows of an atlas.
 * Phase is progress through one cycle. Loops can follow elapsed time or
 * distance, including backwards. One-shot animations hold the last pose. */
export type FrameRange = { first: number; count: number };
export function clipFrame(range: FrameRange, phase: number, loop = false) {
  if (!(range.first >= 0 && range.first % 1 === 0 && range.count > 0 && range.count % 1 === 0))
    throw new Error('A clip requires a nonnegative first frame and a positive integer count');
  if (!Number.isFinite(phase)) throw new Error('Clip phase must be finite');
  const progress = loop ? phase - Math.floor(phase) : Math.min(1, Math.max(0, phase));
  return range.first + Math.min(range.count - 1, Math.floor(progress * range.count));
}

/** Set one Defold mesh component. Cache the url from meshes(self) at init.
 * Pass the authored frame when the source geometry already selects a tile. */
export function setFrame(
  mesh: url,
  columns: number,
  rows: number,
  index: number,
  authored?: number,
  cell?: AtlasCell
) {
  const t = atlasFrame(columns, rows, index, authored, cell);
  go.set(mesh, 'uv_transform', vmath.vector4(t.scaleX, t.scaleY, t.u, t.v));
}
