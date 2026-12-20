// Test the release copies served by the launcher. The bridge observes state.
// Keyboard and touch events go through Chromium and the Defold canvas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitForState } from '../packages/preview/tours/run.mjs';
import { browserGesture, waitForHold } from '../packages/preview/tours/gesture.mjs';
import { launch, serve, BRIDGE_SHIM } from '../packages/preview/automation/session.mjs';

// An extracted archive can be checked with the exact same launch tests.
const dest = process.argv[2] ? path.resolve(process.argv[2]) : fileURLToPath(new URL('../artifacts/arcade/', import.meta.url));
const out = path.resolve(dest, '../arcade-check');
if (!fs.existsSync(path.join(dest,'games.json'))) throw Error('Run npm run arcade:build first.');
fs.mkdirSync(out, {recursive:true});
const checks = {
  bellwether: ['e', s => s.inputFocus === 'terminal' && s.objects.terminal.focused],
  railway: ['c', s => s.objects.engine.aboard],
  sidescroller: ['w', s => !s.objects.ranger.grounded && s.objects.ranger.active],
  skate: ['Space', s => s.objects.deck.air && s.objects.deck.trick === 'ollie'],
  wave_shooter: ['e', s => s.objects.survivor.shots > 0],
};
for (const name of ['README.txt','credits/ThreeFold.txt','fonts/OFL.txt', ...Object.keys(checks).map(id=>'credits/'+id+'.md')])
  assert.ok(fs.statSync(path.join(dest,name)).size > 0,'Missing credits or instructions: '+name);
const issues = [];
const server = await serve([['/',dest]]);
const origin = 'http://127.0.0.1:' + server.address().port + '/';
const browser = await launch({offline:true});

async function menu(viewport, mobile=false) {
  const page = await browser.newPage({viewport, isMobile:mobile, hasTouch:mobile, deviceScaleFactor:mobile ? 2 : 1});
  page.on('pageerror', e => issues.push(e.message));
  page.on('response', r => { if (r.status() >= 400) issues.push(r.status() + ' ' + r.url()); });
  page.on('console', m => { if (/THREEFOLD_SCRIPT_ERROR|ERROR:(SCRIPT|RESOURCE|GRAPHICS|SOUND)/.test(m.text())) issues.push(m.text()); });
  await page.addInitScript(BRIDGE_SHIM);
  await page.goto(origin);
  await page.locator('.game').first().waitFor();
  const ids = await page.locator('.game').evaluateAll(items => items.map(a => new URL(a.href).searchParams.get('play')));
  assert.deepEqual(ids.sort(), Object.keys(checks).sort());
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.querySelectorAll('img')].map(img=>img.decode()));
  });
  await checkPage(page, mobile ? 'library-phone' : 'library');
  return page;
}

async function checkPage(page, name) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name+' overflows');
  await page.screenshot({path:path.join(out,name+'.png'), fullPage:true});
}

async function openGame(page, id, phone=false, screenshot=phone ? id+'-phone' : id) {
  const link = page.locator('[href="?play='+id+'"]');
  if (phone) await link.tap();
  else await link.click();
  const frame = await (await page.waitForSelector('iframe')).contentFrame();
  await frame.waitForFunction(() => window.threefold_ready || window.threefold_error, undefined, {timeout:90000});
  assert.ok(await frame.evaluate(() => window.threefold_ready && !window.threefold_error), id+' failed to start');
  const guide = await page.locator('#help').textContent();
  assert.ok(guide.trim(), id+' missing primary controls');
  assert.equal(await page.locator('#alternate summary').textContent(), phone ? 'Keyboard guide' : 'Touch guide');
  assert.notEqual(await page.locator('#alternate p').textContent(), guide);
  if (phone) assert.doesNotMatch(guide, /WASD|Shift|Space|keyboard|press [A-Z]\b/i, id+' shows keyboard instructions on touch');
  assert.ok((await page.locator('#buttons').textContent()).trim(), id+' missing controller guide');
  if (!phone && id==='wave_shooter') {
    await page.evaluate(() => window.dispatchEvent(new Event('gamepadconnected')));
    assert.ok(await page.locator('#buttons').isVisible(), 'Controller guide stayed closed');
    await checkPage(page,'controller-guide');
    await page.locator('#pad').evaluate(element => { element.open=false; });
  }
  const state = async () => {
    let timer;
    try {
      return await Promise.race([
        frame.evaluate(() => window.threefold.run({cmd:'state'})),
        new Promise((_, reject) => { timer = setTimeout(() => reject(Error(id+' state query timed out')), 15000); }),
      ]);
    } finally { clearTimeout(timer); }
  };
  const initial = await state();
  assert.ok(!checks[id][1](initial), id+' started with input already active');
  const actor = {bellwether:'player', railway:'engine', sidescroller:'ranger', skate:'deck', wave_shooter:'survivor'}[id];
  assert.equal(initial.objects[actor].method, phone ? 'touch' : 'keys', id+' showed incorrect initial controls');
  await checkPage(page, screenshot);
  const canvas = frame.locator('canvas').first();
  const rect = await canvas.boundingBox();
  assert.ok(rect?.width > 220 && rect.height > 120, id+' missing canvas');
  return {state,rect,canvas};
}

