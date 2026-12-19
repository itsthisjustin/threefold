// The CLI and Studio share the same source IDs. Every generator is a
// regular source, usable with validate, render, compare and --set.
export const generators = {
  deck: { name: 'Maple deck', starter: 'skate', view: 'graphic', orbit: true },
  street: { name: 'Roadside block', starter: 'wave_shooter', view: 'street', orbit: true },
  interior: { name: 'Building interiors', starter: 'bellwether', standalone: true, view: 'overview', orbit: true },
  dispatch: { name: 'Field receiver', starter: 'bellwether', view: 'bench', orbit: true },
  sprites: { name: 'Pixel characters', starter: 'sidescroller', view: 'cast' },
  railway: { name: 'Orchard railway', starter: 'railway', view: 'valley', orbit: true },
  skyline: { name: 'City skyline', starter: 'skate', view: 'rooftops' },
};
