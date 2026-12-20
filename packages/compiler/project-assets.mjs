// Lower project assets to Defold resources. No game code runs in the bundle builder.
import fs from 'node:fs';
import path from 'node:path';
import { dataModule, inputBindings } from '../scripts/resources.mjs';

function id(name) {
  if (!/^[a-zA-Z_][\w-]*$/.test(name)) throw Error('Invalid resource id: ' + name);
  return name;
}
function count(value, name) {
  if (!Number.isSafeInteger(value) || value < 1) throw Error('Invalid ' + name + ': ' + value);
  return value;
}
function entries(record = {}) {
  return Object.entries(record).map(([name, value]) => [id(name), value]);
}

// Preserve the SDK template's defaults without appending duplicate INI sections.
function settings(base, overrides) {
  const sections = new Map();
  let section;
  for (const line of base.split('\n')) {
    if (line.startsWith('[')) {
      section = {};
      sections.set(line.trim().slice(1, -1), section);
    } else if (line.includes('=')) {
      const split = line.indexOf('=');
      section[line.slice(0, split).trim()] = line.slice(split + 1).trim();
    }
  }
  for (const [key, fields] of Object.entries(overrides)) sections.set(key, { ...sections.get(key), ...fields });
  return [...sections]
    .map(
      ([name, fields]) =>
        '[' +
        name +
        ']\n' +
        Object.entries(fields)
          .map(([k, v]) => k + ' = ' + v + '\n')
          .join(''),
    )
    .join('\n');
}

// The renderer follows the physical canvas. Input keeps its logical units.
function displaySettings(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw Error('Expected display settings');
  const { html5ScaleMode, highDpi, maxPixelRatio, fitCamera, ...unknown } = options;
  if (Object.keys(unknown).length) throw Error('Unknown display setting: ' + Object.keys(unknown)[0]);
  const map = {};
  if (fitCamera !== undefined) {
    if (typeof fitCamera !== 'boolean') throw Error('display.fitCamera must be boolean');
    map.threefold = { fit_camera: fitCamera ? 1 : 0 };
  }
  if (highDpi !== undefined) {
    if (typeof highDpi !== 'boolean') throw Error('display.highDpi must be boolean');
    map.display = { high_dpi: highDpi ? 1 : 0 };
  }
  if (html5ScaleMode !== undefined) {
    if (!['fit', 'stretch', 'downscale_fit'].includes(html5ScaleMode))
      throw Error('display.html5ScaleMode must be fit, stretch or downscale_fit');
    map.html5 = { scale_mode: html5ScaleMode };
  }
  if (maxPixelRatio !== undefined) {
    if (!(Number.isFinite(maxPixelRatio) && maxPixelRatio > 0)) throw Error('Expected a positive display.maxPixelRatio');
    map.html5 ??= {};
    map.html5.max_pixel_ratio = maxPixelRatio;
  }
  return map;
}

export function displayOverrides(options) {
  return settings('', displaySettings(options));
}

