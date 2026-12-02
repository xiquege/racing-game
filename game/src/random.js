// Sunset Ridge GP — a small deterministic seeded RNG.
//
// The whole game can be driven from a seed so screenshot scenes (shots.js)
// and AI wobble are reproducible. Implementation is a mulberry32-style
// generator written from scratch: a 32-bit state scrambled with integer
// multiply/xor-shift steps, normalised into [0, 1).

// Turn an arbitrary string into a 32-bit seed integer.
export function hashSeed(text) {
  let h = 2166136261 >>> 0;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Create a generator object. `seed` may be a number or a string.
export function createRng(seed) {
  let state = (typeof seed === 'string' ? hashSeed(seed) : seed >>> 0) || 0x9e3779b9;

  // Core step: returns a float in [0, 1).
  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  return {
    next,

    // Float in [min, max).
    float(min, max) {
      return min + (max - min) * next();
    },

    // Integer in [min, max] inclusive.
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },

    // Pick one element from a non-empty array.
    pick(list) {
      return list[Math.floor(next() * list.length)];
    },

    // True with probability p (0..1).
    chance(p) {
      return next() < p;
    },

    // Smooth noise in [-1, 1] — handy for gentle AI steering error.
    wobble() {
      return next() * 2 - 1;
    },
  };
}

// A shared default generator for cosmetic randomness (grass speckles, dust).
// Gameplay-critical randomness (AI error, screenshot scenes) uses its own
// seeded instance so it stays reproducible.
export const cosmeticRng = createRng('sunset-ridge-gp');