try {
  const desktop = await menu({width:1440,height:936});
  let dug;
  for (const [id, [key, active]] of Object.entries(checks)) {
    const {state,canvas,rect} = await openGame(desktop, id);
    if (id === 'railway' && await desktop.isVisible('#fullscreen')) {
      await desktop.click('#fullscreen');
      await desktop.waitForFunction(() => !!document.fullscreenElement);
      await desktop.evaluate(() => document.exitFullscreen());
      await desktop.waitForFunction(() => !document.fullscreenElement &&
        document.activeElement === document.querySelector('iframe') &&
        document.activeElement.contentDocument.activeElement.tagName === 'CANVAS', undefined, {timeout:5000});
    }
    // Hold each physical key through one Defold input poll, like tour.press.
    const press = async name => {
      await desktop.keyboard.down(name);
      try { await state(); } finally { await desktop.keyboard.up(name); }
    };
    await press(key);
    assert.ok(active(await state()), id+' ignored '+key);
    if (id === 'sidescroller' || id === 'wave_shooter') {
      const [actor,ambience] = id === 'sidescroller' ? ['ranger','wind'] : ['survivor','street'];
      // Move focus to the surrounding launcher during a held action. The
      // HTML5 engine may suspend polling until focus returns to the canvas.
      await desktop.keyboard.down('d');
      await state();
      await desktop.locator('#back').focus();
      await desktop.keyboard.up('d');
      await canvas.focus();
      await waitForState({run:state},{objects:{[actor]:{paused:true}}});
      const frozen = await state();
      assert.equal(frozen.sounds[ambience].paused, true);
      await press('e');
      await press('ShiftLeft');
      assert.deepEqual((await state()).objects[actor], frozen.objects[actor], id+' moved during pause');
      await checkPage(desktop,id+'-paused');
      await press('p');
      await waitForState({run:state},{objects:{[actor]:{paused:false}}});
      assert.equal((await state()).sounds[ambience].playing, true);
      console.log(id+' paused on focus loss and resumed with P');
    }
    if (id === 'railway') {
      await press('d');
      await desktop.keyboard.down('x');
      await state();
      await desktop.locator('#back').focus();
      await desktop.keyboard.up('x');
      await canvas.focus();
      const cleared = await state();
      dug = cleared.objects.engine.dug;
      assert.ok(dug > 0 && cleared.objects.engine.remaining > 0);
      assert.equal(cleared.objects.engine.branch,1);
      let current;
      do {
        current = await state();
        assert.equal(current.objects.engine.dug,dug,'excavation continued after losing focus');
      } while (current.clock - cleared.clock < .45);
    }
    if (id === 'skate') {
      await waitForState({run:state},{objects:{deck:{air:false}}},3);
      await desktop.mouse.move(rect.x+rect.width*.5,rect.y+rect.height*.5);
      await desktop.mouse.down();
      await state();
      await desktop.mouse.move(rect.x+rect.width*.28,rect.y+rect.height*.5);
      await state();
      await desktop.locator('#back').focus();
      await canvas.focus();
      await desktop.mouse.up();
      await state();
      assert.equal((await state()).objects.deck.air,false,'a blurred swipe launched a trick');
      await waitForState({run:state},{objects:{deck:{paused:true}}});
      const frozen = await state();
      assert.equal(frozen.sounds.rolling.paused,true);
      await press('j');
      assert.equal((await state()).objects.deck.remaining,frozen.objects.deck.remaining);
      await press('p');
      await waitForState({run:state},{objects:{deck:{paused:false}}});
      await desktop.keyboard.down('d');
      await waitForState({run:state},{objects:{deck:{method:'keys'}}});
      await state();
      await desktop.keyboard.up('d');
      assert.ok((await state()).objects.deck.yaw > frozen.objects.deck.yaw,'skateboard did not turn');
    }
    await desktop.click('#back');
    console.log(id+' opened and responded to '+key);
  }
  // Leave the game through the launcher and return after playing another
  // title. The built release must restore the save without a test command.
  const train = await openGame(desktop,'railway',false,'railway-resume');
  await waitForState({run:train.state},{objects:{engine:{dug,branch:1,aboard:false}}});
  console.log('Orchard Line kept the excavation and selected branch across visits');
  await desktop.close();

  const phone = await menu({width:390,height:844}, true);
  for (const id of ['skate','railway','bellwether','sidescroller','wave_shooter']) {
    if (id === 'railway') await phone.setViewportSize({width:844,height:390});
    const {rect,state,canvas} = await openGame(phone,id,true);
    const control = spec => browserGesture(phone,canvas,spec,
      async () => (await state()).clock,
      clock => waitForHold({run:state}, {timeout:2,...spec}, clock, waitForState));
    if (id === 'skate') {
      assert.ok(rect.height > rect.width && rect.height > 480, 'portrait game should fill most of the phone');
      const wait = deck => waitForState({run:state},{objects:{deck}},4);
      for (const portrait of [true,false]) {
        if (!portrait) await phone.setViewportSize({width:844,height:390});
        await wait({portrait, bonus:!portrait});
        await control({fingers:[[[.29,.68],[.69,.7]],[[.29,.68],[.52,.3]]]});
        await wait({air:true, trick:'tre', catchable:true});
        await control({touch:[[.5,.5]]});
        await wait({air:false, landed:true, bonus:true});
        await checkPage(phone,portrait ? 'skate-bonus' : 'skate-rotated');
        if(portrait){
          const before=(await state()).objects.deck;
          await control({touch:[[.30,.94]],seconds:.19});
          const after=(await state()).objects.deck;
          assert.ok(after.yaw>before.yaw && after.pop===before.pop,'the right arrow should only steer');
        }
      }
    } else if (id === 'railway') {
      // Deliberately send both edges back to back. The synthesized mouse
      // button alone can lose a tap on slower devices.
      await phone.touchscreen.tap(rect.x+rect.width*1023/1280,rect.y+rect.height*659/720);
      await state();
      assert.ok(checks[id][1](await state()), id+' ignored a fast tap');
    } else if (id === 'bellwether') {
      await phone.touchscreen.tap(rect.x+rect.width*.5,rect.y+rect.height*.5);
      await state();
      const atDesk = await state();
      assert.ok(atDesk.objects.player.touch && checks[id][1](atDesk), 'terminal did not accept touch');
      await checkPage(phone,id+'-controls');
    } else {
      const fingers = id === 'sidescroller' ? [[.09,.87],[.9,.87]] : [[.19,.81],[.9,.87]];
      const objects = id === 'sidescroller'
        ? {ranger:{active:true,attacks:1}} : {survivor:{steering:true,shots:1}};
      await control({fingers:[fingers],until:{objects}});
      const after = await state();
      if (id === 'sidescroller') assert.ok(after.objects.ranger.x < 260);
      else assert.equal(after.objects.survivor.steering,false);
      await checkPage(phone,id+'-controls');
    }
    await phone.tap('#back');
    await phone.locator('.game').first().waitFor();
    console.log(id+' passed touch controls in a phone viewport');
  }
  await phone.setViewportSize({width:390,height:844});
  const card = await openGame(phone,'skate',true,'skate-resume');
  await waitForState({run:card.state},{objects:{deck:{bonus:true,air:false,portrait:true}}});
  console.log('After Hours kept the bonus stamp across visits');
  await phone.close();
  assert.deepEqual(issues,[]);
  console.log('Arcade passed. Screenshots in '+out);
} finally {
  await browser.close();
  server.close();
}
