// Sunset Ridge GP — race state machine.
//
// Phases: title -> countdown -> racing -> (paused) -> finished.
// Lap counting is checkpoint-gated: a lap only counts after the seven
// mid-lap gates have been crossed in order and the car then crosses the
// start/finish line, so cutting across the infield can never fake a lap.
// Positions rank by lap, then gates passed, then distance along the track.

import { LAPS, TRACKS, CARS, COUNTDOWN_SECONDS, SPEED_TO_KMH } from './config.js';
import { buildTrack, crossedGate } from './track.js';
import { createCarState, stepCar, separateCars } from './physics.js';
import { createAiDriver, aiInput, effectiveTopSpeed } from './ai.js';

const MAX_SKIDS = 800;
const MAX_PARTICLES = 240;

export function formatTime(seconds) {
  if (seconds == null || !isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

const ORDINALS = ['1st', '2nd', '3rd', '4th'];
export function ordinal(n) {
  return ORDINALS[n - 1] || `${n}th`;
}

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------
export function createGame() {
  const game = {
    phase: 'title', // title | countdown | racing | paused | finished
    trackIndex: 0,
    track: null,
    cars: [],
    drivers: [],
    raceTime: 0,
    countdown: 0,
    lastCountShown: 4,
    pausedFrom: 'racing',
    skids: [],
    particles: [],
    results: [],
    resultsFinal: false,
    finishGrace: 0,
    playerPosition: 1,
    statusText: 'Sunset Ridge GP — title screen',
    selectedTrack: 0,
    raceSeed: 1,
  };
  loadTrack(game, 0);
  return game;
}

// (Re)build the track and place the cars on the grid.
function loadTrack(game, trackIndex) {
  game.trackIndex = trackIndex;
  game.selectedTrack = trackIndex;
  game.track = buildTrack(TRACKS[trackIndex]);
  game.cars = CARS.map((def, i) => createCarState(def, game.track, i));
  game.drivers = game.cars.map((car, i) => createAiDriver(car, 11 + i * 37));
  game.cars.forEach((car) => {
    car.prevProgress = car.progress;
  });
  game.skids = [];
  game.particles = [];
  game.results = [];
  game.resultsFinal = false;
}

export function selectTrack(game, index) {
  if (game.phase !== 'title') return;
  if (index === game.selectedTrack) return;
  loadTrack(game, index);
  game.statusText = `Track selected: ${TRACKS[index].name}`;
}

// ---------------------------------------------------------------------------
// Race control
// ---------------------------------------------------------------------------
export function beginRace(game, audio) {
  loadTrack(game, game.selectedTrack);
  game.phase = 'countdown';
  game.countdown = COUNTDOWN_SECONDS;
  game.lastCountShown = COUNTDOWN_SECONDS + 1;
  game.raceTime = 0;
  game.finishGrace = 0;
  game.playerPosition = 4;
  game.statusText = 'Get ready — 3, 2, 1, GO!';
  if (audio) audio.ensure();
}

function completeLap(game, car) {
  // A finished car keeps circulating behind the field; crossing the line
  // again must not count as another finish (it once duplicated results).
  if (car.finished) return;
  const lapTime = game.raceTime - car.lapStartTime;
  car.lastLapTime = lapTime;
  if (car.bestLapTime == null || lapTime < car.bestLapTime) car.bestLapTime = lapTime;
  car.lap += 1;
  car.checkpointIndex = 0;
  car.lapStartTime = game.raceTime;
  if (car.lap > LAPS) {
    car.finished = true;
    car.totalTime = game.raceTime;
    car.finishRank = game.results.length + 1;
    game.results.push(car);
  }
}

function updatePositions(game) {
  const order = [...game.cars].sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finishRank && b.finishRank) return a.finishRank - b.finishRank;
    if (a.lap !== b.lap) return b.lap - a.lap;
    if (a.checkpointIndex !== b.checkpointIndex) return b.checkpointIndex - a.checkpointIndex;
    return b.progress - a.progress;
  });
  game.positions = order;
  const player = game.cars[0];
  game.playerPosition = order.indexOf(player) + 1;
  return order;
}

