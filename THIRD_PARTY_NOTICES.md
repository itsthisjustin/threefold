# Third-party notices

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
