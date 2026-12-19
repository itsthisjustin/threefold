// Studio adapter for Gökay Aydoğan's live Silverscreen renderer.
// No third-party JavaScript runs in the Studio window.
const base = 'https://gokayfem.github.io/silverscreen/';
const $ = (id) => document.getElementById(id);
const fps = 24,
  last = 30 * fps - 1;
const starts = [0, 7, 14, 21];

export async function silverscreen(copy, local = false) {
  const source = local ? '/silverscreen/' : base;
  const params = new URLSearchParams(location.search);
  $('library').value = 'silverscreen';
  $('library').onchange = () => {
    location.href = location.pathname + '#item=' + encodeURIComponent($('library').value);
  };
  $('description').textContent = 'Procedural scenes  /  WebGL 2';
  $('model').remove();
  $('recipe').remove();
  $('link').onclick = () => {
    pause();
    copy(location.href);
  };
  while ($('description').nextElementSibling) $('description').nextElementSibling.remove();
  document.querySelector('aside').insertAdjacentHTML(
    'beforeend',
    `
    <div class="silver-fields">
      <label class="field">Scene<select id="film" disabled><option>Loading scenes…</option></select></label>
      <label class="field">Preview<select id="quality">
        <option value="480">480 × 270</option>
        <option value="960" selected>960 × 540</option>
        <option value="1280">1280 × 720</option>
      </select></label>
      <p>${local ? 'Using the local import.' : 'Streams from the original site.'} Some scenes contain flashing light.</p>
      <div class="silver-defold">
        <label class="field">Defold<select id="output">
          <option value="render">Still frame</option>
          <option value="play">Playable deck</option>
        </select></label>
        <button id="defold" disabled>Copy command</button>
        <code id="film-command"></code>
        <p>${local ? 'Run this in the ThreeFold SDK checkout.' :
          'First run <code>node tools/import-silverscreen.mjs</code> in the SDK checkout.'}</p>
      </div>
    </div>`,
  );
  const work = document.querySelector('.work');
  work.classList.add('silver');
  work.innerHTML = `
    <div class="row bar">
      <div>
        <h2 id="film-title">Silverscreen</h2>
        <div id="credit"><a target="_blank" rel="noopener noreferrer"
          href="https://github.com/gokayfem/silverscreen">Silverscreen by Gökay Aydoğan ↗</a>
          &nbsp; · &nbsp; <a id="original" target="_blank" rel="noopener noreferrer" href="${base}">Open original ↗</a></div>
      </div>
      <button class="primary" id="still" disabled>Save PNG · 1080p ↓</button>
    </div>
    <div id="viewport" aria-busy="true">
      <div id="screen"></div>
      <div id="loading" role="status">Loading Silverscreen…</div>
    </div>
    <div class="row silver-transport">
      <button id="play" disabled>Play</button>
      <input aria-label="Frame" id="time" type="range" min="0" max="${last}" disabled>
      <output id="timecode" for="time"></output>
    </div>
    <div id="shots" class="tools" role="group" aria-label="Camera shots"></div>`;

  let port,
    timer,
    active,
    raf,
    playing = false,
    pending = false,
    loaded = false,
    saving = false;
  let frame = Math.min(last, Math.max(0, Math.round((Number(params.get('t') ?? 3) || 0) * fps)));
  const time = $('time'),
    play = $('play'),
    still = $('still'),
    quality = $('quality');
  const shots = starts.map((start, i) => {
    const button = document.createElement('button');
    button.textContent = 'Shot ' + (i + 1);
    button.onclick = () => seek(start * fps);
    $('shots').append(button);
    return button;
  });
  function controls(enabled) {
    for (const el of [time, play, still, quality, $('output'), $('defold'), ...shots]) el.disabled = !enabled;
  }
  function command() {
    if (!active) return;
    const mode = $('output').value;
    const options = mode === 'play' ? '--set pier=true' : '--set live=false --views shot';
    $('film-command').textContent = `bin/threefold ${mode} scenes/silverscreen.js --set film=${active.id} --set time=${frame / fps} ${options}`;
  }
  $('output').onchange = command;
  function update() {
    time.value = frame;
    command();
    const pad = (n) => String(n).padStart(2, '0');
    $('timecode').textContent = pad(Math.floor(frame / fps)) + ':' + pad(frame % fps) + ' / 30:00';
    const shot = starts.findLastIndex((s) => s * fps <= frame);
    shots.forEach((el, i) => el.setAttribute('aria-pressed', String(i === shot)));
    if (!playing && active) {
      const query = new URLSearchParams({ silverscreen: active.id, t: String(frame / fps) });
      history.replaceState(null, '', '?' + query);
      $('original').href = base + '?film=' + active.id + '&t=' + frame / fps;
    }
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(raf);
    play.textContent = 'Play';
    update();
  }
  function fail(reason) {
    clearTimeout(timer);
    loaded = false;
    pause();
    controls(false);
    port?.close();
    $('viewport').setAttribute('aria-busy', 'false');
    $('viewport').setAttribute('data-error', '');
    $('loading').textContent = 'Silverscreen could not render. ' + reason + ' ';
    const retry = document.createElement('button');
    retry.textContent = 'Retry';
    retry.onclick = () => location.reload();
    $('loading').append(retry);
  }
  function draw() {
    if (loaded && !pending && !saving) {
      pending = true;
      port.postMessage({ time: frame / fps, width: Number(quality.value) });
    }
  }
  function seek(value) {
    frame = value;
    pause();
    draw();
  }
  play.onclick = () => {
    if (playing) return pause();
    if (frame === last) frame = 0;
    const start = performance.now() - (frame * 1000) / fps;
    playing = true;
    play.textContent = 'Pause';
    function tick(now) {
      const next = Math.min(last, Math.max(frame, Math.floor(((now - start) * fps) / 1000)));
      if (next !== frame) {
        frame = next;
        update();
        draw();
      }
      if (frame === last) pause();
      else raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
  };
  time.oninput = () => seek(time.valueAsNumber);
  quality.onchange = draw;
  $('defold').onclick = () => {
    pause();
    copy($('film-command').textContent);
  };
  still.onclick = () => {
    pause();
    saving = true;
    controls(false);
    still.textContent = 'Rendering…';
    timer = setTimeout(() => fail('Export timed out. Try a different scene.'), 120000);
    port.postMessage({ time: frame / fps, width: 1920, save: true });
  };
  function open(film) {
    port?.close();
    clearTimeout(timer);
    active = film;
    pause();
    loaded = pending = saving = false;
    controls(false);
    still.textContent = 'Save PNG · 1080p ↓';
    $('film').value = film.id;
    $('film-title').textContent = film.title;
    $('viewport').removeAttribute('data-error');
    $('viewport').setAttribute('aria-busy', 'true');
    $('loading').textContent = 'Preparing ' + film.title + '…';
    const child = document.createElement('iframe');
    child.title = film.title + ' by Gökay Aydoğan';
    child.sandbox = 'allow-scripts';
    child.src = '/packages/preview/browser/silverscreen.html' + (local ? '?local' : '');
    const { port1, port2 } = new MessageChannel();
    port = port1;
    timer = setTimeout(() => fail('Loading timed out.'), 60000);
    child.onload = () => child.contentWindow.postMessage(film, '*', [port2]);
    port.onmessage = ({ data }) => {
      if (port1 !== port) return;
      if (data.error) return fail(data.error);
      if (data.ready) {
        loaded = true;
        draw();
        return;
      }
      if (data.blob instanceof Blob && data.blob.type === 'image/png' && saving) {
        clearTimeout(timer);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(data.blob);
        a.download = 'silverscreen-' + film.id + '-' + frame + '.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        saving = false;
        still.textContent = 'Save PNG · 1080p ↓';
        controls(true);
        draw();
      } else if (typeof data.time === 'number') {
        pending = false;
        if (!saving) clearTimeout(timer);
        $('viewport').setAttribute('aria-busy', 'false');
        if (!saving) controls(true);
        if (data.time !== frame / fps || data.width !== Number(quality.value)) draw();
      }
    };
    $('screen').replaceChildren(child);
  }
  controls(false);
  update();
  try {
    const response = await fetch(source + 'src/films.json', { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error('The scene catalog is unavailable.');
    const films = (await response.json()).filter(
      (f) => typeof f?.id === 'string' && /^[a-z0-9_-]+$/.test(f.id) && typeof f.title === 'string',
    );
    if (!films.length) throw Error('Empty catalog.');
    $('film').replaceChildren(...films.map((f) => new Option(f.title, f.id)));
    $('film').disabled = false;
    $('film').onchange = () => open(films[$('film').selectedIndex]);
    open(films.find((f) => f.id === params.get('silverscreen')) || films[0]);
  } catch (e) {
    fail(e.message);
  }
}
