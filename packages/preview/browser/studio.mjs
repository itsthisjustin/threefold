import { parseParameters } from '../../authoring/params.mjs';
import { rng } from '../../authoring/rng.mjs';

const $ = id => document.getElementById(id);
const data = await (await fetch('/api/studio.json')).json();
const entries = new Map(data.entries.map(e => [e.id, e]));
const back = [], forward = [], kept = [];
let current, frame, orbit = false, wire = false, delay, message, request = 0;
const item = () => entries.get(current.id);
const defaults = entry => parseParameters(entry.schema);
const service = () => frame?.contentWindow.studio;
const camera = () => frame?.contentDocument.querySelector('canvas');
const label = key => key.replaceAll('_', ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
  .replace(/^./, l => l.toUpperCase());
const fileName = () => current.id + (current.params.seed == null ? '' : '-' + current.params.seed);

function tell(text) {
  clearTimeout(message);
  $('message').hidden = false;
  $('message').textContent = text;
  message = setTimeout(() => { $('message').hidden = true; }, 3400);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); tell('Copied'); }
  catch { tell('Clipboard unavailable. Select the text to copy it.'); }
}

function download(blob, extension) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName() + '.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function shell(value) {
  const s = String(value);
  return /^[a-z0-9_./=-]+$/i.test(s) ? s : "'" + s.replaceAll("'", "'\\''") + "'";
}

function command() {
  const entry = item(), starter = entries.get('starter.' + entry.starter);
  const transferable = !entry.standalone && starter && Object.entries(current.params).every(([key, value]) =>
    Object.hasOwn(starter.schema, key) || value === entry.schema[key].default);
  const base = transferable
    ? 'threefold init my-game --quickstart ' + entry.starter
    : 'threefold render ' + shell(entry.sourceId);
  const args = Object.entries(current.params)
    .filter(([key]) => !transferable || Object.hasOwn(starter.schema, key))
    .map(([key, val]) => ' --set ' + shell(key + '=' + val));
  return base + args.join('');
}

function recipe(id, params) {
  if (!entries.has(id)) throw new Error('This generator is unavailable in this Studio session.');
  return { id, params: parseParameters(entries.get(id).schema, params) };
}

function select(next, { push = true, preserveFields = false, pickedFrom } = {}) {
  clearTimeout(delay);
  const changed = current?.id !== next.id;
  if (current && JSON.stringify(next) === JSON.stringify(current)) {
    fields();
    if (frame) roomFields();
    if ($('viewport').hasAttribute('data-error')) preview(item().view);
    else if (pickedFrom && service()?.previewClip) service().replay();
    return;
  }
  if (current && push) { back.push(current); forward.length = 0; }
  current = next;
  $('library').value = next.id;
  $('undo').disabled = !back.length;
  $('redo').disabled = !forward.length;
  $('description').textContent = item().id.startsWith('gen.') ? (item().standalone ? 'Standalone' : item().title) + '  /  ' + item().id :
    item().id === 'project' ? item().sourceId : 'Playable starter  /  art preview';
  const credit = item().credit;
  $('credit').replaceChildren();
  $('credit').hidden = !credit || !Object.entries(credit.when || {}).every(([k,v]) => next.params[k] === v);
  if (!$('credit').hidden) {
    const { name, author, url } = credit;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = name + ' by ' + author + ' ↗';
    $('credit').append(link);
    if (credit.licenseUrl) {
      const license = link.cloneNode(false);
      license.href = credit.licenseUrl;
      license.textContent = 'MIT license';
      $('credit').append('  ·  ', license);
    }
  }
  $('command').textContent = command();
  $('summary').textContent = item().name + (next.params.seed === undefined ? '' : '  /  Seed ' + next.params.seed);
  $('roll').hidden = !item().schema.seed;
  $('mix').disabled = Object.keys(item().schema).length === 0;
  history.replaceState(null, '', '#' + new URLSearchParams({ item: next.id, params: JSON.stringify(next.params) }));
  if (changed) orbit = !!item().orbit;
  if (!preserveFields) fields();
  preview(changed ? item().view : $('view').value, pickedFrom);
}

