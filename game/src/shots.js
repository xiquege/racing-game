// Sunset Ridge GP — deterministic screenshot scenes.
//
// ?shot=start  → the title screen.
// ?shot=play   → mid-race: lap 2, the pack bunched at a corner, ~120 km/h.
// ?shot=end    → the results table.
// &seed=N seeds the RNG so every scene is reproducible. Scenes render with
// no user input: they build a game state by hand and draw one frame.

import { LAPS } from './config.js';
import { createGame } from './game.js';
import { renderFrame } from './render.js';
import { createRng } from './random.js';

// Find the distance of the sharpest corner on the track (largest heading
// change over the next stretch of road).
function sharpestCorner(track) {
  let bestDist = track.length * 0.4;
  let bestTurn = 0;
  const s = track.samples;
  for (let i = 0; i < s.length; i += 4) {
    const ahead = s[(i + 24) % s.length];
    let turn = ahead.angle - s[i].angle;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    if (Math.abs(turn) > bestTurn) {
      bestTurn = Math.abs(turn);
      bestDist = s[i].dist;
    }
  }
  return bestDist;
}

// Place a car at a distance along the track with a lateral offset and a
// given speed, facing down the road.
function placeCar(track, car, dist, lateral, speed) {
  const p = track.pointAt(dist);
  car.x = p.x + -Math.sin(p.angle) * lateral;
  car.y = p.y + Math.cos(p.angle) * lateral;
  car.angle = p.angle;
  car.speed = speed;
  car.lat = 0;
  car.progress = track.wrapDistance(dist);
  car.lateral = lateral;
}

function buildPlayScene(game, rng) {
  const track = game.track;
  const corner = sharpestCorner(track);
  game.phase = 'racing';
  // Lap times match what the real cars actually run (~23 s a lap).
  game.raceTime = 47.3 + rng.float(0, 2);
  // Player: lap 2, just into the corner, doing ~120 km/h.
  const player = game.cars[0];
  player.lap = 2;
  player.checkpointIndex = 5;
  player.lapStartTime = 23.412;
  player.lastLapTime = 23.412;
  player.bestLapTime = 22.891;
  placeCar(track, player, corner - 60, -14, 286);
  player.drifting = true;
  player.lat = 66;
  // Rivals bunched around the same corner.
  const slots = [
    { d: corner + 26, lat: 22, speed: 292 },
    { d: corner - 130, lat: 18, speed: 278 },
    { d: corner - 210, lat: -30, speed: 270 },
  ];
  for (let i = 1; i < game.cars.length; i++) {
    const car = game.cars[i];
    const s = slots[i - 1];
    car.lap = 2;
    car.checkpointIndex = 5;
    car.lapStartTime = 23.412;
    car.lastLapTime = 23.9 + i * 0.4;
    car.bestLapTime = 23.4 + i * 0.5;
    placeCar(track, car, s.d, s.lat, s.speed);
  }
  // The player is running 2nd, right on the leader's bumper.
  game.playerPosition = 2;
  game.statusText = 'Lap 2 of 3, position 2nd';
  // A few skid marks through the corner and a puff of dust for atmosphere.
  for (let i = 0; i < 26; i++) {
    const p = track.pointAt(corner - 190 + i * 8);
    game.skids.push({
      x: p.x + -Math.sin(p.angle) * -18 + rng.float(-3, 3),
      y: p.y + Math.cos(p.angle) * -18 + rng.float(-3, 3),
      alpha: 0.5,
      age: 0,
    });
  }
  for (let i = 0; i < 8; i++) {
    game.particles.push({
      x: player.x + rng.float(-40, 40),
      y: player.y + rng.float(-30, 30),
      vx: rng.float(-30, 30),
      vy: rng.float(-30, 30),
      life: 0.7,
      maxLife: 0.9,
      size: 6 + rng.float(0, 8),
    });
  }
}

function buildEndScene(game, rng) {
  game.phase = 'finished';
  game.resultsFinal = true;
  game.raceTime = 70.481;
  // Deterministic finishing order: the player takes 2nd behind Mara.
  // Totals match three ~23 s laps plus the start.
  const order = [1, 0, 2, 3];
  const totals = [70.481, 72.102, 74.764, 77.339];
  const bests = [22.102, 22.891, 23.633, 24.208];
  game.results = order.map((carIndex, rank) => {
    const car = game.cars[carIndex];
    car.finished = true;
    car.finishRank = rank + 1;
    car.lap = LAPS + 1;
    car.totalTime = totals[rank] + rng.float(-0.4, 0.4);
    car.bestLapTime = bests[rank];
    car.lastLapTime = bests[rank] + rng.float(0, 1.2);
    return car;
  });
  game.playerPosition = 2;
  game.statusText = 'Race over — you finished 2nd';
}

export function renderShot(renderer, scene, seed) {
  const rng = createRng(typeof seed === 'number' ? seed : 1);
  const game = createGame();
  const now = performance.now();

  if (scene === 'play') {
    buildPlayScene(game, rng);
  } else if (scene === 'end') {
    buildEndScene(game, rng);
  } else {
    // 'start' (and any unknown value): the plain title screen.
    game.phase = 'title';
    game.statusText = 'Sunset Ridge GP — title screen';
  }

  // Park the camera on the action so the first frame is already framed.
  const anchor =
    scene === 'play'
      ? { x: game.cars[0].x, y: game.cars[0].y }
      : game.track.pointAt(0);
  renderer.camera.x = anchor.x;
  renderer.camera.y = anchor.y;

  renderFrame(renderer, game, now);
  return game;
}
