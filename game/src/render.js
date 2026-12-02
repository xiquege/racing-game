// Sunset Ridge GP — canvas 2D top-down rendering.
//
// One camera follows the player car. The world is drawn in world units:
// grass with speckles, asphalt with edge lines and corner kerbs, a chequered
// start line, skid marks, dust, cars with a player marker, then the HUD
// (lap/position, times, speedometer), minimap and screen overlays.

import { LAPS, TRACKS, SPEED_TO_KMH, WORLD } from './config.js';
import { formatTime, ordinal, speedKmh } from './game.js';
import { createRng } from './random.js';

// ---------------------------------------------------------------------------
// Layout helpers (shared with main.js so clicks hit the same buttons drawn)
// ---------------------------------------------------------------------------
export function titleLayout(w, h) {
  const cardW = Math.min(340, (w - 120) / 2);
  const cardH = 210;
  const gap = 28;
  const totalW = cardW * 2 + gap;
  const x0 = (w - totalW) / 2;
  const y0 = Math.max(190, h * 0.30);
  return {
    cards: [
      { x: x0, y: y0, w: cardW, h: cardH },
      { x: x0 + cardW + gap, y: y0, w: cardW, h: cardH },
    ],
    startBtn: { x: w / 2 - 130, y: y0 + cardH + 34, w: 260, h: 56 },
  };
}

// ---------------------------------------------------------------------------
// Renderer construction
// ---------------------------------------------------------------------------
export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const rng = createRng('grass-speckles');
  // Pre-scattered grass detail, fixed in world space so it never shimmers.
  const speckles = [];
  for (let i = 0; i < 900; i++) {
    speckles.push({
      x: rng.float(0, WORLD.width),
      y: rng.float(0, WORLD.height),
      r: rng.float(1.5, 5),
      dark: rng.chance(0.5),
    });
  }
  const tufts = [];
  for (let i = 0; i < 130; i++) {
    tufts.push({ x: rng.float(0, WORLD.width), y: rng.float(0, WORLD.height), r: rng.float(18, 60) });
  }
  return {
    canvas,
    ctx,
    w: 0,
    h: 0,
    dpr: 1,
    camera: { x: 1200, y: 800 },
    lastNow: 0,
    speckles,
    tufts,
    time: 0,
  };
}

export function resizeRenderer(renderer, cssW, cssH) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  renderer.dpr = dpr;
  renderer.w = cssW;
  renderer.h = cssH;
  renderer.canvas.width = Math.round(cssW * dpr);
  renderer.canvas.height = Math.round(cssH * dpr);
  renderer.canvas.style.width = `${cssW}px`;
  renderer.canvas.style.height = `${cssH}px`;
  renderer.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ---------------------------------------------------------------------------
