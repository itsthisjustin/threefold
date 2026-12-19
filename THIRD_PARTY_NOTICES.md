# Third-party notices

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

The website bundles `site/fonts/geist-latin.woff2` and
`site/fonts/geist-mono-latin.woff2` under the
[SIL Open Font License 1.1](site/fonts/OFL.txt). Keep the license with the
fonts when distributing the site.

## Three.js

Copyright © 2010-2026 three.js authors

The website bundles Three.js r187 in `site/vendor/three.core.js` and
`site/vendor/three.module.js`. The [MIT license](site/vendor/three.LICENSE)
accompanies both files.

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

## Marked

[Marked](https://github.com/markedjs/marked) converts the SDK guides to HTML
during the website build. The parser stays in the development toolchain.
Copyright © 2018+ MarkedJS and © 2011–2018 Christopher Jeffrey.
See its [license and bundled notices](https://github.com/markedjs/marked/blob/v18.4.2/LICENSE).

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
