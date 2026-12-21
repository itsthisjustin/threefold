# Starter games

Try a game in Defold, keep the parts you like and change the scene in Three.js. All five examples use TypeScript for gameplay. They share the SDK’s compiler and renderer. Each game owns its controls, objectives and artwork.

In the SDK checkout, the five games live in `starters/`. Each entry point is
`starters/<id>.js`. The `scenes/` folder holds focused SDK examples
and regression scenes. In a game created with `threefold init`, edit
`scenes/main.js` and its neighboring files.

## Play a game

After [setup](getting-started.md#1-install-threefold-once), run one of these commands in your working folder. Open the printed URL in a browser. Stop the server with Ctrl-C.

```bash
threefold play starter.bellwether
threefold play starter.railway
threefold play starter.sidescroller
threefold play starter.skate
threefold play starter.wave_shooter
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
| After Hours | Steer and change speed with the left stick or D-pad. | Bottom jumps or catches, left kickflips, right shoves and top grinds. | Left bumper does a 360 flip, left trigger a heelflip and right bumper a manual. Start pauses and Back restarts. |
| Last Stop | Move with the left stick or D-pad. Point the right stick to aim and fire at exposed enemies. | Bottom fires at the closest exposed target, left reloads, right dodges and top restarts. | Start pauses or resumes. |

Phones and tablets show touch controls when the game opens. Prompts switch as you move between keyboard, touch and controller input. [inputMethod](scripting.md#switching-control-prompts) filters idle stick movement and duplicate mouse events. In Bellwether, point at an object to see an action. The terminal and receiver keep their own controls while you inspect them.

Pixel Vale, Last Stop, Bellwether and Orchard Line draw a four-dot diagram for each face button. The colored dot marks the button to press. Disconnecting a controller pauses an active fight or skate run. Every game includes a [controller walkthrough](verification.md#testing-controller-input) you can run without a physical controller.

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
- **Strike** with **E** or the mouse button. Hold to chain a cut, a rising slash and a thrust while moving. Press **Shift** to dash.
- **On touchscreens**, move with your left thumb and use your right to jump, strike or dash.
- **Restart** with **F**, or tap to replay after a win or loss. **H** hides or restores the HUD for captures.

### Sprites and combat

- `gen.sprites` paints the character sheet. Try `scarf`, `armor`, `trail` and `blade`. Blade length affects reach. `foes` ranges from 7 to 12 and `gap` from 48 to 92.
- `showcase_sidescroller.js` lays out the stage. `vale/effects.js` animates fire, banners, water, dust and impacts.
- `scripts/valeMotion.ts` times the ranger’s stride, enemy attacks and hit windows. Watch a hound crouch before it springs or a guard brace before a jab.
- `scripts/sidescroller.ts` samples [atlas clips](scripting.md#sprite-atlases), checks collisions and tracks the action with the camera. The `combo` tour checks three consecutive attacks while running and toggles the HUD.
- `jump` checks movement and attack controls. `crossing` clears both sides and reaches the exit. `fall` and `ambush` cover defeat and restart. `touch` clears the whole stage with two contacts and checks dash direction after restarting.

```bash
threefold tour starter.sidescroller --tour crossing --set foes=12 --set gap=92 --set blade=20
```

## After Hours

Ride a board through a rooftop park at sunset. You have 90 seconds from your first move to beat your best score. Steer freely between six banks and seven rails. The board coasts when you let go and carves back into the park at the outer lip.

| Action | Keyboard | Xbox layout | Touch |
|---|---|---|---|
| Steer | A and D or left and right | Left stick or D-pad | Hold either arrow |
| Accelerate or brake | W and S or up and down | Left stick or D-pad up and down | Coast or hold both arrows to brake |
| Ollie or catch | Space | A | Tap or swipe up |
| Kickflip or heelflip | J or K | X or LT | Swipe left or right |
| Shove-it | L | B | Swipe down |
| 360 flip | V | LB | Pin the left side and flick a second finger up on the right |
| Grind | E | Y | Hold Grind near a rail |
| Manual | Hold Shift | Hold RB | Hold Manual |
| Start a called line | G | Click the left stick | Tap the line prompt |
| Pause or resume | P | Start | Tap the pause icon or the paused panel |
| Restart | F | Back | Tap after time runs out |
| Toggle the HUD for recording | H | Click the right stick | Touch restores the controls |

### Try a first run

1. Kickflip and steer slightly right toward the orange rail. Hold Grind as the wheels come down. Once the board locks on, release Grind. Steer off, brake, jump out or ride to the end.
2. Jump into a 360 flip. Once the board has rotated, press Space or A, or touch the open play area to catch it for 50 extra points. The catch happens when your finger touches down. You can lift it after landing. Hold Manual as you land to keep the combo alive. Release before the balance meter fills. Pressing forward gives you more time.
3. Pop a heelflip on the uphill face and clear the far side of the ramp for a transfer. Let the board roll on its wheels to bank the points. Each link adds to the multiplier. A late flip or a lost manual costs the unbanked combo.

Land an ollie, both flips and a shove-it to fill the four stamps below the score. Start a called line and land the four tricks in the displayed order. A wrong trick or a bail sends you back to the first call. A 360 flip earns a separate bonus stamp. On touchscreens, hold the tail while you flick the nose upward. Once the flick is complete, lift your fingers in either order. Mouse drags also work for single-finger tricks.

The best score, stamps and called line progress save locally per seed. A restart clears the card and keeps the best score. Losing focus or disconnecting a controller pauses a run. Rotating the screen cancels unfinished gestures.

### The deck and gestures

- In `scenes/skate/park.js`, edit `course` to move a ramp or rail. The same dimensions drive the geometry, wheel contact and camera clearance. `gen.deck` shapes the board and trucks. `gen.skyline` generates the city. Change `printStyle`, `sky`, `density` or `seed`. The seed also selects the trick order.
- In `scenes/scripts/`, `skateMotion.ts` contains the movement and scoring rules. `skate.ts` handles input, audio and saves. `skateView.ts` follows the board and `skateHud.ts` positions the controls.
- The `controller` tour links a kickflip, grind, 360 flip and manual. `recovery` attempts a late trick and recovers from the bail. `fingerboard` exercises two-finger gestures. `line` tests the sequence and `persistence` checks the best score and stamps across reloads.

```bash
threefold tour starter.skate --tour controller
threefold tour starter.skate --tour fingerboard --viewport 390x844
threefold tour starter.skate --tour line --set seed=17 --set printStyle=tide --set sky=midnight
```

## Last Stop

Survive two waves. Use parked cars as cover. Between waves, reach the green supply crate or tap the street to walk there.

- **Move** with **WASD** or the arrow keys. **Shift** dodges.
- **Fire** by clicking or tapping a target. Hold **E** or **Space** for the nearest exposed enemy. Press **R** to reload.
- **On a controller**, move with the left stick and aim and shoot with the right. If a car blocks the shot and the aiming cone contains no other targets, you keep your ammunition.
- **On touchscreens**, steer with your left thumb and hold **Fire** with your right.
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
