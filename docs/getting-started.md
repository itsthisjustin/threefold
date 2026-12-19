# Getting Started

ThreeFold translates **Three.js** scenes and **TypeScript** gameplay scripts into native **Defold** games, then builds, renders, and playtests them from the command line.

## Prerequisites

- **Node.js 23.6+** (ThreeFold runs modern ESM and TypeScript sources directly).
- **Java 25+** for Defold's builder (`bob.jar`). If the Defold editor is installed in `/Applications/Defold.app`, ThreeFold automatically uses its bundled JDK. Otherwise install a JDK 25 (such as Eclipse Temurin) and put `java` on `PATH` or set `JAVA=/path/to/java`.
- **OS:** Developed and verified on macOS (Apple Silicon). The HTML5 build and headless Chromium capture path should work on Linux but is currently untested.

## 1. Install ThreeFold once

Clone the repository and install its toolchain dependencies:

```bash
git clone https://github.com/itsthisjustin/threefold.git
cd threefold
npm install                              # three, playwright-core, TypeScriptToLua, Defold types
npx playwright-core install chromium     # headless Chromium for HTML5 renders and tours
tools/fetch-bob.sh                       # pinned, SHA-256 verified Defold bob.jar
bin/threefold doctor                     # every check must print [ok]
bin/threefold test                       # verify the test suite passes
```

The examples below that use the bare `threefold` command assume you have put the SDK on your `PATH` with this command.

```bash
npm link
```

## 2. Try Bellwether

Start at the municipal depot desk. Press **E** to power the CRT off and on, move with WASD, look with the mouse and press **F** for the chest light. These commands work in the SDK checkout.

```bash
bin/threefold render scenes/quickstart_bellwether.js --views desk,bench,workshop
bin/threefold tour scenes/quickstart_bellwether.js --tour all
bin/threefold play scenes/quickstart_bellwether.js
```

Open the printed local URL to play the Defold build. Stop the server with Ctrl-C. The workshop is a standalone excerpt from Bellwether with procedural materials. The full game’s bodycam post-processing, HUD and investigation systems stay in the game.

## 3. Choose a quickstart

Run `threefold list quickstarts` for the installed choices. Use a new directory per game.

| Quickstart | What you can play |
|---|---|
| `bellwether` (default) | Explore the depot desk and switch the terminal on and off. |
| `skate` | After Hours. Swipe up for an ollie, left for a kickflip, right for a heelflip or down for a shove-it. Tap when prompted to catch the board. Land all four tricks, then tap to replay. Mouse drags and clicks also work. |
| `sidescroller` | Pixel Vale. Use A/D to move, W to jump and E to strike. Defeat all seven enemies. |
| `wave_shooter` | Last Stop. Move with WASD and press E to fire at the nearest zombie. Survive one wave. |
| `room` | The original lamp and hinged crate starter. |

Play After Hours in landscape on a touchscreen or with a mouse. To play from a phone on the same trusted Wi-Fi, use `npm run play -- --host <your-computer-LAN-IP> --port 8080` and open the printed address on your phone. Without `--host`, the game stays on localhost. Press F to restart the platformer or shooter. The original seven-tour regression scene is still available at `scenes/room.js` in the SDK.

```bash
threefold init ~/my-game                       # Bellwether
# Or choose another starter, e.g. threefold init ~/my-game --quickstart skate
cd ~/my-game
npm install
npm run doctor
npm run build
npm run render
npm run tour
npm run play
```

The native release goes to `dist/current`. Run `npm run build -- --target html5` for a web bundle in `dist/html5`. See [project configuration](components.md) for TypeScript entry points and assets.

The project links to this SDK checkout. Keep it in place. Edit the scene and tours in `scenes/main.js` and the gameplay in `scenes/scripts/` (`scripts/` for the legacy room). The generated `AGENTS.md` includes the controls, and the project includes `CLAUDE.md` and the ThreeFold skill.

Use `npm run preview` to inspect the Three.js artwork. TypeScript gameplay runs in Defold through `npm run play` or `npm run tour`. Rebuild after editing by restarting the play command.

## Next steps

- Learn how coding agents work with ThreeFold in the [Agent Guide](agent-guide.md).
- Explore scene construction, materials, lights, glTF, rigs, and sound in the [Authoring Guide](authoring.md).
- Write custom gameplay in TypeScript with the [Scripting Guide](scripting.md).
- Prove visual fidelity and gameplay behaviour with the [Verification Guide](verification.md).