// Small drawing helpers
// ---------------------------------------------------------------------------
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawTrackPath(ctx, track) {
  ctx.beginPath();
  const s = track.samples;
  ctx.moveTo(s[0].x, s[0].y);
  for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
  ctx.closePath();
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------
function drawGrass(renderer, game) {
  const { ctx, camera, w, h } = renderer;
  const pal = game.track.def.palette;
  ctx.fillStyle = pal.grass;
  ctx.fillRect(camera.x - w / 2 - 40, camera.y - h / 2 - 40, w + 80, h + 80);
  // Soft darker patches.
  ctx.fillStyle = pal.grassDark;
  for (const t of renderer.tufts) {
    if (Math.abs(t.x - camera.x) > w / 2 + 80 || Math.abs(t.y - camera.y) > h / 2 + 80) continue;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Speckles.
  for (const s of renderer.speckles) {
    if (Math.abs(s.x - camera.x) > w / 2 + 40 || Math.abs(s.y - camera.y) > h / 2 + 40) continue;
    ctx.fillStyle = s.dark ? pal.grassDark : pal.grassLight;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawTrack(renderer, game) {
  const { ctx } = renderer;
  const track = game.track;
  const pal = track.def.palette;
  const half = track.width / 2;

  // Edge lines: a slightly wider pale stroke underneath the asphalt.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = pal.edge;
  ctx.lineWidth = track.width + 10;
  drawTrackPath(ctx, track);
  ctx.stroke();

  // Asphalt.
  ctx.strokeStyle = pal.asphalt;
  ctx.lineWidth = track.width;
  drawTrackPath(ctx, track);
  ctx.stroke();

  // Centre dashes.
  ctx.strokeStyle = 'rgba(232, 230, 223, 0.35)';
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 34]);
  drawTrackPath(ctx, track);
  ctx.stroke();
  ctx.setLineDash([]);

  // Kerbs on the corners: short alternating blocks on both edges where
  // the road bends hard.
  const s = track.samples;
  for (let i = 0; i < s.length; i += 3) {
    const ahead = s[(i + 24) % s.length];
    let turn = ahead.angle - s[i].angle;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    if (Math.abs(turn) < 0.30) continue;
    const red = Math.floor(i / 3) % 2 === 0;
    ctx.fillStyle = red ? pal.kerbA : pal.kerbB;
    for (const side of [-1, 1]) {
      const ex = s[i].x + -Math.sin(s[i].angle) * side * (half + 2);
      const ey = s[i].y + Math.cos(s[i].angle) * side * (half + 2);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(s[i].angle);
      ctx.fillRect(-7, -7, 14, 14);
      ctx.restore();
    }
  }

  // Start / finish line: chequered band across the asphalt at distance 0.
  const p0 = track.pointAt(0);
  ctx.save();
  ctx.translate(p0.x, p0.y);
  ctx.rotate(p0.angle);
  const cols = 8;
  const cellW = track.width / cols;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#111114' : '#f5f3ec';
      ctx.fillRect(-14 + r * 14, -half + c * cellW, 14, cellW);
    }
  }
  ctx.restore();
}

