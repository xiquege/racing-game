// Sunset Ridge GP — synthesised WebAudio sounds only, no audio files.
//
// Engine: two detuned oscillators through a low-pass filter, pitch and
// loudness following speed. Skid: looped filtered noise. Countdown beeps,
// a finish fanfare and a soft UI click round it out. The AudioContext is
// created lazily on the first user gesture so browsers allow it.

export function createAudioEngine() {
  let ctx = null;
  let master = null;
  let engineOscA = null;
  let engineOscB = null;
  let engineFilter = null;
  let engineGain = null;
  let skidSource = null;
  let skidGain = null;
  let skidFilter = null;
  let muted = false;
  let running = false;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') void ctx.resume();
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);

      // --- Engine voice ----------------------------------------------------
      engineOscA = ctx.createOscillator();
      engineOscA.type = 'sawtooth';
      engineOscB = ctx.createOscillator();
      engineOscB.type = 'square';
      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 700;
      engineFilter.Q.value = 2;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOscA.connect(engineFilter);
      engineOscB.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOscA.start();
      engineOscB.start();

      // --- Skid voice: white noise through a band-pass ----------------------
      const noiseLen = ctx.sampleRate * 1;
      const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
      skidSource = ctx.createBufferSource();
      skidSource.buffer = noiseBuf;
      skidSource.loop = true;
      skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 900;
      skidFilter.Q.value = 0.8;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skidSource.connect(skidFilter);
      skidFilter.connect(skidGain);
      skidGain.connect(master);
      skidSource.start();
      running = true;
      return true;
    } catch (err) {
      // Audio is cosmetic: a failure here must never break the game.
      ctx = null;
      return false;
    }
  }

  // Call every tick while racing. `speedNorm` 0..1, `throttle` 0..1,
  // `drifting` true while the tyres are sliding.
  function setEngine(speedNorm, throttle, drifting) {
    if (!ctx || !running) return;
    const t = ctx.currentTime;
    const rpm = 55 + speedNorm * 165 + throttle * 22;
    engineOscA.frequency.setTargetAtTime(rpm, t, 0.06);
    engineOscB.frequency.setTargetAtTime(rpm * 1.494, t, 0.06);
    engineFilter.frequency.setTargetAtTime(420 + speedNorm * 1900, t, 0.08);
    const target = 0.028 + speedNorm * 0.05 + throttle * 0.02;
    engineGain.gain.setTargetAtTime(target, t, 0.1);
    skidGain.gain.setTargetAtTime(drifting ? 0.055 : 0, t, 0.08);
  }

  function idle() {
    if (!ctx || !running) return;
    const t = ctx.currentTime;
    engineGain.gain.setTargetAtTime(0, t, 0.15);
    skidGain.gain.setTargetAtTime(0, t, 0.1);
  }

  function blip(freq, dur, type, vol, when = 0) {
    if (!ctx || !running) return;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol || 0.18, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  // Countdown beep: low ticks, then a high GO.
  function countBeep(final) {
    ensure();
    blip(final ? 880 : 440, final ? 0.42 : 0.16, 'sine', 0.22);
  }

  // Little rising arpeggio when the player crosses the line.
  function fanfare() {
    ensure();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => blip(f, 0.34, 'triangle', 0.2, i * 0.13));
    blip(1318.5, 0.6, 'triangle', 0.16, 0.55);
  }

  function click() {
    ensure();
    blip(660, 0.07, 'sine', 0.1);
  }

  function setMuted(m) {
    muted = !!m;
    if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.5, ctx.currentTime, 0.05);
  }

  return { ensure, setEngine, idle, countBeep, fanfare, click, setMuted };
}
