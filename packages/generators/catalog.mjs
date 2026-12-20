// The CLI and Studio share the same source IDs. Every generator is a
// regular source, usable with validate, render, compare and --set.
const pinata = {
  name: 'Three Piñata', author: 'Daniel Greenheck', url: 'https://github.com/dgreenheck/three-pinata',
  licenseUrl: 'https://github.com/dgreenheck/three-pinata/blob/f3a218ec75aa7b6afa4ab1835dfa92989a489223/lib/LICENSE',
};
export const generators = {
  deck: { name: 'Maple deck', starter: 'skate', view: 'graphic', orbit: true },
  landscape: { name: 'Landscapes', standalone: true, view: 'shoreline', orbit: true },
  street: { name: 'Roadside block', starter: 'wave_shooter', view: 'street', orbit: true },
  interior: { name: 'Building interiors', starter: 'bellwether', standalone: true, view: 'overview', orbit: true },
  vehicle: { name: 'Road vehicles', starter: 'bellwether', standalone: true, view: 'forecourt', orbit: true,
    credit: { ...pinata, when: { condition: 'wrecked' } } },
  weeds: { name: 'WeedsJS', standalone: true, view: 'border', orbit: true,
    credit: {
      name: 'WeedsJS', author: 'maxliebscher', url: 'https://github.com/maxliebscher/WeedsJS',
      licenseUrl: 'https://github.com/maxliebscher/WeedsJS/blob/61e8996336a2bcd4471cc1c79b4be88d381d1bb6/LICENSE',
    } },
  tree: { name: 'EZ Tree', starter: 'bellwether', standalone: true, view: 'canopy', orbit: true,
    credit: {
      name: 'EZ Tree', author: 'Daniel Greenheck', url: 'https://github.com/dgreenheck/ez-tree',
      licenseUrl: 'https://github.com/dgreenheck/ez-tree/blob/89083a033a354856acae05f8856bf37c6ebcfa9b/LICENSE',
    } },
  fracture: { name: 'Three Piñata', starter: 'bellwether', standalone: true, view: 'burst', orbit: true,
    credit: pinata },
  dispatch: { name: 'Field receiver', starter: 'bellwether', view: 'bench', orbit: true },
  sprites: { name: 'Pixel characters', starter: 'sidescroller', view: 'cast' },
  railway: { name: 'Orchard railway', starter: 'railway', view: 'valley', orbit: true },
  skyline: { name: 'City skyline', starter: 'skate', view: 'rooftops' },
};
