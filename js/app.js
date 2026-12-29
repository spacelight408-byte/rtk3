/* 삼국지 III 리메이크 — 전략 화면 UI / 타이틀 / 지도 / 시트 / 모달 / 저장 */
(function (root) {
  'use strict';
  const DATA = root.RTK.DATA, CORE = root.RTK.CORE, BATTLE = root.RTK.BATTLE, AUDIO = root.RTK.AUDIO, BUI = root.RTK.BUI;
  const $ = (id) => root.document.getElementById(id);
  const esc = BUI.esc;
  const toastRoot = () => $('toast-root');

  let state = null;
  let selectedCityId = null;
  let sheetOpen = false;
  let sheetActorId = null;
  let selectedRuler = null;
  let busy = false;
  let currentModal = null; // { dismissable, onClose }
  let mapView = { scale: 1, tx: 0, ty: 0, dirty: false };
  let mapInited = false;
  let gameOverShown = false;

  const pointers = new Map();
  let panStart = null, pinchStart = null, dragMoved = false;

  // ══════════════════════ 유틸 ══════════════════════
  function fmt(n) { return Math.round(n).toLocaleString('ko-KR'); }
  function toast(msg, kind) {
    const el = root.document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    toastRoot().appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .35s, transform .35s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      setTimeout(() => el.remove(), 380);
    }, kind === 'bad' ? 2600 : 2100);
  }
  function sfx(name) { AUDIO.sfx(name); }

  // ══════════════════════ 저장/불러오기 ══════════════════════
  function saveState(silent) {
    if (!state) return;
    try {
      root.localStorage.setItem(CORE.SAVE_KEY, JSON.stringify(state));
      if (!silent) toast('저장했습니다.', 'good');
    } catch (e) {
      if (!silent) toast('저장에 실패했습니다.', 'bad');
    }
  }
  function loadState() {
    try {
      const raw = root.localStorage.getItem(CORE.SAVE_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || s.version !== 1 || !s.cities || !s.generals || !DATA.FACTIONS[s.rulerId]) return null;
      return s;
    } catch (e) { return null; }
  }

  // ══════════════════════ 타이틀 ══════════════════════
  function initTitle() {
    const wrap = $('ruler-cards');
    wrap.innerHTML = DATA.PLAYABLE.map(fid => {
      const f = DATA.FACTIONS[fid];
      const cs = DATA.CITIES_DEF.filter(c => c.owner === fid);
      const troops = cs.reduce((s, c) => s + c.troops, 0);
      return `<button class="ruler-card" data-fid="${fid}">
        <img src="./assets/${fid}.jpg" alt="${esc(f.name)} 초상화" draggable="false">
        <div class="rc-bar" style="background:${f.color}"></div>
        <div class="rc-name">${esc(f.name)}</div>
        <div class="rc-hanja">${esc(f.hanja)}</div>
        <div class="rc-meta">도시 ${cs.length} · 병력 ${fmt(troops)}</div>
      </button>`;
    }).join('');
    wrap.addEventListener('click', (ev) => {
      const card = ev.target.closest('.ruler-card');
      if (!card) return;
      AUDIO.unlock();
      sfx('click');
      selectRuler(card.getAttribute('data-fid'));
    });
    $('ruler-detail').innerHTML = '<div class="rd-placeholder">군웅을 선택하면 시작 상황이 표시됩니다.</div>';
    $('btn-start').addEventListener('click', () => {
      if (!selectedRuler) return;
      AUDIO.unlock();
      startNewGame(selectedRuler);
    });
    $('btn-continue').addEventListener('click', () => {
      AUDIO.unlock();
      const s = loadState();
      if (!s) { toast('저장된 게임이 없습니다.', 'bad'); $('btn-continue').classList.add('hidden'); return; }
      state = s;
      enterGame();
      toast(`${state.year}년 ${state.month}월부터 이어서 시작합니다.`, 'good');
    });
    refreshContinueButton();
  }

  function refreshContinueButton() {
    const btn = $('btn-continue');
    if (!btn) return;
    const s = loadState();
    if (s) {
      const f = DATA.FACTIONS[s.rulerId];
      btn.classList.remove('hidden');
      btn.textContent = `▶ 이어서 하기 — ${s.year}년 ${s.month}월 · ${f ? f.name : ''}군`;
    } else {
      btn.classList.add('hidden');
    }
  }

  function selectRuler(fid) {
    selectedRuler = fid;
    for (const c of root.document.querySelectorAll('.ruler-card')) c.classList.toggle('selected', c.getAttribute('data-fid') === fid);
    const f = DATA.FACTIONS[fid];
    const cs = DATA.CITIES_DEF.filter(c => c.owner === fid);
    const rulerDef = DATA.GEN_DEF.find(g => g[0] === f.ruler);
    const gens = DATA.GEN_DEF.filter(g => g[3] === fid);
    const top = gens.slice().sort((a, b) => (b[8] + b[9] + b[10] + b[11]) - (a[8] + a[9] + a[10] + a[11])).slice(0, 4).map(g => g[1]).join(' · ');
    $('ruler-detail').innerHTML = `
      <div class="rd-avatar"><img src="./assets/${fid}.jpg" alt="${esc(f.name)}"></div>
      <div class="rd-text"><b>${esc(f.name)} ${esc(f.hanja)}</b> — ${esc(f.desc)}<br>
        시작 도시 <b>${cs.map(c => c.name).join(', ')}</b> · 군주 ${rulerDef ? esc(rulerDef[1]) : ''}<br>
        주요 인재: ${esc(top)}</div>`;
    const btn = $('btn-start');
    btn.disabled = false;
    btn.textContent = `${f.name} 공으로 천하에 나선다`;
  }

  function showTitle() {
    if (state) saveState(true);
    closeModal();
    closeSheet();
    $('game-screen').classList.remove('active');
    $('title-screen').classList.add('active');
    refreshContinueButton();
    if (state && state.sound === false) { /* sound stays */ }
  }

  function startNewGame(fid) {
    state = CORE.createGame(fid, Math.random);
    state.sound = true;
    gameOverShown = false;
    enterGame();
    toast(`${DATA.FACTIONS[fid].name} 공, 천하에 깃발을 세우다!`, 'good');
  }

  function enterGame() {
    closeModal();
    closeSheet();
    selectedCityId = null; sheetActorId = null;
    $('title-screen').classList.remove('active');
    $('game-screen').classList.add('active');
    buildMap();
    mapView.dirty = false;
    fitMapToPlayer();
    renderAll();
    applyAudioState();
    AUDIO.startBgm();
    $('map-hint').classList.remove('fade');
    setTimeout(() => { const h = $('map-hint'); if (h) h.classList.add('fade'); }, 4200);
  }

  function applyAudioState() {
    const on = !state || state.sound !== false;
    AUDIO.setEnabled(on);
    if (on) AUDIO.unlockAndBg(); else AUDIO.stopBgm();
    const btn = $('tb-sound');
    if (btn) btn.textContent = on ? '🔊' : '🔇';
  }

  // ══════════════════════ 상단 바 ══════════════════════
  function renderTopbar() {
    if (!state) return;
    const f = DATA.FACTIONS[state.rulerId];
    const sum = CORE.factionSummary(state, state.rulerId);
    $('tb-date').textContent = `${state.year}년 ${state.month}월`;
    const tf = $('tb-faction');
    tf.querySelector('.tb-dot').style.background = f.color;
    tf.querySelector('b').textContent = f.name;
    $('tb-cities').textContent = sum.cities;
    $('tb-gold').textContent = fmt(sum.gold);
    $('tb-food').textContent = fmt(sum.food);
    $('tb-troops').textContent = fmt(sum.troops);
    $('tb-sound').textContent = state.sound === false ? '🔇' : '🔊';
  }

  function onNextMonth() {
    if (busy || !state) return;
    if (state.gameOver) { showGameOver(); return; }
    busy = true;
    closeSheet();
    closeModal();
    sfx('drum');
    let rep;
    try {
      rep = CORE.advanceMonth(state, Math.random);
    } catch (e) {
      console.error(e);
      busy = false;
      toast('월말 정산 중 오류가 발생했습니다.', 'bad');
      return;
    }
    busy = false;
    saveState(true);
    selectedCityId = null;
    renderAll();
    showMonthReport(rep);
  }

  // ══════════════════════ 지도 ══════════════════════
  function buildMap() {
    mapInited = true;
    const svg = $('map-links');
    const NS = 'http://www.w3.org/2000/svg';
    svg.innerHTML = '';
    const seen = new Set();
    for (const id in state.cities) {
      const c = state.cities[id];
      for (const nb in c.adj) {
        const key = id < nb ? id + '|' + nb : nb + '|' + id;
        if (seen.has(key)) continue;
        seen.add(key);
        const line = root.document.createElementNS(NS, 'line');
        const a = state.cities[id], b = state.cities[nb];
        line.setAttribute('x1', a.x); line.setAttribute('y1', a.y);
        line.setAttribute('x2', b.x); line.setAttribute('y2', b.y);
        line.setAttribute('class', c.adj[nb] === 'water' ? 'water' : 'land');
        line.setAttribute('data-a', id); line.setAttribute('data-b', nb);
        line.setAttribute('data-type', c.adj[nb]);
        svg.appendChild(line);
      }
    }
    const layer = $('map-markers');
    layer.innerHTML = DATA.CITIES_DEF.map(c => `
      <button class="city-marker" data-city="${c.id}" style="left:${(c.x / DATA.MAP_W * 100).toFixed(2)}%;top:${(c.y / DATA.MAP_H * 100).toFixed(2)}%">
        <div class="flag-wrap">
          <span class="crown hidden">♛</span>
          <span class="pole"></span>
          <span class="flag" data-hanja=""></span>
        </div>
        <span class="city-name">${esc(c.name)}</span>
        <span class="city-troops"></span>
      </button>`).join('');
  }

  function updateMap() {
    if (!state) return;
    const playerFid = state.rulerId;
    for (const id in state.cities) {
      const c = state.cities[id];
      const el = root.document.querySelector(`.city-marker[data-city="${id}"]`);
      if (!el) continue;
      const f = DATA.FACTIONS[c.owner] || DATA.FACTIONS.neutral;
      const mine = c.owner === playerFid;
      el.classList.toggle('mine', mine);
      el.classList.toggle('selected', id === selectedCityId);
      el.style.setProperty('--c', f.color);
      const flag = el.querySelector('.flag');
      flag.setAttribute('data-hanja', f.hanja ? f.hanja.slice(0, 1) : '野');
      const rulerId = f.ruler;
      const isCapital = rulerId && state.generals[rulerId] && state.generals[rulerId].cityId === id;
      el.querySelector('.crown').classList.toggle('hidden', !isCapital);
      el.querySelector('.city-name').textContent = c.name;
      el.querySelector('.city-troops').textContent = fmt(c.troops);
      // 적 도시인데 인접 아군 도시가 있으면 표시
      const adjMine = Object.keys(c.adj).some(nb => state.cities[nb].owner === playerFid);
      el.classList.toggle('enemy-target', !mine && adjMine);
      el.style.zIndex = id === selectedCityId ? 6 : (mine ? 4 : 2);
    }
    const lines = $('map-links').querySelectorAll('line');
    lines.forEach(line => {
      const a = state.cities[line.getAttribute('data-a')], b = state.cities[line.getAttribute('data-b')];
      if (!a || !b) return;
      const water = line.getAttribute('data-type') === 'water';
      line.setAttribute('class', water ? 'water' : 'land');
      if (a.owner === b.owner && a.owner !== 'neutral') {
        line.style.stroke = CORE.factionColor(state, a.owner);
        line.style.opacity = '0.85';
        line.style.strokeWidth = '4';
      } else {
        line.style.stroke = '';
        line.style.opacity = '';
        line.style.strokeWidth = '';
      }
    });
  }

  function viewportSize() {
    const vp = $('map-viewport');
    return { w: vp.clientWidth, h: vp.clientHeight };
  }
  function clampView() {
    const { w, h } = viewportSize();
    const mw = 1000 * mapView.scale, mh = 750 * mapView.scale;
    const pad = 0;
    if (mw <= w) mapView.tx = (w - mw) / 2;
    else mapView.tx = Math.min(pad, Math.max(w - mw - pad, mapView.tx));
    if (mh <= h) mapView.ty = (h - mh) / 2;
    else mapView.ty = Math.min(pad, Math.max(h - mh - pad, mapView.ty));
  }
  function applyMapView() {
    const st = $('map-stage');
    if (!st) return;
    st.style.transform = `translate(${mapView.tx.toFixed(1)}px, ${mapView.ty.toFixed(1)}px) scale(${mapView.scale.toFixed(4)})`;
    // 마커가 너무 작아지지/커지지 않도록 역스케일
    st.style.setProperty('--inv', Math.max(0.7, Math.min(2.4, 1 / mapView.scale)).toFixed(3));
  }
  function fitMapToPlayer() {
    const { w, h } = viewportSize();
    if (!w || !h || !state) return;
    const mine = CORE.citiesOf(state, state.rulerId);
    let cx = 660, cy = 480;
    if (mine.length) {
      cx = mine.reduce((s, c) => s + c.x, 0) / mine.length;
      cy = mine.reduce((s, c) => s + c.y, 0) / mine.length;
    }
    let sc;
    if (w >= 760) sc = Math.min(w / 1000, h / 750);
    else sc = Math.max(w / 1000, h / 750);
    sc = Math.max(0.32, Math.min(1.6, sc));
    mapView.scale = sc;
    mapView.tx = w / 2 - cx * sc;
    mapView.ty = h / 2 - cy * sc;
    clampView(); applyMapView();
  }
  function zoomAt(factor, px, py) {
    const minS = 0.32, maxS = 2.8;
    const ns = Math.max(minS, Math.min(maxS, mapView.scale * factor));
    if (ns === mapView.scale) return;
    mapView.tx = px - (px - mapView.tx) * (ns / mapView.scale);
    mapView.ty = py - (py - mapView.ty) * (ns / mapView.scale);
    mapView.scale = ns;
    mapView.dirty = true;
    clampView(); applyMapView();
  }
  function centerMapOnCity(cityId) {
    const c = state.cities[cityId];
    if (!c) return;
    const { w, h } = viewportSize();
    // 시트가 열려 있으면 상단 40% 영역 중앙에 도시가 오도록
    const targetY = sheetOpen ? h * 0.27 : h * 0.5;
    mapView.tx = w / 2 - c.x * mapView.scale;
    mapView.ty = targetY - c.y * mapView.scale;
    mapView.dirty = true;
    clampView(); applyMapView();
  }

  function initMapControls() {
    const vp = $('map-viewport');
    vp.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('#map-controls')) return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      dragMoved = false;
      if (pointers.size === 1) {
        panStart = { x: ev.clientX, y: ev.clientY, tx: mapView.tx, ty: mapView.ty };
        pinchStart = null;
      } else if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        const rect = vp.getBoundingClientRect();
        pinchStart = {
          dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
          cx: (pts[0].x + pts[1].x) / 2 - rect.left,
          cy: (pts[0].y + pts[1].y) / 2 - rect.top,
          scale: mapView.scale, tx: mapView.tx, ty: mapView.ty
        };
        panStart = null;
      }
    });
    vp.addEventListener('pointermove', (ev) => {
      if (!pointers.has(ev.pointerId)) return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size === 1 && panStart) {
        const dx = ev.clientX - panStart.x, dy = ev.clientY - panStart.y;
        if (Math.hypot(dx, dy) > 6) dragMoved = true;
        if (dragMoved) {
          mapView.tx = panStart.tx + dx; mapView.ty = panStart.ty + dy;
          mapView.dirty = true;
          clampView(); applyMapView();
        }
      } else if (pointers.size === 2 && pinchStart) {
        const pts = Array.from(pointers.values());
        const rect = vp.getBoundingClientRect();
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
        let ns = pinchStart.scale * (dist / Math.max(1, pinchStart.dist));
        ns = Math.max(0.32, Math.min(2.8, ns));
        const wx = (pinchStart.cx - pinchStart.tx) / pinchStart.scale;
        const wy = (pinchStart.cy - pinchStart.ty) / pinchStart.scale;
        mapView.scale = ns;
        mapView.tx = midX - wx * ns;
        mapView.ty = midY - wy * ns;
        mapView.dirty = true; dragMoved = true;
        clampView(); applyMapView();
      }
    });
    const endPointer = (ev) => {
      pointers.delete(ev.pointerId);
      if (pointers.size < 2) pinchStart = null;
      if (pointers.size === 1) {
        const p = Array.from(pointers.values())[0];
        panStart = { x: p.x, y: p.y, tx: mapView.tx, ty: mapView.ty };
      }
      if (pointers.size === 0) panStart = null;
    };
    root.addEventListener('pointerup', endPointer);
    root.addEventListener('pointercancel', endPointer);
    vp.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const rect = vp.getBoundingClientRect();
      zoomAt(ev.deltaY < 0 ? 1.12 : 0.89, ev.clientX - rect.left, ev.clientY - rect.top);
    }, { passive: false });

    $('map-markers').addEventListener('click', (ev) => {
      const m = ev.target.closest('.city-marker');
      if (!m || dragMoved) return;
      AUDIO.unlock();
      sfx('click');
      openCitySheet(m.getAttribute('data-city'));
    });

    $('mc-zoom-in').addEventListener('click', () => { sfx('click'); const { w, h } = viewportSize(); zoomAt(1.25, w / 2, h / 2); });
    $('mc-zoom-out').addEventListener('click', () => { sfx('click'); const { w, h } = viewportSize(); zoomAt(0.8, w / 2, h / 2); });
    $('mc-home').addEventListener('click', () => { sfx('click'); mapView.dirty = false; fitMapToPlayer(); });
    $('mc-cities').addEventListener('click', () => { AUDIO.unlock(); sfx('click'); openCityListModal(); });
    $('mc-log').addEventListener('click', () => { AUDIO.unlock(); sfx('click'); openLogModal(); });

    root.addEventListener('resize', () => {
      if (!state) return;
      if (!mapView.dirty) fitMapToPlayer(); else { clampView(); applyMapView(); }
    });
  }

  // ══════════════════════ 도시 시트 ══════════════════════
  function openCitySheet(cityId) {
    if (!state) return;
    selectedCityId = cityId;
    sheetOpen = true;
    const c = state.cities[cityId];
    const gs = CORE.activeGensInCity(state, cityId).filter(g => !g.acted && g.owner === state.rulerId);
    sheetActorId = (c.owner === state.rulerId && gs.length) ? gs[0].id : null;
    const sheet = $('city-sheet');
    sheet.classList.remove('hidden');
    sheet.setAttribute('aria-hidden', 'false');
    renderSheet();
    updateMap();
    centerMapOnCity(cityId);
  }

  function closeSheet() {
    sheetOpen = false;
    selectedCityId = null;
    const sheet = $('city-sheet');
    if (sheet) { sheet.classList.add('hidden'); sheet.setAttribute('aria-hidden', 'true'); }
    if (state) updateMap();
  }

  function statHtml(label, val, cls, bar) {
    return `<div class="sh-stat ${cls || ''}"><div class="k">${label}</div><div class="v">${val}</div>${bar !== undefined ? `<div class="bar"><i style="width:${Math.max(0, Math.min(100, bar))}%"></i></div>` : ''}</div>`;
  }

  function renderSheet() {
    if (!sheetOpen || !selectedCityId || !state) return;
    const body = $('sheet-body');
    const prevScroll = body.scrollTop;
    const c = state.cities[selectedCityId];
    const ownerF = DATA.FACTIONS[c.owner] || DATA.FACTIONS.neutral;
    const mine = c.owner === state.rulerId;
    const gens = CORE.activeGensInCity(state, c.id);
    const unacted = gens.filter(g => !g.acted && g.owner === state.rulerId);
    if (mine && sheetActorId) {
      const a = state.generals[sheetActorId];
      if (!a || a.acted || a.cityId !== c.id) sheetActorId = unacted.length ? unacted[0].id : null;
    }
    const actor = sheetActorId ? state.generals[sheetActorId] : null;
    const gov = c.governorId ? state.generals[c.governorId] : null;

    let html = `
      <div class="sh-head">
        <span class="sh-title">${esc(c.name)}</span><span class="sh-hanja">${esc(c.hanja)}</span>
        <span class="sh-owner"><i style="background:${ownerF.color}"></i>${esc(ownerF.name)}</span>
        <button class="sh-close" data-sh-close="1">✕</button>
      </div>
      <div class="sh-stats">
        ${statHtml('인구', `${c.pop}천`)}
        ${statHtml('금', fmt(c.gold), 'gold')}
        ${statHtml('군량', fmt(c.food), 'food')}
        ${statHtml('병사', fmt(c.troops), 'troops')}
        ${statHtml('토지', c.land, '', c.land)}
        ${statHtml('관개', c.irrig, '', c.irrig)}
        ${statHtml('상업', c.commerce, '', c.commerce)}
        ${statHtml('치수', c.dike, '', c.dike)}
        ${statHtml('민심', c.order, '', c.order)}
        ${statHtml('방비', c.defense, '', c.defense)}
        ${statHtml('훈련', c.train, '', c.train)}
        ${statHtml('사기', c.morale, '', c.morale)}
      </div>`;

    if (gov) {
      html += `<div class="sh-gov"><span class="avatar" style="width:24px;height:24px;border-radius:6px">${BUI.avatarHtml(gov, 24)}</span> 태수 <b>${esc(gov.name)}</b> <span class="sh-loyal">충성 ${gov.loyalty}</span> <span style="margin-left:auto;color:#8a7b64">장수 ${gens.length}명</span></div>`;
    } else {
      html += `<div class="sh-gov">태수 없음 (수비대만 주둔) <span style="margin-left:auto;color:#8a7b64">장수 ${gens.length}명</span></div>`;
    }

    html += `<div class="sh-gens">` + gens.map(g => {
      const rc = DATA.ROLE_COLORS[g.role] || '#888';
      return `<button class="gen-chip ${g.acted ? 'acted' : ''} ${g.id === sheetActorId ? 'selected-actor' : ''}" data-gen="${g.id}">
        <span class="avatar">${BUI.avatarHtml(g, 24)}</span>
        <span class="role-dot" style="background:${rc}"></span>
        <span>${esc(g.name)}</span>
        <span style="font-size:10px;color:#a8957a">${esc(g.unit)}</span>
        ${g.acted ? '<span class="acted-mark">✓</span>' : ''}
      </button>`;
    }).join('') + `</div>`;

    if (mine && !state.gameOver) {
      let actorRow = '';
      if (gens.length) {
        const opts = gens.map(g => `<option value="${g.id}" ${g.id === sheetActorId ? 'selected' : ''} ${g.acted ? 'disabled' : ''}>${esc(g.name)} (${esc(g.role)} · ${esc(g.unit)})${g.acted ? ' — 행동 완료' : ''}</option>`).join('');
        actorRow = `<div class="sh-actor-row"><span class="lbl">행동 장수</span><select id="sheet-actor">${opts}</select></div>`;
      } else {
        actorRow = `<div class="sh-actor-row"><span class="lbl">행동 장수</span><b>없음</b><span>— 수색/이동으로 장수를 배치하세요</span></div>`;
      }
      const dis = actor ? '' : 'disabled';
      const adjEnemy = Object.keys(c.adj).some(nb => state.cities[nb].owner !== c.owner);
      const adjFriend = Object.keys(c.adj).some(nb => state.cities[nb].owner === c.owner && nb !== c.id);
      const hasRecruit = CORE.freeGensInCity(state, c.id).some(g => !g.hidden) || CORE.prisonersOf(state, c.owner).length > 0;
      const hasReward = gens.some(g => g.id !== sheetActorId && g.loyalty < 100);
      const cmdBtn = (cmd, icon, label, small, extraDis, primary) => `<button class="cmd-btn ${primary ? 'primary' : ''}" data-cmd="${cmd}" ${dis} ${extraDis ? 'disabled' : ''}>${icon}<span>${label}</span><small>${small}</small></button>`;
      html += actorRow + `
        <div class="cmd-groups">
          <div class="cmd-group">
            <div class="cg-label">내정</div>
            <div class="cg-btns">
              ${cmdBtn('develop', '🏗', '개발', '100금', c.land >= 100 || c.gold < 100)}
              ${cmdBtn('irrigate', '💧', '관개', '100금', c.irrig >= 100 || c.gold < 100)}
              ${cmdBtn('commerce', '🏪', '상업', '100금', c.commerce >= 100 || c.gold < 100)}
              ${cmdBtn('dike', '🧱', '치수', '80금', c.dike >= 100 || c.gold < 80)}
              ${cmdBtn('charity', '🎁', '시혜', '200석', c.order >= 100 || c.food < 200)}
            </div>
          </div>
          <div class="cmd-group mil">
            <div class="cg-label">군사</div>
            <div class="cg-btns">
              ${cmdBtn('draft', '🪖', '징병', '150금', c.gold < 150 || CORE.maxTroopsFor(c) - c.troops < 200)}
              ${cmdBtn('train', '🏹', '훈련', '30금', c.gold < 30 || (c.train >= 100 && c.morale >= 100))}
              ${cmdBtn('sortie', '⚔', '출진', '헥스 전투', !adjEnemy, true)}
              ${cmdBtn('move', '🚩', '이동', '아군 도시', !adjFriend)}
            </div>
          </div>
          <div class="cmd-group per">
            <div class="cg-label">인사</div>
            <div class="cg-btns">
              ${cmdBtn('search', '🔍', '수색', '재야·금', false)}
              ${cmdBtn('recruit', '🤝', '등용', '80금', !hasRecruit || c.gold < 80)}
              ${cmdBtn('reward', '🏅', '포상', '140금', c.gold < 140 || !hasReward)}
            </div>
          </div>
        </div>`;
    } else if (!mine) {
      const adjMineCities = Object.keys(c.adj).map(nb => state.cities[nb]).filter(nb => nb.owner === state.rulerId);
      html += `<div class="sh-enemy-note"><b>${esc(ownerF.name)}군</b>의 도시입니다. ${adjMineCities.length ? `인접한 아군 도시 <b>${adjMineCities.map(x => esc(x.name)).join(', ')}</b>에서 출진할 수 있습니다.` : '인접한 아군 도시가 없어 지금은 공격할 수 없습니다.'}</div>`;
      if (adjMineCities.length) {
        html += `<div style="margin-top:8px"><button class="btn btn-gold" style="width:100%" data-sh-action="sortie-here">⚔ 이 도시로 출진 준비</button></div>`;
      }
    }
    body.innerHTML = html;
    body.scrollTop = prevScroll;

    // 이벤트
    const actorSel = body.querySelector('#sheet-actor');
    if (actorSel) actorSel.addEventListener('change', () => { sheetActorId = actorSel.value; renderSheet(); });
    body.querySelectorAll('[data-gen]').forEach(el => el.addEventListener('click', () => {
      AUDIO.unlock(); sfx('click'); openGeneralModal(el.getAttribute('data-gen'));
    }));
    body.querySelectorAll('[data-cmd]').forEach(el => el.addEventListener('click', () => {
      AUDIO.unlock(); runCityCommand(el.getAttribute('data-cmd'));
    }));
    const sa = body.querySelector('[data-sh-action="sortie-here"]');
    if (sa) sa.addEventListener('click', () => { AUDIO.unlock(); sfx('click'); openSortieModal(null, selectedCityId); });
  }

  function runCityCommand(cmd) {
    if (!state || !selectedCityId) return;
    const city = state.cities[selectedCityId];
    if (city.owner !== state.rulerId) return;
    const actor = sheetActorId ? state.generals[sheetActorId] : null;
    if (cmd === 'sortie') { openSortieModal(city.id, null); return; }
    if (cmd === 'move') { openMoveModal(city.id); return; }
    if (cmd === 'recruit') { openRecruitModal(city.id); return; }
    if (cmd === 'reward') { openRewardModal(city.id); return; }
    if (!actor || actor.acted) { toast('행동할 장수를 선택하세요.', 'bad'); sfx('error'); return; }
    const res = CORE.execCommand(state, city.id, actor.id, cmd, {}, Math.random);
    if (!res.ok) { toast(res.msg, 'bad'); sfx('error'); return; }
    const sfxMap = { develop: 'hammer', irrigate: 'hammer', commerce: 'coin', dike: 'hammer', charity: 'coin', draft: 'drum', train: 'hammer', search: 'select' };
    sfx(sfxMap[cmd] || 'click');
    toast(res.msg, 'good');
    afterPlayerAction(city.id);
  }

  function afterPlayerAction(cityId) {
    const c = cityId ? state.cities[cityId] : null;
    if (c && c.owner === state.rulerId) {
      const unacted = CORE.activeGensInCity(state, c.id).filter(g => !g.acted);
      sheetActorId = unacted.length ? unacted[0].id : null;
    }
    saveState(true);
    renderTopbar();
    updateMap();
    if (sheetOpen) renderSheet();
  }

  // ══════════════════════ 모달 시스템 ══════════════════════
  function showModal(opts) {
    closeModal(true);
    const rootEl = $('modal-root');
    const backdrop = root.document.createElement('div');
    backdrop.className = 'modal-backdrop';
    const card = root.document.createElement('div');
    card.className = 'modal-card' + (opts.wide ? ' wide' : '');
    card.innerHTML = `
      <div class="mc-head">
        <div class="mc-title">${opts.title || ''}</div>
        ${opts.dismissable === false ? '' : '<button class="mc-close" data-mclose="1">✕</button>'}
      </div>
      ${opts.sub ? `<div class="mc-sub" style="margin:-4px 0 8px">${opts.sub}</div>` : ''}
      <div class="mc-body">${opts.bodyHtml || ''}</div>
      ${opts.footHtml ? `<div class="mc-foot">${opts.footHtml}</div>` : ''}`;
    backdrop.appendChild(card);
    rootEl.appendChild(backdrop);
    currentModal = { dismissable: opts.dismissable !== false, backdrop, card, onClose: opts.onClose || null };
    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop && currentModal && currentModal.dismissable) closeModal();
    });
    backdrop.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-mclose]')) closeModal();
    });
    if (opts.onMount) opts.onMount(card, backdrop);
    return card;
  }
  function closeModal(force) {
    if (!currentModal) { $('modal-root').innerHTML = ''; return; }
    if (currentModal.dismissable === false && !force) return;
    const cb = currentModal.onClose;
    currentModal = null;
    $('modal-root').innerHTML = '';
    if (cb) cb();
  }

  // ───── 장수 상세 ─────
  function openGeneralModal(genId) {
    const g = state.generals[genId];
    if (!g) return;
    const f = g.owner ? DATA.FACTIONS[g.owner] : null;
    const roleColor = DATA.ROLE_COLORS[g.role] || '#888';
    const age = g.birth ? `${state.year - g.birth + 1}세` : '';
    const statRow = (label, v) => `<div class="gd-stat"><span class="lbl">${label}</span><div class="track"><div class="fill" style="width:${v}%"></div></div><span class="val">${v}</span></div>`;
    let statusNote = '';
    if (g.status === 'free') statusNote = '재야의 인재 — 수색으로 발견하고 등용할 수 있습니다.';
    else if (g.status === 'captured') statusNote = `${g.capturedBy ? (DATA.FACTIONS[g.capturedBy] || {}).name : ''}군에 포로로 잡혀 있습니다.`;
    else if (g.status === 'dead') statusNote = '이미 세상을 떠난 장수입니다.';
    else if (g.owner === state.rulerId) statusNote = g.acted ? '이번 달 행동을 마쳤습니다.' : '이번 달 아직 행동하지 않았습니다.';
    const body = `
      <div class="gd-top">
        <div class="gd-portrait">${BUI.avatarHtml(g, 86)}</div>
        <div class="gd-info">
          <div class="gd-name">${esc(g.name)}<span class="gd-hanja">${esc(g.hanja)}</span></div>
          <div class="gd-tags">
            <span class="gd-tag role" style="--rc:${roleColor}">${esc(g.role)}</span>
            <span class="gd-tag">${esc(g.unit)}</span>
            <span class="gd-tag">${f ? esc(f.name) + '군' : '재야'}</span>
            ${g.birth ? `<span class="gd-tag">${age}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="gd-stats">
        ${statRow('육지 지휘', g.land)}
        ${statRow('수지 지휘', g.water)}
        ${statRow('무력', g.war)}
        ${statRow('지력', g.int)}
        ${statRow('정치', g.pol)}
        ${statRow('매력', g.cha)}
      </div>
      <div class="gd-meta"><span>충성도 <b style="color:var(--gold)">${g.loyalty}</b></span>${g.birth ? `<span>생년 ${g.birth}년</span>` : ''}${g.cityId && state.cities[g.cityId] ? `<span>소재 ${esc(state.cities[g.cityId].name)}</span>` : ''}</div>
      ${statusNote ? `<div class="gd-note">${esc(statusNote)}</div>` : ''}`;
    showModal({ title: '장수 정보', bodyHtml: body });
  }

  // ───── 도시 목록 ─────
  function openCityListModal() {
    const order = Object.values(state.cities).slice().sort((a, b) => (a.owner === state.rulerId ? 0 : 1) - (b.owner === state.rulerId ? 0 : 1));
    const body = `<div class="city-list">` + order.map(c => {
      const f = DATA.FACTIONS[c.owner] || DATA.FACTIONS.neutral;
      return `<button class="cl-item ${c.owner === state.rulerId ? 'mine' : ''}" data-city="${c.id}">
        <span class="dot" style="background:${f.color}"></span>
        <span class="nm">${esc(c.name)}</span>
        <span class="sub">${esc(f.name)} · ${fmt(c.troops)}</span>
      </button>`;
    }).join('') + `</div>`;
    const card = showModal({ title: '천하 도시 목록', sub: '도시를 누르면 지도에서 위치를 보여 줍니다.', bodyHtml: body, wide: true });
    card.querySelectorAll('[data-city]').forEach(el => el.addEventListener('click', () => {
      const id = el.getAttribute('data-city');
      closeModal();
      sfx('click');
      openCitySheet(id);
      centerMapOnCity(id);
    }));
  }

  // ───── 기록 ─────
  function openLogModal() {
    const logs = state.log.slice().reverse();
    const body = logs.length ? logs.map(l => `<div class="report-line ${l.kind || ''}"><b style="color:#c9a24f;font-weight:600">${l.year}년 ${l.month}월</b> · ${esc(l.text)}</div>`).join('') : '<div style="color:#8a7b64">아직 기록이 없습니다.</div>';
    showModal({ title: '삼국지 기록', bodyHtml: `<div class="report-list">${body}</div>`, wide: true });
  }

  // ───── 군주 메뉴 ─────
  function openMenuModal() {
    const s = CORE.factionSummary(state, state.rulerId);
    const f = DATA.FACTIONS[state.rulerId];
    const body = `
      <div class="est-box">
        <b>${esc(f.name)} ${esc(f.hanja)}</b> · ${state.year}년 ${state.month}월 · ${state.turnCount}개월 경과<br>
        도시 ${s.cities}개 · 금 ${fmt(s.gold)} · 군량 ${fmt(s.food)} · 병력 ${fmt(s.troops)}<br>
        치른 전투 ${state.stats.battles || 0} · 점령 도시 ${state.stats.capturedCities || 0} · 등용 ${state.stats.recruited || 0}
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
        <button class="btn" data-mact="save">💾 저장</button>
        <button class="btn" data-mact="load">📂 불러오기</button>
        <button class="btn" data-mact="sound">${state.sound === false ? '🔇 소리 켜기' : '🔊 소리 끄기'}</button>
        <button class="btn" data-mact="title">🏠 타이틀 화면</button>
      </div>
      <div style="margin-top:10px"><button class="btn btn-danger" style="width:100%" data-mact="restart">처음부터 다시 시작 (같은 군주)</button></div>
      <div class="cost-note" style="margin-top:8px">진행 상황은 매 행동마다 이 기기에 자동 저장됩니다.</div>`;
    const card = showModal({ title: '군주 메뉴', bodyHtml: body });
    card.querySelectorAll('[data-mact]').forEach(el => el.addEventListener('click', () => {
      const act = el.getAttribute('data-mact');
      sfx('click');
      if (act === 'save') { saveState(false); closeModal(); }
      else if (act === 'load') {
        const s2 = loadState();
        if (!s2) { toast('저장된 게임이 없습니다.', 'bad'); return; }
        state = s2; closeModal(); enterGame(); toast('저장한 시점으로 불러왔습니다.', 'good');
      } else if (act === 'sound') { toggleSound(); closeModal(); }
      else if (act === 'title') { showTitle(); }
      else if (act === 'restart') {
        if (!root.confirm) { showTitle(); return; }
        if (root.confirm(`${f.name} 공으로 194년 1월부터 새로 시작할까요? (현재 진행은 사라집니다)`)) {
          startNewGame(state.rulerId);
        }
      }
    }));
  }

  function toggleSound() {
    if (!state) return;
    state.sound = state.sound === false;
    applyAudioState();
    saveState(true);
    if (state.sound) sfx('select');
    toast(state.sound ? '소리를 켰습니다.' : '소리를 껐습니다.');
  }

  // ══════════════════════ 출진 모달 ══════════════════════
  let sortieSel = null;
  function openSortieModal(fromId, targetId) {
    const playerCities = CORE.citiesOf(state, state.rulerId).filter(c => Object.keys(c.adj).some(nb => state.cities[nb].owner !== c.owner));
    if (!playerCities.length) { toast('출진할 수 있는 인접 적 도시가 없습니다.', 'bad'); return; }
    let from = fromId && state.cities[fromId] && state.cities[fromId].owner === state.rulerId ? state.cities[fromId] : null;
    if (!from) {
      // 대상이 정해졌으면 그쪽으로 인접한 아군 도시 중 병력 많은 곳
      if (targetId) {
        const cands = Object.keys(state.cities[targetId].adj).map(id => state.cities[id]).filter(c => c.owner === state.rulerId && CORE.activeGensInCity(state, c.id).some(g => !g.acted));
        from = cands.sort((a, b) => b.troops - a.troops)[0] || playerCities[0];
      } else {
        from = playerCities.slice().sort((a, b) => b.troops - a.troops)[0];
      }
    }
    const targets = Object.keys(from.adj).map(id => state.cities[id]).filter(c => c.owner !== from.owner);
    let target = targetId && targets.some(t => t.id === targetId) ? state.cities[targetId] : targets.sort((a, b) => a.troops - b.troops)[0];
    const avail = CORE.activeGensInCity(state, from.id).filter(g => !g.acted);
    if (!avail.length) { toast(`${from.name}에 행동 가능한 장수가 없습니다.`, 'bad'); return; }
    const defaultGens = avail.slice().sort((a, b) => (b.land + b.war) - (a.land + a.war)).slice(0, 5).map(g => g.id);
    sortieSel = {
      fromId: from.id, targetId: target.id,
      genIds: defaultGens,
      troops: Math.max(100, Math.floor(from.troops * 0.8)),
      step: 'edit'
    };
    renderSortieModal();
  }

  function sortieEstimate(from, target, genIds, troops) {
    const gens = genIds.map(id => state.generals[id]).filter(Boolean);
    if (!gens.length) return { atk: 0, def: 0 };
    const w = gens.map(g => Math.max(20, g.land + g.war * 0.5));
    const sw = w.reduce((a, b) => a + b, 0) || 1;
    let atk = 0;
    gens.forEach((g, i) => {
      const share = troops * w[i] / sw;
      atk += share * (0.5 + (g.land + g.war * 0.6) / 220) * (0.7 + from.train / 300) * (0.8 + from.morale / 300);
    });
    const dGens = CORE.activeGensInCity(state, target.id);
    const defAvg = dGens.length ? dGens.reduce((s, g) => s + (g.land + g.war) / 2, 0) / dGens.length : 45;
    const def = target.troops * (0.55 + defAvg / 190) * (0.72 + target.train / 300) * (1.12 + target.defense / 320);
    return { atk, def };
  }

  function renderSortieModal() {
    if (!sortieSel) return;
    const from = state.cities[sortieSel.fromId];
    const target = state.cities[sortieSel.targetId];
    const targets = Object.keys(from.adj).map(id => state.cities[id]).filter(c => c.owner !== from.owner);
    const avail = CORE.activeGensInCity(state, from.id).filter(g => !g.acted);
    const playerCands = CORE.citiesOf(state, state.rulerId).filter(c => Object.keys(c.adj).some(nb => state.cities[nb].owner !== c.owner));
    const targetF = DATA.FACTIONS[target.owner] || DATA.FACTIONS.neutral;
    const targetGens = CORE.activeGensInCity(state, target.id);
    const preset = (BATTLE.PRESETS && BATTLE.PRESETS[BATTLE.presetForCity(target.id)]) || { name: '평원', desc: '' };
    const est = sortieEstimate(from, target, sortieSel.genIds, sortieSel.troops);
    const ratio = est.def > 0 ? est.atk / est.def : 9;
    const estText = ratio >= 1.25 ? '<b style="color:#8fdc9f">우세 — 승산이 높습니다</b>' : (ratio >= 0.95 ? '<b style="color:#f0d078">호각 — 지형·전술이 관건</b>' : '<b style="color:#ff9d86">열세 — 병력·훈련을 더 키우세요</b>');

    const body = `
      <div style="display:grid;grid-template-columns:1fr;gap:6px;margin-bottom:8px">
        <div style="display:flex;gap:6px;align-items:center">
          <span style="font-size:12px;color:var(--muted);flex:0 0 58px">출진 도시</span>
          <select id="sortie-from" style="flex:1;background:#2a2117;color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:6px">
            ${playerCands.map(c => `<option value="${c.id}" ${c.id === from.id ? 'selected' : ''}>${esc(c.name)} (병사 ${fmt(c.troops)} · 훈련 ${c.train})</option>`).join('')}
          </select>
        </div>
        <div style="display:flex;gap:6px;align-items:center">
          <span style="font-size:12px;color:var(--muted);flex:0 0 58px">공격 대상</span>
          <div class="sortie-toggle" style="flex:1" id="sortie-targets">
            ${targets.map(t => {
              const f = DATA.FACTIONS[t.owner] || DATA.FACTIONS.neutral;
              return `<button class="toggle-btn ${t.id === target.id ? 'on' : ''}" data-target="${t.id}" style="border-color:${t.id === target.id ? 'var(--gold)' : ''}"><span style="display:inline-block;width:8px;height:8px;background:${f.color};border-radius:2px;margin-right:4px"></span>${esc(t.name)} <small style="color:var(--muted)">${fmt(t.troops)}</small></button>`;
            }).join('')}
          </div>
        </div>
      </div>
      <div class="est-box">
        <b>${esc(target.name)} ${esc(target.hanja)}</b> — ${esc(targetF.name)}군 · 병사 <b>${fmt(target.troops)}</b> · 방비 <b>${target.defense}</b> · 훈련 ${target.train} · 사기 ${target.morale} · 장수 ${targetGens.length}명<br>
        ${targetGens.length ? `수비 장수: ${esc(targetGens.slice(0, 5).map(g => g.name).join(', '))}` : '수비 장수 없음 (수비대장만 주둔)'}<br>
        🗺 전장: <b>${esc(preset.name)}</b> — ${esc(preset.desc)}
      </div>
      <div style="margin-top:9px;font-size:12.5px;color:var(--muted)">출진 장수 <b style="color:var(--gold)">${sortieSel.genIds.length}/5</b> <span style="font-size:11px">(최대 5명 · 미행동 장수만)</span></div>
      <div class="pick-list" style="max-height:30vh;margin-top:5px" id="sortie-gens">
        ${avail.map(g => {
          const on = sortieSel.genIds.includes(g.id);
          return `<button class="pick-item ${on ? 'sel' : ''}" data-gen="${g.id}">
            <span class="avatar">${BUI.avatarHtml(g, 34)}</span>
            <div class="pi-main"><div class="pi-name">${esc(g.name)} <span style="font-size:11px;color:var(--muted);font-weight:400">${esc(g.role)} · ${esc(g.unit)}</span></div>
            <div class="pi-sub">육지 ${g.land} 수지 ${g.water} 무력 ${g.war} 지력 ${g.int} · 충성 ${g.loyalty}</div></div>
            <div class="pi-val">${on ? '✓ 선택' : '선택'}</div>
          </button>`;
        }).join('')}
      </div>
      <div class="range-row">
        <span style="font-size:12px;color:var(--muted);flex:0 0 28px">병력</span>
        <input type="range" id="sortie-troops" min="100" max="${from.troops}" step="100" value="${Math.min(sortieSel.troops, from.troops)}">
        <span class="rv" id="sortie-troops-val">${fmt(sortieSel.troops)} / ${fmt(from.troops)}</span>
      </div>
      <div class="est-box" id="sortie-est">예상 전력 — 아군 <b>${fmt(est.atk)}</b> vs 적 <b>${fmt(est.def)}</b><br>${estText}</div>
      <div class="cost-note">9×7 헥스 전장 — 성문(내구도)을 공격·화공으로 무너뜨리거나 원거리 병과로 성벽 너머를 사격하세요. 날씨(☀☁🌧)와 풍향에 따라 화계와 불길 번짐이 달라집니다!</div>`;

    const card = showModal({
      title: '출진 편성', sub: `${from.name} → ${target.name}`, bodyHtml: body, wide: true,
      footHtml: `<button class="btn" data-mclose="1">취소</button><button class="btn btn-gold" id="sortie-go">⚔ 출진!</button>`,
      onMount: () => {
        const c2 = $('modal-root');
        c2.querySelector('#sortie-from').addEventListener('change', (ev) => {
          sortieSel.fromId = ev.target.value;
          const nf = state.cities[sortieSel.fromId];
          const tg = Object.keys(nf.adj).map(id => state.cities[id]).filter(c => c.owner !== nf.owner);
          sortieSel.targetId = tg.sort((a, b) => a.troops - b.troops)[0].id;
          sortieSel.troops = Math.max(100, Math.floor(nf.troops * 0.8));
          sortieSel.genIds = CORE.activeGensInCity(state, nf.id).filter(g => !g.acted).sort((a, b) => (b.land + b.war) - (a.land + a.war)).slice(0, 5).map(g => g.id);
          renderSortieModal();
        });
        c2.querySelectorAll('[data-target]').forEach(el => el.addEventListener('click', () => {
          sortieSel.targetId = el.getAttribute('data-target');
          renderSortieModal();
        }));
        c2.querySelectorAll('#sortie-gens [data-gen]').forEach(el => el.addEventListener('click', () => {
          const id = el.getAttribute('data-gen');
          const idx = sortieSel.genIds.indexOf(id);
          if (idx >= 0) sortieSel.genIds.splice(idx, 1);
          else if (sortieSel.genIds.length >= 5) { toast('출진 장수는 최대 5명입니다.', 'bad'); return; }
          else sortieSel.genIds.push(id);
          sfx('click');
          renderSortieModal();
        }));
        const slider = c2.querySelector('#sortie-troops');
        slider.addEventListener('input', () => {
          sortieSel.troops = parseInt(slider.value, 10) || 0;
          c2.querySelector('#sortie-troops-val').textContent = `${fmt(sortieSel.troops)} / ${fmt(from.troops)}`;
          const e2 = sortieEstimate(from, target, sortieSel.genIds, sortieSel.troops);
          const r2 = e2.def > 0 ? e2.atk / e2.def : 9;
          const t2 = r2 >= 1.25 ? '<b style="color:#8fdc9f">우세 — 승산이 높습니다</b>' : (r2 >= 0.95 ? '<b style="color:#f0d078">호각 — 지형·전술이 관건</b>' : '<b style="color:#ff9d86">열세 — 병력·훈련을 더 키우세요</b>');
          c2.querySelector('#sortie-est').innerHTML = `예상 전력 — 아군 <b>${fmt(e2.atk)}</b> vs 적 <b>${fmt(e2.def)}</b><br>${t2}`;
        });
        c2.querySelector('#sortie-go').addEventListener('click', onSortieConfirm);
      }
    });
    return card;
  }

  function onSortieConfirm() {
    if (!sortieSel) return;
    if (!sortieSel.genIds.length) { toast('출진할 장수를 선택하세요.', 'bad'); sfx('error'); return; }
    const prep = CORE.prepareBattle(state, sortieSel.fromId, sortieSel.targetId, sortieSel.genIds, sortieSel.troops, Math.random);
    if (!prep.ok) { toast(prep.msg, 'bad'); sfx('error'); return; }
    state.stats.battles = (state.stats.battles || 0) + 1;
    saveState(true);
    closeModal();
    closeSheet();
    renderAll();
    sfx('drum');
    const battle = BATTLE.createBattle(prep.setup, Math.random);
    BUI.start(battle, 'atk', onBattleEnd);
  }

  function onBattleEnd(battle) {
    if (!state) return;
    const report = CORE.applyBattleResult(state, battle, Math.random);
    state.lastBattleCity = battle.meta.toCityId;
    if (report.playerWon) state.stats.wins = (state.stats.wins || 0) + 1;
    saveState(true);
    const targetId = battle.meta.toCityId;
    renderAll();
    if (state.cities[targetId]) {
      openCitySheet(targetId);
      if (report.cityCaptured || !report.playerWon) centerMapOnCity(targetId);
    }
    showBattleResultModal(battle, report);
  }

  function showBattleResultModal(battle, report) {
    const res = BATTLE.getResult(battle);
    const win = report.playerWon;
    const survivorsA = res.survivors.atk;
    const defLine = report.cityCaptured
      ? `<div class="report-line good">🎉 <b>${esc(battle.cityName)}</b>을(를) 점령했습니다! ${esc(battle.defName)}군의 장수 ${report.capturedGens.length}명이 포로가 되었습니다.</div>`
      : `<div class="report-line bad">${esc(battle.cityName)} 수비를 뚫지 못했습니다. 잔여 병력 ${fmt(res.atkTroops)}명이 돌아왔습니다.</div>`;
    const body = `
      <div class="report-list">
        <div class="report-line ${win ? 'good' : 'bad'}"><b>${win ? '🏆 승리' : '💀 패배'}</b> — ${esc(battle.reason || '')} (${res.day}일차)</div>
        ${defLine}
        <div class="report-line">아군 잔여 병력: <b>${fmt(res.atkTroops)}</b> · 피해 ${fmt(res.losses.atk)}명</div>
        <div class="report-line">적군 잔여 병력: <b>${fmt(res.defTroops)}</b> · 피해 ${fmt(res.losses.def)}명</div>
        ${survivorsA.length ? `<div class="report-line">생환 부대: ${esc(survivorsA.map(u => `${u.name}(${fmt(u.troops)})`).join(', '))}</div>` : ''}
      </div>`;
    showModal({
      title: win ? '전투 승리!' : '전투 패배...', bodyHtml: body,
      footHtml: `<button class="btn btn-gold" id="battle-result-ok">확인</button>`,
      onMount: (card) => {
        card.querySelector('#battle-result-ok').addEventListener('click', () => {
          sfx('click');
          closeModal();
          if (win && report.capturedGens && report.capturedGens.length) openPrisonerModal();
          if (state.gameOver) setTimeout(showGameOver, 200);
        });
      }
    });
  }

  function openPrisonerModal() {
    let current = null;
    const render = () => {
      const list = CORE.prisonersOf(state, state.rulerId);
      if (!list.length) {
        closeModal();
        toast('포로 처리를 마쳤습니다.', 'good');
        renderAll();
        return;
      }
      const body = list.map(g => {
        const roleColor = DATA.ROLE_COLORS[g.role] || '#888';
        return `<div class="prisoner-card">
          <div class="pc-top">
            <span class="avatar">${BUI.avatarHtml(g, 44)}</span>
            <div><div class="pc-name">${esc(g.name)} <span style="font-size:12px;color:var(--muted);font-weight:400">${esc(g.hanja)}</span></div>
            <div class="pc-sub"><span style="color:${roleColor}">${esc(g.role)}</span> · ${esc(g.unit)} · 충성 ${g.loyalty}</div></div>
          </div>
          <div class="pc-stats">육지 ${g.land} · 수지 ${g.water} · 무력 ${g.war} · 지력 ${g.int} · 정치 ${g.pol} · 매력 ${g.cha}</div>
          <div class="pc-btns">
            <button class="btn btn-gold" data-pr="recruit" data-gid="${g.id}">등용 시도</button>
            <button class="btn" data-pr="release" data-gid="${g.id}">석방</button>
            <button class="btn btn-danger" data-pr="execute" data-gid="${g.id}">처단</button>
          </div>
        </div>`;
      }).join('');
      const card = showModal({
        title: '포로 처리', sub: `${list.length}명의 포로가 있습니다. 등용하면 아군 장수가 되고, 석방하면 재야로, 처단하면 영영 사라집니다.`,
        bodyHtml: body, wide: true, dismissable: false,
        footHtml: `<button class="btn" data-mclose="1" id="prisoner-done">나중에 처리</button>`,
        onMount: (cardEl) => {
          cardEl.querySelector('#prisoner-done').addEventListener('click', () => { closeModal(); renderAll(); });
          cardEl.querySelectorAll('[data-pr]').forEach(el => el.addEventListener('click', () => {
            const gid = el.getAttribute('data-gid'), act = el.getAttribute('data-pr');
            const res = CORE.handlePrisoner(state, state.rulerId, gid, act, Math.random);
            sfx(act === 'execute' ? 'hit' : (res.data && res.data.success === false ? 'error' : 'coin'));
            toast(res.msg, res.ok ? (res.data && res.data.success === false ? 'bad' : 'good') : 'bad');
            saveState(true);
            renderTopbar(); updateMap();
            if (sheetOpen) renderSheet();
            if (res.ok && (act !== 'recruit' || (res.data && res.data.success))) render();
            else if (act === 'recruit' && res.ok) render();
          }));
        }
      });
      return card;
    };
    render();
  }

  // ══════════════════════ 등용 / 포상 / 이동 ══════════════════════
  function openRecruitModal(cityId) {
    const city = state.cities[cityId];
    const actor = sheetActorId ? state.generals[sheetActorId] : null;
    if (!actor || actor.acted) { toast('행동할 장수를 선택하세요.', 'bad'); return; }
    const free = CORE.freeGensInCity(state, cityId).filter(g => !g.hidden);
    const hiddenCount = CORE.freeGensInCity(state, cityId).filter(g => g.hidden).length;
    const prisoners = CORE.prisonersOf(state, state.rulerId);
    let body = '';
    if (!free.length && !prisoners.length) {
      body = `<div style="color:#cbb994;line-height:1.7">등용할 수 있는 대상이 없습니다.<br>${hiddenCount ? '이 도시에 <b>아직 발견되지 않은 재야의 인재</b>가 숨어 있습니다! 먼저 <b>수색</b>을 해 보세요.' : '수색을 통해 다른 곳의 재야 인재를 찾거나, 출진으로 포로를 얻으세요.'}</div>`;
      showModal({ title: '등용', bodyHtml: body });
      return;
    }
    const item = (g, isPrisoner) => `
      <button class="pick-item" data-rid="${g.id}">
        <span class="avatar">${BUI.avatarHtml(g, 34)}</span>
        <div class="pi-main"><div class="pi-name">${esc(g.name)} <span style="font-size:11px;color:var(--muted);font-weight:400">${esc(g.hanja)} · ${esc(g.role)} · ${esc(g.unit)}</span></div>
        <div class="pi-sub">무력 ${g.war} 지력 ${g.int} 정치 ${g.pol} 매력 ${g.cha} · ${isPrisoner ? '포로' : '재야'}</div></div>
        <div class="pi-val">등용 80금</div>
      </button>`;
    if (free.length) body += `<div style="font-size:12px;color:var(--muted);margin-bottom:4px">이 도시에서 발견된 재야 장수</div><div class="pick-list" style="margin-bottom:8px">${free.map(g => item(g, false)).join('')}</div>`;
    if (prisoners.length) body += `<div style="font-size:12px;color:var(--muted);margin-bottom:4px">아군이 붙잡은 포로</div><div class="pick-list">${prisoners.map(g => item(g, true)).join('')}</div>`;
    const card = showModal({
      title: `${actor.name}의 등용`, sub: `설득에는 80금이 들며, 실패해도 장수의 행동은 소모됩니다.`,
      bodyHtml: body, wide: true,
      onMount: (cardEl) => {
        cardEl.querySelectorAll('[data-rid]').forEach(el => el.addEventListener('click', () => {
          const targetId = el.getAttribute('data-rid');
          const res = CORE.execCommand(state, cityId, actor.id, 'recruit', { targetGenId: targetId }, Math.random);
          if (!res.ok) { toast(res.msg, 'bad'); sfx('error'); return; }
          const ok = res.data && res.data.success;
          toast(res.msg, ok ? 'good' : 'bad');
          sfx(ok ? 'victory' : 'error');
          closeModal();
          afterPlayerAction(cityId);
        }));
      }
    });
  }

  function openRewardModal(cityId) {
    const city = state.cities[cityId];
    const actor = sheetActorId ? state.generals[sheetActorId] : null;
    if (!actor || actor.acted) { toast('행동할 장수를 선택하세요.', 'bad'); return; }
    const gens = CORE.activeGensInCity(state, cityId).filter(g => g.id !== actor.id);
    const body = gens.length ? `<div class="pick-list">${gens.map(g => `
      <button class="pick-item" data-wid="${g.id}" ${g.loyalty >= 100 ? 'disabled' : ''}>
        <span class="avatar">${BUI.avatarHtml(g, 34)}</span>
        <div class="pi-main"><div class="pi-name">${esc(g.name)} <span style="font-size:11px;color:var(--muted);font-weight:400">${esc(g.role)}</span></div>
        <div class="pi-sub">충성도 ${g.loyalty} · ${esc(g.unit)}</div></div>
        <div class="pi-val">${g.loyalty >= 100 ? '최고' : '포상 140금'}</div>
      </button>`).join('')}</div>` : '<div style="color:#cbb994">포상할 다른 장수가 없습니다.</div>';
    const card = showModal({
      title: `${actor.name}의 포상`, sub: '금 140을 하사해 충성도를 높입니다.', bodyHtml: body, wide: true,
      onMount: (cardEl) => {
        cardEl.querySelectorAll('[data-wid]').forEach(el => el.addEventListener('click', () => {
          const targetId = el.getAttribute('data-wid');
          const res = CORE.execCommand(state, cityId, actor.id, 'reward', { targetGenId: targetId }, Math.random);
          if (!res.ok) { toast(res.msg, 'bad'); sfx('error'); return; }
          toast(res.msg, 'good'); sfx('coin');
          closeModal(); afterPlayerAction(cityId);
        }));
      }
    });
  }

  function openMoveModal(cityId) {
    const city = state.cities[cityId];
    const actor = sheetActorId ? state.generals[sheetActorId] : null;
    if (!actor || actor.acted) { toast('행동할 장수를 선택하세요.', 'bad'); return; }
    const dests = Object.keys(city.adj).map(id => state.cities[id]).filter(c => c.owner === city.owner);
    if (!dests.length) { toast('이동할 수 있는 인접 아군 도시가 없습니다.', 'bad'); return; }
    const gens = CORE.activeGensInCity(state, cityId).filter(g => !g.acted);
    const sel = { to: dests[0].id, genIds: [actor.id], troops: 0, dests, gens, cityId };
    const renderMove = () => {
      const dest = state.cities[sel.to];
      const body = `
        <div style="display:flex;gap:6px;align-items:center;margin-bottom:8px">
          <span style="font-size:12px;color:var(--muted);flex:0 0 44px">목적지</span>
          <select id="mv-to" style="flex:1;background:#2a2117;color:var(--ink);border:1px solid var(--line);border-radius:7px;padding:6px">
            ${sel.dests.map(c => `<option value="${c.id}" ${c.id === sel.to ? 'selected' : ''}>${esc(c.name)} (병사 ${fmt(c.troops)} · 금 ${fmt(c.gold)} · 군량 ${fmt(c.food)})</option>`).join('')}
          </select>
        </div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:4px">이동 장수 (행동 장수 ${esc(actor.name)} 포함)</div>
        <div class="pick-list" style="max-height:30vh">
          ${sel.gens.map(g => {
            const on = sel.genIds.includes(g.id);
            const locked = g.id === actor.id;
            return `<button class="pick-item ${on ? 'sel' : ''}" data-mgid="${g.id}" ${locked ? 'disabled' : ''}>
              <span class="avatar">${BUI.avatarHtml(g, 34)}</span>
              <div class="pi-main"><div class="pi-name">${esc(g.name)} <span style="font-size:11px;color:var(--muted);font-weight:400">${esc(g.role)} · ${esc(g.unit)}</span></div>
              <div class="pi-sub">${locked ? '행동 장수 (필수)' : '함께 이동'}</div></div>
              <div class="pi-val">${on ? '✓' : ''}</div>
            </button>`;
          }).join('')}
        </div>
        <div class="range-row">
          <span style="font-size:12px;color:var(--muted);flex:0 0 28px">병력</span>
          <input type="range" id="mv-troops" min="0" max="${city.troops}" step="100" value="${sel.troops}">
          <span class="rv" id="mv-troops-val">${fmt(sel.troops)}</span>
        </div>
        <div class="cost-note">${esc(city.name)}에 남는 병력: <b id="mv-left">${fmt(city.troops - sel.troops)}</b> · ${esc(dest.name)} 도착 후 병력: <b>${fmt(dest.troops + sel.troops)}</b></div>`;
      showModal({
        title: '이동', sub: `${city.name} → ${dest.name}`, bodyHtml: body, wide: true,
        footHtml: `<button class="btn" data-mclose="1">취소</button><button class="btn btn-gold" id="mv-go">이동 실행</button>`,
        onMount: (cardEl) => {
          cardEl.querySelector('#mv-to').addEventListener('change', (ev) => { sel.to = ev.target.value; renderMove(); });
          cardEl.querySelectorAll('[data-mgid]').forEach(el => el.addEventListener('click', () => {
            if (el.disabled) return;
            const id = el.getAttribute('data-mgid');
            const i = sel.genIds.indexOf(id);
            if (i >= 0) sel.genIds.splice(i, 1); else sel.genIds.push(id);
            renderMove();
          }));
          const sl = cardEl.querySelector('#mv-troops');
          sl.addEventListener('input', () => {
            sel.troops = parseInt(sl.value, 10) || 0;
            cardEl.querySelector('#mv-troops-val').textContent = fmt(sel.troops);
            cardEl.querySelector('#mv-left').textContent = fmt(city.troops - sel.troops);
          });
          cardEl.querySelector('#mv-go').addEventListener('click', () => {
            const res = CORE.execCommand(state, cityId, actor.id, 'move', { toCityId: sel.to, genIds: sel.genIds, troops: sel.troops }, Math.random);
            if (!res.ok) { toast(res.msg, 'bad'); sfx('error'); return; }
            toast(res.msg, 'good'); sfx('drum');
            closeModal();
            afterPlayerAction(cityId);
          });
        }
      });
    };
    renderMove();
  }

  // ══════════════════════ 월말 보고 / 게임 오버 ══════════════════════
  function showMonthReport(rep) {
    if (!rep || !rep.ok) return;
    const sum = CORE.factionSummary(state, state.rulerId);
    const lines = rep.lines || [];
    const body = `
      <div class="est-box" style="margin-bottom:8px">
        <b>${state.year}년 ${state.month}월</b> 현재 — 도시 <b>${sum.cities}</b> · 금 <b>${fmt(sum.gold)}</b> · 군량 <b>${fmt(sum.food)}</b> · 병력 <b>${fmt(sum.troops)}</b>
      </div>
      <div class="report-list">
        ${lines.length ? lines.map(l => `<div class="report-line ${l.kind || ''}">${esc(l.text)}</div>`).join('') : '<div class="report-line">평온한 달이었습니다. 천하에 큰 소식이 없습니다.</div>'}
      </div>`;
    showModal({
      title: `${rep.year}년 ${rep.month}월 월말 보고`, bodyHtml: body, wide: true,
      footHtml: `<button class="btn btn-gold" id="report-ok">다음 달로</button>`,
      onMount: (card) => {
        card.querySelector('#report-ok').addEventListener('click', () => {
          sfx('click');
          closeModal();
          if (state.gameOver) showGameOver();
        });
      },
      onClose: () => { if (state && state.gameOver && !gameOverShown) setTimeout(showGameOver, 150); }
    });
  }

  function showGameOver() {
    if (!state || !state.gameOver || gameOverShown) return;
    gameOverShown = true;
    const win = state.gameOver === 'victory';
    const sum = CORE.factionSummary(state, state.rulerId);
    const body = `
      <div style="text-align:center;padding:6px 0 4px">
        <div style="font-size:56px;line-height:1">${win ? '🏆' : '💀'}</div>
        <div style="font-family:var(--font-serif);font-size:26px;font-weight:900;color:${win ? '#ffe09a' : '#ff9d86'};margin:6px 0">${win ? '천하통일!' : '천하가 무너졌다...'}</div>
        <div style="color:#d8c8aa;font-size:13px;line-height:1.7">${win ? `${state.year}년 ${state.month}월 — ${esc(DATA.FACTIONS[state.rulerId].name)} 공이 천하 16주를 모두 손에 넣었다!` : `${state.year}년 ${state.month}월 — 보유 도시를 모두 잃었습니다. 다시 일어서리라.`}</div>
        <div class="est-box" style="text-align:left;margin-top:10px">도시 ${sum.cities} · 금 ${fmt(sum.gold)} · 군량 ${fmt(sum.food)} · 병력 ${fmt(sum.troops)}<br>치른 전투 ${state.stats.battles || 0} · 점령 도시 ${state.stats.capturedCities || 0} · 등용 ${state.stats.recruited || 0}</div>
      </div>`;
    showModal({
      title: win ? '삼국통일' : '패배', bodyHtml: body, dismissable: false,
      footHtml: `<button class="btn" id="go-title">타이틀로</button><button class="btn btn-gold" id="go-restart">다시 도전</button>`,
      onMount: (card) => {
        card.querySelector('#go-title').addEventListener('click', () => { closeModal(true); showTitle(); });
        card.querySelector('#go-restart').addEventListener('click', () => { const fid = state.rulerId; closeModal(true); startNewGame(fid); });
      }
    });
  }

  // ══════════════════════ 전체 렌더 ══════════════════════
  function renderAll() {
    if (!state) return;
    renderTopbar();
    updateMap();
    if (sheetOpen && selectedCityId) renderSheet();
  }

  // ══════════════════════ 초기화 ══════════════════════
  function init() {
    initTitle();
    initMapControls();

    root.document.addEventListener('pointerdown', () => { AUDIO.unlock(); }, { passive: true });

    $('tb-next').addEventListener('click', () => { AUDIO.unlock(); sfx('click'); onNextMonth(); });
    $('tb-sound').addEventListener('click', () => { AUDIO.unlock(); toggleSound(); });
    $('tb-save').addEventListener('click', () => { AUDIO.unlock(); sfx('click'); saveState(false); });
    $('tb-load').addEventListener('click', () => {
      AUDIO.unlock(); sfx('click');
      const s = loadState();
      if (!s) { toast('저장된 게임이 없습니다.', 'bad'); return; }
      state = s; enterGame(); toast('저장한 시점으로 불러왔습니다.', 'good');
    });
    $('tb-menu').addEventListener('click', () => { AUDIO.unlock(); sfx('click'); openMenuModal(); });

    // 시트 닫기 (헤더의 X)
    $('sheet-body').addEventListener('click', (ev) => {
      if (ev.target.closest('[data-sh-close]')) { sfx('click'); closeSheet(); }
    });

    // 페이지 이탈 시 자동 저장
    root.document.addEventListener('visibilitychange', () => {
      if (root.document.hidden && state) saveState(true);
    });
    root.addEventListener('pagehide', () => { if (state) saveState(true); });

    // Service Worker (상대 경로 — GitHub Pages /rtk3/ 하위 경로 대응)
    if ('serviceWorker' in root.navigator) {
      root.addEventListener('load', () => {
        root.navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
    if (root.document.readyState === 'complete' && 'serviceWorker' in root.navigator) {
      root.navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  root.RTK = root.RTK || {};
  root.RTK.APP = { get state() { return state; }, saveState, toast };
})(typeof window !== 'undefined' ? window : globalThis);
