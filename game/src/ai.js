// Sunset Ridge GP — rival drivers.
//
// Each AI driver chases a point on the racing line a little way ahead of
// its car, with a per-driver lookahead, cornering caution and a wobble in
// its steering so the three rivals feel like different people. A gentle
// rubber band keeps the field together: a rival a long way ahead of the
// player eases off, one a long way behind finds a little extra pace.

import { RUBBER_BAND_GAP } from './config.js';
import { arcDelta } from './track.js';

// Build a driver brain for one car. `seed` makes the wobble reproducible.
export function createAiDriver(car, seed) {
  return {
    car,
    // Lookahead grows with skill: better drivers aim further down the road.
    lookaheadBase: 150 + car.def.skill * 90,
    // How far off the perfect line this driver wanders (world units).
    lineError: (1 - car.def.skill) * 46 + 8,
    // Cornering caution: lower skill brakes earlier and harder.
    caution: 1.15 - car.def.skill * 0.3,
    wobblePhase: seed * 1.618,
    wobbleSpeed: 0.7 + car.def.skill * 0.5,
    clock: 0,
  };
}

function angleDifference(target, current) {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Decide throttle / brake / steer for this tick. `player` is the player's
// car (for rubber-banding); pass null for a player-less scene.
export function aiInput(driver, car, track, player, dt) {
  driver.clock += dt;
  const speed = Math.abs(car.speed);

  // --- Steering: follow the road's heading, corrected back to the line ----
  // Pure pursuit on a lookahead point spun the cars out in the hairpin:
  // the aim point swings wildly when the road folds back, so the steering
  // saturates and the car rotates instead of turning. Following the road
  // direction a little way ahead — plus a gentle correction proportional
  // to how far off the centreline the car is — changes smoothly and holds
  // the car on the asphalt. The wobble keeps each rival's line imperfect.
  const lookahead = driver.lookaheadBase + speed * 0.45;
  const ahead = track.pointAt(car.progress + lookahead);
  const wobble =
    Math.sin(driver.clock * driver.wobbleSpeed + driver.wobblePhase) *
    driver.lineError;
  // If the car sits left of the line, aim a touch right, and vice versa.
  const lineCorrection = Math.atan2(-(car.lateral + wobble), lookahead);
  const desired = ahead.angle + lineCorrection;
  const steerError = angleDifference(desired, car.angle);
  let steer = Math.max(-1, Math.min(1, steerError * 2.0));

  // --- Braking: look at how much the road turns further ahead ---------------
  // curvatureAt returns the heading change over a fixed window (~24
  // samples). Divide by the window length to get turn rate, invert for the
  // corner radius, then take the classic v = sqrt(a * r) for the fastest
  // speed the tyres can hold. The old linear formula braked a hairpin down
  // to a crawl; this one keeps a hairpin at a believable ~350 u/s.
  const spacing = track.length / track.samples.length;
  const windowLen = 24 * spacing;
  const nearTurn = Math.abs(track.curvatureAt(car.progress + lookahead)) / windowLen;
  const farTurn = Math.abs(track.curvatureAt(car.progress + lookahead * 2.1)) / windowLen;
  const turnRate = Math.max(nearTurn, farTurn * 0.8);
  const radius = turnRate > 0.0004 ? 1 / turnRate : Infinity;
  const safeSpeed = Math.max(
    190,
    Math.min(640, Math.sqrt(980 * radius) * driver.caution),
  );
  let throttle = 1;
  let brake = 0;
  if (speed > safeSpeed && turnRate > 0.0012) {
    brake = Math.min(1, (speed - safeSpeed) / 160 + 0.25);
    throttle = 0;
  }
  // Misaligned with the road: lift off and scrub speed instead of spinning.
  if (Math.abs(steerError) > 0.9) {
    throttle = Math.min(throttle, 0.35);
    brake = Math.max(brake, 0.35);
  }

  // --- Rubber-banding against the player -------------------------------------
  if (player && !player.finished) {
    const gap = arcDelta(car.progress, player.progress, track.length);
    // gap > 0: the player is ahead of this rival.
    if (gap > RUBBER_BAND_GAP) {
      // Rival is far behind: a small boost, capped so it never feels fake.
      car.topSpeedBoost = 1.07;
    } else if (gap < -RUBBER_BAND_GAP) {
      // Rival is far ahead: ease off the throttle a touch.
      throttle = Math.min(throttle, 0.9);
      car.topSpeedBoost = 0.98;
    } else {
      car.topSpeedBoost = 1;
    }
  } else {
    car.topSpeedBoost = 1;
  }

  // --- Recovery: genuinely stuck (not just in a hairpin) --------------------
  // Judge by progress, not speed: a car can be doing 90 u/s into a wall
  // and still going nowhere. A hairpin legitimately has a huge steering
  // error at low speed, so only treat it as stuck after the car stops
  // gaining ground for a while, then reverse out.
  const moved = Math.abs(
    arcDelta(driver.lastProgress ?? car.progress, car.progress, track.length),
  );
  driver.lastProgress = car.progress;
  if (moved < 0.6) {
    driver.stuckTime = (driver.stuckTime || 0) + dt;
  } else {
    driver.stuckTime = 0;
  }
  if (driver.stuckTime > 1.5 || (Math.abs(steerError) > 2.2 && speed < 80)) {
    // Back up for a beat, steering the other way to unwind.
    throttle = 0;
    brake = 1;
    steer = -Math.sign(steerError || 1);
    if (driver.stuckTime > 2.4) driver.stuckTime = 0;
  }

  return { throttle, brake, steer };
}

// Apply the rubber-band top-speed factor. game.js calls this before the
// physics step so the boost actually changes the car's pace.
export function effectiveTopSpeed(car) {
  return car.def.topSpeed * (car.topSpeedBoost || 1);
}