export function writeProjectAssets(project, config) {
  const { title, hud, sounds, bindings, data, notices, bundleId, effects, limits = {} } = config;
  if (typeof title !== 'string' || !/^[\w][\w .-]*$/.test(title)) throw Error('Invalid project title');
  if (bundleId && !/^[\w.-]+$/.test(bundleId)) throw Error('Invalid bundleId');
  const read = (file) => fs.readFileSync(path.join(project, file), 'utf8');
  function write(file, value) {
    const dest = path.join(project, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, value);
  }
  const display = displaySettings(config.display);
  const settingsMap = {
    ...display,
    project: { title },
    bootstrap: { main_collection: '/boot.collectionc' },
    display: { ...display.display, samples: config.samples ?? (effects ? 1 : 4) },
  };
  if (![1, 2, 4, 8].includes(settingsMap.display.samples)) throw Error('Invalid display samples');
  if (bundleId) settingsMap.osx = { bundle_identifier: bundleId };
  if (config.shadowSize !== undefined && ![1024, 2048, 4096].includes(config.shadowSize))
    throw Error('shadowSize must be 1024, 2048 or 4096');
  if (config.shadowSize) settingsMap.threefold = { ...settingsMap.threefold, shadow_size: count(config.shadowSize, 'shadowSize') };
  for (const [k, section, key] of [
    ['meshes', 'mesh', 'max_count'],
    ['resources', 'resource', 'max_resources'],
    ['sounds', 'sound', 'max_component_count'],
    ['drawCalls', 'graphics', 'max_draw_calls'],
  ])
    if (limits[k] !== undefined) settingsMap[section] = { [key]: count(limits[k], k) };
  if (notices) {
    fs.cpSync(notices, path.join(project, 'notices/common'), { recursive: true });
    settingsMap.project.bundle_resources = '/notices';
  }
  if (bindings) settingsMap.input = { game_binding: '/input/game.input_bindingc' };
  write('game.project', settings(read('game.project'), settingsMap));
  if (bindings) write('input/game.input_binding', inputBindings(bindings));
  for (const [name, value] of entries(data)) {
    if (fs.existsSync(path.join(project, name + '.lua'))) throw Error('Module already exists: ' + name);
    write(name + '.lua', dataModule(value));
  }

  let boot = config.main ? 'name: "game"\n' : read('main/preview.collection') + '\n';
  let go = '';
  if (hud) {
    go += 'components { id: "gui" component: "/hud.gui" }\n';
    let gui = 'script: "/hud.gui_script"\nmaterial: "/builtins/materials/gui.material"\n';
    for (const [name, font] of entries(hud.fonts)) {
      const size = count(font.size, 'font size');
      if (font.extraCharacters !== undefined && typeof font.extraCharacters !== 'string')
        throw Error('Expected a string for hud.fonts.' + name + '.extraCharacters');
      write('type/' + name + '.ttf', fs.readFileSync(font.file));
      write(
        'type/' + name + '.font',
        `font: "/type/${name}.ttf"
material: "/builtins/fonts/font-df.material"
size: ${size}
antialias: 1
alpha: 1.0
shadow_alpha: 0.0
shadow_blur: 0
output_format: TYPE_DISTANCE_FIELD
${font.extraCharacters ? 'extra_characters: ' + JSON.stringify(font.extraCharacters) + '\n' : ''}`,
      );
      gui += `fonts { name: "${name}" font: "/type/${name}.font" }\n`;
    }
    const profiles = [];
    for (const [name, images] of entries(hud.atlases)) {
      const atlas = entries(images).map(([key, image]) => {
        write('images/' + name + '/' + key + '.png', typeof image === 'string' ? fs.readFileSync(image) : image);
        return `images { image: "/images/${name}/${key}.png" }`;
      });
      if (!atlas.length) throw Error('Empty atlas ' + name);
      write(name + '.atlas', atlas.join('\n') + '\nextrude_borders: 6\n');
      profiles.push(`path_settings { path: "/${name}.atlas" profile: "GUI" }`);
      gui += `textures { name: "${name}" texture: "/${name}.atlas" }\n`;
    }
    if (profiles.length)
      write(
        'threefold.texture_profiles',
        profiles.join('\n') +
          '\n' +
          read('threefold.texture_profiles') +
          '\nprofiles { name: "GUI" platforms { os: OS_ID_GENERIC formats { format: TEXTURE_FORMAT_RGBA } mipmaps: true premultiply_alpha: true } }\n',
      );
    write('hud.gui', gui + 'max_nodes: ' + count(hud.maxNodes ?? 512, 'hud.maxNodes') + '\n');
  }
  for (const [name, sound] of entries(sounds)) {
    if (name === 'gui' && hud) throw Error('Sound id gui conflicts with HUD');
    const file = typeof sound === 'string' ? sound : sound.file;
    const ext = path.extname(file).toLowerCase();
    if (!['.wav', '.ogg'].includes(ext)) throw Error('Expected WAV or Ogg: ' + file);
    write('audio/' + name + ext, fs.readFileSync(file));
    write('audio/' + name + '.sound', `sound: "/audio/${name}${ext}"\nlooping: ${sound.loop ? 1 : 0}\n`);
    go += `components { id: "${name}" component: "/audio/${name}.sound" }\n`;
  }
  if (go) {
    write('hud.go', go);
    boot += 'instances { id: "hud" prototype: "/hud.go" }\n';
  }
  if (config.main) boot += 'collection_instances { id: "level" collection: "/main/preview.collection" }\n';
  if (effects) boot += 'instances { id: "postfx" prototype: "/stdlib/postfx/screen.go" }\n';
  write('boot.collection', boot);
}