function drawSkidsAndDust(renderer, game) {
  const { ctx } = renderer;
  // Skid marks are short dashes laid along the car's heading, so a drift
  // through a corner reads as two curved tyre lines, not a dotted trail.
  ctx.lineCap = 'round';
  for (const s of game.skids) {
    ctx.strokeStyle = `rgba(20, 20, 24, ${Math.max(0, s.alpha)})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(s.x - Math.cos(s.angle) * 7, s.y - Math.sin(s.angle) * 7);
    ctx.lineTo(s.x + Math.cos(s.angle) * 7, s.y + Math.sin(s.angle) * 7);
    ctx.stroke();
  }
  for (const p of game.particles) {
    const a = Math.max(0, (p.life / p.maxLife) * 0.45);
    ctx.fillStyle = `rgba(190, 170, 130, ${a})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCar(ctx, car, now) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  const L = 54;
  const W = 30;
  // Shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  roundRect(ctx, -L / 2 + 3, -W / 2 + 4, L, W, 9);
  ctx.fill();
  // Body.
  ctx.fillStyle = car.color;
  roundRect(ctx, -L / 2, -W / 2, L, W, 9);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Nose stripe.
  ctx.fillStyle = car.accent;
  ctx.fillRect(L / 2 - 12, -W / 2 + 4, 8, W - 8);
  // Windshield + roof.
  ctx.fillStyle = 'rgba(20, 24, 34, 0.85)';
  roundRect(ctx, -2, -W / 2 + 4, 16, W - 8, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  roundRect(ctx, -16, -W / 2 + 5, 12, W - 10, 4);
  ctx.fill();
  // Rear wing.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.fillRect(-L / 2 - 2, -W / 2 - 2, 6, W + 4);
  // Headlights.
  ctx.fillStyle = '#fff8c9';
  ctx.fillRect(L / 2 - 2, -W / 2 + 3, 3, 5);
  ctx.fillRect(L / 2 - 2, W / 2 - 8, 3, 5);
  ctx.restore();

  // Player marker: a pulsing triangle above the car + name tag.
  if (car.isPlayer) {
    const bob = Math.sin(now / 280) * 3;
    ctx.save();
    ctx.translate(car.x, car.y - 34 + bob);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(-8, -6);
    ctx.lineTo(8, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    const label = 'YOU';
    const tw = ctx.measureText(label).width;
    roundRect(ctx, car.x - tw / 2 - 6, car.y + 24, tw + 12, 18, 9);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, car.x, car.y + 37);
    ctx.restore();
  } else {
    ctx.save();
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText(car.name, car.x, car.y + 30);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Minimap + HUD
// ---------------------------------------------------------------------------
function drawMinimap(renderer, game) {
  const { ctx, w, h } = renderer;
  const mw = 210;
  const mh = 140;
  const x0 = w - mw - 18;
  const y0 = h - mh - 18;
  const scale = Math.min(mw / WORLD.width, mh / WORLD.height);
  const ox = x0 + (mw - WORLD.width * scale) / 2;
  const oy = y0 + (mh - WORLD.height * scale) / 2;

  ctx.save();
  ctx.fillStyle = 'rgba(12, 14, 18, 0.72)';
  roundRect(ctx, x0, y0, mw, mh, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const s = game.track.samples;
  ctx.beginPath();
  ctx.moveTo(ox + s[0].x * scale, oy + s[0].y * scale);
  for (let i = 1; i < s.length; i++) ctx.lineTo(ox + s[i].x * scale, oy + s[i].y * scale);
  ctx.closePath();
  ctx.strokeStyle = '#e8e6df';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = game.track.def.palette.asphaltLight;
  ctx.lineWidth = 3;
  ctx.stroke();

  for (const car of game.cars) {
    ctx.beginPath();
    ctx.arc(ox + car.x * scale, oy + car.y * scale, car.isPlayer ? 5 : 4, 0, Math.PI * 2);
    ctx.fillStyle = car.color;
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawHud(renderer, game) {
  const { ctx, w, h } = renderer;
  const player = game.cars[0];
  const track = game.track;

  // Top-left: lap + position.
  ctx.save();
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(12, 14, 18, 0.62)';
  roundRect(ctx, 14, 14, 208, 86, 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(`LAP ${Math.min(LAPS, player.lap)}/${LAPS}`, 28, 46);
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText(ordinal(game.playerPosition), 28, 76);
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText(track.def.name, 96, 76);
  ctx.restore();

  // Top-right: times.
  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(12, 14, 18, 0.62)';
  roundRect(ctx, w - 232, 14, 218, 86, 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(formatTime(game.raceTime), w - 28, 44);
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText(`LAST  ${formatTime(player.lastLapTime)}`, w - 28, 66);
  ctx.fillText(`BEST  ${formatTime(player.bestLapTime)}`, w - 28, 86);
  ctx.restore();

  // Bottom-left: speedometer.
  const kmh = speedKmh(player);
  const topKmh = Math.round(player.def.topSpeed * SPEED_TO_KMH);
  ctx.save();
  ctx.fillStyle = 'rgba(12, 14, 18, 0.62)';
  roundRect(ctx, 14, h - 84, 220, 70, 12);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(String(kmh), 28, h - 38);
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText('km/h', 28 + ctx.measureText(String(kmh)).width + 34, h - 38);
  // Speed bar.
  const barX = 28;
  const barY = h - 28;
  const barW = 192;
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  roundRect(ctx, barX, barY, barW, 8, 4);
  ctx.fill();
  ctx.fillStyle = kmh > topKmh * 0.85 ? '#ff5a4d' : '#ffd94d';
  const fillW = Math.max(4, Math.min(1, kmh / topKmh) * barW);
  roundRect(ctx, barX, barY, fillW, 8, 4);
  ctx.fill();
  ctx.restore();

  // Speed lines at full throttle.
  if (Math.abs(player.speed) > player.def.topSpeed * 0.86 && game.phase === 'racing') {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.20)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 10; i++) {
      const edge = i % 4;
      let x;
      let y;
      const t = (renderer.time / 900 + i * 0.37) % 1;
      if (edge === 0) { x = t * w; y = -6 + t * 30; }
      else if (edge === 1) { x = w + 6 - t * 30; y = t * h; }
      else if (edge === 2) { x = w - t * w; y = h + 6 - t * 30; }
      else { x = -6 + t * 30; y = h - t * h; }
      const cx = w / 2;
      const cy = h / 2;
      const dx = x - cx;
      const dy = y - cy;
      const len = Math.hypot(dx, dy) || 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (dx / len) * 46, y + (dy / len) * 46);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Overlays: title, countdown, pause, results
// ---------------------------------------------------------------------------
function drawTitle(renderer, game) {
  const { ctx, w, h } = renderer;
  const layout = titleLayout(w, h);
  ctx.save();
  ctx.fillStyle = 'rgba(10, 12, 20, 0.55)';
  ctx.fillRect(0, 0, w, h);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.fillText('SUNSET RIDGE GP', w / 2, 108);
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText('A top-down arcade racer — 2 tracks, 4 cars, 3 laps', w / 2, 142);

  // Track cards.
  layout.cards.forEach((card, i) => {
    const def = TRACKS[i];
    const selected = game.selectedTrack === i;
    ctx.fillStyle = selected ? 'rgba(255, 217, 77, 0.16)' : 'rgba(255,255,255,0.08)';
    roundRect(ctx, card.x, card.y, card.w, card.h, 14);
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffd94d' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = selected ? 3 : 1.5;
    ctx.stroke();
    // Mini track preview.
    ctx.save();
    ctx.beginPath();
    roundRect(ctx, card.x, card.y, card.w, card.h, 14);
    ctx.clip();
    const scale = Math.min((card.w - 24) / WORLD.width, 96 / WORLD.height);
    const ox = card.x + (card.w - WORLD.width * scale) / 2;
    const oy = card.y + 52 + (96 - WORLD.height * scale) / 2;
    ctx.beginPath();
    const pts = def.points;
    ctx.moveTo(ox + pts[0][0] * scale, oy + pts[0][1] * scale);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(ox + pts[k][0] * scale, oy + pts[k][1] * scale);
    ctx.closePath();
    ctx.strokeStyle = '#e8e6df';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = def.palette.asphalt;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText(`${i + 1} · ${def.name}`, card.x + card.w / 2, card.y + 34);
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(def.tagline, card.x + card.w / 2, card.y + card.h - 42, card.w - 24);
    ctx.fillText(`Par lap ~${def.parSeconds}s`, card.x + card.w / 2, card.y + card.h - 20);
    if (selected) {
      ctx.fillStyle = '#ffd94d';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText('✓ SELECTED', card.x + card.w / 2, card.y + card.h - 62);
    }
  });

  // Start button.
  const b = layout.startBtn;
  ctx.fillStyle = '#ffd94d';
  roundRect(ctx, b.x, b.y, b.w, b.h, 12);
  ctx.fill();
  ctx.fillStyle = '#1c1c22';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText('START RACE  ⏎', w / 2, b.y + 36);

  // Controls.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText('Drive: ↑ ↓ ← → or WASD   ·   Pause: P   ·   Restart: R   ·   Track: 1 / 2 or click a card', w / 2, b.y + 92);
  ctx.fillText('Beat Mara, Juno and Pip over 3 laps. Mind the hairpin.', w / 2, b.y + 116);
  ctx.restore();
}

function drawCountdown(renderer, game) {
  const { ctx, w, h } = renderer;
  const n = Math.ceil(game.countdown);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(10, 12, 20, 0.35)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#ffd94d';
  ctx.font = 'bold 150px system-ui, sans-serif';
  ctx.fillText(n > 0 ? String(n) : 'GO!', w / 2, h / 2 + 50);
  ctx.fillStyle = '#ffffff';
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText(game.track.def.name, w / 2, h / 2 + 96);
  ctx.restore();
}

function drawPaused(renderer) {
  const { ctx, w, h } = renderer;
  ctx.save();
  ctx.fillStyle = 'rgba(10, 12, 20, 0.6)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 56px system-ui, sans-serif';
  ctx.fillText('PAUSED', w / 2, h / 2);
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('P to resume · R to restart', w / 2, h / 2 + 40);
  ctx.restore();
}

function drawResults(renderer, game) {
  const { ctx, w, h } = renderer;
  const rows = game.resultsFinal ? game.results : game.cars;
  const tableW = 560;
  const rowH = 44;
  const headH = 96;
  const tableH = headH + rows.length * rowH + 76;
  const x0 = (w - tableW) / 2;
  const y0 = Math.max(30, (h - tableH) / 2);
  ctx.save();
  ctx.fillStyle = 'rgba(10, 12, 20, 0.62)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#16181f';
  roundRect(ctx, x0, y0, tableW, tableH, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const player = game.cars[0];
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(game.resultsFinal ? 'RACE RESULTS' : 'FINISHING…', w / 2, y0 + 48);
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText(
    game.resultsFinal
      ? `You finished ${ordinal(player.finishRank)} on ${game.track.def.name}`
      : 'Waiting for the rest of the field…',
    w / 2,
    y0 + 76,
  );

  // Header + rows.
  ctx.textAlign = 'left';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillText('POS', x0 + 24, y0 + headH + 6);
  ctx.fillText('DRIVER', x0 + 84, y0 + headH + 6);
  ctx.textAlign = 'right';
  ctx.fillText('BEST LAP', x0 + tableW - 150, y0 + headH + 6);
  ctx.fillText('TOTAL', x0 + tableW - 24, y0 + headH + 6);

  rows.forEach((car, i) => {
    const ry = y0 + headH + 16 + i * rowH;
    if (car.isPlayer) {
      ctx.fillStyle = 'rgba(255, 217, 77, 0.14)';
      roundRect(ctx, x0 + 10, ry - 20, tableW - 20, rowH - 6, 8);
      ctx.fill();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = car.isPlayer ? '#ffd94d' : '#ffffff';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText(ordinal(i + 1), x0 + 24, ry + 6);
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.arc(x0 + 66, ry, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText(car.name + (car.isPlayer ? ' (you)' : ''), x0 + 84, ry + 6);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(formatTime(car.bestLapTime), x0 + tableW - 150, ry + 6);
    ctx.fillText(car.finished ? formatTime(car.totalTime) : `Lap ${Math.min(LAPS, car.lap)}/${LAPS}`, x0 + tableW - 24, ry + 6);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText('Enter — back to title · R — race again', w / 2, y0 + tableH - 20);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Main frame
// ---------------------------------------------------------------------------
export function renderFrame(renderer, game, now) {
  const { ctx, w, h } = renderer;
  const dt = renderer.lastNow ? Math.min(0.05, (now - renderer.lastNow) / 1000) : 0.016;
  renderer.lastNow = now;
  renderer.time = now;

  const player = game.cars[0];
  const cam = renderer.camera;
  // Smooth follow; on the title screen drift toward the start line instead.
  const tx = game.phase === 'title' ? game.track.pointAt(0).x : player.x;
  const ty = game.phase === 'title' ? game.track.pointAt(0).y : player.y;
  const k = 1 - Math.exp(-5.5 * dt);
  cam.x += (tx - cam.x) * k;
  cam.y += (ty - cam.y) * k;
  // Keep the view inside the world with a small margin.
  cam.x = Math.max(w / 2 - 120, Math.min(WORLD.width - w / 2 + 120, cam.x));
  cam.y = Math.max(h / 2 - 120, Math.min(WORLD.height - h / 2 + 120, cam.y));

  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2 - cam.x, h / 2 - cam.y);
  drawGrass(renderer, game);
  drawTrack(renderer, game);
  drawSkidsAndDust(renderer, game);
  // Draw rivals first so the player car sits on top.
  for (const car of game.cars) if (!car.isPlayer) drawCar(ctx, car, now);
  drawCar(ctx, player, now);
  ctx.restore();

  if (game.phase === 'title') {
    drawTitle(renderer, game);
  } else {
    drawHud(renderer, game);
    drawMinimap(renderer, game);
    if (game.phase === 'countdown') drawCountdown(renderer, game);
    else if (game.phase === 'paused') drawPaused(renderer);
    else if (game.phase === 'finished') drawResults(renderer, game);
  }
}
