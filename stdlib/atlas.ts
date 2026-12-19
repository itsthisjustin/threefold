// Frame indices run left to right from the top row. Texture coordinates
// have their origin at the lower left. Shared by Three.js and gameplay.
export function atlasFrame(columns: number, rows: number, index: number, authored?: number) {
  if (!(columns > 0 && columns % 1 === 0 && rows > 0 && rows % 1 === 0))
    throw new Error('An atlas requires positive integer dimensions');
  const count = columns * rows;
  if (!(index >= 0 && index < count && index % 1 === 0) ||
      (authored !== undefined && !(authored >= 0 && authored < count && authored % 1 === 0)))
    throw new Error('Frame index outside the atlas');
  const u = (index % columns) / columns;
  const v = (rows - 1 - Math.floor(index / columns)) / rows;
  if (authored === undefined) return { scaleX: 1/columns, scaleY: 1/rows, u, v };
  // The compiler already baked the initial frame into the mesh UVs.
  return { scaleX: 1, scaleY: 1, u: u - (authored % columns) / columns,
    v: (Math.floor(authored / columns) - Math.floor(index / columns)) / rows };
}

/** Set one Defold mesh component. Cache the url from meshes(self) at init.
 * Pass the authored frame when the source geometry already selects a tile. */
export function setFrame(mesh: url, columns: number, rows: number, index: number, authored?: number) {
  const t = atlasFrame(columns, rows, index, authored);
  go.set(mesh, 'uv_transform', vmath.vector4(t.scaleX, t.scaleY, t.u, t.v));
}