function fields() {
  $('fields').replaceChildren();
  for (const [key, schema] of Object.entries(item().schema)) {
    const row = document.createElement('div');
    row.className = 'field';
    const title = document.createElement('label');
    title.textContent = schema.description || label(key);
    title.htmlFor = 'param-' + key;
    if (schema.editor === 'assignments') {
      row.id = 'assignments';
      row.textContent = title.textContent;
      $('fields').append(row);
      continue;
    }
    const input = document.createElement(schema.values ? 'select' : 'input');
    input.id = title.htmlFor;
    const numeric = ['integer','number'].includes(schema.type);
    const bounded = numeric && Number.isFinite(schema.min) && Number.isFinite(schema.max);
    if (schema.values) for (const v of schema.values) input.add(new Option(label(String(v)), v));
    else input.type = numeric ? 'number' : schema.type === 'boolean' ? 'checkbox' : 'text';
    if (schema.type === 'boolean') input.checked = current.params[key];
    else input.value = current.params[key] ?? '';
    if (numeric) {
      if (schema.min != null) input.min = schema.min;
      if (schema.max != null) input.max = schema.max;
      input.step = schema.type === 'integer' ? 1 : 'any';
    }
    const editor = document.createElement('div');
    editor.className = 'range';
    const change = () => {
      try {
        if (!input.reportValidity() || (numeric && input.value === '')) return;
        const value = input.type === 'checkbox' ? input.checked : input.value;
        select(recipe(current.id, { ...current.params, [key]: value }), { preserveFields: true });
      } catch (e) { tell(e.message); fields(); }
    };
    if (bounded && key !== 'seed') {
      const slider = document.createElement('input');
      Object.assign(slider, { type: 'range', min: schema.min, max: schema.max,
        step: schema.type === 'integer' ? 1 : (schema.max - schema.min) / 100,
        value: current.params[key] });
      slider.setAttribute('aria-label', title.textContent);
      slider.oninput = () => {
        input.value = slider.value;
        clearTimeout(delay);
        delay = setTimeout(change, 230);
      };
      input.oninput = () => { clearTimeout(delay); slider.value = input.value; };
      editor.append(slider);
    }
    input.onchange = change;
    editor.append(input);
    row.append(title, editor);
    $('fields').append(row);
  }
}

// Each selection pins a room in its slot. Store the pins in the same scalar
// recipe as the sliders so links, undo, variation history and CLI agree.
function roomFields() {
  const panel = $('assignments');
  if (!panel) return;
  const slots = service().assignments || [];
  panel.hidden = !slots.length;
  for (const key of ['floors', 'display']) {
    $('param-' + key).closest('.field').hidden = !slots.length;
  }
  panel.textContent = 'Room assignments · rear to front';
  const pins = new Map(current.params.rooms === 'auto' ? [] :
    current.params.rooms.split(',').map(pair => pair.split(':')));
  for (const { slot, suggested } of slots) {
    const row = document.createElement('label');
    row.textContent = 'Floor ' + slot[0] + ' · ' + (slot[1] === 'L' ? 'Left ' : 'Right ') + slot[2];
    const choice = document.createElement('select');
    choice.add(new Option('Auto · ' + label(suggested), 'auto'));
    for (const kind of ['kitchen','lounge','study','bedroom','hallway']) choice.add(new Option(label(kind),kind));
    choice.value = pins.get(slot) || 'auto';
    choice.onchange = () => {
      if (choice.value === 'auto') pins.delete(slot);
      else pins.set(slot,choice.value);
      const rooms = [...pins].map(pair => pair.join(':')).join(',') || 'auto';
      select(recipe(current.id, { ...current.params, rooms }), { preserveFields:true });
    };
    row.append(choice);
    panel.append(row);
  }
  if (pins.size) {
    const reset = document.createElement('button');
    reset.textContent = 'Reset all rooms';
    reset.onclick = () => select(recipe(current.id, { ...current.params, rooms:'auto' }));
    panel.append(reset);
  }
}

