# Greenhouse

An optional ThreeFold example using [AstrobotanyJS](https://github.com/AdamJSturrock/AstrobotanyJS). Complete the [SDK setup](../../docs/getting-started.md) first. In this directory run `npm ci`, then `npm test` and `npm run tour`.

Use `npm run studio` to explore plant families and seeds in Three.js. Use `npm run play` to run Defold and regrow the specimen with G, a click, a tap or the bottom controller button. Set the growth duration with `npm run play -- --set growth=3.5`. The TypeScript script responds to a bloom marker and returns to the looping sway clip when growth finishes. For a static comparison run `npx threefold compare greenhouse.js --tour poses`.

See the [adapter guide](../../docs/generators.md#optional-astrobotanyjs-integration) for code and material limits and the [third-party notices](../../THIRD_PARTY_NOTICES.md) for attribution.
