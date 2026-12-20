const games = await fetch('games.json').then(r => r.json());
const id = new URLSearchParams(location.search).get('play');
const $ = name => document.getElementById(name);
const game = games.find(entry => entry.id === id);
if (game) {
  document.body.classList.add('playing');
  if (game.id === 'skate') $('screen').classList.add('responsive');
  $('player').hidden = $('back').hidden = false;
  document.title = game.title + ' | ThreeFold Arcade';
  $('title').textContent = game.title;
  // Match the game's primary pointer preference while keeping both guides available.
  const coarse = matchMedia('(pointer: coarse)');
  const fine = matchMedia('(pointer: fine)');
  function showGuides() {
    const touch = coarse.matches || (navigator.maxTouchPoints > 0 && !fine.matches);
    $('help').textContent = touch ? game.touch : game.keyboard;
    const other = $('alternate');
    other.querySelector('summary').textContent = touch ? 'Keyboard guide' : 'Touch guide';
    other.querySelector('p').textContent = touch ? game.keyboard : game.touch;
  }
  showGuides();
  coarse.addEventListener('change', showGuides);
  fine.addEventListener('change', showGuides);
  $('buttons').textContent = game.controller;
  window.addEventListener('gamepadconnected', () => { $('pad').open = true; });
  const frame = document.createElement('iframe');
  frame.src = game.id + '/index.html';
  frame.title = game.title;
  frame.allow = 'autoplay; fullscreen';
  // Defold listens for keys on the canvas. Focusing only the frame
  // leaves them on its body when the browser restores the window.
  function focusGame() {
    frame.contentWindow.focus();
    frame.contentDocument.querySelector('canvas')?.focus({ preventScroll: true });
  }
  frame.onload = focusGame;
  document.addEventListener('fullscreenchange', focusGame);
  $('screen').append(frame);
  $('fullscreen').hidden = !document.fullscreenEnabled;
  $('fullscreen').onclick = async () => {
    try {
      await $('screen').requestFullscreen();
    } catch {
      $('fullscreen').hidden = true;
      focusGame();
    }
  };
} else {
  $('library').hidden = false;
  for (const { id, image, title, genre } of games) {
    const a = document.createElement('a');
    a.className = 'game';
    a.href = '?play=' + id;
    a.innerHTML = '<img alt=""><div class="title"><div><strong></strong><small></small></div><span aria-hidden="true">▶</span></div>';
    a.querySelector('img').src = 'images/' + image;
    a.querySelector('strong').textContent = title;
    a.querySelector('small').textContent = genre;
    $('games').append(a);
  }
}
