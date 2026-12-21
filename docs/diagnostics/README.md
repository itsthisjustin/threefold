# Diagnostic recipes

One symptom per recipe. Each says what to run, what to look at, and the
smallest change that tells causes apart. Change one variable per run.

## The browser and Defold images disagree

1. `bin/threefold compare <scene>` and open `artifacts/<id>/comparison.html`
   (slider, difference image, statistics). Agreement of a few percent mean
   difference is normal; Defold is the reference.
2. Isolate with the calibration fixtures, one at a time:
   - `tests/fixtures/white_box.js`: sun and sky only. A difference here is
     lighting or tone mapping.
   - `tests/fixtures/point_light_calibration.js`: point-light falloff.
   - `tests/fixtures/texture_export.js`: textures authored on Three.js
     materials (orientation arrow, DataTexture L, 2×2 repeat,
     roughness/metal halves).
   - `tests/fixtures/ao.js` checks local ambient occlusion.
   - `tests/fixtures/shadow_depth.js` checks shadow depth.
   - `tests/fixtures/thin.js` compares points, lines and sprites with converted geometry.
3. Fixed this way so far:
   - phantom point lights in the shader;
   - the sun colour not converted to linear;
   - the browser's sky/ground environment upside down;
   - the browser casting no sun shadow when the source didn't set `castShadow`.

## A texture is upside down, mirrored or the wrong colour

- Run `validate`; texture problems are diagnostics with code `texture`:
  clamp wrap, unsupported maps or missing files.
- Orientation: render `tests/fixtures/texture_export.js --views front`.
  Red should be top-left, the arrow should point up, and the DataTexture's L
  should sit bottom-left.
- Colour: albedo is exported as sRGB; DataTexture data tagged linear is
  converted. A normal map tagged sRGB is a warning; normals are raw.
- Roughness and metalness: ORM bakes the material's factors into the map
  (R = AO, G = roughness, B = metalness).

## Bricks or tiles sideways, stretched, tiny

- Set `userData.threefold.uv` on the material: `'world'` for brick, tile,
  plaster and other building surfaces, `'box'` for meter UVs along each piece.
  With either, the texture's `repeat` is per meter.

## White or black single pixels along normal-map detail

The shading arithmetic blew up, not aliasing: these are hard, pure-white or
black pixels in Defold only, along steep normal-map edges (plaster cracks,
wood grain), where the mapped normal turns edge-on to the viewer and `n·v`
reaches 0.

- Fixed on 2026-12-16: the specular term divided by `4·n·v·n·l + 1e-7`, and
  `1e-7` is zero at mediump. The shader now computes the height-correlated
  Smith visibility term directly with a safe epsilon, saturates its dot
  products, and asks for `highp`.
- If it comes back, look for divisions by dot products in
  `main/shaders/threefold.fp`.
- To tell it apart from real specular aliasing, zoom in and compare with the
  browser at the same view. Aliasing is broad and shimmers with the view;
  this is single saturated pixels.

## `use` hits nothing, or the wrong object

- The failed step's result lists what the ray hit.
- `bin/threefold inspect <scene>` lists interaction boxes.
- Static world geometry occludes. The colliders of moving parts don't.
  A collectible inside a container is only reachable if the container is the
  first thing hit (an open drawer).
- `look: { object }` aims at a face that is turned towards the player and
  actually visible (checked with the game's own pick).

## A tour passes but the behaviour is wrong

The tour can't fail. Break the behaviour on purpose (remove the `solid`,
disable blocking, comment out the occlusion rule) and run it again; it must
fail. Assert outcomes (`inventory`, `objects`, `counts`, ordered `events`),
not only that the steps ran.

## A replay diverges

- `first divergence at frame N` names the trace sample and what differs.
- `note: the content changed since the recording` means the fingerprint
  changed, so the difference may be real.
- Without a content change: the game must not depend on wall-clock time in
  frame-locked runs (`state.fixed_dt`). Anything reading `socket.gettime()`
  or `os.clock()` for gameplay breaks replays.
- Mouse look ignores the first movement and jumps of more than 200 px, because
  that's the pointer entering the canvas.

## The build is stale, damaged or not what you think

- `--no-build` refuses a bundle built from other resources.
- `bin/threefold verify-resources [scene]` checks every compiled and bundled
  file against its SHA-256 manifest and names missing, truncated, corrupted,
  mismatched and unlisted files.
- `bin/threefold verify-geometry <scene>` checks that batching is lossless,
  triangle by triangle, and that the `.buffer` files decode back to the
  batches.

## Frame times

`replay` reports presented-frame timing (median, p95, p99, max, hitches with
their game frame). Headless SwiftShader timings vary with the scene, machine, and load. Compare revisions on the same machine and measure release performance on target hardware.
