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

Start at the municipal depot desk. Move with WASD, look with the mouse and press **F** for the chest light. Aim at the CRT and press **E** to read the work order. Note the station and frequency. Press **E** again to step back, or **F** to put the screen on standby.

Open the upper right drawer and take the fuse. Use the radio to install it. Tune with **A/D** or the mouse wheel, call with **E** and leave the receiver with **F**. Return to the CRT to file your report. Try a different seed for another assignment.

On a touchscreen, tap the CRT to reveal the controls. Tap **Back** to leave the screen. Drag to look around, move with the left stick and tap objects to use them. Step back to give the drawer room to open. At the radio, tap the printed frequency, then **Call**. See the [touch walkthrough](starters.md#bellwether).

These commands work from the SDK checkout.

```bash
bin/threefold render starter.bellwether --views night,desk,receiver
bin/threefold tour scenes/quickstart_bellwether.js --tour all
bin/threefold play scenes/quickstart_bellwether.js
```

Open the printed local URL to play the Defold build. Stop the server with Ctrl-C. The workshop is a standalone excerpt from Bellwether with procedural materials. The full game’s bodycam post-processing, HUD and investigation systems stay in the game.

## 3. Choose a quickstart

Run `threefold list quickstarts --json` for the installed choices and controls. Use a new directory per game. For a visual starting point, open [Studio](generators.md) with `threefold studio deck` and copy the command for your variation.

| Quickstart | What you can play |
|---|---|
| `bellwether` (default) | Read a work order in the depot, restore the radio and file a report. See the [walkthrough](#2-try-bellwether). |
| `skate` | After Hours. Swipe up for an ollie, left for a kickflip, right for a heelflip or down for a shove-it. Tap when prompted to catch the board. Land all four tricks, then tap to start a seeded line. Land the four called tricks in order. Mouse drags or arrow keys and Space also work. During practice, hold left and flick a second finger up on the right for a bonus 360 flip, or press V. |
| `sidescroller` | Pixel Vale. Move with A/D or arrows. Jump with W, Up or Space, hold E or the mouse to attack and press Shift to dash. Clear both banks to open the seal. The default encounter has nine enemies. Tap to reveal the movement and action buttons. |
| `wave_shooter` | Last Stop. Move with WASD or arrows. Click or tap to aim and shoot. Hold E or Space to target the nearest exposed zombie. Dodge with Shift, reload with R and collect supplies between two waves. Touch controls include a movement stick, Dodge, Reload and Fire. |
| `railway` | Orchard Line. Tap the rocks or hold X to dig. Select the mill with A or the market with D. Space starts or brakes. Press C to ride or return to the map. Press W at the bridge for a star. Deliver three loads. The on-screen controls also work by touch. |
| `room` | The original lamp and hinged crate starter. |

After Hours adapts to portrait and landscape. The other games use a landscape canvas. To play from a phone on the same trusted Wi-Fi, use `npm run play -- --host <your-computer-LAN-IP> --port 8080` and open the printed address on your phone. Without `--host`, the game stays on localhost. The original seven-tour regression scene is still available at `scenes/room.js` in the SDK.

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

Use **F** to restart the four arcade games. Bellwether uses **F** for its light and inspection controls. See [starter games](starters.md) for the project files, parameters and tours.

The project links to this SDK checkout. Keep it in place. Edit the scene and tours in `scenes/main.js` and the gameplay in `scenes/scripts/` (`scripts/` for the legacy room). If you pass `--set` during init, the recipe is in `scenes/main.js` and the scene is in `scenes/starter.js`. The generated `AGENTS.md` includes the controls, and the project includes `CLAUDE.md` and the ThreeFold skill.

Use `npm run studio` to change parameters and save variations. Use `npm run preview` to inspect the Three.js artwork. TypeScript gameplay runs in Defold through `npm run play` or `npm run tour`. Rebuild after editing by restarting the play command.

## Next steps

- [Build a generated scene](generators.md) or try the optional AstrobotanyJS greenhouse.
- Learn how coding agents work with ThreeFold in the [Agent Guide](agent-guide.md).
- Explore scene construction, materials, lights, glTF, rigs, and sound in the [Authoring Guide](authoring.md).
- Write custom gameplay in TypeScript with the [Scripting Guide](scripting.md).
- Prove visual fidelity and gameplay behaviour with the [Verification Guide](verification.md).
