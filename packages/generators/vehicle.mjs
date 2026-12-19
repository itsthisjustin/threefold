// Bodywork in metres. Wheel contact is at y = 0, the grille faces +Z.
// No renderer, vehicle controller or per-frame code is required by this module.
import { builder, meta, rng } from 'threefold/authoring';
import { parseParameters } from '../authoring/params.mjs';
import { finish } from './vehicle-finish.mjs';
import { coachwork } from './vehicle-body.mjs';
import { fitOut } from './vehicle-trim.mjs';

export const id = 'vehicle';
export const stage = { sweep: true };
export const description = 'Road vehicles with interchangeable loads, finishes and damage.';

// Belt line and roof stations are measured from the centre of the footprint.
// The second pair of stations shapes the windscreen and rear pillars.
const models = {
  van: {
    width: 1.87,
    length: 4.5,
    height: 2.04,
    radius: 0.347,
    axles: [-1.37, 1.4],
    belt: 1.166,
    base: [-2.133, 1.624],
    top: [-2.045, 1.0],
    inset: 0.084,
  },
  estate: {
    width: 1.78,
    length: 4.58,
    height: 1.49,
    radius: 0.316,
    axles: [-1.26, 1.388],
    belt: 0.937,
    base: [-2.126, 1.18],
    top: [-1.827, 0.46],
    inset: 0.142,
  },
  saloon: {
    width: 1.797,
    length: 4.68,
    height: 1.452,
    radius: 0.324,
    axles: [-1.298, 1.462],
    belt: 0.923,
    base: [-1.555, 1.226],
    top: [-0.864, 0.443],
    inset: 0.155,
  },
  hatch: {
    width: 1.644,
    length: 3.71,
    height: 1.466,
    radius: 0.287,
    axles: [-1.115, 1.134],
    belt: 0.893,
    base: [-1.696, 1.145],
    top: [-1.273, 0.428],
    inset: 0.113,
  },
  pickup: {
    width: 1.923,
    length: 4.97,
    height: 1.766,
    radius: 0.38,
    axles: [-1.456, 1.596],
    belt: 1.115,
    base: [-0.493, 1.344],
    top: [-0.398, 0.756],
    inset: 0.113,
  },
};
const paints = {
  parchment: 0xe4deca,
  maritime: 0x316463,
  claret: 0x963e34,
  ochre: 0xe3a244,
  slate: 0x526774,
  juniper: 0x67755a,
  ink: 0x2b323b,
  powder: 0x91b1ba,
  silver: 0xb4b6b3,
};
const option = (description, values) => ({ type: 'string', description, values, default: values[0] });
export const params = {
  body: option('Body style', Object.keys(models)),
  seed: {
    type: 'integer',
    min: 1,
    max: 999999,
    default: 47,
    description: 'Registration, trim and damage placement',
  },
  paint: option('Paint finish', Object.keys(paints)),
  livery: option('Coach lines and signwriting', ['auto', 'plain', 'stripe', 'service']),
  lettering: { type: 'string', default: 'NORTH COAST', description: 'Service name on the doors' },
  cargo: option('Roof rack or load in the pickup bed', ['auto', 'empty', 'ladder', 'luggage']),
  condition: option('Tyres, lights and glazing', ['parked', 'flat', 'wrecked']),
  wear: {
    type: 'number',
    min: 0,
    max: 1,
    default: 0.34,
    description: 'Road spray, paint chips and corrosion',
  },
};

export function vehiclePlan(options = {}) {
  const p = parseParameters(params, options),
    { body, seed, paint, condition } = p;
  if (p.lettering.length > 32 || /[\x00-\x1f\x7f]/.test(p.lettering))
    throw new RangeError('Use a single line of up to 32 characters for lettering');
  const m = models[body],
    r = rng(seed),
    utility = body === 'van' || body === 'pickup';
  const cargo = p.cargo === 'auto' ? (utility ? 'ladder' : body === 'estate' ? 'luggage' : 'empty') : p.cargo;
  const livery = p.livery === 'auto' ? (body === 'van' ? 'service' : utility ? 'stripe' : 'plain') : p.livery;
  const letter = () => r.pick('ABCDEFGHJKLMNPRSTVWXY');
  const registration = letter() + r.int(101, 998) + ' ' + letter() + letter() + letter();
  return {
    ...p,
    cargo,
    livery,
    ...m,
    base: [...m.base],
    top: [...m.top],
    axles: [...m.axles],
    color: paints[paint],
    registration,
    number: String(r.int(1, 98)).padStart(2, '0'),
    rimHoles: r.pick([8, 10, 12]),
    lamps: r.chance(0.49) && !utility ? 'round' : 'rectangular',
    flat: condition === 'parked' ? null : r.int(0, 3),
    brokenLight: condition === 'wrecked' ? r.pick([-1, 1]) : 0,
    collision: { type: 'box', position: [0, m.height / 2, 0], size: [m.width, m.height, m.length] },
  };
}

function assemble(plan, { materials = new Map(), collision = true, detail = 'full' } = {}) {
  if (!['full', 'street'].includes(detail)) throw new RangeError('Unknown vehicle detail level');
  const b = builder(),
    full = detail === 'full',
    m = finish(plan, materials, full);
  b.root.name = plan.body + ' ' + plan.registration;
  if (collision) meta(b.root, { collision: plan.collision });
  const body = coachwork(b, plan, m, full);
  fitOut(b, plan, m, full, body);
  return b.root;
}

export function vehicle(options = {}, settings) {
  return assemble(vehiclePlan(options), settings);
}
export default function sample(options = {}) {
  const plan = vehiclePlan(options),
    root = assemble(plan);
  const y = plan.height * 0.52,
    f = plan.length / 4.5,
    target = [0, y, 0];
  return {
    root,
    plan,
    views: {
      forecourt: { eye: [-5.2 * f, y + 1.58, 5.67 * f], target, fov: 27 },
      rear: { eye: [4.99 * f, y + 1.9, -5.82 * f], target, fov: 27 },
      profile: { eye: [-7.6 * f, y + 0.43, 0], target, fov: 25 },
      load: { eye: [2.44 * f, y + 4.6, -3.23 * f], target: [0, y + 0.35, 0], fov: 43 },
    },
  };
}
