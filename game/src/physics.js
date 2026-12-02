// Sunset Ridge GP — arcade car physics.
//
// The car carries a world-space velocity vector. Steering rotates the
// heading; the velocity follows only part of that rotation, so the rest
// becomes slip — that lag is the drift. Grip then bleeds the slip away.
// Because the velocity rotates with the car through a sustained turn, a
// hairpin no longer slides the car off the road: the slide is a transient
// on turn-in, not a constant outward push.
//
// Progress along the track is measured by projecting the car's actual
// movement onto the track direction at its current position. That keeps
// progress continuous by construction: no nearest-point lookup can ever
// teleport it, even where the road folds back on itself in a hairpin.
// Off-track grass drags, the runoff wall pushes back, and every interesting
// moment emits an event (skid / dust / scrape) for the renderer.

import { RUNOFF_MARGIN } from './config.js';

// Physical footprint of a car in world units.
export const CAR_LENGTH = 54;
export const CAR_WIDTH = 30;

// Top reverse speed (units/second).
const REVERSE_LIMIT = 150;

// How much of the yaw the velocity vector follows (the rest becomes slip).
const VELOCITY_FOLLOW = 0.6;

// How quickly slip decays on asphalt (per second).
const GRIP_BASE = 7.5;

// Create a fresh car state from a car definition, placed on the grid.
export function createCarState(def, track, slot) {
  const pose = track.startPose(slot);
  // Initialise progress from the real centreline position. The grid sits
  // just behind the start line, so progress starts near the track length —
  // starting at 0 would fake a gate crossing on the very first tick.
  const near = track.nearest(pose.x, pose.y);
  return {
    def,
    name: def.name,
    color: def.color,
    accent: def.accent,
    isPlayer: !!def.isPlayer,
    topSpeed: def.topSpeed,
    accel: def.accel,
    grip: def.grip,
    x: pose.x,
    y: pose.y,
    angle: pose.angle,
    vx: 0,
    vy: 0,
    speed: 0,
    lat: 0,
    progress: near.dist,
    lateral: near.lateral,
    offTrack: false,
    scraping: false,
    drifting: false,
    // Lap bookkeeping lives here so game.js and ai.js can share it.
    lap: 1,
    checkpointIndex: 0,
    lapStartTime: 0,
    lastLapTime: null,
    bestLapTime: null,
    totalTime: null,
    finished: false,
    finishRank: 0,
  };
}

