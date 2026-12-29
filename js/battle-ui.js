/* 삼국지 III 리메이크 — 헥스 전투 Canvas UI / 입력 / 일기토 모달 */
(function (root) {
  'use strict';
  const DATA = root.RTK.DATA, BATTLE = root.RTK.BATTLE, AUDIO = root.RTK.AUDIO;
  const SQ3 = Math.sqrt(3);

  const UNIT_GLYPH = { '보병': '步', '기병': '騎', '궁병': '弓', '노병': '弩', '수군': '水' };
  const TERRAIN_FILL = {
    plain: ['#cdb98c', '#c4ae80', '#d1bd92'],
    forest: ['#7e9a60', '#76915a'],
    mountain: ['#a2917a', '#998872'],
    river: ['#5787ac', '#4f7da1'],
    bridge: ['#a67a52', '#9a6e47'],
    wall: ['#756653', '#6a5c4a'],
    gate: ['#8f5038', '#824732'],
    granary: ['#d9a84a', '#cf9c40']
  };

  let battle = null, playerSide = 'atk', onEndCb = null;
  let selectedUid = null;
  let mode = 'attack';
  let view = { s: 24, ox: 0, oy: 0, w: 0, h: 0, dpr: 1 };
  let rafId = null, lastTs = 0;
  let particles = [], floaters = [];
  let reachSet = new Set(), attackableSet = new Set(), gateAttackable = new Set();
  let windParticles = [];
  let lastLogIdx = -1;
  let aiRunning = false, endTimer = null, finishTimer = null;
  let bannerTimer = null;
  let duel = null, duelActor = null, duelTarget = null;
  let imgCache = {};
  let els = {};
  let inited = false;
  let pointerStart = null;

  function $(id) { return root.document.getElementById(id); }

  function init() {
    if (inited) return;
    inited = true;
    els.screen = $('battle-screen');
    els.stage = $('battle-stage');
    els.canvas = $('battle-canvas');
    els.ctx = els.canvas.getContext('2d');
    els.title = $('b-city-title');
    els.day = $('b-day');
    els.atkName = $('b-atk-name'); els.defName = $('b-def-name');
    els.atkTroops = $('b-atk-troops'); els.defTroops = $('b-def-troops');
    els.atkDot = $('b-atk-dot'); els.defDot = $('b-def-dot');
    els.weather = $('b-weather'); els.wind = $('b-wind'); els.terrain = $('b-terrain');
    els.dayCount = $('b-daycount'); els.dayBar = $('b-daybar-fill');
    els.banner = $('b-banner');
    els.unitCard = $('b-unit-card');
    els.actions = $('b-actions');
    els.log = $('b-log');

    els.actions.addEventListener('click', function (ev) {
      const btn = ev.target.closest('[data-bact]');
      if (!btn || btn.disabled) return;
      onActionButton(btn.getAttribute('data-bact'));
    });

    els.canvas.addEventListener('pointerdown', function (ev) {
      pointerStart = { x: ev.clientX, y: ev.clientY };
    });
    els.canvas.addEventListener('pointerup', function (ev) {
      if (!pointerStart) return;
      const dx = ev.clientX - pointerStart.x, dy = ev.clientY - pointerStart.y;
      pointerStart = null;
      if (dx * dx + dy * dy < 144) handleTap(ev.clientX, ev.clientY);
    });
    els.canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });

    // 일기토 레이어
    const dl = root.document.createElement('div');
    dl.id = 'duel-layer';
    dl.innerHTML = '<div class="duel-card" id="duel-card"></div>';
    els.screen.appendChild(dl);
    els.duelLayer = dl;
    dl.addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-dmove]');
      if (b && !b.disabled) { duelPlayerMove(b.getAttribute('data-dmove')); return; }
      if (ev.target.closest('[data-dfinish]')) { finishDuel(); }
    });

    root.addEventListener('resize', function () { if (battle) { resizeCanvas(); } });
    if (root.visualViewport) root.visualViewport.addEventListener('resize', function () { if (battle) resizeCanvas(); });
  }

  // ───────── 시작/종료 ─────────
  function start(b, side, cb) {
    init();
    battle = b; playerSide = side || 'atk'; onEndCb = cb || null;
    selectedUid = null; mode = 'attack'; particles = []; floaters = [];
    reachSet = new Set(); attackableSet = new Set(); gateAttackable = new Set();
    lastLogIdx = -1; aiRunning = false; duel = null;
    preloadPortraits(b);
    resetWindParticles();
    if (endTimer) { clearTimeout(endTimer); endTimer = null; }
    if (finishTimer) { clearTimeout(finishTimer); finishTimer = null; }
    els.duelLayer.classList.remove('show');

    const s = b.setup;
    els.title.textContent = `${b.cityName} 공방전`;
    els.atkName.textContent = b.atkName; els.defName.textContent = b.defName;
    els.atkDot.style.background = s.atk.color || '#3b78d8';
    els.defDot.style.background = s.def.color || '#e0503c';

    els.screen.classList.remove('hidden');
    els.screen.classList.add('active');
    els.screen.setAttribute('aria-hidden', 'false');

    resizeCanvas();
    renderLog(true);
    updateUI();
    const wxi = BATTLE.WEATHERS[b.weather] || BATTLE.WEATHERS.clear;
    banner(`${b.atkName}군 출진! · ${b.presetName} · ${wxi.icon}${wxi.name} · 풍향 ${BATTLE.windLabel(b.wind)}`, 2100);
    AUDIO.sfx('drum');
    if (!rafId) { lastTs = 0; rafId = root.requestAnimationFrame(loop); }
    // 첫 아군 부대 자동 선택
    setTimeout(function () { if (battle === b) { autoSelect(); } }, 350);
  }

  function stop() {
    if (rafId) { root.cancelAnimationFrame(rafId); rafId = null; }
    if (endTimer) { clearTimeout(endTimer); endTimer = null; }
    if (finishTimer) { clearTimeout(finishTimer); finishTimer = null; }
    if (els.duelLayer) els.duelLayer.classList.remove('show');
    if (els.screen) {
      els.screen.classList.remove('active');
      els.screen.classList.add('hidden');
      els.screen.setAttribute('aria-hidden', 'true');
    }
    battle = null; selectedUid = null; duel = null; aiRunning = false;
  }

  function scheduleFinish() {
    if (finishTimer) return;
    updateUI();
    const win = battle.winner === playerSide;
    banner(win ? `🏆 승리! (${battle.reason})` : `💀 패배... (${battle.reason})`, 1600);
    AUDIO.sfx(win ? 'victory' : 'defeat');
    finishTimer = setTimeout(function () {
      finishTimer = null;
      if (!battle) return;
      const b = battle;
      const cb = onEndCb;
      stop();
      if (cb) cb(b);
    }, 1500);
  }

  // ───────── 캔버스 크기/좌표 ─────────
  function resizeCanvas() {
    if (!battle) return;
    const rect = els.stage.getBoundingClientRect();
    const w = Math.max(100, rect.width), h = Math.max(100, rect.height);
    const dpr = Math.min(2, root.devicePixelRatio || 1);
    els.canvas.width = Math.round(w * dpr);
    els.canvas.height = Math.round(h * dpr);
    els.canvas.style.width = w + 'px';
    els.canvas.style.height = h + 'px';
    const gw = SQ3 * (BATTLE.COLS + 0.5);
    const gh = 1.5 * (BATTLE.ROWS - 1) + 2;
    const s = Math.max(8, Math.min((w - 10) / gw, (h - 10) / gh));
    const gridW = gw * s, gridH = gh * s;
    view = { s, ox: (w - gridW) / 2 + 2, oy: (h - gridH) / 2 + 3, w, h, dpr };
  }

  function hexCenter(c, r) {
    const s = view.s;
    return {
      x: view.ox + s * SQ3 * (c + 0.5 * (r & 1) + 0.5),
      y: view.oy + s * 1.5 * r + s
    };
  }

  function pickHex(clientX, clientY) {
    const rect = els.canvas.getBoundingClientRect();
    const px = clientX - rect.left, py = clientY - rect.top;
    let best = null, bd = view.s * view.s * 1.15;
    for (let r = 0; r < BATTLE.ROWS; r++) {
      for (let c = 0; c < BATTLE.COLS; c++) {
        const p = hexCenter(c, r);
        const d = (p.x - px) * (p.x - px) + (p.y - py) * (p.y - py);
        if (d < bd) { bd = d; best = { c, r }; }
      }
    }
    return best;
  }

  function imgFor(portrait) {
    if (!portrait) return null;
    if (imgCache[portrait] !== undefined) return imgCache[portrait];
    const img = new root.Image();
    img.onload = function () { /* 다음 프레임에 그려짐 */ };
    img.onerror = function () { imgCache[portrait] = null; };
    img.src = './assets/' + portrait + '.jpg';
    imgCache[portrait] = img;
    return img;
  }

  // 전장 부대 초상화 프리로드 (로딩 전에는 한자 문장 fallback)
  function preloadPortraits(b) {
    if (!b) return;
    for (const u of b.units) if (u.portrait) imgFor(u.portrait);
    if (root.RTK && root.RTK.DATA && root.RTK.DATA.PORTRAITS) {
      for (const p of root.RTK.DATA.PORTRAITS) imgFor(p);
    }
  }

  // 바람 방향으로 흐르는 꽃잎·먼지 입자
  function newWindParticle(anywhere) {
    const w = (view && view.w) || 320, h = (view && view.h) || 220;
    const wd = (battle && BATTLE.WINDS[battle.wind]) || BATTLE.WINDS.E;
    let x, y;
    if (anywhere) { x = Math.random() * w; y = Math.random() * h; }
    else if (wd.dc > 0) { x = -8; y = Math.random() * h; }
    else if (wd.dc < 0) { x = w + 8; y = Math.random() * h; }
    else if (wd.dr > 0) { x = Math.random() * w; y = -8; }
    else { x = Math.random() * w; y = h + 8; }
    return {
      x, y, r: 1.4 + Math.random() * 2.4,
      rot: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 0.03,
      a: 0.22 + Math.random() * 0.36,
      color: Math.random() < 0.5 ? 'rgba(255,236,190,.85)' : 'rgba(206,184,140,.8)',
      sp: 0.7 + Math.random() * 1.1
    };
  }
  function resetWindParticles() {
    windParticles = [];
    for (let i = 0; i < 22; i++) windParticles.push(newWindParticle(true));
  }

  // ───────── 렌더링 ─────────
  function loop(ts) {
    if (!battle) { rafId = null; return; }
    const dt = lastTs ? Math.min(60, ts - lastTs) : 16;
    lastTs = ts;
    updateFx(dt);
    draw(ts);
    rafId = root.requestAnimationFrame(loop);
  }
  function drawOnce() { if (battle) draw(performance.now()); }

  function updateFx(dt) {
    // 바람 입자 이동
    if (battle && windParticles.length) {
      const wd = BATTLE.WINDS[battle.wind] || BATTLE.WINDS.E;
      const w = view.w, h = view.h;
      for (let i = 0; i < windParticles.length; i++) {
        const p = windParticles[i];
        const sp = p.sp * dt / 16 * 1.5;
        p.x += wd.dc * sp; p.y += wd.dr * sp;
        p.rot += p.spin;
        if (p.x < -14 || p.x > w + 14 || p.y < -14 || p.y > h + 14) windParticles[i] = newWindParticle(false);
      }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt / 16; p.y += p.vy * dt / 16; p.vy += p.g * dt / 16;
      p.vx *= 0.985;
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.life -= dt;
      f.y += f.vy * dt / 16;
      if (f.life <= 0) floaters.splice(i, 1);
    }
  }

  function hexPath(ctx, cx, cy, s) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 180 * (60 * i + 30);
      const x = cx + Math.cos(a) * s * 0.965;
      const y = cy + Math.sin(a) * s * 0.965;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function draw(ts) {
    const ctx = els.ctx;
    if (!ctx || !battle) return;
    const { w, h, dpr, s } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 배경 (어두운 한지/흙빛)
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#2c2217');
    bg.addColorStop(1, '#140f0a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const selUnit = selectedUid ? BATTLE.unitByUid(battle, selectedUid) : null;

    // 타일
    for (let r = 0; r < BATTLE.ROWS; r++) {
      for (let c = 0; c < BATTLE.COLS; c++) {
        const t = battle.tiles[r][c];
        const p = hexCenter(c, r);
        const pal = TERRAIN_FILL[t.type] || TERRAIN_FILL.plain;
        const col = pal[(c * 7 + r * 13 + (c * r) % 3) % pal.length];
        hexPath(ctx, p.x, p.y, s);
        ctx.fillStyle = col;
        ctx.fill();
        // 은은한 입체감
        const gr = ctx.createRadialGradient(p.x, p.y - s * 0.2, s * 0.1, p.x, p.y, s);
        gr.addColorStop(0, 'rgba(255,250,235,.14)');
        gr.addColorStop(1, 'rgba(30,18,6,.18)');
        ctx.fillStyle = gr;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(40,27,12,.45)';
        ctx.stroke();

        // 지형 장식
        ctx.save();
        ctx.translate(p.x, p.y);
        drawTerrainDecor(ctx, t, s, ts, c, r);
        ctx.restore();

        // 불타는 칸
        if (t.burn > 0) {
          hexPath(ctx, p.x, p.y, s);
          const flick = 0.2 + 0.1 * Math.sin(ts * 0.02 + c);
          ctx.fillStyle = `rgba(255,110,25,${flick + 0.12})`;
          ctx.fill();
          // 불꽃
          for (let i = 0; i < 3; i++) {
            const fx = p.x + Math.sin(ts * 0.008 + i * 2.1 + c * 1.7) * s * 0.3;
            const fy = p.y + Math.cos(ts * 0.011 + i * 1.3 + r) * s * 0.18;
            const fh = s * (0.42 + 0.14 * Math.sin(ts * 0.02 + i + r));
            ctx.beginPath();
            ctx.moveTo(fx, fy + fh * 0.45);
            ctx.quadraticCurveTo(fx - s * 0.18, fy, fx, fy - fh * 0.65);
            ctx.quadraticCurveTo(fx + s * 0.18, fy, fx, fy + fh * 0.45);
            ctx.fillStyle = i === 1 ? 'rgba(255,214,90,.9)' : 'rgba(255,120,30,.82)';
            ctx.fill();
          }
        }

        // 이동 가능 칸 하이라이트
        if (reachSet.has(c + ',' + r)) {
          hexPath(ctx, p.x, p.y, s);
          ctx.fillStyle = 'rgba(110,175,240,.26)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(170,215,255,.8)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
    }

    // 공격 가능 적 표시 (붉은 펄스 링)
    const pulse = 0.5 + 0.5 * Math.sin(ts * 0.006);
    for (const u of battle.units) {
      if (!u.alive || !attackableSet.has(u.uid)) continue;
      const p = hexCenter(u.c, u.r);
      ctx.beginPath();
      ctx.arc(p.x, p.y, s * (0.74 + 0.06 * pulse), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,110,90,${0.65 + 0.3 * pulse})`;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    // 공격 가능한 성문 표시 (금색 점선 링)
    if (gateAttackable.size) {
      ctx.setLineDash([5, 4]);
      for (const key of gateAttackable) {
        const pq = key.split(',');
        const p = hexCenter(Number(pq[0]), Number(pq[1]));
        ctx.beginPath();
        ctx.arc(p.x, p.y, s * (0.74 + 0.06 * pulse), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,210,110,${0.65 + 0.3 * pulse})`;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // 부대 토큰
    const sorted = battle.units.filter(u => u.alive).slice().sort((a, b) => (a.uid === selectedUid ? 1 : 0) - (b.uid === selectedUid ? 1 : 0));
    for (const u of sorted) drawUnit(ctx, u, ts, u === selUnit);

    // 파티클
    for (const p of particles) {
      const a = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * a), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 플로팅 데미지/텍스트
    for (const f of floaters) {
      const a = Math.max(0, Math.min(1, f.life / f.maxLife * 1.6));
      ctx.globalAlpha = a;
      ctx.font = `900 ${f.size || Math.max(12, s * 0.56)}px "Noto Serif KR", "Noto Sans KR", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(15,8,2,.9)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color || '#fff0c0';
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    // 좌우 진영 표시
    ctx.font = `700 ${Math.max(10, s * 0.4)}px "Noto Sans KR", sans-serif`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(160,200,255,.55)';
    ctx.fillText('◀ 공격군', 8, 6);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,150,130,.6)';
    ctx.fillText('수비군 ▶', w - 8, 6);

    // 날씨·풍향 연출
    drawWeatherFx(ctx, ts, w, h);
  }

  // 날씨(맑음/흐림/비) + 풍향 입자·빗줄기 시각화
  function drawWeatherFx(ctx, ts, w, h) {
    if (!battle) return;
    const wx = battle.weather;
    if (wx === 'cloudy') {
      ctx.fillStyle = 'rgba(74,84,96,.16)';
      ctx.fillRect(0, 0, w, h);
    } else if (wx === 'rain') {
      ctx.fillStyle = 'rgba(38,56,80,.24)';
      ctx.fillRect(0, 0, w, h);
      const wd = BATTLE.WINDS[battle.wind] || BATTLE.WINDS.E;
      const slant = wd.dc * 0.6;
      const n = Math.max(24, Math.round(w / 9));
      ctx.strokeStyle = 'rgba(190,220,245,.5)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const sp = 0.7 + (i % 4) * 0.14;
        let x = (i * 67.3 + wd.dc * ts * 0.12 * sp) % (w + 60);
        if (x < 0) x += w + 60;
        x -= 30;
        const y = ((i * 53.7 + ts * 0.32 * sp) % (h + 40)) - 20;
        ctx.moveTo(x, y);
        ctx.lineTo(x + slant * 13, y + 15);
      }
      ctx.stroke();
    }
    // 바람에 날리는 꽃잎·먼지 (풍향 방향 흐름)
    for (const p of windParticles) {
      ctx.globalAlpha = p.a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.r, p.r * 0.5, p.rot, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 불타는 칸 위 풍향 이정표 (작은 화살표)
    for (const t of battle.tiles.flat()) {
      if (t.burn <= 0) continue;
      const wd = BATTLE.WINDS[battle.wind] || BATTLE.WINDS.E;
      const p = hexCenter(t.c, t.r);
      ctx.save();
      ctx.translate(p.x + view.s * 0.55, p.y - view.s * 0.58);
      ctx.rotate(Math.atan2(wd.dr, wd.dc));
      ctx.fillStyle = 'rgba(255,220,140,.9)';
      ctx.beginPath();
      ctx.moveTo(7, 0); ctx.lineTo(-4, -4); ctx.lineTo(-4, 4);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  function drawTerrainDecor(ctx, tile, s, ts, c, r) {
    const type = tile.type;
    const alpha = 0.9;
    if (type === 'forest') {
      for (const [dx, dy, k] of [[-0.3, 0.12, 0.9], [0.28, 0.2, 0.75], [0.02, -0.2, 1.0]]) {
        const bx = dx * s, by = dy * s, th = s * 0.5 * k;
        ctx.fillStyle = '#3e5a31';
        ctx.beginPath();
        ctx.moveTo(bx, by - th);
        ctx.lineTo(bx - th * 0.55, by + th * 0.25);
        ctx.lineTo(bx + th * 0.55, by + th * 0.25);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#4f6d3c';
        ctx.beginPath();
        ctx.moveTo(bx, by - th * 0.78);
        ctx.lineTo(bx - th * 0.4, by + th * 0.05);
        ctx.lineTo(bx + th * 0.4, by + th * 0.05);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#4a3420';
        ctx.fillRect(bx - 1.5, by + th * 0.25, 3, th * 0.28);
      }
    } else if (type === 'mountain') {
      ctx.fillStyle = '#7c6a56';
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, s * 0.32);
      ctx.lineTo(-s * 0.1, -s * 0.42);
      ctx.lineTo(s * 0.22, s * 0.32);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#8e7c66';
      ctx.beginPath();
      ctx.moveTo(-s * 0.04, s * 0.32);
      ctx.lineTo(s * 0.32, -s * 0.22);
      ctx.lineTo(s * 0.56, s * 0.32);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(244,236,220,.75)';
      ctx.beginPath();
      ctx.moveTo(-s * 0.1, -s * 0.42);
      ctx.lineTo(-s * 0.22, -s * 0.16);
      ctx.lineTo(0.0, -s * 0.16);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(60,45,28,.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-s * 0.5, s * 0.32); ctx.lineTo(s * 0.56, s * 0.32); ctx.stroke();
    } else if (type === 'river') {
      ctx.strokeStyle = 'rgba(200,228,248,.6)';
      ctx.lineWidth = Math.max(1.2, s * 0.05);
      for (let i = -1; i <= 1; i++) {
        const yy = i * s * 0.28;
        ctx.beginPath();
        ctx.moveTo(-s * 0.5, yy);
        ctx.bezierCurveTo(-s * 0.25, yy - s * 0.12, 0, yy + s * 0.12, s * 0.5, yy);
        ctx.stroke();
      }
    } else if (type === 'bridge') {
      ctx.fillStyle = 'rgba(70,42,20,.55)';
      for (let i = -2; i <= 2; i++) ctx.fillRect(i * s * 0.19 - s * 0.035, -s * 0.52, s * 0.07, s * 1.04);
      ctx.strokeStyle = 'rgba(255,225,180,.5)';
      ctx.lineWidth = Math.max(1.4, s * 0.06);
      ctx.beginPath(); ctx.moveTo(-s * 0.62, -s * 0.5); ctx.lineTo(s * 0.62, -s * 0.5); ctx.moveTo(-s * 0.62, s * 0.5); ctx.lineTo(s * 0.62, s * 0.5); ctx.stroke();
    } else if (type === 'wall') {
      ctx.fillStyle = 'rgba(42,32,20,.55)';
      for (let i = -2; i <= 2; i++) ctx.fillRect(i * s * 0.28 - s * 0.09, -s * 0.42, s * 0.18, s * 0.22);
      ctx.fillStyle = 'rgba(255,235,200,.12)';
      ctx.fillRect(-s * 0.55, -s * 0.2, s * 1.1, s * 0.4);
      ctx.strokeStyle = 'rgba(30,20,10,.45)';
      ctx.lineWidth = 1;
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(-s * 0.55, i * s * 0.22); ctx.lineTo(s * 0.55, i * s * 0.22); ctx.stroke(); }
    } else if (type === 'gate') {
      const hp = tile.gateHp || 0, max = tile.gateMaxHp || 1;
      if (hp > 0) {
        // 굳게 닫힌 성문
        ctx.fillStyle = 'rgba(45,22,10,.78)';
        ctx.beginPath();
        ctx.moveTo(-s * 0.32, s * 0.5); ctx.lineTo(-s * 0.32, 0);
        ctx.arc(0, 0, s * 0.32, Math.PI, 0);
        ctx.lineTo(s * 0.32, s * 0.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#d9a94b';
        ctx.beginPath(); ctx.arc(-s * 0.1, s * 0.12, s * 0.045, 0, Math.PI * 2); ctx.arc(s * 0.1, s * 0.12, s * 0.045, 0, Math.PI * 2); ctx.fill();
        // 성문 내구도 바
        const bw = s * 0.95, bh = Math.max(3.5, s * 0.14);
        const bx = -bw / 2, by = s * 0.55;
        ctx.fillStyle = 'rgba(10,6,2,.82)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        const ratio = Math.max(0, Math.min(1, hp / max));
        ctx.fillStyle = ratio > 0.5 ? '#e0b04a' : (ratio > 0.25 ? '#e08a3a' : '#e05a44');
        ctx.fillRect(bx, by, bw * ratio, bh);
        ctx.strokeStyle = 'rgba(255,235,190,.55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx - 1, by - 1, bw + 2, bh + 2);
      } else {
        // 부서진 성문
        ctx.fillStyle = 'rgba(45,22,10,.45)';
        ctx.fillRect(-s * 0.44, s * 0.05, s * 0.26, s * 0.42);
        ctx.fillRect(s * 0.06, s * 0.16, s * 0.3, s * 0.32);
        ctx.fillRect(-s * 0.14, -s * 0.06, s * 0.22, s * 0.26);
        ctx.strokeStyle = 'rgba(255,170,120,.55)';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(-s * 0.4, -s * 0.18); ctx.lineTo(s * 0.36, s * 0.28); ctx.stroke();
      }
    } else if (type === 'granary') {
      // 창고 지붕 + 곡식 단
      ctx.fillStyle = '#7d4a26';
      ctx.beginPath(); ctx.moveTo(-s * 0.46, -s * 0.06); ctx.lineTo(0, -s * 0.48); ctx.lineTo(s * 0.46, -s * 0.06); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#b0803f';
      ctx.fillRect(-s * 0.34, -s * 0.06, s * 0.68, s * 0.4);
      ctx.fillStyle = 'rgba(60,32,12,.6)';
      ctx.fillRect(-s * 0.08, s * 0.06, s * 0.16, s * 0.28);
      ctx.fillStyle = '#f0cd6c';
      ctx.beginPath(); ctx.arc(-s * 0.5, s * 0.36, s * 0.12, 0, Math.PI * 2); ctx.arc(s * 0.5, s * 0.38, s * 0.1, 0, Math.PI * 2); ctx.fill();
    }
  }

  function troopText(t) {
    if (t >= 10000) return (t / 10000).toFixed(1) + '만';
    return String(Math.max(0, Math.round(t)));
  }

  function drawUnit(ctx, u, ts, isSel) {
    const p = hexCenter(u.c, u.r);
    const s = view.s;
    const r = s * 0.6;
    const active = u.side === playerSide && !u.acted && battle.turn === playerSide;
    const sideColor = u.side === 'atk' ? (battle.setup.atk.color || '#3b78d8') : (battle.setup.def.color || '#e0503c');

    // 그림자
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + r * 0.82, r * 0.85, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    ctx.fill();

    // 선택 링
    if (isSel) {
      const pl = 0.5 + 0.5 * Math.sin(ts * 0.008);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + s * 0.14 + pl * s * 0.05, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,220,130,${0.75 + 0.25 * pl})`;
      ctx.lineWidth = 3;
      ctx.shadowColor = 'rgba(255,210,120,.9)';
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // 세력 색 테두리 원 (초상화 말 프레임)
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + Math.max(1.4, s * 0.07), 0, Math.PI * 2);
    ctx.strokeStyle = sideColor;
    ctx.lineWidth = Math.max(2.8, s * 0.14);
    ctx.stroke();

    // 토큰 원 + 원형 클리핑 초상화/한자
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#241a10';
    ctx.fill();
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const img = imgFor(u.portrait);
    if (img && img.complete && img.naturalWidth > 0) {
      // 정사각형 초상화를 원에 꽉 차게 (얼굴 중심 유지)
      const iw = img.naturalWidth, ih = img.naturalHeight;
      const sc = Math.max((r * 2) / iw, (r * 2) / ih);
      ctx.drawImage(img, p.x - iw * sc / 2, p.y - ih * sc / 2, iw * sc, ih * sc);
      // 은은한 비네트
      const vg = ctx.createRadialGradient(p.x, p.y, r * 0.45, p.x, p.y, r);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(10,6,2,.42)');
      ctx.fillStyle = vg;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    } else {
      const g = ctx.createLinearGradient(p.x - r, p.y - r, p.x + r, p.y + r);
      g.addColorStop(0, sideColor);
      g.addColorStop(1, '#1c130a');
      ctx.fillStyle = g;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
      ctx.fillStyle = 'rgba(255,248,230,.95)';
      ctx.font = `900 ${Math.round(r * 1.12)}px "Noto Serif KR", "Noto Serif CJK KR", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((u.hanja || u.name || '兵').slice(0, 1), p.x, p.y + r * 0.04);
    }
    // 어두운 오버레이(행동 완료)
    if (u.acted) {
      ctx.fillStyle = 'rgba(15,10,5,.5)';
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }
    ctx.restore();

    // 테두리 (안쪽 하이라이트 링)
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.strokeStyle = active ? '#ffe6ac' : (u.side === 'atk' ? '#9ec6ff' : '#ffab9a');
    ctx.lineWidth = active ? 2.6 : 2;
    ctx.stroke();

    // 병과 배지
    const br = Math.max(7, s * 0.26);
    const bx = p.x + r * 0.74, by = p.y + r * 0.74;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = '#1b130a';
    ctx.fill();
    ctx.strokeStyle = '#d9b25f';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#f6e3b0';
    ctx.font = `700 ${Math.round(br * 1.25)}px "Noto Serif KR", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(UNIT_GLYPH[u.unitType] || '兵', bx, by + 0.5);

    // 총대장 왕관
    if (u.isCommander) {
      ctx.fillStyle = '#ffdc70';
      ctx.strokeStyle = '#4a2f08';
      ctx.lineWidth = 1.2;
      const cy = p.y - r - s * 0.28;
      ctx.beginPath();
      ctx.moveTo(p.x - s * 0.24, cy + s * 0.14);
      ctx.lineTo(p.x - s * 0.26, cy - s * 0.04);
      ctx.lineTo(p.x - s * 0.1, cy + s * 0.05);
      ctx.lineTo(p.x, cy - s * 0.12);
      ctx.lineTo(p.x + s * 0.1, cy + s * 0.05);
      ctx.lineTo(p.x + s * 0.26, cy - s * 0.04);
      ctx.lineTo(p.x + s * 0.24, cy + s * 0.14);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    }

    // 병력 바 + 수치
    const bw = r * 1.7, bh = Math.max(3.5, s * 0.1);
    const bx0 = p.x - bw / 2, by0 = p.y + r + s * 0.14;
    const ratio = Math.max(0, Math.min(1, u.troops / u.maxTroops));
    ctx.fillStyle = 'rgba(10,6,2,.75)';
    ctx.fillRect(bx0 - 1, by0 - 1, bw + 2, bh + 2);
    ctx.fillStyle = ratio > 0.55 ? '#7fc07a' : (ratio > 0.28 ? '#e0b04a' : '#e05a44');
    ctx.fillRect(bx0, by0, bw * ratio, bh);
    ctx.font = `800 ${Math.max(9, Math.round(s * 0.38))}px "Noto Sans KR", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(10,6,2,.85)';
    const tText = troopText(u.troops);
    ctx.strokeText(tText, p.x, by0 + bh + 1);
    ctx.fillStyle = '#fbeccb';
    ctx.fillText(tText, p.x, by0 + bh + 1);

    // 혼란 표시
    if (u.confused > 0) {
      ctx.beginPath();
      ctx.arc(p.x + r * 0.78, p.y - r * 0.78, Math.max(8, s * 0.27), 0, Math.PI * 2);
      ctx.fillStyle = '#5b2c82';
      ctx.fill();
      ctx.strokeStyle = '#e0b6ff';
      ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#f3e2ff';
      ctx.font = `800 ${Math.max(9, Math.round(s * 0.36))}px "Noto Sans KR", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('?', p.x + r * 0.78, p.y - r * 0.78 + 0.5);
    }
    // 화염 표시 (불타는 칸 위 부대)
    const tileHere = battle.tiles[u.r][u.c];
    if (tileHere && tileHere.burn > 0) {
      const fx0 = p.x - r * 0.78, fy0 = p.y - r * 0.78;
      ctx.beginPath();
      ctx.arc(fx0, fy0, Math.max(8, s * 0.27), 0, Math.PI * 2);
      ctx.fillStyle = '#8a2f10';
      ctx.fill();
      ctx.strokeStyle = '#ffb066';
      ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#ffe2a6';
      ctx.font = `800 ${Math.max(9, Math.round(s * 0.34))}px "Noto Serif KR", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('火', fx0, fy0 + 0.5);
    }
  }

  // ───────── 입력/행동 ─────────
  function banner(text, ms) {
    if (!els.banner) return;
    els.banner.textContent = text;
    els.banner.classList.add('show');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () {
      if (els.banner) { els.banner.classList.remove('show'); els.banner.textContent = ''; }
    }, ms || 1400);
  }

  function updateSelections() {
    reachSet = new Set();
    attackableSet = new Set();
    gateAttackable = new Set();
    if (!battle || battle.winner) return;
    const actor = selectedUid ? BATTLE.unitByUid(battle, selectedUid) : null;
    if (!actor || !actor.alive || actor.side !== playerSide || actor.acted || battle.turn !== playerSide) return;
    if (!actor.moved) {
      for (const p of BATTLE.reachable(battle, actor)) reachSet.add(p.c + ',' + p.r);
    }
    const enemies = battle.units.filter(e => e.alive && e.side !== playerSide);
    const range = BATTLE.rangeOf(actor, battle);
    const addGates = (rng3) => {
      for (const g of BATTLE.intactGates(battle)) {
        if (BATTLE.hexDist(actor, g) <= rng3) gateAttackable.add(g.c + ',' + g.r);
      }
    };
    if (mode === 'fire' || mode === 'confuse') {
      for (const e of enemies) if (BATTLE.hexDist(actor, e) <= 3) attackableSet.add(e.uid);
      if (mode === 'fire') addGates(3);
    } else if (mode === 'duel') {
      for (const e of enemies) if (BATTLE.hexDist(actor, e) === 1 && !e.dueled && !actor.dueled) attackableSet.add(e.uid);
    } else {
      for (const e of enemies) if (BATTLE.hexDist(actor, e) <= range) attackableSet.add(e.uid);
      addGates(range);
    }
  }

  function selectUnit(uid) {
    selectedUid = uid;
    mode = 'attack';
    updateSelections();
    updateUI();
  }

  function autoSelect() {
    if (!battle || battle.winner || aiRunning) return;
    const next = battle.units.find(u => u.alive && u.side === playerSide && !u.acted);
    if (next) { selectedUid = next.uid; mode = 'attack'; updateSelections(); updateUI(); }
    else { selectedUid = null; updateSelections(); updateUI(); scheduleAutoEnd(); }
  }

  function scheduleAutoEnd() {
    if (endTimer) clearTimeout(endTimer);
    if (!battle || battle.winner || aiRunning) return;
    if (!BATTLE.allActed(battle, playerSide)) return;
    endTimer = setTimeout(function () {
      endTimer = null;
      if (battle && !battle.winner && !aiRunning && battle.turn === playerSide && BATTLE.allActed(battle, playerSide)) {
        endPlayerTurn();
      }
    }, 900);
  }

  function handleTap(clientX, clientY) {
    if (!battle || battle.winner || aiRunning) return;
    if (battle.turn !== playerSide) { banner('적군의 차례입니다...', 900); return; }
    const cell = pickHex(clientX, clientY);
    if (!cell) return;
    const u = BATTLE.unitAt(battle, cell.c, cell.r);

    if (u && u.side === playerSide) {
      if (!u.alive) return;
      if (u.acted) {
        // 행동 완료 부대: 정보만 표시
        selectedUid = u.uid; mode = 'attack'; updateSelections(); updateUI();
        return;
      }
      selectUnit(u.uid);
      AUDIO.sfx('select');
      return;
    }

    const actor = selectedUid ? BATTLE.unitByUid(battle, selectedUid) : null;
    if (!actor || !actor.alive) { selectedUid = null; updateSelections(); updateUI(); return; }
    if (actor.acted) { return; }

    if (u && u.side !== playerSide) {
      // 적 부대 탭 → 현재 모드의 행동
      const rng = Math.random;
      if (mode === 'duel') { tryDuel(actor, u); return; }
      if (mode === 'fire') { const res = BATTLE.fireAttack(battle, actor, u, rng); afterCombatAction(res, actor, u, 'fire'); return; }
      if (mode === 'confuse') { const res = BATTLE.confuseUnit(battle, actor, u, rng); afterCombatAction(res, actor, u, 'confuse'); return; }
      if (mode === 'allout') { const res = BATTLE.allOutAttack(battle, actor, u, rng); afterCombatAction(res, actor, u, 'allout'); return; }
      const res = BATTLE.normalAttack(battle, actor, u, rng);
      afterCombatAction(res, actor, u, 'attack');
      return;
    }

    if (!u) {
      // 빈 칸(성문 포함) 탭 → 성문 공격 또는 이동
      const tile = battle.tiles[cell.r][cell.c];
      if (tile.type === 'gate' && tile.gateHp > 0 && (mode === 'attack' || mode === 'allout' || mode === 'fire')) {
        const rng = Math.random;
        const res = mode === 'fire'
          ? BATTLE.fireGate(battle, actor, cell.c, cell.r, rng)
          : BATTLE.gateAttack(battle, actor, cell.c, cell.r, rng);
        afterGateAction(res, actor, cell);
        return;
      }
      if (!actor.moved && !actor.acted && reachSet.has(cell.c + ',' + cell.r)) {
        const res = BATTLE.moveUnit(battle, actor, cell.c, cell.r, Math.random);
        if (res.ok) {
          AUDIO.sfx('click');
          if (res.granary) AUDIO.sfx('gong');
          if (battle.winner) { selectedUid = null; updateSelections(); updateUI(); renderLog(); scheduleFinish(); return; }
          // 이동 후 같은 부대로 공격 가능 → 선택 유지
          mode = 'attack';
          updateSelections();
          updateUI();
          renderLog();
        } else banner(res.msg, 1200);
      } else if (tile.type === 'gate' && tile.gateHp > 0) {
        banner(`🔒 성문이 굳게 닫혀 있다 — 내구도 ${tile.gateHp}/${tile.gateMaxHp} (인접에서 공격·화공으로 파괴)`, 1400);
      }
    }
  }

  function afterGateAction(res, actor, cell) {
    if (!res || !res.ok) {
      if (res && res.msg) banner(res.msg, 1300);
      AUDIO.sfx('error');
      return;
    }
    if (res.fizzle) {
      AUDIO.sfx('fire');
      addFloater(cell, '💨 불발', '#bfd0e0');
      banner('🌧 빗속에서 불이 꺼졌다!', 1100);
    } else if (res.broken) {
      AUDIO.sfx('hit'); AUDIO.sfx('gong');
      spawnBurst(cell, 26, ['#ffd27a', '#e07a3a', '#c9a06a', '#8a6a4a'], 3.0);
      addFloater(cell, '성문 파괴!', '#ffe28a', true);
      banner('💥 성문이 무너졌다! 성내로 진입하라!', 1500);
    } else {
      const isFire = mode === 'fire';
      AUDIO.sfx(isFire ? 'fire' : 'hit');
      spawnBurst(cell, isFire ? 16 : 10, isFire ? ['#ffe28a', '#ff9c2e', '#e84a1c'] : ['#ffcf5a', '#e8c9a0', '#c9a06a'], 2.2);
      addFloater(cell, (isFire ? '🔥 -' : '🚪 -') + res.dmg, isFire ? '#ffb347' : '#ffe0a0', true);
      banner(`성문 내구도 ${res.gateHp}/${res.gateMaxHp}`, 1100);
    }
    afterAction(actor);
  }

  function spawnBurst(cell, count, colors, speed) {
    const p = hexCenter(cell.c, cell.r);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.4 + Math.random()) * (speed || 2.2);
      particles.push({
        x: p.x + (Math.random() - 0.5) * view.s * 0.4,
        y: p.y + (Math.random() - 0.5) * view.s * 0.3,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.6,
        g: 0.05,
        life: 450 + Math.random() * 500, maxLife: 900,
        color: colors[Math.floor(Math.random() * colors.length)],
        size: view.s * (0.07 + Math.random() * 0.12)
      });
    }
  }

  function addFloater(cell, text, color, big) {
    const p = hexCenter(cell.c, cell.r);
    floaters.push({
      x: p.x + (Math.random() - 0.5) * view.s * 0.2, y: p.y - view.s * 0.55,
      text, color: color || '#ffe9ad', life: 1100, maxLife: 1100, vy: -0.045,
      size: big ? Math.max(17, view.s * 0.82) : Math.max(13, view.s * 0.58)
    });
  }

  function afterCombatAction(res, actor, target, kind) {
    if (!res || !res.ok) {
      if (res && res.msg) banner(res.msg, 1200);
      AUDIO.sfx('error');
      return;
    }
    const rng = Math.random;
    if (kind === 'attack') {
      AUDIO.sfx(BATTLE.rangeOf(actor) > 1 ? 'arrow' : 'hit');
      spawnBurst(target, 8, ['#ffcf5a', '#ff8a4a', '#e04b32'], 1.8);
      addFloater(target, '-' + res.dmg, actor.side === playerSide ? '#ffd77a' : '#ff9c86');
      if (res.counter) addFloater(actor, '-' + res.counter, '#ffb7a6');
    } else if (kind === 'allout') {
      AUDIO.sfx('arrow'); AUDIO.sfx('hit');
      spawnBurst(target, 12, ['#ffcf5a', '#ff8a4a', '#e04b32'], 2.4);
      addFloater(target, '-' + res.total + ' 일제!', '#ffd77a', true);
    } else if (kind === 'fire') {
      AUDIO.sfx('fire');
      spawnBurst(target, 26, ['#ffe28a', '#ff9c2e', '#e84a1c', '#ffd6a0'], 3.0);
      addFloater(target, '🔥 -' + res.dmg, '#ffb347', true);
      banner('화계 성공!', 1000);
    } else if (kind === 'confuse') {
      AUDIO.sfx(res.success ? 'gong' : 'error');
      addFloater(target, res.success ? '혼란!' : '저항!', res.success ? '#d9a6ff' : '#cfc0a0');
      if (res.success) spawnBurst(target, 10, ['#b07be0', '#7e57c2', '#e0c4ff'], 1.6);
    }
    if (!target.alive) addFloater(target, '격파!', '#ffe28a', true);
    afterAction(actor);
  }

  function afterAction(actor) {
    renderLog();
    if (battle.winner) {
      selectedUid = null;
      updateSelections(); updateUI();
      scheduleFinish();
      return;
    }
    if (actor && actor.acted) selectedUid = null;
    mode = 'attack';
    updateSelections();
    updateUI();
    if (battle.turn === playerSide && !aiRunning) {
      if (BATTLE.allActed(battle, playerSide)) scheduleAutoEnd();
      else if (!selectedUid) {
        // 다음 미행동 부대 자동 선택
        const next = battle.units.find(u => u.alive && u.side === playerSide && !u.acted);
        if (next) { selectedUid = next.uid; updateSelections(); updateUI(); }
      }
    }
  }

  function onActionButton(act) {
    if (!battle || battle.winner || aiRunning) return;
    if (battle.turn !== playerSide) { banner('적군의 차례입니다...', 900); return; }
    if (act === 'endturn') { endPlayerTurn(); return; }
    const actor = selectedUid ? BATTLE.unitByUid(battle, selectedUid) : null;
    if (!actor || !actor.alive || actor.acted) { banner('아군 부대를 먼저 선택하세요.', 1000); AUDIO.sfx('error'); return; }
    if (act === 'attack' || act === 'allout' || act === 'fire' || act === 'confuse' || act === 'duel') {
      mode = (mode === act) ? 'attack' : act;
      updateSelections(); updateUI();
      AUDIO.sfx('select');
      const tips = { attack: '공격할 적 또는 성문을 탭하세요', allout: '일제 공격 대상 적(또는 성문)을 탭하세요', fire: '화계 대상 (사거리 3) 적·성문을 탭하세요', confuse: '혼란 대상 (사거리 3)을 탭하세요', duel: '일기토: 인접(거리 1)한 적 장수만 탭하세요' };
      if (mode !== 'attack') banner(tips[mode], 1200);
      if (mode !== 'attack' && attackableSet.size === 0) banner((tips[mode] || '') + ' — 사거리 내 대상이 없습니다', 1300);
      return;
    }
    if (act === 'calm') {
      const res = BATTLE.calmUnit(battle, actor);
      if (!res.ok) { banner(res.msg, 1200); AUDIO.sfx('error'); return; }
      AUDIO.sfx('gong');
      addFloater(actor, '진정!', '#9fe0ff');
      afterAction(actor);
      return;
    }
    if (act === 'wait') {
      const res = BATTLE.waitUnit(battle, actor);
      if (!res.ok) { banner(res.msg, 1000); return; }
      AUDIO.sfx('click');
      addFloater(actor, '대기', '#e8d8b8');
      afterAction(actor);
      return;
    }
  }

  function endPlayerTurn() {
    if (!battle || battle.winner || aiRunning || battle.turn !== playerSide) return;
    if (endTimer) { clearTimeout(endTimer); endTimer = null; }
    if (els.duelLayer.classList.contains('show')) return;
    selectedUid = null; mode = 'attack'; reachSet = new Set(); attackableSet = new Set();
    const r = BATTLE.endPhase(battle, Math.random);
    updateSelections();
    if (battle.winner || r.winner) { updateUI(); renderLog(); scheduleFinish(); return; }
    aiRunning = true;
    updateUI(); renderLog();
    banner('적군의 차례...', 1000);
    AUDIO.sfx('drum');
    setTimeout(runAITurn, 620);
  }

  function runAITurn() {
    if (!battle) return;
    try {
      BATTLE.aiTakeTurn(battle, Math.random);
    } catch (e) {
      console.error(e);
    }
    renderLog(); updateUI();
    if (battle.winner) { aiRunning = false; scheduleFinish(); return; }
    setTimeout(function () {
      if (!battle) return;
      const r = BATTLE.endPhase(battle, Math.random);
      aiRunning = false;
      renderLog(); updateUI();
      if (battle.winner || r.winner) { scheduleFinish(); return; }
      AUDIO.sfx('drum');
      banner(`☀ ${battle.day}일차 — 아군의 차례`, 1100);
      // 혼란 등으로 이미 행동 불가 처리된 부대는 acted=true → autoSelect가 건너뜀
      autoSelect();
      if (battle.units.filter(u => u.alive && u.side === playerSide).every(u => u.acted)) scheduleAutoEnd();
    }, 640);
  }

  // ───────── 일기토 ─────────
  function tryDuel(actor, target) {
    if (BATTLE.hexDist(actor, target) !== 1) { banner('일기토는 인접(거리 1)한 적 장수에게만 신청할 수 있습니다.', 1400); AUDIO.sfx('error'); return; }
    if (actor.dueled || target.dueled) { banner('이미 일기토를 벌인 상대입니다.', 1200); AUDIO.sfx('error'); return; }
    duel = BATTLE.createDuel(actor, target);
    duelActor = actor; duelTarget = target;
    renderDuel();
    els.duelLayer.classList.add('show');
    AUDIO.sfx('sword');
  }

  function renderDuel(resultHtml, eventsHtml) {
    const d = duel;
    const card = root.document.getElementById('duel-card');
    const aHpPct = Math.max(0, d.a.hp), bHpPct = Math.max(0, d.b.hp);
    const canAct = !d.over;
    let logHtml = '';
    for (const line of d.log) logHtml += `<div>${line}</div>`;
    if (eventsHtml) logHtml += eventsHtml;
    card.innerHTML = `
      <div class="duel-title">一騎討</div>
      <div class="duel-fighters">
        <div class="duel-fighter a">
          <div class="df-portrait a">${d.a.portrait ? `<img src="./assets/${d.a.portrait}.jpg" alt="${esc(d.a.name)}" draggable="false">` : `<span class="df-glyph">${esc((d.a.hanja || d.a.name || '兵').slice(0, 1))}</span>`}</div>
          <div class="df-name">${esc(d.a.name)}</div>
          <div class="df-war">무력 ${d.a.war}${d.a.unitType ? ' · ' + esc(d.a.unitType) : ''}</div>
          <div class="df-hpbar"><i style="width:${aHpPct}%"></i></div>
          <div class="df-hpnum">${Math.max(0, d.a.hp)} / 100</div>
        </div>
        <div class="duel-vs">VS</div>
        <div class="duel-fighter b">
          <div class="df-portrait b">${d.b.portrait ? `<img src="./assets/${d.b.portrait}.jpg" alt="${esc(d.b.name)}" draggable="false">` : `<span class="df-glyph">${esc((d.b.hanja || d.b.name || '兵').slice(0, 1))}</span>`}</div>
          <div class="df-name">${esc(d.b.name)}</div>
          <div class="df-war">무력 ${d.b.war}${d.b.unitType ? ' · ' + esc(d.b.unitType) : ''}</div>
          <div class="df-hpbar"><i style="width:${bHpPct}%"></i></div>
          <div class="df-hpnum">${Math.max(0, d.b.hp)} / 100</div>
        </div>
      </div>
      <div class="duel-log" id="duel-log">${logHtml || '<div>두 장수가 말머리를 맞대고 마주 섰다...</div>'}</div>
      <div class="duel-btns">
        <button data-dmove="strike" ${canAct ? '' : 'disabled'}>강공<small>높은 피해 · 빗나갈 수 있음</small></button>
        <button data-dmove="guard" ${canAct ? '' : 'disabled'}>방어<small>피해 55% 경감</small></button>
        <button data-dmove="counter" ${canAct ? '' : 'disabled'}>반격<small>상대 공격에 역타</small></button>
      </div>
      ${resultHtml || ''}
    `;
    const logEl = root.document.getElementById('duel-log');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
    banner('일기토! ' + (d.a.name) + ' vs ' + (d.b.name), 1200);
  }

  function duelPlayerMove(move) {
    if (!duel || duel.over) return;
    const aiMove = BATTLE.duelAIMove(duel, Math.random);
    const res = BATTLE.duelRound(duel, move, aiMove, Math.random);
    AUDIO.sfx('sword');
    let evHtml = '';
    for (const line of res.events) {
      const cls = line.indexOf(duel.a.name) === 0 ? 'dmg-b' : 'dmg-a';
      evHtml += `<div class="${cls}">· ${esc(line)}</div>`;
    }
    if (duel.over) {
      const win = duel.winner === 'a';
      const resultHtml = `<div class="duel-result">${win ? '🎉 일기토 승리!' : '💔 일기토 패배...'}
        <div style="font-size:12px;color:#cbb894;font-weight:400;font-family:var(--font-sans);margin-top:4px">${win ? '적 부대 사기 대폭 하락 · 생포 가능' : '아군 부대 사기 대폭 하락'}</div>
        <button class="btn btn-gold" data-dfinish="1">결과 반영</button></div>`;
      renderDuel(resultHtml, evHtml);
      AUDIO.sfx(win ? 'victory' : 'defeat');
    } else {
      renderDuel('', evHtml);
    }
  }

  function finishDuel() {
    if (!duel || !duel.over) return;
    const actor = duelActor, target = duelTarget, d = duel;
    const out = BATTLE.applyDuelOutcome(battle, actor, target, d, Math.random, playerSide);
    els.duelLayer.classList.remove('show');
    duel = null; duelActor = null; duelTarget = null;
    if (out.winner === 'a') addFloater(target, '일기토 승리!', '#ffe28a', true);
    else if (out.winner === 'b') addFloater(actor, '일기토 패배...', '#ff9c86', true);
    else addFloater(actor, '무승부', '#d8c8a8');
    if (!target.alive) spawnBurst(target, 12, ['#ffe28a', '#ff9c2e'], 2.2);
    afterAction(actor);
  }

  // ───────── HUD/로그/카드 갱신 ─────────
  function updateUI() {
    if (!battle || !els.day) return;
    const total = (side) => battle.units.filter(u => u.alive && u.side === side).reduce((s, u) => s + u.troops, 0);
    els.day.textContent = `${battle.day}일차 · ${battle.winner ? (battle.winner === playerSide ? '승리' : '패배') : (battle.turn === playerSide ? '아군 턴' : '적군 턴')}${battle.winner && battle.reason ? ' · ' + battle.reason : ''}`;
    els.atkTroops.textContent = total('atk').toLocaleString();
    els.defTroops.textContent = total('def').toLocaleString();

    // 날씨 · 풍향 · 전장 지형 · 30일 시간제한 바
    const wx = BATTLE.WEATHERS[battle.weather] || BATTLE.WEATHERS.clear;
    if (els.weather) {
      els.weather.textContent = `${wx.icon} ${wx.name}`;
      els.weather.className = 'bh-chip bh-weather wx-' + battle.weather;
    }
    if (els.wind) {
      const wd = BATTLE.WINDS[battle.wind] || BATTLE.WINDS.E;
      els.wind.textContent = `풍향 ${wd.arrow} ${wd.name}`;
    }
    if (els.terrain) els.terrain.textContent = `🗺 ${battle.presetName || '평원'}`;
    if (els.dayCount) els.dayCount.textContent = `${Math.min(battle.day, BATTLE.MAX_DAYS)} / ${BATTLE.MAX_DAYS}일`;
    if (els.dayBar) {
      const pctDay = Math.min(100, battle.day / BATTLE.MAX_DAYS * 100);
      els.dayBar.style.width = pctDay + '%';
      els.dayBar.style.background = battle.day >= 25 ? '#e05a44' : (battle.day >= 18 ? '#e0b04a' : '#7fb0d8');
    }
    if (els.dayCount) els.dayCount.style.color = battle.day >= 25 ? '#ff9d86' : '#e6d5b4';

    const actor = selectedUid ? BATTLE.unitByUid(battle, selectedUid) : null;
    if (actor && actor.alive) {
      const tileNow = battle.tiles[actor.r][actor.c];
      const terr = BATTLE.TERRAIN[tileNow.type];
      const terrName = terr.name;
      const pct = Math.max(0, Math.round(actor.troops / actor.maxTroops * 100));
      const av = avatarHtml({ portrait: actor.portrait, hanja: actor.hanja, name: actor.name, role: actor.role }, 52);
      const rangeNow = BATTLE.rangeOf(actor, battle);
      const tags = [];
      if (actor.confused > 0) tags.push('<span class="btag bad">🌀 혼란</span>');
      if (tileNow.burn > 0) tags.push('<span class="btag fire">🔥 화염 피해</span>');
      if (tileNow.type === 'wall' || tileNow.type === 'gate') tags.push('<span class="btag good">🛡 성벽 방어</span>');
      if (actor.acted) tags.push('<span class="btag dim">행동 완료</span>');
      els.unitCard.innerHTML = `
        <div class="buc-avatar">${av}</div>
        <div class="buc-main">
          <div class="buc-name">${esc(actor.name)} <span class="buc-sub">${esc(actor.hanja)} · ${actor.unitType}${actor.isCommander ? ' · 👑총대장' : ''}</span></div>
          <div class="buc-stats">병력 <b>${actor.troops.toLocaleString()}</b> / ${actor.maxTroops.toLocaleString()} · 훈련 ${actor.train} · 사기 ${actor.morale} · 무력 ${actor.war} · 지력 ${actor.int} · 사거리 ${rangeNow} · ${terrName}${terr.def ? `(방어 -${terr.def}%)` : ''}</div>
          ${tags.length ? `<div class="buc-tags">${tags.join('')}</div>` : ''}
          <div class="buc-hp"><i style="width:${pct}%"></i></div>
        </div>`;
    } else {
      const hint = battle.winner ? '전투 종료' : (battle.turn === playerSide ? (aiRunning ? '...' : '아군 부대를 탭하고 이동할 칸 · 공격할 적을 탭하세요.') : '적군이 움직이는 중...');
      els.unitCard.innerHTML = `<div class="buc-hint">${hint} &nbsp;|&nbsp; 파란 칸=이동, 붉은 링=공격, 금색 점선=성문</div>`;
    }

    const canAct = !!(actor && actor.alive && actor.side === playerSide && !actor.acted && battle.turn === playerSide && !battle.winner && !aiRunning);
    for (const btn of els.actions.querySelectorAll('[data-bact]')) {
      const act = btn.getAttribute('data-bact');
      if (act === 'endturn') {
        btn.disabled = !(battle.turn === playerSide && !battle.winner && !aiRunning);
        btn.classList.toggle('ready', battle.turn === playerSide && !battle.winner && !aiRunning && BATTLE.allActed(battle, playerSide));
        continue;
      }
      let dis = !canAct;
      if (act === 'duel' && canAct) {
        dis = !battle.units.some(e => e.alive && e.side !== playerSide && BATTLE.hexDist(actor, e) === 1 && !e.dueled && !actor.dueled);
      }
      if (act === 'calm' && canAct) {
        const adj = [actor].concat(BATTLE.oddRowNeighbors(actor.c, actor.r).map(p => BATTLE.unitAt(battle, p.c, p.r)).filter(Boolean));
        dis = !adj.some(u => u && u.alive && u.side === actor.side && u.confused > 0);
      }
      if (act === 'fire' && canAct) {
        const inR = battle.units.some(e => e.alive && e.side !== playerSide && BATTLE.hexDist(actor, e) <= 3);
        const gateInR = BATTLE.intactGates(battle).some(g => BATTLE.hexDist(actor, g) <= 3);
        dis = !(inR || gateInR);
      }
      if (act === 'confuse' && canAct) {
        dis = !battle.units.some(e => e.alive && e.side !== playerSide && BATTLE.hexDist(actor, e) <= 3 && !e.confused);
      }
      if (act === 'allout' && canAct) {
        const rngNow = BATTLE.rangeOf(actor, battle);
        const inR = battle.units.some(e => e.alive && e.side !== playerSide && BATTLE.hexDist(actor, e) <= rngNow);
        const gateInR = BATTLE.intactGates(battle).some(g => BATTLE.hexDist(actor, g) <= rngNow);
        dis = !(inR || gateInR);
      }
      btn.disabled = dis;
      btn.classList.toggle('active-mode', act === 'attack' ? false : mode === act);
    }
  }

  function renderLog(reset) {
    if (!battle || !els.log) return;
    if (reset || lastLogIdx > battle.log.length) { els.log.innerHTML = ''; lastLogIdx = 0; }
    let html = '';
    const start = Math.max(0, lastLogIdx);
    for (let i = start; i < battle.log.length; i++) {
      const e = battle.log[i];
      const cls = e.kind === 'atk' ? 'lg-atk' : (e.kind === 'def' ? 'lg-def' : (e.kind === 'sys' ? 'lg-sys' : (e.kind === 'bad' ? 'lg-bad' : '')));
      html += `<div class="${cls}">D${e.day} · ${esc(e.text)}</div>`;
    }
    if (html) {
      els.log.insertAdjacentHTML('beforeend', html);
      els.log.scrollTop = els.log.scrollHeight;
    }
    lastLogIdx = battle.log.length;
  }

  // 아바타 HTML (전략 화면과 공유)
  function avatarHtml(g, size) {
    if (g && g.portrait) return `<span class="avatar portrait" style="width:100%;height:100%"><img src="./assets/${g.portrait}.jpg" alt="${esc(g.name || '')}" draggable="false"></span>`;
    const role = (g && g.role) || '장군';
    const c1 = { '군주': '#b5892f', '장군': '#a44b33', '군사': '#3f7aa8', '문관': '#3b8f6d', '무관': '#a06a3a' }[role] || '#6f5a38';
    const c2 = '#2a1d0f';
    const ch = (g && g.hanja) ? g.hanja.slice(0, 1) : ((g && g.name) ? g.name.slice(0, 1) : '兵');
    return `<span class="avatar glyph" style="--c1:${c1};--c2:${c2};width:100%;height:100%;font-size:${Math.round((size || 34) * 0.56)}px">${esc(ch)}</span>`;
  }

  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }

  root.RTK = root.RTK || {};
  root.RTK.BUI = { start, stop, avatarHtml, esc, isActive: function () { return !!battle; },
    _debugState: function () { return { battle: battle, view: view, selectedUid: selectedUid, mode: mode, playerSide: playerSide, aiRunning: aiRunning, duelOpen: !!(duel && !duel.over), gateAttackable: Array.from(gateAttackable) }; },
    _hexCenter: hexCenter };
})(typeof window !== 'undefined' ? window : globalThis);
