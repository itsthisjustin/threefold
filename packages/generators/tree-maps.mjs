// Adapter for EZ Tree. The upstream loader requests every image at import.
// Resolve only the chosen preset and use the same URLs for preview and compilation.
import { texture } from 'threefold/authoring';

export function getBarkTexture(bark, channel, scale = { x: 1, y: 1 }) {
  return texture(new URL(`./vendor/ez-tree/assets/bark/${bark}_${channel}_1k.jpg`, import.meta.url), {
    colorSpace: channel === 'color' ? 'srgb' : 'linear',
    repeat: [scale.x, 1 / scale.y],
  });
}
export function getLeafTexture(type) {
  return texture(new URL(`./vendor/ez-tree/assets/leaves/${type}_color.png`, import.meta.url));
}
