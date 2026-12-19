# Perspective post-processing for Defold

Copy this directory to `/stdlib/postfx` in a Defold project. Add one full-screen triangle to the main collection. Use an identity transform.

```text
instances { id: "postfx" prototype: "/stdlib/postfx/screen.go" }
```

Register the two intermediate materials in the project's `.render` file.

```text
materials { name: "postfx_ambient" material: "/stdlib/postfx/ambient.material" }
materials { name: "postfx_glow" material: "/stdlib/postfx/glow.material" }
```

In the render script, import the module and create the pipeline once inside init.

```lua
local fx = require "stdlib.postfx.pipeline"
-- Inside init(self)
self.fx = fx.new({scale=1.25})
```

Call `begin` after the shadow pass in place of selecting the backbuffer and setting its viewport. Pass positive pixel dimensions. Clear the offscreen scene's color and depth with depth writes enabled, draw the world as usual, then call `finish` before the GUI.

```lua
fx.begin(self.fx, w, h)
-- Clear and draw the world using a perspective projection.
-- Unbind shadow or lighting textures here.
fx.finish(self.fx, near, far, vertical_fov_in_radians, vmath.length(eye - target))
-- Restore the GUI view, projection and blending, then draw the GUI.
```

The pipeline assumes display-encoded color and standard perspective depth. It approximates linear color by squaring the input. The final composite selects the default framebuffer and window viewport, disables culling, depth testing, blending and depth writes, and leaves the view and projection unchanged. Clear stencil separately before using stencil in the GUI.

| Option | Default | Meaning |
| --- | ---: | --- |
| scale | 1 | Offscreen resolution multiplier. Use 1.25 to 1.5 for spatial supersampling. The sampled depth target is single-sampled. |
| radius | 0.55 | Ambient occlusion radius in world units, capped at 56 source pixels |
| ao | 2 | Occlusion gain. Zero disables occlusion. |
| blur | 6 | Maximum lens blur radius in pixels at 720p. Zero disables depth of field. |
| bloom | 0.22 | Soft highlight glow gain |
| grade | 1 | Filmic color mix from 0 to 1, including corner falloff |

Ambient occlusion reconstructs view positions and normals from nearest depth samples. The gather rejects unrelated surfaces by distance, and the filter weights by depth. Keep focus near the subject as the camera moves. Far occlusion fades between 1.15 and 1.65 times the focus distance to avoid outlining fogged silhouettes. Depth of field also rejects unrelated surfaces. Transparent effects without depth writes inherit the background's focus.

For selective focus, define `THREEFOLD_LENS_ALPHA` after the version line
in your copy of `finish.fp`. The composite then multiplies the blur radius
by the alpha channel of the scene target. Clear alpha to one. In an opaque
pass with blending disabled, output zero alpha for sharp details such as
world markers and one for normal scenery. Lighting, occlusion, grading and
depth tests still apply. Blended passes can change the stored mask.

Tested with Defold 1.14.2 on Metal and WebGL 2. Orthographic and reversed-depth cameras need different depth reconstruction.