// One physics step. `input` is { throttle 0..1, brake 0..1, steer -1..1 }.
// Returns an array of events for this step: { type, x, y, angle, strength }.
export function stepCar(car, input, track, dt) {
  const events = [];
  const halfW = track.width / 2;

  // --- Split the velocity into forward + lateral, relative to the heading ---
  let fx = Math.cos(car.angle);
  let fy = Math.sin(car.angle);
  let rx = -fy;
  let ry = fx;
  let fSpeed = car.vx * fx + car.vy * fy;
  let lat = car.vx * rx + car.vy * ry;

  // --- Longitudinal: throttle, drag, brake, reverse ------------------------
  const drag = 0.22 + 0.00042 * Math.abs(fSpeed);
  if (input.throttle > 0 && fSpeed < car.topSpeed) {
    // Acceleration fades as we approach top speed.
    const headroom = 1 - Math.max(0, fSpeed) / car.topSpeed;
    fSpeed += input.throttle * car.accel * (0.35 + 0.65 * headroom) * dt;
  }
  fSpeed -= fSpeed * drag * dt;

  if (input.brake > 0) {
    if (fSpeed > 12) {
      fSpeed -= 950 * input.brake * dt;
    } else {
      // Standing still (or nearly) and holding brake: reverse out.
      fSpeed -= 320 * input.brake * dt;
      if (fSpeed < -REVERSE_LIMIT) fSpeed = -REVERSE_LIMIT;
    }
  }
  if (fSpeed > car.topSpeed) fSpeed = car.topSpeed;

  // --- Steering: authority grows with speed, fades at a standstill ---------
  const speedAbs = Math.abs(fSpeed);
  const authority = Math.min(1, speedAbs / 230);
  const maxYaw = 2.5; // radians per second at full lock and full authority
  const yawRate = input.steer * maxYaw * authority * (fSpeed < 0 ? -1 : 1);
  const yaw = yawRate * dt;
  car.angle += yaw;

  // The velocity follows only part of the yaw: the lag is the slip angle.
  const rot = yaw * VELOCITY_FOLLOW;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  let vx = car.vx * cos - car.vy * sin;
  let vy = car.vx * sin + car.vy * cos;

  // Re-split in the new heading frame, bleed the slip off with grip, and
  // recompose the velocity from the intended forward speed + remaining slip.
  fx = Math.cos(car.angle);
  fy = Math.sin(car.angle);
  rx = -fy;
  ry = fx;
  lat = vx * rx + vy * ry;
  const gripRate = GRIP_BASE * (car.grip / 6.5);
  lat *= Math.exp(-gripRate * dt);
  const maxLat = 260;
  if (lat > maxLat) lat = maxLat;
  if (lat < -maxLat) lat = -maxLat;
  vx = fx * fSpeed + rx * lat;
  vy = fy * fSpeed + ry * lat;
  car.vx = vx;
  car.vy = vy;
  car.speed = fSpeed;
  car.lat = lat;

  // --- Integrate position ----------------------------------------------------
  const prevX = car.x;
  const prevY = car.y;
  car.x += vx * dt;
  car.y += vy * dt;

  // --- Track surface: project movement onto the track direction -------------
  // Progress advances by exactly how far the car actually travelled along
  // the road — never by a lookup jump. Lateral offset is measured from the
  // same centreline point. If the car is ever absurdly far from that point
  // (a shove, a glitch), fall back to a fresh nearest lookup once.
  const p = track.pointAt(car.progress);
  const pfx = Math.cos(p.angle);
  const pfy = Math.sin(p.angle);
  const dProgress = (car.x - prevX) * pfx + (car.y - prevY) * pfy;
  car.progress = track.wrapDistance(car.progress + dProgress);
  let lateral = (car.x - p.x) * -pfy + (car.y - p.y) * pfx;
  if (Math.abs(lateral) > 500) {
    const near = track.nearest(car.x, car.y);
    car.progress = near.dist;
    lateral = near.lateral;
  }
  car.lateral = lateral;
  const offDist = Math.abs(lateral) - halfW;
  car.offTrack = offDist > 0;
  car.drifting = Math.abs(lat) > 26 && speedAbs > 180;

  if (car.offTrack) {
    // Grass: heavy drag plus a dust puff now and then.
    car.speed *= Math.exp(-1.35 * dt);
    car.vx *= Math.exp(-1.35 * dt);
    car.vy *= Math.exp(-1.35 * dt);
    lat *= Math.exp(-1.0 * dt);
    if (speedAbs > 120 && Math.random() < dt * 22) {
      events.push({ type: 'dust', x: car.x, y: car.y, strength: 0.8 });
    }
  }

  if (offDist > RUNOFF_MARGIN) {
    // Runoff wall: shove the car back onto the verge and scrub speed.
    // Clamped per tick: an unclamped shove could fling a car that had
    // wandered deep into the grass clear across the infield.
    const push = Math.min(60, offDist - RUNOFF_MARGIN);
    const sign = lateral > 0 ? 1 : -1;
    const nx = -pfy;
    const ny = pfx;
    car.x -= nx * sign * push;
    car.y -= ny * sign * push;
    car.speed *= 0.965;
    car.vx *= 0.965;
    car.vy *= 0.965;
    lat *= 0.7;
    car.scraping = true;
    if (speedAbs > 60) {
      events.push({ type: 'scrape', x: car.x, y: car.y, strength: 1 });
    }
  } else {
    car.scraping = false;
  }

  // Skid marks while drifting or braking hard at speed.
  if (car.drifting || (input.brake > 0.6 && speedAbs > 260)) {
    const bx = car.x - fx * (CAR_LENGTH / 2);
    const by = car.y - fy * (CAR_LENGTH / 2);
    const skidStrength = Math.min(1, Math.abs(lat) / 160 + 0.25);
    events.push({
      type: 'skid',
      x: bx + rx * 11,
      y: by + ry * 11,
      angle: car.angle,
      strength: skidStrength,
    });
    events.push({
      type: 'skid',
      x: bx - rx * 11,
      y: by - ry * 11,
      angle: car.angle,
      strength: skidStrength,
    });
  }

  return events;
}

// Gentle bumper-to-bumper nudge so cars cannot occupy the same space.
// Called pairwise by game.js after the physics step; pushes both cars
// apart and trades a little speed.
export function separateCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = 44;
  if (dist >= minDist || dist === 0) return;
  const overlap = (minDist - dist) / 2;
  const nx = dx / dist;
  const ny = dy / dist;
  a.x -= nx * overlap;
  a.y -= ny * overlap;
  b.x += nx * overlap;
  b.y += ny * overlap;
  // The slower car loses a touch of speed in the contact.
  if (a.speed > b.speed) b.speed *= 0.985;
  else a.speed *= 0.985;
}
