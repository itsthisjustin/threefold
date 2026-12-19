// Optional desktop driver. Send the *bound action* to the script host.
// This exercises game logic, never claims OS keyboard or touch coverage.
import { controllerInput } from './gamepad.mjs';
import { checkPoint, checkDuration, gesture, waitForHold } from './gesture.mjs';

const aliases = {
  ArrowLeft:'LEFT', ArrowRight:'RIGHT', ArrowUp:'UP', ArrowDown:'DOWN',
  ShiftLeft:'LSHIFT', ShiftRight:'RSHIFT', ControlLeft:'LCTRL', ControlRight:'RCTRL',
  Escape:'ESC', ' ':'SPACE',
};
export function actionBindings(bindingFile) {
  const result = { key:new Map(), mouse:new Map(), touch:new Map(), gamepad:new Map() };
  for (const [,kind,code,name] of bindingFile.matchAll(/(key|mouse|touch|gamepad)_trigger\s*\{\s*input:\s*(?:KEY_|MOUSE_(?:BUTTON_)?|TOUCH_|GAMEPAD_)(\w+)\s*action:\s*"([\w.-]+)"\s*\}/g))
    result[kind].set(code,name);
  return result;
}

export function keyAction(bindings,key) {
  const code=aliases[key] || key.replace(/^Key(?=[A-Z]$)|^Digit(?=\d$)/,'').toUpperCase();
  const name=bindings.key.get(code);
  if (!name) throw new Error('No bound action for '+key);
  return name;
}

export function wheelCode(direction) {
  if (direction !== 'up' && direction !== 'down') throw Error('Expected wheel direction up or down');
  return direction === 'up' ? 'WHEEL_UP' : 'WHEEL_DOWN';
}

const button = (name,down) => ({name,pressed:down,released:!down,value:down?1:0});
export async function scriptInput(s, spec, bindings, waitForState) {
  const send = async (actions, held=false) => {
    const result = await s.run({cmd:'test_input',actions,held});
    if (!result?.ok) throw new Error(result?.error || 'No input acknowledgement');
    return result.clock;
  };
  if (spec.gamepad !== undefined) {
    const { values, disconnect } = controllerInput(spec);
    const actions = new Map();
    for (const [code, value] of values) {
      const name = bindings.gamepad.get(code);
      if (!name) throw Error('No bound gamepad action for ' + code);
      actions.set(name, Math.max(value, actions.get(name) ?? 0));
    }
    const unplug = bindings.gamepad.get('DISCONNECTED');
    if (disconnect && !unplug) throw Error('Testing disconnect requires a GAMEPAD_DISCONNECTED binding');
    if (!s.gamepad) {
      const connect = bindings.gamepad.get('CONNECTED');
      if (connect) await send([{name:connect, gamepad:0, gamepad_name:'ThreeFold test controller'}]);
      s.gamepad = true;
    }
    const hold = spec.seconds !== undefined || spec.until !== undefined;
    const held = Array.from(actions, ([name,value]) => ({name, gamepad:0, value, pressed:true, released:false}));
    try {
      const clock = await send(held, hold);
      if (hold) await waitForHold(s, spec, clock, waitForState);
    } finally {
      // Disconnect is its own event. A device can disappear mid-press.
      if (disconnect) {
        s.gamepad = false;
        await send([{name:unplug, gamepad:0}]);
      } else await send(held.map(({name}) => ({...button(name,false), gamepad:0})));
    }
    return { via:'actions', player:(await s.run({cmd:'state'})).player };
  }
  const press = async (keys,hold=false) => {
    const names = [...new Set([].concat(keys).map(key => keyAction(bindings,key)))];
    if (!names.length) throw new Error('Expected a key to hold');
    if (hold) checkDuration(spec);
    try {
      const t = await send(names.map(name => button(name,true)),hold);
      if (hold) await waitForHold(s, spec, t, waitForState);
    } finally { await send(names.map(name => button(name,false))); }
  };
  const [width,height] = [1280,720]; // logical resolution of preview/game.project
  const pointer = (x,y) => {
    const [px,py] = s.pointer || [x,y];
    s.pointer = [x,y];
    return {x,y,dx:x-px,dy:y-py,screen_x:x,screen_y:y};
  };
  const point = xy => {
    checkPoint(xy);
    return pointer(width*xy[0],height*(1-xy[1]));
  };
  const click = bindings.mouse.get('LEFT');
  if (spec.click || spec.point) {
    const xy = point(spec.click ?? spec.point);
    await send([xy]);
    if (spec.click) {
      if (!click) throw new Error('No left mouse action');
      const at = point(spec.click);
      await send([{...button(click,true),...at}]);
      await send([{...button(click,false),...at}]);
    }
  }
  if (spec.touch !== undefined || spec.fingers !== undefined) {
    const multi = bindings.touch.get('MULTI');
    if (spec.fingers && !multi) throw new Error('Multi-touch requires a touch binding');
    if (!multi && !click) throw new Error('No touch or primary mouse action');
    const hold = spec.seconds !== undefined || spec.until !== undefined;
    await gesture(spec, async (type, previous, next) => {
      const lifted = previous.filter(p => !next.some(q => q.id === p.id));
      const contacts = [...next,...lifted].map(({id,x,y}) => {
        const start = previous.find(p => p.id === id);
        return {
          id, x:x*width, y:(1-y)*height,
          dx:start ? (x-start.x)*width : 0, dy:start ? (start.y-y)*height : 0,
          pressed:!start, released:!next.some(p => p.id === id), tap_count:1,
        };
      });
      const actions = [];
      const mouse = contacts.find(p => p.id === 0);
      if (click && mouse) {
        s.pointer = [mouse.x, mouse.y];
        actions.push({name:click, ...mouse, screen_x:mouse.x, screen_y:mouse.y, value:mouse.released ? 0 : 1});
      }
      if (multi) actions.push({name:multi,touch:contacts});
      return send(actions, hold && type !== 'touchEnd');
    }, clock => waitForHold(s, spec, clock, waitForState));
  }
  if (spec.press) for (const k of [].concat(spec.press)) await press(k);
  if (spec.mouse) {
    if (!s.pointer) await send([pointer(width/2,height/2)]);
    const n = spec.steps ?? 10;
    if (!(Number.isInteger(n) && n>0)) throw new Error('Expected a positive mouse step count');
    for (let i=0; i<n; i++) {
      const [x,y]=s.pointer;
      await send([pointer(x+spec.mouse[0]/n,y-spec.mouse[1]/n)]);
    }
  }
  if (spec.wheel !== undefined) {
    const name = bindings.mouse.get(wheelCode(spec.wheel));
    if (!name) throw Error('No bound action for wheel ' + spec.wheel);
    const at = pointer(...(s.pointer ?? [width/2,height/2]));
    await send([{...button(name,true),...at}]);
    await send([{...button(name,false),...at}]);
  }
  if (spec.hold) await press(spec.hold,true);
  return { via:'actions',player:(await s.run({cmd:'state'})).player };
}
