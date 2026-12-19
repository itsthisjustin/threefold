import { sound } from 'threefold/authoring';

// Each project owns its sound files. A plain number sets a one-shot's gain.
// Supply a position in scene metres for a source the player can walk past.
export function addSounds(root, directory, tracks) {
  const loops = [], effects = [];
  for (const [id, track] of Object.entries(tracks)) {
    const { position, loop = false, ...props } =
      typeof track === 'number' ? { volume: track } : track;
    const file = new URL(id + (loop ? '.ogg' : '.wav'), directory);
    const emitter = sound(file, { id, loop, autoplay: loop, positional: !!position, ...props });
    if (position) emitter.position.fromArray(position);
    root.add(emitter);
    (loop ? loops : effects).push(id);
  }
  return { loops, effects };
}
