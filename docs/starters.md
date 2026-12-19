# Starter games

Try a game in Defold, keep the parts you like and change the scene in Three.js. All five examples use TypeScript for gameplay. They share the SDK’s compiler and renderer. Each game owns its controls, objectives and artwork.

## Play a game

After [setup](getting-started.md#1-install-threefold-once), run one of these commands from the SDK checkout. Open the printed URL in a browser. Stop the server with Ctrl-C.

```bash
bin/threefold play starter.bellwether
bin/threefold play starter.railway
bin/threefold play starter.sidescroller
bin/threefold play starter.skate
bin/threefold play starter.wave_shooter
```

For a local menu of all five games, run `npm run arcade` from the checkout. It creates fresh projects, installs dependencies and builds each HTML5 release. The menu and games live in `artifacts/arcade/`. Use `npm run arcade:serve` to reopen the built copies or `npm run arcade:build` to rebuild without serving. Open the printed URL to play. The public website and Studio use separate builds.

After building, `npm run arcade:check` tests the menu, keyboard input, full-screen focus, touch gestures and saved progress on return. Run `npm run arcade:tours` for the full walkthroughs. Both commands exercise the built games in Chromium and save results to `artifacts/arcade-check/`.

To share the games, archive the entire `artifacts/arcade/` folder, including `README.txt` and the credits. You can [test an extracted copy](verification.md#testing-a-shared-arcade) before sending it.

To make your own copy, run `threefold init my-game --quickstart railway --set season=harvest`, then `cd my-game` and `npm install`. Use `npm run studio` to inspect the scene in Three.js. Use `npm run play` for Defold gameplay, `npm run tour` for the included checks, and `npm run build -- --target html5` for a web release. Serve the output over HTTP.

## Playing with a controller

Choose a game and open **Controller guide** under the canvas. Press a button to connect in a browser with standard gamepad support. The table uses positions on the four-button cluster at the right of the controller.

| Game | Sticks and D-pad | Face buttons | Other controls |
|---|---|---|---|
| Bellwether | Walk with the left stick, look with the right and tune with D-pad left or right. | Bottom interacts or calls. Right toggles the chest light or exits inspection. | Hold the left shoulder to run. |
| Orchard Line | D-pad left selects the mill, right selects the market and up sounds the whistle. | Hold left to dig. Bottom starts or brakes, top switches cameras and right restarts. | Disconnecting releases the dig control. |
| Pixel Vale | Move with the left stick or D-pad. | Bottom jumps, left strikes, right dashes and top restarts. | Start pauses or resumes. |
| After Hours | Use the D-pad in the direction of a flick. | Bottom catches or starts a called line. Top launches a 360 flip. | Back clears the card. |
| Last Stop | Move with the left stick or D-pad. Point the right stick to aim and fire at exposed enemies. | Bottom fires at the closest exposed target, left reloads, right dodges and top restarts. | Start pauses or resumes. |

The games switch prompts as you move between keyboard, touch and controller input. [inputMethod](scripting.md#switching-control-prompts) filters idle stick movement and duplicate mouse events. In Bellwether, point at an object to see an action. The terminal and receiver keep their own controls while you inspect them.

Pixel Vale, Last Stop, Bellwether and Orchard Line draw a four-dot diagram for each face button. The colored dot marks the button to press. Disconnecting a controller pauses an active fight. Every game includes a [controller walkthrough](verification.md#testing-controller-input) you can run without a physical controller.

## Bellwether

A work order arrives at the depot during your night shift. Bellwether is the default starter. See the [keyboard controls and walkthrough](getting-started.md#2-try-bellwether) or try it on a touchscreen.

1. Tap the CRT to read the dispatch. Note the frequency.
2. Drag to look down. Pull back on the left stick to give the drawer room to open. Tap the upper right drawer, take the fuse and close the drawer.
3. Move along the bench to the receiver. Tap the printed frequency or use the two tuning buttons, then tap **Call**.
4. Return to the CRT to file the report.

### Inside the depot

- `gen.dispatch` builds the receiver. Change `band`, `channels` and `seed` to change the assignment. Change `casing` or `wear` to alter the housing.
- `scripts/depot.ts` extends the [first-person controller](scripting.md#extending-the-first-person-controller) with a touch stick, drag controls and tap-to-use. `scripts/inspection.ts` switches cameras and gives the inspected object exclusive input. `scripts/terminal.ts` and `scripts/receiver.ts` update the displays. `scripts/tray.ts` and `scripts/fuse.ts` handle access to the part.
- `terminal` checks focus and standby. `noFuse` tests the unpowered radio. `dispatch` follows a complete assignment, including a wrong frequency, mouse wheel tuning and reset. `touch` completes the same job with screen gestures, including a tap on the generated dial.

```bash
threefold tour starter.bellwether --tour dispatch --set seed=612 --set channels=8
threefold tour starter.bellwether --tour touch --set band=depot --set channels=8 --set seed=17
```

## Orchard Line

Deliver three loads of apples. The train returns with its cargo if you take the wrong branch.

1. Hold **X** to clear the track or tap individual columns of rock. Switching away releases the dig control.
2. Choose the mill with **A** or the market with **D**. You can also tap a stop on the map. Change the points before the fork locks.
3. Press **Space** to start or brake. Press **C** to switch between the map and the cab.
4. Press **W** or tap **Horn** at the bridge for a bonus star. The delivery and bonus count when the apples settle in the bin.

The game saves excavations, route changes and deliveries. Reopen it to start the next run from the orchard. Press **F** to clear this seed’s progress.

### Routes and deliveries

- `gen.railway` supplies both paths, stops, scenery, engine and wagon. `spread` changes the branch separation. `season`, `orchard` and `livery` change the art. `seed` affects the terrain, tracks and orders.
- `scripts/railway.ts` samples the route by distance and uses the same camera for drawing and picking. Digging changes the height grid and [rebuilds exposed faces](components.md#editing-mesh-and-texture-resources-at-runtime). `railway/hud.js` draws controls with their own camera projection.
- The wagon’s `unload` clip opens the gate and rolls eight apples into a bin. [`onAnimation`](scripting.md#animation-events) listens for `fruit_settled` to save the delivery and whistle bonus. The train waits for the gate to close before reversing.
- `unload` interrupts the clip and checks that restarting cannot award a load. `landslide` checks a blocked departure, a projected click, digging, braking and a cab switch. `delivery` takes all three loads to the correct destination and checks the bonuses. `diversion` recovers from a wrong stop. `persistence` verifies the edited terrain, route, deliveries, stars and restart across three reloads. The [save key](scripting.md#saving-progress) depends on the seed, so you can repaint the train without losing progress.

```bash
threefold tour starter.railway --tour delivery --set season=spring --set livery=teal --set spread=4.6
```

## Pausing combat

In Pixel Vale and Last Stop, press **P**, press **Start** on a controller or tap the pause icon. Losing window focus or unplugging the controller during play also pauses the round. Tap the middle prompt or press **P** or **Start** to resume. **F** restarts even while paused.

Each game’s `pause` tour checks movement, input and [sound output](verification.md#checking-sound-and-silence) while paused. Pixel Vale stops in midair. Last Stop stops partway through a reload. Both use [window events](scripting.md#window-events) and share `scripts/round.ts` for their controls and audio.

## Pixel Vale

Fight diving bats, charging hounds and armored guards. Clear both banks and cross the gap to reach the seal.

- **Move** with **A/D** or the arrow keys. **W**, **Up** or **Space** jumps.
- **Strike** by holding **E** or the mouse button. Press **Shift** to dash.
- **On touchscreens**, tap to show the controls. Move with your left thumb and use your right to jump, strike or dash.
- **Restart** with **F**, or tap to replay after a win or loss.

### Sprites and combat

- `gen.sprites` paints the character sheet. Try `scarf`, `armor`, `trail` and `blade`. Blade length affects reach. `foes` ranges from 7 to 12 and `gap` from 48 to 92.
- `showcase_sidescroller.js` draws the stage. `scripts/sidescroller.ts` changes poses using [atlas frames](scripting.md#sprite-atlases) and updates collisions.
- `jump` checks movement and attack controls. `crossing` clears both sides and reaches the exit. `fall` and `ambush` cover defeat and restart. `touch` clears the whole stage with two contacts and checks dash direction after restarting.

```bash
threefold tour starter.sidescroller --tour crossing --set foes=12 --set gap=92 --set blade=20
```

## After Hours

Flick the board, then tap as the deck levels out. Land all four tricks and tap to begin a called line. Match the four calls in order.

- **Flick up** for an ollie, **left** for a kickflip, **right** for a heelflip and **down** for a shove-it.
- **For a 360 flip**, hold the left side of the board with one finger during practice. Place a second finger on the right, flick it upward and release it first. Lift your other finger and tap to catch. This earns a bonus stamp.
- **On desktop**, drag and click with the mouse or use the arrow keys to flick and **Space** to catch. Press **V** to launch a 360 flip. **F** restarts.

The game saves your card after a landing. Each seed has its own card. If you close the game mid-flip, you return to the last saved card and the same call in the line.

Rotating the phone or switching away cancels a swipe in progress. The [responsive layout](components.md#responsive-layouts) keeps your stamps. In portrait, the labels below the board show where to hold and flick. Run `threefold tour starter.skate --tour fingerboard --viewport 390x844` to test it.

### The deck and gestures

- `gen.deck` shapes the board and trucks. `gen.skyline` generates the city. Change `printStyle`, `sky`, `density` or `seed`. The seed also selects the trick order.
- `scripts/skate.ts` tracks gestures, airtime, catches and line progress. The `ollie` and `flip` tours exercise touch and timing. `line` completes the sequence. `fingerboard` checks a cancelled two-finger gesture and a successful bonus catch. `persistence` reopens the game during a trick, resumes the called line and checks that a restart clears the card.

```bash
threefold tour starter.skate --tour line --set seed=17 --set printStyle=tide --set sky=midnight
```

## Last Stop

Survive two waves. Use parked cars as cover. Between waves, reach the green supply crate or tap the street to walk there.

- **Move** with **WASD** or the arrow keys. **Shift** dodges.
- **Fire** by clicking or tapping a target. Hold **E** or **Space** for the nearest exposed enemy. Press **R** to reload.
- **On a controller**, move with the left stick and aim and shoot with the right. If a car blocks the shot and the aiming cone contains no other targets, you keep your ammunition.
- **On touchscreens**, tap to reveal the stick and buttons. Steer with your left thumb and hold **Fire** with your right.
- **Restart** with **F**, or tap to replay after a win or loss.

### Cover and targeting

- `gen.street` generates the block. Change `shop`, `time`, `season` or `traffic`. `crowd` sets the size of each wave from 8 to 18.
- `showcase_wave_shooter.js` places the encounter. `scripts/wave_shooter.ts` uses the generated vehicle boxes to test line of sight, keep actors out of cover and steer around cars.
- `aim` checks targeted fire. `cover` exercises movement around a car when traffic is enabled. `survive` clears both waves and collects supplies. `lastStand` checks a miss, defeat and restart. `touch` combines steering with fire and a dodge, then reloads.

```bash
threefold tour starter.wave_shooter --tour survive --set time=night --set crowd=18
```

## Make a change and test it

Run `threefold list quickstarts --json` for installed controls and `threefold list generators` for source IDs. The small `room` starter is also available through `threefold init my-room --quickstart room`.

Change a parameter in [Studio](generators.md) and rerun a matching tour with the same `--set` values. Add an assertion about the behavior you changed. For quick taps, mouse input and multiple fingers, see [pointer handling](scripting.md#mouse-and-touch-together). Use [state-driven steps](verification.md#testing-generated-layouts) to keep the test independent of animation speed. To exercise the desktop bundle with bound actions, add `--target native --native-input actions`. Check device input on hardware separately.