function rankResults(game) {
  // Finished cars first by finish order, then the rest by lap progress.
  const done = game.results.slice();
  const racing = game.cars
    .filter((c) => !c.finished)
    .sort((a, b) => {
      if (a.lap !== b.lap) return b.lap - a.lap;
      if (a.checkpointIndex !== b.checkpointIndex) return b.checkpointIndex - a.checkpointIndex;
      return b.progress - a.progress;
    });
  return [...done, ...racing];
}

// ---------------------------------------------------------------------------
// Per-tick update
// ---------------------------------------------------------------------------
export function updateGame(game, input, audio, dt) {
  const player = game.cars[0];

  // --- Title screen --------------------------------------------------------
  if (game.phase === 'title') {
    if (input.wasPressed('Digit1') || input.wasPressed('Numpad1')) selectTrack(game, 0);
    if (input.wasPressed('Digit2') || input.wasPressed('Numpad2')) selectTrack(game, 1);
    if (input.wasPressed('Enter') || input.wasPressed('Space')) {
      if (audio) audio.click();
      beginRace(game, audio);
    }
    // Gentle attract mode: the AI cars cruise the circuit behind the title.
    idleCruise(game, dt);
    return;
  }

  // --- Pause / restart ------------------------------------------------------
  if (game.phase === 'racing' || game.phase === 'countdown') {
    if (input.wasPressed('KeyP') || input.wasPressed('Escape')) {
      game.pausedFrom = game.phase;
      game.phase = 'paused';
      game.statusText = 'Paused — press P to resume, R to restart';
      if (audio) audio.idle();
      return;
    }
  } else if (game.phase === 'paused') {
    if (input.wasPressed('KeyP') || input.wasPressed('Escape') || input.wasPressed('Enter')) {
      game.phase = game.pausedFrom;
      game.statusText = 'Back to the race';
      return;
    }
  }
  if (input.wasPressed('KeyR')) {
    if (game.phase === 'racing' || game.phase === 'paused' || game.phase === 'finished' || game.phase === 'countdown') {
      beginRace(game, audio);
      return;
    }
  }
  if (game.phase === 'paused') return;
  if (game.phase === 'finished' && game.resultsFinal) {
    if (input.wasPressed('Enter')) {
      game.phase = 'title';
      loadTrack(game, game.selectedTrack);
      game.statusText = 'Sunset Ridge GP — title screen';
    }
    return;
  }

  // --- Countdown -------------------------------------------------------------
  if (game.phase === 'countdown') {
    game.countdown -= dt;
    const shown = Math.ceil(game.countdown);
    if (shown !== game.lastCountShown && shown >= 1) {
      game.lastCountShown = shown;
      if (audio) audio.countBeep(false);
    }
    const drive = input.drive();
    if (audio) audio.setEngine(0.08, drive.throttle, false);
    if (game.countdown <= 0) {
      game.phase = 'racing';
      game.raceTime = 0;
      game.cars.forEach((car) => {
        car.lapStartTime = 0;
      });
      if (audio) audio.countBeep(true);
      game.statusText = 'GO! Lap 1 of 3';
    }
    return;
  }

  // --- Racing (and the run-out after the player finishes) --------------------
  if (game.phase === 'racing' || game.phase === 'finished') {
    // The clock runs through the run-out too, so rivals who finish
    // after the player get real total times instead of the frozen one.
    if (game.phase === 'racing' || game.phase === 'finished') game.raceTime += dt;

    const drive = input.drive();
    game.cars.forEach((car, i) => {
      const driver = game.drivers[i];
      let carInput;
      if (car.isPlayer && !car.finished && game.phase === 'racing') {
        carInput = drive;
      } else {
        carInput = aiInput(driver, car, game.track, player, dt);
        car.topSpeed = effectiveTopSpeed(car);
      }
      const prev = car.progress;
      const events = stepCar(car, carInput, game.track, dt);
      consumeEvents(game, events);
      // Lap / checkpoint bookkeeping.
      const L = game.track.length;
      const gates = game.track.checkpoints;
      if (car.checkpointIndex < 7 && crossedGate(prev, car.progress, gates[car.checkpointIndex], L)) {
        car.checkpointIndex += 1;
      }
      if (car.checkpointIndex >= 7 && crossedGate(prev, car.progress, 0, L)) {
        completeLap(game, car);
      }
      car.prevProgress = car.progress;
    });

    // Bumper-to-bumper nudges.
    for (let i = 0; i < game.cars.length; i++) {
      for (let j = i + 1; j < game.cars.length; j++) {
        separateCars(game.cars[i], game.cars[j]);
      }
    }

    updatePositions(game);

    // The player crossing the line ends the race for the table.
    if (player.finished && game.phase === 'racing') {
      game.phase = 'finished';
      game.finishGrace = 0;
      game.statusText = `Finished ${ordinal(player.finishRank)}! Waiting for the field…`;
      if (audio) audio.fanfare();
    }

    if (game.phase === 'finished') {
      game.finishGrace += dt;
      const allDone = game.cars.every((c) => c.finished);
      if (allDone || game.finishGrace > 40) {
        game.resultsFinal = true;
        game.results = rankResults(game);
        game.statusText = `Race over — you finished ${ordinal(player.finishRank)}`;
      }
    }

    // Audio: engine follows the player, skid noise while sliding.
    if (audio) {
      if (game.phase === 'racing') {
        audio.setEngine(
          Math.min(1, Math.abs(player.speed) / player.def.topSpeed),
          drive.throttle,
          player.drifting,
        );
      } else {
        audio.idle();
      }
    }

    // Live-region status, updated roughly twice a second.
    if (game.phase === 'racing' && Math.floor(game.raceTime * 2) !== Math.floor((game.raceTime - dt) * 2)) {
      game.statusText =
        `Lap ${Math.min(LAPS, player.lap)} of ${LAPS}, position ${ordinal(game.playerPosition)}, ` +
        `time ${formatTime(game.raceTime)}`;
    }

    updateParticles(game, dt);
    fadeSkids(game, dt);
  }
}

