// Sunset Ridge GP — track geometry.
//
// A closed Catmull-Rom spline through the control points from config.js is
// sampled into a dense centreline. Everything else (rendering, physics,
// AI, lap counting) works off that sampled line: a point + tangent at any
// distance along the track, and the nearest centreline point to a car.

import { CHECKPOINTS_PER_LAP } from './config.js';

// How many samples per spline segment. More samples = smoother racing line
// and a cheaper nearest-point search; ~50 per segment is plenty.
const SAMPLES_PER_SEGMENT = 48;

// Wrap a distance into [0, length).
function wrapDistance(d, length) {
  let v = d % length;
  if (v < 0) v += length;
  return v;
}

// One Catmull-Rom sample. p0..p3 are neighbouring control points, t in [0,1).
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const x =
    0.5 *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const y =
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return [x, y];
}

// Build a raceable track from a config definition. Returns an object with
// helpers; the raw sampled centreline is exposed as `samples` for the
// renderer (track outline, minimap, kerb placement).
export function buildTrack(def) {
  const pts = def.points;
  const count = pts.length;

  // --- Sample the spline ---------------------------------------------------
  const raw = [];
  for (let i = 0; i < count; i++) {
    const p0 = pts[(i - 1 + count) % count];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % count];
    const p3 = pts[(i + 2) % count];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT));
    }
  }

  // --- Cumulative arc length + per-sample heading ---------------------------
  const samples = [];
  let total = 0;
  for (let i = 0; i < raw.length; i++) {
    const [x, y] = raw[i];
    const [nx, ny] = raw[(i + 1) % raw.length];
    const segLen = Math.hypot(nx - x, ny - y);
    samples.push({ x, y, angle: Math.atan2(ny - y, nx - x), dist: total });
    total += segLen;
  }
  const length = total;

  // --- Curvature per sample (for kerbs + AI braking) -----------------------
  // Signed turn rate: how much the heading changes over the next ~90 units.
  const curvature = new Float64Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const ahead = samples[(i + 24) % samples.length];
    let turn = ahead.angle - samples[i].angle;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    curvature[i] = turn;
  }

  // --- Binary search: sample index for an arc distance ----------------------
  function indexAt(d) {
    const target = wrapDistance(d, length);
    let lo = 0;
    let hi = samples.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (samples[mid].dist <= target) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  // Point + heading at a distance along the track (wraps around the loop).
  function pointAt(d) {
    const i = indexAt(d);
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    const span = (b.dist - a.dist + length) % length || 1;
    const target = wrapDistance(d, length);
    let f = (target - a.dist + length) % length;
    f = Math.min(1, f / span);
    const x = a.x + (b.x - a.x) * f;
    const y = a.y + (b.y - a.y) * f;
    let angle = a.angle + (b.angle - a.angle) * f;
    // Keep angles continuous across the -PI/PI seam.
    let diff = b.angle - a.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    angle = a.angle + diff * f;
    return { x, y, angle };
  }

  // Nearest centreline point to (x, y). Returns the arc distance, the
  // signed lateral offset (positive = left of the driving direction) and
  // the centreline point itself. A straight scan is fast enough: ~700
  // samples, a handful of cars, 60 times a second.
  function nearest(x, y) {
    let best = -1;
    let bestSq = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const dx = x - samples[i].x;
      const dy = y - samples[i].y;
      const sq = dx * dx + dy * dy;
      if (sq < bestSq) {
        bestSq = sq;
        best = i;
      }
    }
    const s = samples[best];
    const dx = x - s.x;
    const dy = y - s.y;
    // Left normal of the driving direction is (-sin a, cos a).
    const lateral = dx * -Math.sin(s.angle) + dy * Math.cos(s.angle);
    return { dist: s.dist, lateral, x: s.x, y: s.y, angle: s.angle, index: best };
  }

  // Start-line pose for a grid slot (0 = pole). Cars line up two abreast
  // just behind the line so the first corner is a proper fight.
  function startPose(slot) {
    const row = Math.floor(slot / 2);
    const side = slot % 2 === 0 ? -1 : 1;
    const back = 46 + row * 62;
    const pose = pointAt(length - back);
    const lx = -Math.sin(pose.angle);
    const ly = Math.cos(pose.angle);
    return {
      x: pose.x + lx * side * 32,
      y: pose.y + ly * side * 32,
      angle: pose.angle,
    };
  }

  // Checkpoint gates, evenly spaced, in driving order. A lap only counts
  // once every gate has been crossed in order (see game.js).
  const checkpoints = [];
  for (let i = 0; i < CHECKPOINTS_PER_LAP; i++) {
    checkpoints.push((length * (i + 1)) / CHECKPOINTS_PER_LAP);
  }

  // Curvature at a distance — positive means the track bends left ahead.
  function curvatureAt(d) {
    return curvature[indexAt(d)];
  }

  return {
    def,
    samples,
    length,
    width: def.width,
    checkpoints,
    pointAt,
    nearest,
    startPose,
    curvatureAt,
    wrapDistance: (d) => wrapDistance(d, length),
  };
}

// Did a car moving forward cross `target` between arc positions prev and
// next? Handles the wrap past the start/finish line.
//
// A decrease only counts as a wrap when it spans most of the lap. In a
// hairpin the nearest-centreline sample can wobble backwards by a few
// hundred units as the road folds back on itself — that is a wobble, not a
// crossing, and the old version counted it as one, which let cars "pass"
// gates and finish laps they never drove.
export function crossedGate(prev, next, target, length) {
  if (next >= prev) return prev < target && next >= target;
  if (prev - next < length / 2) return false; // backward wobble, not a wrap
  // Wrapped around the line: the crossing is in [prev, length) or [0, next].
  return target > prev || target <= next;
}

// Smallest signed difference between two arc positions, in (-length/2, length/2].
export function arcDelta(from, to, length) {
  let d = (to - from) % length;
  if (d > length / 2) d -= length;
  if (d <= -length / 2) d += length;
  return d;
}
