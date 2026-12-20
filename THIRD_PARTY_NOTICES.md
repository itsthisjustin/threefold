# Third-party notices

## WeedsJS

[WeedsJS](https://github.com/maxliebscher/WeedsJS) by maxliebscher,
[MIT](https://github.com/maxliebscher/WeedsJS/blob/61e8996336a2bcd4471cc1c79b4be88d381d1bb6/LICENSE).
Studio and `threefold/generators/weeds` use the upstream geometry, species
catalog and texture masks at revision `61e8996`. The SDK converts these to
ordinary Three.js materials for export and Defold.

```text
MIT License

Copyright (c) 2026 maxliebscher

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Silverscreen

[Silverscreen](https://github.com/gokayfem/silverscreen) is by Gökay Aydoğan
(@gokayfem). Studio loads the original engine and scenes on demand from
[the author's site](https://gokayfem.github.io/silverscreen/). The Studio
bundle contains the integration only. See the project's
[third-party notices](https://github.com/gokayfem/silverscreen/tree/main/licenses).

The optional local importer reads [revision 276bd9c](https://github.com/gokayfem/silverscreen/tree/276bd9c2fb7b8c3c2cb52f57c4482f10ab22a9e6)
and preserves the upstream notices in `.cache/silverscreen-port/`, including
the Ultra Water and ProcThreeTree notices. Defold builds of this scene embed
adapted shaders and assets. This revision has no project-wide license file.
Confirm permission with the author before redistributing those builds.

## Geist and Geist Mono

Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git)

The local Studio and Arcade use Geist and Geist Mono under the
[SIL Open Font License 1.1](packages/preview/browser/fonts/OFL.txt).
Keep the license with the fonts when distributing them.

## Three.js

Copyright © 2010-2026 three.js authors

The SDK depends on [Three.js](https://github.com/mrdoob/three.js/blob/r187/LICENSE)
under the MIT license. Keep its license with redistributed builds.

## EZ Tree and Three Piñata

Daniel Greenheck created the procedural tree and fracture libraries used by Studio.

| Project and source | Dependency | Copyright and license |
|---|---|---|
| [EZ Tree](https://github.com/dgreenheck/ez-tree) | [@dgreenheck/ez-tree 1.1.0](https://www.npmjs.com/package/@dgreenheck/ez-tree/v/1.1.0) | © 2024 Daniel Greenheck · [MIT](https://github.com/dgreenheck/ez-tree/blob/89083a033a354856acae05f8856bf37c6ebcfa9b/LICENSE) |
| [Three Piñata](https://github.com/dgreenheck/three-pinata) | [@dgreenheck/three-pinata 2.0.1](https://www.npmjs.com/package/@dgreenheck/three-pinata/v/2.0.1) | © 2023 Daniel Greenheck · [MIT](https://github.com/dgreenheck/three-pinata/blob/f3a218ec75aa7b6afa4ab1835dfa92989a489223/lib/LICENSE) |

Local authoring uses the installed npm packages. Public Studio loads the same
versioned modules from jsDelivr. The SDK provides adapters for offline texture
loading, seasonal foliage, local fragment pivots and animation. Keep the upstream
copyright and permission notices with copies of the software.

The [bark sources credited by EZ Tree](https://github.com/dgreenheck/ez-tree/blob/89083a033a354856acae05f8856bf37c6ebcfa9b/src/lib/assets/bark/README.md)
include CC0 textures from TextureCan ([birch](https://www.texturecan.com/details/221/),
[pine](https://www.texturecan.com/details/588/)) and Poly Haven
([oak](https://polyhaven.com/a/bark_brown_02), [willow](https://polyhaven.com/a/bark_willow_02)).

Both projects were found through the [EZ Tree](https://threejsroadmap.com/assets/ez-tree) and [Three Piñata](https://threejsroadmap.com/assets/three-pinata) listings on Three.js Roadmap.

## Mulberry32

The [seeded random number generator](packages/authoring/rng.mjs) uses
[Tommy Ettinger’s Mulberry32 algorithm](https://gist.github.com/tommyettinger/46a874533244883189143505d203312c)
and follows [bryc’s JavaScript implementation](https://github.com/bryc/code/blob/master/jshash/PRNGs.md#mulberry32).
Ettinger dedicated the original implementation to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
bryc also identifies the JavaScript implementation as public domain.

## AstrobotanyJS (optional greenhouse example)

[AstrobotanyJS](https://github.com/AdamJSturrock/AstrobotanyJS), copyright
2026 Adam Sturrock, is an optional authoring dependency of
`examples/astrobotany`. Its [MIT license](https://github.com/AdamJSturrock/AstrobotanyJS/blob/2f7af18d8e933736c6fd6f47732aaa10f54c7687/LICENSE)
and [third-party notices](https://github.com/AdamJSturrock/AstrobotanyJS/blob/2f7af18d8e933736c6fd6f47732aaa10f54c7687/THIRD_PARTY.md)
cover the library and its use of ProcThreeTree (MIT, copyright 2026
SamG-Coder and contributors). Retain those files when redistributing the
library. The ThreeFold adapter reads the mesh data in a separate module.