function preview(view, pickedFrom) {
  const ticket = ++request;
  $('viewport').removeAttribute('data-error');
  $('viewport').setAttribute('aria-busy', 'true');
  $('loading').textContent = 'Building scene…';
  $('stats').textContent = '';
  for (const btn of ['model', 'pin', 'png', 'view', 'sheet', 'plan', 'replay']) $(btn).disabled = true;
  const q = new URLSearchParams(location.hash.slice(1));
  if (view) q.set('view', view);
  if (orbit) q.set('orbit', '1');
  const next = document.createElement('iframe');
  next.title = item().name + ' in Three.js';
  next.style.visibility = 'hidden';
  next.src = '/preview.html?' + q;
  const deadline = performance.now() + 30000;
  const check = () => {
    if (ticket !== request) { next.remove(); return; }
    const win = next.contentWindow;
    if (win.threefold_error || !win.threefold_ready || !win.studio) {
      if (!win.threefold_error && performance.now() < deadline) { requestAnimationFrame(check); return; }
      const retry = document.createElement('button');
      retry.textContent = 'Retry';
      retry.onclick = () => preview(view);
      $('loading').textContent = (win.threefold_error || 'The scene took too long to load.') + ' ';
      $('loading').append(retry);
      $('viewport').setAttribute('data-error', '');
      $('viewport').setAttribute('aria-busy', 'false');
      next.remove();
      return;
    }
    frame?.remove();
    frame = next;
    frame.style.visibility = 'visible';
    roomFields();
    $('plan').hidden = !service().plan;
    $('replay').hidden = !service().previewClip;
    if (service().previewClip) $('replay').textContent = 'Play ' + service().previewClip;
    $('sheet').hidden = !service().spriteSheet;
    service().orbit(orbit);
    service().wire(wire);
    $('pick-hint').textContent = service().pickHint || '';
    $('pick-hint').hidden = !service().pickHint;
    service().onPick = (edits, pose) => {
      if (ticket === request) select(recipe(current.id, { ...current.params, ...edits }), { pickedFrom: pose });
    };
    if (pickedFrom) {
      service().setView(pickedFrom);
      if (service().previewClip) service().replay();
    }
    const { calls, triangles } = service().stats();
    $('stats').textContent = 'Three.js  /  ' + triangles.toLocaleString() + ' triangles  /  ' + calls + ' draws';
    $('view').replaceChildren(...service().views.map(v => new Option(label(v), v)));
    $('view').value = win.threefold_ready;
    $('orbit').setAttribute('aria-pressed', String(orbit));
    $('viewport').setAttribute('aria-busy', 'false');
    for (const btn of ['model', 'pin', 'png', 'view', 'sheet', 'plan', 'replay']) $(btn).disabled = false;
  };
  $('screen').append(next);
  requestAnimationFrame(check);
}

function vary(all) {
  const params = { ...current.params }, random = rng(params.seed ?? 1).child('variation' + back.length);
  for (const [key, schema] of Object.entries(item().schema)) {
    if (key !== 'seed' && !all) continue;
    if (schema.values) params[key] = random.pick(schema.values);
    else if (schema.type === 'boolean') params[key] = random.chance(.5);
    else if (Number.isFinite(schema.min) && Number.isFinite(schema.max))
      params[key] = schema.type === 'integer' ? random.int(schema.min, schema.max)
        : Number(random.range(schema.min, schema.max).toPrecision(4));
  }
  select(recipe(current.id, params));
}

function pin() {
  const snapshot = current, picture = document.createElement('canvas');
  picture.width = 320; picture.height = 180;
  picture.getContext('2d').drawImage(camera(), 0, 0, 320, 180);
  const tile = document.createElement('div'), recall = document.createElement('button');
  const img = document.createElement('img'), text = document.createElement('span');
  const remove = document.createElement('button');
  tile.className = 'tile';
  img.src = picture.toDataURL('image/jpeg', .9);
  img.alt = item().name;
  text.textContent = snapshot.params.seed === undefined ? item().name : '#' + snapshot.params.seed;
  recall.title = item().name + ' ' + JSON.stringify(snapshot.params);
  recall.append(img, text);
  recall.onclick = () => select(snapshot);
  remove.textContent = '×';
  remove.setAttribute('aria-label', 'Remove ' + text.textContent);
  remove.onclick = () => { tile.remove(); kept.splice(kept.indexOf(tile), 1); };
  tile.append(recall, remove);
  kept.unshift(tile);
  $('tray').prepend(tile);
  $('tray').scrollLeft = 0;
  if (kept.length > 24) kept.pop().remove();
}

