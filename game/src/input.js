// Keyboard and pointer input. Held keys give a steering direction; one-shot presses (start,
// restart, pause, end the day, mute, a click's context action) are queued as bit flags and taken
// once by the loop, so a press between two frames is never lost and never counted twice. The
// mouse steers WREN toward the cursor; holding the button waters, a quick click acts on the bed
// under the cursor. SPACE holds water on the bed WREN stands nearest.

import { FIELD } from './config.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_END_DAY = 4;
export const ACTION_MUTE = 8;
export const ACTION_CLICK = 16;

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const END_DAY = new Set(['KeyE', 'Enter']);
const MUTE = new Set(['KeyM']);
const SEEDS = new Set(['Digit1', 'Digit2', 'Digit3', 'Digit4']);

export function createInput(target) {
  let up = false;
  let down = false;
  let left = false;
  let right = false;
  let spaceHeld = false;
  let pointerHeld = false;
  let pointerX = FIELD.width / 2;
  let pointerY = FIELD.height / 2;
  let pointerSeen = false;
  let actions = 0;
  let seedQueued = -1;
  let clickX = 0;
  let clickY = 0;

  /** Client pixels to field pixels: the renderer centres the 1280x720 field in the window. */
  function toField(clientX, clientY) {
    const rect = target.getBoundingClientRect();
    const scale = Math.min(rect.width / FIELD.width, rect.height / FIELD.height);
    const offsetX = (rect.width - FIELD.width * scale) / 2;
    const offsetY = (rect.height - FIELD.height * scale) / 2;
    return { x: (clientX - rect.left - offsetX) / scale, y: (clientY - rect.top - offsetY) / scale };
  }

  window.addEventListener('keydown', (event) => {
    if (UP.has(event.code)) up = true;
    else if (DOWN.has(event.code)) down = true;
    else if (LEFT.has(event.code)) left = true;
    else if (RIGHT.has(event.code)) right = true;
    else if (SEEDS.has(event.code)) seedQueued = Number(event.code.slice(-1)) - 1;
    else if (!CONFIRM.has(event.code) && !PAUSE.has(event.code) && !END_DAY.has(event.code) && !MUTE.has(event.code)) return;
    // Enter sits in both CONFIRM and END_DAY, so each set is checked on its own: a shared
    // else-if chain would swallow the second flag.
    if (CONFIRM.has(event.code)) {
      if (event.code === 'Space') spaceHeld = true;
      if (!event.repeat) actions |= ACTION_CONFIRM;
    }
    if (END_DAY.has(event.code) && !event.repeat) actions |= ACTION_END_DAY;
    if (PAUSE.has(event.code) && !event.repeat) actions |= ACTION_PAUSE;
    if (MUTE.has(event.code) && !event.repeat) actions |= ACTION_MUTE;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (UP.has(event.code)) up = false;
    else if (DOWN.has(event.code)) down = false;
    else if (LEFT.has(event.code)) left = false;
    else if (RIGHT.has(event.code)) right = false;
    else if (event.code === 'Space') spaceHeld = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    up = false;
    down = false;
    left = false;
    right = false;
    spaceHeld = false;
    pointerHeld = false;
  });
  target.addEventListener('pointermove', (event) => {
    const point = toField(event.clientX, event.clientY);
    pointerX = point.x;
    pointerY = point.y;
    pointerSeen = true;
  });
  target.addEventListener('pointerdown', (event) => {
    const point = toField(event.clientX, event.clientY);
    pointerX = point.x;
    pointerY = point.y;
    pointerSeen = true;
    pointerHeld = true;
    clickX = point.x;
    clickY = point.y;
    actions |= ACTION_CLICK | ACTION_CONFIRM;
  });
  target.addEventListener('pointerup', () => {
    pointerHeld = false;
  });
  target.addEventListener('pointercancel', () => {
    pointerHeld = false;
  });

  return {
    /** Unit vector: keyboard first (8-way), else steer toward the cursor when it has moved. */
    direction(playerX, playerY) {
      const kx = (right ? 1 : 0) - (left ? 1 : 0);
      const ky = (down ? 1 : 0) - (up ? 1 : 0);
      if (kx !== 0 || ky !== 0) {
        const length = Math.sqrt(kx * kx + ky * ky);
        return { x: kx / length, y: ky / length };
      }
      if (!pointerSeen) return { x: 0, y: 0 };
      const dx = pointerX - playerX;
      const dy = pointerY - playerY;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance < 10) return { x: 0, y: 0 };
      return { x: dx / distance, y: dy / distance };
    },
    /** SPACE held, or the pointer button held: water in the same frame the button goes down. */
    waterHeld() {
      return spaceHeld || pointerHeld;
    },
    spaceHeld() {
      return spaceHeld;
    },
    pointerHeld() {
      return pointerHeld;
    },
    /** The field point under the cursor, when the pointer button is held. */
    waterPoint() {
      if (!pointerHeld) return null;
      return { x: pointerX, y: pointerY };
    },
    /** The field point of the last click, for the bed context action. */
    clickPoint() {
      return { x: clickX, y: clickY };
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The seed key (0-3) pressed since the last call, or -1 when none was pressed. */
    takeSeed() {
      const taken = seedQueued;
      seedQueued = -1;
      return taken;
    },
  };
}
