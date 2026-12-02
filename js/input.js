// Unified keyboard / mouse / gamepad input. One action state, refreshed once per frame.
import { G, clamp } from './util.js';

const keys = new Set();
const keyEdge = new Set();
let mouseDX = 0, mouseDY = 0, mouseL = false, mouseR = false, mouseLEdge = false, wheel = 0;
let padPrev = [];
let lastDevice = 'kb';

const I = G.input = {
  moveX: 0, moveY: 0, lookX: 0, lookY: 0,
  throttle: 0, brake: 0, steer: 0, handbrake: false,
  sprint: false, jump: false, enter: false, fire: false, fireAlt: false, firePressed: false, aim: false,
  nextWeapon: false, prevWeapon: false, horn: false, pause: false, map: false, skip: false, reload: false,
  lookBack: false,
  menuUp: false, menuDown: false, menuLeft: false, menuRight: false, menuAccept: false, menuBack: false,
  usingPad: false,
};

export function initInput(canvas) {
  addEventListener('keydown', e => {
    if (e.repeat) { if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault(); return; }
    keys.add(e.code); keyEdge.add(e.code); lastDevice = 'kb';
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); mouseL = mouseR = false; });
  canvas.addEventListener('mousedown', e => {
    lastDevice = 'kb';
    if (G.mode === 'play' && document.pointerLockElement !== canvas) { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); return; }
    if (e.button === 0) { mouseL = true; mouseLEdge = true; }
    if (e.button === 2) mouseR = true;
  });
  addEventListener('mouseup', e => { if (e.button === 0) mouseL = false; if (e.button === 2) mouseR = false; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('mousemove', e => {
    if (document.pointerLockElement === canvas) { mouseDX += e.movementX; mouseDY += e.movementY; }
  });
  addEventListener('wheel', e => { wheel += Math.sign(e.deltaY); }, { passive: true });
}

const dz = v => Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84;

export function pollInput() {
  const k = c => keys.has(c), ke = c => keyEdge.has(c);
  const sens = G.settings.sens;
  // keyboard + mouse
  let moveX = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
  let moveY = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
  let lookX = mouseDX * 0.0024 * sens, lookY = mouseDY * 0.0024 * sens;
  let throttle = k('KeyW') || k('ArrowUp') ? 1 : 0, brake = k('KeyS') || k('ArrowDown') ? 1 : 0;
  let steer = moveX;
  let handbrake = k('Space'), sprint = k('ShiftLeft') || k('ShiftRight');
  let jump = ke('Space'), enter = ke('KeyF') || ke('Enter') && false, fire = mouseL || k('ControlLeft'), firePressed = mouseLEdge || ke('ControlLeft');
  let aim = mouseR, nextWeapon = ke('KeyE') || wheel > 0, prevWeapon = ke('KeyQ') || wheel < 0;
  let horn = k('KeyH'), pause = ke('Escape') || ke('KeyP'), map = ke('KeyM'), skip = ke('Enter'), reload = ke('KeyR');
  let lookBack = k('KeyC'), fireAlt = mouseL;
  let menuUp = ke('ArrowUp') || ke('KeyW'), menuDown = ke('ArrowDown') || ke('KeyS');
  let menuLeft = ke('ArrowLeft') || ke('KeyA'), menuRight = ke('ArrowRight') || ke('KeyD');
  let menuAccept = ke('Enter') || ke('Space'), menuBack = ke('Escape') || ke('Backspace');

  // gamepad (standard mapping)
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  let gp = null;
  for (const p of pads) if (p && p.connected && p.buttons.length >= 16) { gp = p; break; }
  if (gp) {
    const b = i => gp.buttons[i] ? gp.buttons[i].value : 0;
    const bp = i => b(i) > 0.5;
    const be = i => bp(i) && !padPrev[i];
    const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0);
    const any = lx || ly || rx || ry || gp.buttons.some(x => x.pressed);
    if (any) lastDevice = 'pad';
    if (lastDevice === 'pad') {
      moveX = clamp(moveX + lx, -1, 1); moveY = clamp(moveY - ly, -1, 1);
      lookX += rx * Math.abs(rx) * 0.05 * sens; lookY += ry * Math.abs(ry) * 0.035 * sens;
      throttle = Math.max(throttle, b(7)); brake = Math.max(brake, b(6));
      steer = clamp(steer + lx, -1, 1);
      handbrake = handbrake || bp(0) || bp(5); sprint = sprint || bp(0);
      jump = jump || be(2); enter = enter || be(3);
      fire = fire || b(7) > 0.4 || bp(1); firePressed = firePressed || (b(7) > 0.4 && !padPrev[7]) || be(1);
      aim = aim || b(6) > 0.4;
      nextWeapon = nextWeapon || be(5) || be(15); prevWeapon = prevWeapon || be(4) || be(14);
      horn = horn || bp(10); pause = pause || be(9); map = map || be(8); skip = skip || be(0) || be(9);
      reload = reload || be(2); lookBack = lookBack || bp(11); fireAlt = fireAlt || bp(1);
      menuUp = menuUp || be(12) || (ly < -0.6 && !(padPrev.ly < -0.6));
      menuDown = menuDown || be(13) || (ly > 0.6 && !(padPrev.ly > 0.6));
      menuLeft = menuLeft || be(14) || (lx < -0.6 && !(padPrev.lx < -0.6));
      menuRight = menuRight || be(15) || (lx > 0.6 && !(padPrev.lx > 0.6));
      menuAccept = menuAccept || be(0); menuBack = menuBack || be(1);
    }
    padPrev = gp.buttons.map(x => x.value > 0.5);
    padPrev[7] = b(7) > 0.4; padPrev.lx = lx; padPrev.ly = ly;
  }
  Object.assign(I, {
    moveX, moveY, lookX, lookY, throttle, brake, steer, handbrake, sprint, jump, enter, fire, firePressed, aim,
    nextWeapon, prevWeapon, horn, pause, map, skip, reload, lookBack, fireAlt,
    menuUp, menuDown, menuLeft, menuRight, menuAccept, menuBack, usingPad: lastDevice === 'pad',
  });
  keyEdge.clear(); mouseDX = mouseDY = 0; mouseLEdge = false; wheel = 0;
}

export function rumble(strength, ms) {
  if (!I.usingPad) return;
  const pads = navigator.getGamepads();
  for (const p of pads) if (p && p.vibrationActuator) p.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 }).catch(() => {});
}

// Button labels for prompts, depending on the device last used.
export function label(action) {
  const pad = I.usingPad;
  return ({
    enter: pad ? 'Y' : 'F', skip: pad ? 'A' : 'Enter', fire: pad ? 'RT' : 'Left Mouse', aim: pad ? 'LT' : 'Right Mouse',
    accept: pad ? 'A' : 'Enter', back: pad ? 'B' : 'Esc', sprint: pad ? 'A' : 'Shift', handbrake: pad ? 'A' : 'Space',
  })[action];
}
