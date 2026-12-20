import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generators } from '../generators/catalog.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

// Each starter uses the same source in the SDK and in a standalone project.
export const quickstarts = {
  bellwether: {
    controller: 'Use the left stick to walk and the right stick to look. Hold the left shoulder to run. The bottom face button interacts or calls. The right button toggles the chest light or steps back. Tune with the D-pad.',
    title: 'Bellwether', view: 'night,desk,bench,workshop,receiver',
    controls: 'Read the terminal, take a fuse from the top right drawer and call the printed frequency before reporting back. On touch, tap objects, drag to look and use the left stick to walk. Tap a frequency to tune. On desktop use WASD, mouse, E to interact or call, A/D or the mouse wheel to tune and F for the chest light or to step back.',
    files: ['scripts/depot.ts', 'lib/screen.js', 'bellwether/panel.js', 'bellwether/interior.js', 'bellwether/night.js', 'scripts/rain.ts', 'bellwether/station.js', 'bellwether/terminal.js', 'bellwether/textiles.js', 'scripts/terminal.ts',
      'scripts/inspection.ts', 'scripts/tray.ts', 'scripts/fuse.ts', 'scripts/receiver.ts'],
  },
  skate: {
    controller: 'Steer and change speed with the left stick or D-pad. Bottom jumps or catches, left kickflips, right shoves and top locks onto a rail. Left bumper does a 360 flip, left trigger a heelflip and right bumper holds a manual. Click the left stick for a called line. Start pauses. Back restarts.',
    title: 'After Hours', view: 'hero',
    controls: 'Ride with WASD or arrows. Space jumps or catches. J, K, L and V do a kickflip, heelflip, shove-it and 360 flip. Hold E near a rail to grind and Shift to manual. Link tricks in 90 seconds. G starts a called line after four basics. P pauses and F restarts. On touch, steer with the arrows, swipe for tricks and tap to jump or catch.',
    files: ['scripts/skate.ts','scripts/skateMotion.ts','scripts/skateHud.ts','scripts/skateView.ts','skate/park.js','skate/paint.js','skate/hud.js','skate/falcon.jpg'],
  },
  sidescroller: {
    files: ['lib/showcase.js','showcase_sidescroller.js','vale/effects.js','scripts/round.ts','scripts/sidescroller.ts','scripts/valeMotion.ts'],
    controller: 'Move with the left stick or D-pad. Use the bottom face button to jump, left to strike, right to dash and top to restart. Start pauses or resumes.',
    title: 'Pixel Vale', view: 'hero',
    controls: 'Tap to reveal touch controls or move with A/D, jump with W or Space, hold E or the mouse to strike and dash with Shift. Break the guards’ defense, clear both banks and reach the seal. Tap Ⅱ or press P to pause. F restarts.',
  },
  wave_shooter: {
    controller: 'Move with the left stick or D-pad. Point the right stick to aim and fire. Use the bottom face button for auto fire, left to reload, right to dodge and top to restart. Start pauses or resumes.',
    title: 'Last Stop', view: 'hero',
    controls: 'Tap to aim and show the touch controls. Steer with your left thumb and hold Fire with your right. On keyboard use WASD to move, E to fire, R to reload and Shift to dodge. Collect the supply crate between waves. Tap Ⅱ or press P to pause. F restarts.',
  },
  railway: {
    controller: 'Hold the left face button to dig. Choose the mill or market with the D-pad and press up to sound the horn. The bottom button starts or brakes, the top changes camera and the right restarts.',
    title: 'Orchard Line', view: 'valley,platform,mill,crossing',
    controls: 'Dig through the landslide with X or a tap. A selects the mill and D the market. Space starts or brakes, C switches between cab and map, and F restarts. Deliver three loads. Press W at the bridge for a star. Digging and deliveries save automatically.',
    files: ['lib/screen.js', 'railway/hud.js', 'scripts/railway.ts'],
  },
  room: { title: 'Desk lamp and crate', view: 'overview,desk', controls: 'Walk with WASD, look with the mouse and press E to use the lamp or crate.' },
};

export function builtInSource(id) {
  const [type, name, ...rest] = id.split('.');
  if (rest.length || !name) return;
  if (type === 'gen' && Object.hasOwn(generators, name))
    return path.join(ROOT, 'packages/generators', name + '.mjs');
  if (type === 'starter' && Object.hasOwn(quickstarts, name) && name !== 'room')
    return path.join(ROOT, 'scenes/quickstart_' + name + '.js');
}

export async function studioEntries() {
  const items = Object.entries(generators).map(([key, info]) => ({ id: 'gen.' + key, ...info }));
  for (const [name, { title }] of Object.entries(quickstarts))
    if (name !== 'room') items.push({ id: 'starter.' + name, name: title, starter: name });
  return Promise.all(items.map(async entry => {
    const file = builtInSource(entry.id);
    const mod = await import(pathToFileURL(file).href);
    return { ...entry, file, schema: mod.params || {}, sourceId: entry.id,
      title: (quickstarts[entry.starter]?.title ?? 'Standalone') };
  }));
}
