# Getting Started

ThreeFold translates **Three.js** scenes and **TypeScript** gameplay scripts into native **Defold** games, then builds, renders, and playtests them from the command line.

## 1. Install ThreeFold once

### Install from the terminal

Use Node.js 23.6+ with npm and Java 25+. On Apple silicon, **Help → Game Tools…** in [ThreeFold Editor](https://threefold.build/#editor) supplies Java and the builder. The CLI also supports a JDK on your PATH or `JAVA=/path/to/java`.

```bash
npm install -g https://threefold.build/downloads/threefold.tgz
threefold setup
threefold doctor
```

Setup reuses the editor’s tools when available. Otherwise it downloads Defold’s pinned builder, verifies its SHA-256 and caches it in your account. It installs the matching Chromium for screenshots and tours. Use `threefold setup --no-browser` for compilation only. In that case the browser check may still fail.

If npm cannot write to its global directory, choose a prefix in your home directory. For example, on macOS or Linux, run `npm install -g --prefix "$HOME/.local" https://threefold.build/downloads/threefold.tgz` and add `$HOME/.local/bin` to your PATH.

### Install with a coding agent

[Copy the install prompt](https://threefold.build/#agents) and paste it into Codex, Claude Code, Antigravity or another agent with terminal access. Your agent checks existing tools, installs the CLI if needed and reports anything missing. You can also [read the prompt as plain text](https://threefold.build/install.txt).

## 2. Try Bellwether

Start at the municipal depot desk. Move with WASD, look with the mouse and press **F** for the chest light. Aim at the CRT and press **E** to read the work order. Note the station and frequency. Press **E** again to step back, or **F** to put the screen on standby.

Open the upper right drawer and take the fuse. Use the radio to install it. Tune with **A/D** or the mouse wheel, call with **E** and leave the receiver with **F**. Return to the CRT to file your report. Try a different seed for another assignment.

On a touchscreen, tap the CRT to read the dispatch. Tap **Back** to leave the screen. Drag to look around, move with the left stick and tap objects to use them. Step back to give the drawer room to open. At the radio, tap the printed frequency, then **Call**. See the [touch walkthrough](starters.md#bellwether).

Run these commands in a folder where you want to save the screenshots and test results.

```bash
threefold render starter.bellwether --views night,desk,receiver
threefold tour starter.bellwether --tour all
threefold play starter.bellwether
```

Open the printed local URL to play the Defold build. Stop the server with Ctrl-C. The workshop is a standalone excerpt from Bellwether with procedural materials. The full game’s bodycam post-processing, HUD and investigation systems stay in the game.

## 3. Choose a quickstart

Run `threefold list quickstarts --json` for the installed choices and controls. Use a new directory per game. For a visual starting point, open [Studio](generators.md) with `threefold studio deck` and copy the command for your variation.

| Quickstart | What you can play |
|---|---|
| `bellwether` (default) | Read a work order in the depot, restore the radio and file a report. See the [walkthrough](#2-try-bellwether). |
| `skate` | [After Hours](starters.md#after-hours). Ride a rooftop park for 90 seconds. Use WASD to steer and change speed, Space to jump, J/K/L/V for tricks, E to grind and Shift to manual. A controller and touch controls work too. Press P to pause or F to restart. |
| `sidescroller` | Pixel Vale. Move with A/D or arrows. Jump with W, Up or Space, hold E or the mouse to attack and press Shift to dash. Clear both banks to open the seal. The default encounter has nine enemies. On touchscreens, move with your left thumb and attack with your right. |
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

The installed CLI pins an SDK download in the game’s `package.json`. If you use a source checkout for SDK development, games created with its `bin/threefold` link to that checkout instead. Edit the scene and tours in `scenes/main.js` and the gameplay in `scenes/scripts/` (`scripts/` for the legacy room). If you pass `--set` during init, the recipe is in `scenes/main.js` and the scene is in `scenes/starter.js`. The generated `AGENTS.md` includes the controls, and the project includes `CLAUDE.md` and the ThreeFold skill.

Use `npm run studio` to change parameters and save variations. Use `npm run preview` to inspect the Three.js artwork. TypeScript gameplay runs in Defold through `npm run play` or `npm run tour`. Rebuild after editing by restarting the play command.

## Update a game

The CLI and SDK ship together. Inside your game, run `threefold update --check` to see the installed, pinned and published versions. Run `threefold update` to update the game. Commit `package.json` and `package-lock.json` together.

Run `threefold update --global` to update the standalone installation for new games. Existing games keep their pins. For CLI versions before 0.1.2, repeat the global npm install command above once. See [CLI updates](cli.md#update-the-cli-and-sdk) for linked SDKs and editor installations.

## Next steps

- [Build a generated scene](generators.md) or try the optional AstrobotanyJS greenhouse.
- Learn how coding agents work with ThreeFold in the [Agent Guide](agent-guide.md).
- Explore scene construction, materials, lights, glTF, rigs, and sound in the [Authoring Guide](authoring.md).
- Write custom gameplay in TypeScript with the [Scripting Guide](scripting.md).
- Prove visual fidelity and gameplay behaviour with the [Verification Guide](verification.md).
