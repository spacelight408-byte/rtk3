/* 삼국지 III 리메이크 — Web Audio API 동양풍 합성 효과음 & 짧은 배경 BGM (외부 음원 0) */
(function (root) {
  'use strict';
  let ctx = null, master = null, bgmGain = null;
  let enabled = true, bgmWanted = false, bgmTimer = null, bgmStep = 0;

  function AC() { return root.AudioContext || root.webkitAudioContext; }
  function ensure() {
    if (!AC()) return null;
    if (!ctx) {
      try {
        ctx = new AC();
        master = ctx.createGain(); master.gain.value = 0.85; master.connect(ctx.destination);
        bgmGain = ctx.createGain(); bgmGain.gain.value = 0.0; bgmGain.connect(master);
      } catch (e) { ctx = null; return null; }
    }
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
    return ctx;
  }
  function unlock() { ensure(); }

  function tone(freq, dur, type, vol, delay, slideTo, dest) {
    if (!ctx) return;
    const t0 = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest || master);
    o.start(t0); o.stop(t0 + dur + 0.03);
  }

  function noise(dur, vol, filterType, fFrom, fTo, delay, q) {
    if (!ctx) return;
    const t0 = ctx.currentTime + (delay || 0);
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const flt = ctx.createBiquadFilter(); flt.type = filterType || 'lowpass';
    flt.frequency.setValueAtTime(fFrom || 1000, t0);
    if (fTo) flt.frequency.exponentialRampToValueAtTime(Math.max(30, fTo), t0 + dur);
    flt.Q.value = q || 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt); flt.connect(g); g.connect(master);
    src.start(t0); src.stop(t0 + dur + 0.02);
  }

  function pluck(freq, dur, vol, delay, type) {
    if (!ctx) return;
    const t0 = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator(); const o2 = ctx.createOscillator();
    const g = ctx.createGain(); const g2 = ctx.createGain();
    o.type = type || 'triangle'; o.frequency.value = freq;
    o2.type = 'sine'; o2.frequency.value = freq * 2;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.exponentialRampToValueAtTime(vol * 0.35, t0 + 0.008);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.55);
    o.connect(g); o2.connect(g2);
    const dest = bgmGain || master;
    g.connect(dest); g2.connect(dest);
    o.start(t0); o2.start(t0); o.stop(t0 + dur + 0.05); o2.stop(t0 + dur + 0.05);
  }

  const SFX = {
    click() { if (!ctx) return; tone(640, 0.05, 'triangle', 0.07, 0, 500); noise(0.02, 0.025, 'highpass', 2400); },
    select() { if (!ctx) return; tone(523, 0.07, 'sine', 0.09, 0, 700); },
    error() { if (!ctx) return; tone(200, 0.12, 'sawtooth', 0.06, 0, 130); },
    drum() {
      if (!ctx) return;
      tone(135, 0.34, 'sine', 0.34, 0, 46);
      noise(0.14, 0.22, 'lowpass', 380, 120);
      tone(110, 0.26, 'sine', 0.2, 0.16, 42);
    },
    coin() { if (!ctx) return; tone(1046, 0.06, 'square', 0.05); tone(1568, 0.12, 'square', 0.05, 0.055); },
    hammer() { if (!ctx) return; noise(0.1, 0.16, 'bandpass', 700, 300); tone(190, 0.1, 'sine', 0.14, 0, 90); },
    sword() {
      if (!ctx) return;
      noise(0.09, 0.26, 'highpass', 2600, 4200);
      tone(2100, 0.07, 'square', 0.07, 0, 900);
      tone(1400, 0.1, 'square', 0.06, 0.06, 700);
      noise(0.08, 0.2, 'bandpass', 3200, 1800, 0.07, 2.2);
    },
    hit() { if (!ctx) return; noise(0.1, 0.17, 'bandpass', 650, 250); tone(150, 0.1, 'sine', 0.16, 0, 70); },
    arrow() { if (!ctx) return; noise(0.08, 0.14, 'highpass', 1800, 3600); tone(900, 0.05, 'triangle', 0.05, 0, 1400); },
    fire() {
      if (!ctx) return;
      noise(0.8, 0.42, 'lowpass', 1500, 180, 0, 0.7);
      tone(75, 0.55, 'sine', 0.3, 0, 38);
      noise(0.25, 0.16, 'bandpass', 2800, 1200, 0.12, 1.5);
      noise(0.2, 0.12, 'bandpass', 2400, 900, 0.38, 1.5);
    },
    gong() { if (!ctx) return; tone(98, 1.1, 'sine', 0.26, 0, 92); tone(196, 0.7, 'sine', 0.1, 0, 190); noise(0.7, 0.07, 'bandpass', 520, 300, 0, 1.2); },
    victory() {
      if (!ctx) return;
      const seq = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99];
      seq.forEach((f, i) => { tone(f, 0.34, 'triangle', 0.14, i * 0.11, null); tone(f * 0.5, 0.3, 'sine', 0.08, i * 0.11); });
      tone(98, 0.5, 'sine', 0.24, 0, 60);
    },
    defeat() {
      if (!ctx) return;
      const seq = [392.0, 349.23, 329.63, 293.66, 246.94, 196.0];
      seq.forEach((f, i) => tone(f, 0.42, 'triangle', 0.13, i * 0.16, f * 0.97));
      tone(70, 0.6, 'sine', 0.2, 0.5, 45);
    }
  };

  function sfx(name) {
    if (!enabled || !AC()) return;
    if (!ctx) ensure();
    if (!ctx) return;
    const fn = SFX[name];
    if (fn) { try { fn(); } catch (e) {} }
  }

  // ───────── BGM: 동양풍 오음계 아르페지오 (15~30초 루프) ─────────
  const D4 = 293.66, F4 = 349.23, G4 = 392.0, A4 = 440.0, C5 = 523.25, D5 = 587.33, F5 = 698.46, G5 = 783.99, A5 = 880.0;
  const PATTERN = [
    D4, 0, F4, G4, A4, 0, G4, F4,
    D4, 0, C5, A4, G4, 0, F4, D4,
    G4, 0, A4, C5, D5, 0, C5, A4,
    G4, A4, F4, 0, D4, 0, 0, 0,
    A4, 0, G4, F4, D4, 0, F4, G4,
    A4, C5, D5, 0, F5, 0, D5, C5,
    A4, 0, G4, F4, G4, A4, G4, 0,
    D4, 0, 0, 0, 0, 0, 0, 0
  ];
  const BASS = [73.42, 73.42, 98.0, 98.0, 87.31, 87.31, 73.42, 73.42]; // D2, G2, F2

  function bgmTick() {
    if (!enabled || !bgmWanted || !ctx) return;
    const step = bgmStep % PATTERN.length;
    const f = PATTERN[step];
    if (f) pluck(f, 0.9, 0.045, 0, 'triangle');
    if (step % 8 === 0) {
      const bass = BASS[Math.floor(step / 8) % BASS.length];
      tone(bass, 2.4, 'sine', 0.06, 0, null, bgmGain || master);
      tone(bass * 1.5, 2.0, 'sine', 0.025, 0, null, bgmGain || master);
    }
    if (step % 16 === 0) {
      // 먼 북소리
      if (!ctx) return;
      const t0 = ctx.currentTime;
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(110, t0); o.frequency.exponentialRampToValueAtTime(42, t0 + 0.3);
      g.gain.setValueAtTime(0.14, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
      o.connect(g); g.connect(bgmGain || master); o.start(t0); o.stop(t0 + 0.4);
    }
    bgmStep++;
  }

  function startBgm() {
    bgmWanted = true;
    if (!enabled) return;
    if (!ensure()) return;
    if (bgmGain) {
      const t = ctx.currentTime;
      bgmGain.gain.cancelScheduledValues(t);
      bgmGain.gain.setValueAtTime(0.0001, t);
      bgmGain.gain.linearRampToValueAtTime(0.85, t + 1.2);
    }
    if (!bgmTimer) {
      bgmTimer = setInterval(bgmTick, 330);
    }
  }
  function stopBgm() {
    bgmWanted = false;
    if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
    if (bgmGain && ctx) {
      try { bgmGain.gain.cancelScheduledValues(ctx.currentTime); bgmGain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.4); } catch (e) {}
    }
  }
  function setEnabled(v) {
    enabled = !!v;
    if (!enabled) {
      if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
      if (bgmGain && ctx) { try { bgmGain.gain.value = 0.0001; } catch (e) {} }
    } else if (bgmWanted) {
      if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
      startBgm();
    }
  }
  function isEnabled() { return enabled; }
  function unlockAndBg() { ensure(); if (bgmWanted && enabled) startBgm(); }

  if (root.document) {
    root.document.addEventListener('visibilitychange', function () {
      if (root.document.hidden) {
        if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
      } else if (bgmWanted && enabled && ctx) {
        if (!bgmTimer) bgmTimer = setInterval(bgmTick, 330);
      }
    });
  }

  root.RTK = root.RTK || {};
  root.RTK.AUDIO = { unlock, unlockAndBg, sfx, startBgm, stopBgm, setEnabled, isEnabled, get context() { return ctx; } };
})(typeof window !== 'undefined' ? window : globalThis);
