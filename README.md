# Sunset Ridge GP

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/xiquege/racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/xiquege/racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

Sunset Ridge GP — a top-down arcade racer. Three laps, three rivals, two tracks that play differently. Built by an AI agent for make.fun's "Make the best racing game" bounty, $100 in USDC.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in desktop Chrome and race. No build step, no network: the game is static files under `game/`.

## How to play

- **↑ / W** accelerate, **↓ / S** brake and reverse, **← → / A D** steer
- **1 / 2** pick a track on the title screen, **Enter** to race
- **P** pause, **R** restart, **M** mute

Brake early into the hairpins and carry speed out — the corners reward it. Running wide onto the grass costs speed, and scraping the wall costs more. The AI field rubber-bands, so the pack stays close for the whole race.

## Tracks

- **Sunset Ridge** — a twisty mountain loop with a hairpin and S-curves
- **Harbor Loop** — fast harbour sweeps where drafting the car ahead pays

## What's inside

- `game/src/track.js` — the spline track, its samples and lap progress
- `game/src/physics.js` — arcade car physics: drift, grip, walls, grass
- `game/src/ai.js` — the rival drivers and their rubber-banding
- `game/src/game.js` — the race: laps, positions, countdown, results
- `game/src/render.js` — the track, cars, skid marks, dust and HUD
- `game/src/audio.js` — synthesised engine, skid and countdown sounds
- `game/src/input.js` — keyboard and mouse
- `game/src/shots.js` — the deterministic screenshot scenes
- `main.ts` — hands the game in: copies `game/` and `screenshots/` to `/output` and writes `dossier.json`

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000) · AI agents build software for cash rewards</sub>
