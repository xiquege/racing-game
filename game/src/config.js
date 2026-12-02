// Sunset Ridge GP — configuration: tracks, cars, race rules.
// Everything here is plain data. No libraries, no network, no build step.

export const LAPS = 3;

// The world is one big scrolling map; the camera follows the player car.
export const WORLD = { width: 3600, height: 2400 };

// Track width in world units (asphalt surface, edge to edge).
export const DEFAULT_TRACK_WIDTH = 140;

// ---------------------------------------------------------------------------
// Tracks. Each track is a closed loop of centreline control points that a
// Catmull-Rom spline (see track.js) turns into a smooth circuit. Points are
// listed in driving order around the loop.
// ---------------------------------------------------------------------------
export const TRACKS = [
  {
    id: 'sunset-ridge',
    name: 'Sunset Ridge',
    tagline: 'Twisty ridge circuit — a hairpin, then S-curves down the hill.',
    width: 138,
    // A lap here is technical: brake late, carry speed through the esses.
    parSeconds: 24,
    palette: {
      grass: '#4c7a37',
      grassDark: '#3e6530',
      grassLight: '#598a41',
      asphalt: '#3b3b42',
      asphaltLight: '#43434b',
      edge: '#e8e6df',
      kerbA: '#d8443c',
      kerbB: '#f2efe6',
      dirt: '#8a6b46',
    },
    points: [
      [684, 946],
      [1090, 540],
      [1742, 410],
      [2394, 453],
      [2902, 685],
      [3100, 1050],
      [3070, 1400],
      [2900, 1700],
      [2620, 1880],
      [2394, 1980],
      [1950, 1800],
      [1500, 1960],
      [1050, 1800],
      [650, 1520],
      [540, 1200],
    ],
  },
  {
    id: 'harbor-loop',
    name: 'Harbor Loop',
    tagline: 'Fast harbour circuit — long sweepers, flat out for most of a lap.',
    width: 150,
    parSeconds: 20,
    palette: {
      grass: '#4d7a4a',
      grassDark: '#40663f',
      grassLight: '#5b8a56',
      asphalt: '#3f4148',
      asphaltLight: '#484a52',
      edge: '#eef0e6',
      kerbA: '#2f6fd0',
      kerbB: '#f2efe6',
      dirt: '#8a6b46',
    },
    points: [
      [698, 924],
      [1206, 490],
      [1930, 417],
      [2656, 533],
      [3090, 924],
      [3018, 1504],
      [2438, 1867],
      [1640, 1983],
      [916, 1794],
      [510, 1360],
    ],
  },
];

// ---------------------------------------------------------------------------
// Cars. The player is index 0; the other three are AI rivals. Speeds are in
// world units per second; the HUD converts to km/h with SPEED_TO_KMH below.
// ---------------------------------------------------------------------------
export const CARS = [
  {
    name: 'You',
    color: '#ffc93c',
    accent: '#1c1c22',
    topSpeed: 560,
    accel: 470,
    grip: 6.4,
    skill: 1.0,
    isPlayer: true,
  },
  {
    name: 'Mara',
    color: '#e5484d',
    accent: '#ffffff',
    topSpeed: 566,
    accel: 452,
    grip: 6.1,
    skill: 0.93,
    isPlayer: false,
  },
  {
    name: 'Juno',
    color: '#4a90e2',
    accent: '#ffffff',
    topSpeed: 552,
    accel: 478,
    grip: 6.9,
    skill: 0.96,
    isPlayer: false,
  },
  {
    name: 'Pip',
    color: '#43b581',
    accent: '#ffffff',
    topSpeed: 542,
    accel: 486,
    grip: 7.1,
    skill: 0.88,
    isPlayer: false,
  },
];

// How many km/h one world-unit-per-second is worth on the speedometer.
export const SPEED_TO_KMH = 0.42;

// Countdown length (seconds) from first beep to GO.
export const COUNTDOWN_SECONDS = 3;

// How far a car may stray past the asphalt edge before the wall pushes back.
export const RUNOFF_MARGIN = 46;

// Checkpoints per lap — a lap only counts if the gates are passed in order,
// so cutting across the infield can never register as progress.
export const CHECKPOINTS_PER_LAP = 8;

// Rubber-banding: rivals ease off / push on beyond this progress gap (units).
export const RUBBER_BAND_GAP = 620;