for (const [prefix, name] of [['gen.', 'Generators'], ['starter.', 'Starters'], ['project', 'Project']]) {
  const group = document.createElement('optgroup');
  group.label = name;
  for (const entry of data.entries) if (entry.id.startsWith(prefix)) group.append(new Option(entry.name, entry.id));
  if (group.childElementCount) $('library').append(group);
}
const silver = 'silverscreen';
if (entries.has('gen.landscape'))
  $('library').querySelector('option[value="gen.landscape"]').after(new Option('Silverscreen · Live shaders', silver));
$('library').onchange = () => {
  if ($('library').value === silver) location.href = location.pathname + '?silverscreen=frost';
  else select(recipe($('library').value, {}));
};
$('fields').onsubmit = e => e.preventDefault();
$('reset').onclick = () => select(recipe(current.id, defaults(item())));
$('roll').onclick = () => vary(false);
$('mix').onclick = () => vary(true);
$('undo').onclick = () => { if (back.length) { forward.push(current); select(back.pop(), { push: false }); } };
$('redo').onclick = () => { if (forward.length) { back.push(current); select(forward.pop(), { push: false }); } };
$('pin').onclick = pin;
$('link').onclick = () => copy(location.href);
$('copy').onclick = () => copy(command());
$('view').onchange = () => service().view($('view').value);
$('replay').onclick = () => service().replay();
for (const id of ['orbit', 'wire']) $(id).onclick = () => {
  const on = $(id).getAttribute('aria-pressed') !== 'true';
  $(id).setAttribute('aria-pressed', String(on));
  if (id === 'orbit') orbit = on; else wire = on;
  service()?.[id](on);
};
$('plan').onclick = () => download(new Blob([JSON.stringify(service().plan, null, 2) + '\n'],
  { type:'application/json' }), 'plan.json');
$('sheet').onclick = () => service().spriteSheet().toBlob(blob => download(blob, 'sheet.png'));
$('png').onclick = () => camera().toBlob(blob => download(blob, 'png'));
$('model').onclick = async () => {
  const ticket = request;
  $('model').disabled = true;
  try { const blob = await service().glb(); if (ticket === request) download(blob, 'glb'); }
  catch (err) { tell('GLB export failed. ' + err.message); }
  finally { if (ticket === request) $('model').disabled = false; }
};
$('recipe').onclick = () => download(new Blob([JSON.stringify({ version: 1, ...current }, null, 2) + '\n'],
  { type: 'application/json' }), 'json');
$('load').onclick = () => $('file').click();
$('file').onchange = async () => {
  try {
    const file = $('file').files[0];
    if (!file) return;
    if (file.size > 65536) throw new Error('Recipe exceeds 64 KB.');
    const saved = JSON.parse(await file.text());
    if (saved.version !== 1 || !saved.params || Array.isArray(saved.params)) throw new Error('Expected a Studio recipe.');
    select(recipe(saved.id, saved.params));
  } catch (e) { tell(e.message); }
  finally { $('file').value = ''; }
};
function openRecipe() {
  const hash = new URLSearchParams(location.hash.slice(1));
  try {
    const key = hash.get('item') || data.selected;
    const initial = key === data.selected ? data.initial : {};
    select(recipe(key, JSON.parse(hash.get('params')) || initial));
  } catch (err) {
    tell(err.message);
    select(recipe(data.selected, data.initial));
  }
}
if (entries.has('gen.landscape') && new URLSearchParams(location.search).has(silver)) {
  const { silverscreen } = await import('./silverscreen.mjs');
  await silverscreen(copy, data.localSilver);
} else {
  window.addEventListener('hashchange', openRecipe);
  openRecipe();
}