// Attract mode behind the title screen: AI cars cruise at moderate pace.
function idleCruise(game, dt) {
  const player = game.cars[0];
  game.cars.forEach((car, i) => {
    const driver = game.drivers[i];
    const input = aiInput(driver, car, game.track, player, dt);
    const prev = car.progress;
    stepCar(car, { throttle: input.throttle * 0.55, brake: input.brake, steer: input.steer }, game.track, dt);
    if (car.progress < prev - game.track.length / 2) {
      // Wrapped the line: keep cruising, laps don't count here.
    }
    car.prevProgress = car.progress;
  });
  updatePositions(game);
}

// Turn physics events into skid marks and dust puffs.
function consumeEvents(game, events) {
  for (const e of events) {
    if (e.type === 'skid') {
      game.skids.push({ x: e.x, y: e.y, angle: e.angle || 0, alpha: 0.55 * e.strength, age: 0 });
      if (game.skids.length > MAX_SKIDS) game.skids.splice(0, game.skids.length - MAX_SKIDS);
    } else if (e.type === 'dust') {
      game.particles.push({
        x: e.x,
        y: e.y,
        vx: (Math.random() - 0.5) * 60,
        vy: (Math.random() - 0.5) * 60 - 20,
        life: 0.9,
        maxLife: 0.9,
        size: 5 + Math.random() * 7,
      });
      if (game.particles.length > MAX_PARTICLES) game.particles.shift();
    }
  }
}

function updateParticles(game, dt) {
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.size += 14 * dt;
    if (p.life <= 0) game.particles.splice(i, 1);
  }
}

function fadeSkids(game, dt) {
  for (let i = game.skids.length - 1; i >= 0; i--) {
    const s = game.skids[i];
    s.age += dt;
    s.alpha -= dt * 0.07;
    if (s.alpha <= 0) game.skids.splice(i, 1);
  }
}

// Speed in km/h for the HUD.
export function speedKmh(car) {
  return Math.round(Math.abs(car.speed) * SPEED_TO_KMH);
}
