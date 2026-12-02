// Sunset Ridge GP — bootstrap.
//
// Wires input, audio, renderer and the race state machine together, runs a
// fixed-timestep loop, and handles the deterministic screenshot scenes
// (?shot=start|play|end&seed=N) used for captures.

import { createGame, updateGame, beginRace, selectTrack } from './game.js';
import { createRenderer, resizeRenderer, renderFrame, titleLayout } from './render.js';
import { createInput } from './input.js';
import { createAudioEngine } from './audio.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(window.location.search);
const shotScene = params.get('shot');
const shotSeed = parseInt(params.get('seed') || '1', 10) || 1;

const renderer = createRenderer(canvas);
const game = createGame();
const input = createInput(canvas);
const audio = createAudioEngine();

function resize() {
  resizeRenderer(renderer, window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

// Audio may only start after a user gesture: unlock on first input.
function unlockAudio() {
  audio.ensure();
}
window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });

// Keep the screen-reader live region in step with the race.
let lastStatus = '';
function syncStatus() {
  if (game.statusText !== lastStatus) {
    lastStatus = game.statusText;
    statusEl.textContent = lastStatus;
  }
}

// Title-screen clicks: the track cards pick a track, the button starts.
function handleTitleClick(click) {
  if (game.phase !== 'title') return;
  const layout = titleLayout(renderer.w, renderer.h);
  for (let i = 0; i < layout.cards.length; i++) {
    const c = layout.cards[i];
    if (click.x >= c.x && click.x <= c.x + c.w && click.y >= c.y && click.y <= c.y + c.h) {
      selectTrack(game, i);
      audio.click();
      return;
    }
  }
  const b = layout.startBtn;
  if (click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h) {
    beginRace(game, audio);
  }
}

// ---------------------------------------------------------------------------
// Screenshot scenes (?shot=...): render the deterministic scene and keep
// repainting it so a headless capture always lands on a finished frame.
// ---------------------------------------------------------------------------
if (shotScene) {
  import('./shots.js').then(({ renderShot }) => {
    const sceneGame = renderShot(renderer, shotScene, shotSeed);
    statusEl.textContent = sceneGame.statusText;
    const repaint = (now) => {
      renderFrame(renderer, sceneGame, now);
      requestAnimationFrame(repaint);
    };
    requestAnimationFrame(repaint);
  });
} else {
  // -------------------------------------------------------------------------
  // Interactive game loop: fixed 60 Hz simulation, render every frame.
  // -------------------------------------------------------------------------
  const STEP = 1 / 60;
  let last = performance.now();
  let accumulator = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    let elapsed = (now - last) / 1000;
    last = now;
    if (elapsed > 0.25) elapsed = 0.25; // tab was hidden: don't spiral
    accumulator += elapsed;

    let steps = 0;
    while (accumulator >= STEP && steps < 5) {
      const click = input.takeClick();
      if (click) handleTitleClick(click);
      updateGame(game, input, audio, STEP);
      input.endTick();
      accumulator -= STEP;
      steps += 1;
    }
    if (steps === 5) accumulator = 0;

    const click = input.takeClick();
    if (click) handleTitleClick(click);
    renderFrame(renderer, game, now);
    syncStatus();
  }

  requestAnimationFrame(frame);
}
