// Sunset Ridge GP — keyboard + mouse input.
//
// A single polled state object: the game reads `drive()` every tick for the
// held keys, and `wasPressed(code)` for edge-triggered actions (pause,
// restart, start, track select). Clicks are reported in canvas CSS pixels
// so the title screen can hit-test its buttons.

export function createInput(canvas) {
  const held = new Set();
  const pressed = new Set();
  let lastClick = null;
  let anyKeyAt = 0;

  function onKeyDown(e) {
    // Arrow keys and space scroll the page — not while racing.
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (!e.repeat) {
      pressed.add(e.code);
      anyKeyAt = performance.now();
    }
    held.add(e.code);
  }

  function onKeyUp(e) {
    held.delete(e.code);
  }

  function onClick(e) {
    const rect = canvas.getBoundingClientRect();
    lastClick = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      at: performance.now(),
    };
    anyKeyAt = performance.now();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('click', onClick);

  // Drive state for this tick: throttle / brake / steer in [-1, 1].
  function drive() {
    const up = held.has('ArrowUp') || held.has('KeyW');
    const down = held.has('ArrowDown') || held.has('KeyS');
    const left = held.has('ArrowLeft') || held.has('KeyA');
    const right = held.has('ArrowRight') || held.has('KeyD');
    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steer: (left ? -1 : 0) + (right ? 1 : 0),
    };
  }

  // True once for the tick in which the key went down.
  function wasPressed(code) {
    return pressed.has(code);
  }

  // Consume the edge-triggered set at the end of each tick.
  function endTick() {
    pressed.clear();
  }

  // Take the most recent click (if any) and clear it.
  function takeClick() {
    const c = lastClick;
    lastClick = null;
    return c;
  }

  // Has the player pressed anything at all since the page loaded?
  function hasInteracted() {
    return anyKeyAt > 0 || lastClick !== null;
  }

  return { drive, wasPressed, endTick, takeClick, hasInteracted, held };
}
