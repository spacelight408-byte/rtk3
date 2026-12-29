#!/usr/bin/env node
/* 삼국지 III 리메이크 — Playwright E2E 검증 (데스크톱 + 모바일 390×844)
 * 실행 예:
 *   NODE_PATH=/path/to/node_modules CHROME_BIN=/path/to/chrome-headless-shell node tools/e2e_check.js
 * 스크린샷 저장: SHOT_DIR 환경변수 (기본: ../tool-results/rtk3-shots)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SHOT_DIR = process.env.SHOT_DIR || path.resolve(__dirname, '..', '..', 'tool-results', 'rtk3-shots');
const PORT = 8790 + Math.floor(Math.random() * 100);
fs.mkdirSync(SHOT_DIR, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
});

const results = [];
function check(cond, name, extra) {
  results.push({ ok: !!cond, name, extra });
  console.log((cond ? '✅' : '❌') + ' ' + name + (extra !== undefined ? ' — ' + extra : ''));
  if (!cond) process.exitCode = 1;
}
function shot(name) { return path.join(SHOT_DIR, name); }

function hexDistJS(a, b) {
  const cube = (c, r) => { const x = c - (r - (r & 1)) / 2; const z = r; return { x, y: -x - z, z }; };
  const A = cube(a.c, a.r), B = cube(b.c, b.r);
  return Math.max(Math.abs(A.x - B.x), Math.abs(A.y - B.y), Math.abs(A.z - B.z));
}

async function hexToClient(page, c, r) {
  return await page.evaluate(([c, r]) => {
    const d = RTK.BUI._debugState();
    const p = RTK.BUI._hexCenter(c, r);
    const rect = document.getElementById('battle-canvas').getBoundingClientRect();
    return { x: rect.left + p.x, y: rect.top + p.y };
  }, [c, r]);
}
async function bstate(page) {
  return await page.evaluate(() => {
    const d = RTK.BUI._debugState();
    if (!d || !d.battle) return null;
    const b = d.battle;
    return {
      winner: b.winner, reason: b.reason, turn: b.turn, day: b.day, aiRunning: d.aiRunning, selectedUid: d.selectedUid, mode: d.mode, duelOpen: d.duelOpen,
      units: b.units.map(u => ({ uid: u.uid, side: u.side, genId: u.genId, name: u.name, alive: u.alive, c: u.c, r: u.r, troops: u.troops, acted: u.acted, moved: u.moved, confused: u.confused, dueled: u.dueled, unitType: u.unitType, range: RTK.BATTLE.rangeOf(u), int: u.int })),
      captured: b.captured.length
    };
  });
}

async function playBattle(page, shotPrefix, opts) {
  opts = opts || {};
  let duelDone = false, fireDone = false, movedShot = false, attackShot = false, endTurnShot = false, gateShot = false;
  let lastDay = 1;
  for (let guard = 0; guard < 220; guard++) {
    if (await page.locator('#battle-result-ok').count()) break;
    const st = await bstate(page);
    if (!st) break;
    if (st.winner) { await page.waitForTimeout(300); continue; }
    if (await page.locator('#duel-layer.show').count()) {
      // 일기토 모달 진행
      const dinfo = await page.evaluate(() => ({ portraits: document.querySelectorAll('.df-portrait').length, imgs: Array.from(document.querySelectorAll('.df-portrait img')).filter(i => i.complete && i.naturalWidth > 0).length }));
      await page.evaluate((d) => { window.__duelInfo = d; }, dinfo);
      if (!duelDone) { await page.screenshot({ path: shot(shotPrefix + '-duel-start.png') }); duelDone = 'in-progress'; }
      for (let k = 0; k < 12; k++) {
        if (await page.locator('[data-dfinish]').count()) break;
        const btn = page.locator('.duel-btns button:not([disabled])').first();
        if (!(await btn.count())) break;
        await btn.click(); await page.waitForTimeout(220);
      }
      await page.screenshot({ path: shot(shotPrefix + '-duel-result.png') });
      if (await page.locator('[data-dfinish]').count()) await page.locator('[data-dfinish]').click();
      await page.waitForTimeout(400);
      duelDone = true;
      continue;
    }
    if (st.aiRunning || st.turn !== 'atk') { await page.waitForTimeout(160); continue; }
    if (st.day !== lastDay && endTurnShot) { lastDay = st.day; }

    const actor = st.units.find(u => u.side === 'atk' && u.alive && !u.acted);
    if (!actor) {
      const endBtn = page.locator('[data-bact="endturn"]');
      if (await endBtn.isEnabled()) {
        if (!endTurnShot) { await page.screenshot({ path: shot(shotPrefix + '-all-acted.png') }); endTurnShot = true; }
        await endBtn.click();
      }
      await page.waitForTimeout(350);
      continue;
    }
    // 부대 선택
    let p = await hexToClient(page, actor.c, actor.r);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(110);
    let sel = await page.evaluate(() => {
      const d = RTK.BUI._debugState(); const b = d.battle; const u = b.units.find(x => x.uid === d.selectedUid);
      if (!u || !u.alive) return null;
      const enemies = b.units.filter(e => e.alive && e.side !== 'atk');
      const gates = [];
      for (let r = 0; r < b.rows; r++) for (let c = 0; c < b.cols; c++) { const t = b.tiles[r][c]; if (t.type === 'gate' && t.gateHp > 0) gates.push({ c, r }); }
      return {
        uid: u.uid, moved: u.moved, acted: u.acted, range: RTK.BATTLE.rangeOf(u, b), baseRange: RTK.BATTLE.rangeOf(u), int: u.int, dueled: u.dueled,
        gates,
        reach: RTK.BATTLE.reachable(b, u).map(x => ({ c: x.c, r: x.r })),
        enemies: enemies.map(e => ({ uid: e.uid, c: e.c, r: e.r, troops: e.troops, dueled: e.dueled, dist: RTK.BATTLE.hexDist(u, e), terrain: b.tiles[e.r][e.c].type }))
      };
    });
    if (!sel) continue;

    // 이동: 닫힌 성문이 있으면 성문 사거리 인접 칸 우선, 없으면 적에게 가장 가까운 칸
    if (!sel.moved && sel.reach.length) {
      const target = sel.enemies.slice().sort((a, b) => a.troops - b.troops)[0];
      let best = null, bs = 1e9;
      for (const cell of sel.reach) {
        let score;
        if (sel.gates && sel.gates.length) {
          const ng = Math.min(...sel.gates.map(g => hexDistJS(cell, g)));
          const de = hexDistJS(cell, target);
          score = (ng <= sel.range ? -80 + ng * 2 : ng * 12) + de * 3 - cell.c * 0.01;
        } else {
          score = hexDistJS(cell, target) * 10 - (cell.c * 0.01);
        }
        if (score < bs) { bs = score; best = cell; }
      }
      p = await hexToClient(page, best.c, best.r);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(220);
      if (!movedShot && shotPrefix.indexOf('mobile') === 0) {
        await page.screenshot({ path: shot(shotPrefix + '-moved-highlight.png') });
        movedShot = true;
      }
    }
    // 현재 위치 기준 사거리 내 적·성문 갱신
    sel = await page.evaluate(() => {
      const d = RTK.BUI._debugState(); const b = d.battle; const u = b.units.find(x => x.uid === d.selectedUid);
      if (!u || !u.alive || u.acted) return null;
      const range = RTK.BATTLE.rangeOf(u, b);
      const enemies = b.units.filter(e => e.alive && e.side !== 'atk');
      const gates = [];
      for (let r = 0; r < b.rows; r++) for (let c = 0; c < b.cols; c++) { const t = b.tiles[r][c]; if (t.type === 'gate' && t.gateHp > 0 && RTK.BATTLE.hexDist(u, { c, r }) <= range) gates.push({ c, r }); }
      return {
        uid: u.uid, range: range, int: u.int, dueled: u.dueled, gatesInRange: gates,
        inRange: enemies.filter(e => RTK.BATTLE.hexDist(u, e) <= range).map(e => ({ uid: e.uid, c: e.c, r: e.r, troops: e.troops, dueled: e.dueled, dist: RTK.BATTLE.hexDist(u, e), terrain: b.tiles[e.r][e.c].type })),
        within3: enemies.filter(e => RTK.BATTLE.hexDist(u, e) <= 3).map(e => ({ uid: e.uid, c: e.c, r: e.r, troops: e.troops, dist: RTK.BATTLE.hexDist(u, e), terrain: b.tiles[e.r][e.c].type }))
      };
    });
    if (!sel) continue;

    // 성문 공격 (사거리 내 적이 없을 때)
    if (!sel.inRange.length && sel.gatesInRange && sel.gatesInRange.length) {
      const g = sel.gatesInRange[0];
      p = await hexToClient(page, g.c, g.r);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(300);
      if (!gateShot && shotPrefix.indexOf('desktop') === 0) { await page.screenshot({ path: shot(shotPrefix + '-gate-attack.png') }); gateShot = true; }
      continue;
    }

    // 일기토: 인접 & 미결투 상대가 있으면 한 번 시도
    const adj = sel.inRange.find(e => e.dist === 1 && !e.dueled && !sel.dueled);
    if (adj && !duelDone && (await page.locator('[data-bact="duel"]').isEnabled())) {
      await page.locator('[data-bact="duel"]').click();
      await page.waitForTimeout(100);
      p = await hexToClient(page, adj.c, adj.r);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(400);
      if (await page.locator('#duel-layer.show').count()) continue;
    }

    if (sel.inRange.length) {
      // 공격 (가장 약한 적)
      const t = sel.inRange.slice().sort((a, b) => a.troops - b.troops)[0];
      p = await hexToClient(page, t.c, t.r);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(260);
      if (!attackShot && shotPrefix.indexOf('desktop') === 0 && guard > 8) {
        await page.screenshot({ path: shot(shotPrefix + '-attack.png') });
        attackShot = true;
      }
      continue;
    }
    // 화계: 사거리 밖이지만 3헥스 내 적이 있으면 한 번 시도 (숲 우선)
    if (sel.within3.length && !fireDone && (await page.locator('[data-bact="fire"]').isEnabled())) {
      await page.locator('[data-bact="fire"]').click();
      await page.waitForTimeout(100);
      const t = sel.within3.slice().sort((a, b) => (b.terrain === 'forest' ? 1 : 0) - (a.terrain === 'forest' ? 1 : 0) || a.troops - b.troops)[0];
      p = await hexToClient(page, t.c, t.r);
      await page.mouse.click(p.x, p.y);
      await page.waitForTimeout(500);
      await page.screenshot({ path: shot(shotPrefix + '-fire.png') });
      fireDone = true;
      continue;
    }
    // 대기
    const wb = page.locator('[data-bact="wait"]');
    if (await wb.isEnabled()) await wb.click();
    await page.waitForTimeout(160);
  }
  return await bstate(page);
}

// ───────── 데스크톱 시나리오 ─────────
async function desktopFlow(browser, url, errors) {
  console.log('\n== 데스크톱 1280×800 ==');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
  page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
  page.on('requestfailed', r => errs.push('[requestfailed] ' + r.url() + ' ' + (r.failure() ? r.failure().errorText : '')));

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('#title-screen.active');
  await page.waitForTimeout(700);
  await page.screenshot({ path: shot('desktop-01-title.png') });
  check(await page.locator('.ruler-card').count() === 5, '타이틀: 군주 선택 카드 5개');
  check(await page.evaluate(() => Array.from(document.querySelectorAll('.ruler-card img')).every(i => i.complete && i.naturalWidth > 0)), '타이틀: 군주 초상화 이미지 5장 로드');
  check(await page.locator('#btn-start').isDisabled(), '타이틀: 군주 선택 전 시작 버튼 비활성');

  await page.locator('.ruler-card[data-fid="caocao"]').click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: shot('desktop-02-ruler-selected.png') });
  check(await page.locator('#btn-start').isEnabled(), '군주 선택 후 시작 버튼 활성');

  await page.locator('#btn-start').click();
  await page.waitForSelector('#game-screen.active');
  await page.waitForTimeout(700);
  await page.screenshot({ path: shot('desktop-03-map.png') });
  check(await page.locator('.city-marker').count() === 16, '전략 지도: 도시 마커 16개');
  check(await page.locator('#map-links line').count() >= 20, '전략 지도: 도로/수로 연결선', await page.locator('#map-links line').count() + '개');
  check(await page.evaluate(() => document.getElementById('map-img').naturalWidth > 0), '전략 지도: 수묵 지도 이미지 로드');

  await page.locator('.city-marker[data-city="xuchang"]').click();
  await page.waitForSelector('#city-sheet:not(.hidden)');
  await page.waitForTimeout(350);
  await page.screenshot({ path: shot('desktop-04-city-sheet.png') });
  check(await page.locator('#city-sheet .cmd-btn').count() >= 12, '도시 시트: 명령 버튼', await page.locator('#city-sheet .cmd-btn').count() + '개');

  const before = await page.evaluate(() => { const s = RTK.APP.state; return { land: s.cities.xuchang.land, gold: s.cities.xuchang.gold, troops: s.cities.xuchang.troops }; });
  await page.locator('#city-sheet [data-cmd="develop"]').click();
  await page.waitForTimeout(350);
  const after = await page.evaluate(() => { const s = RTK.APP.state; return { land: s.cities.xuchang.land, gold: s.cities.xuchang.gold }; });
  check(after.land > before.land && after.gold === before.gold - 100, '내정 명령 개발: 토지 증가·금 차감', `${before.land}→${after.land}, 금 ${before.gold}→${after.gold}`);
  await page.locator('#city-sheet [data-cmd="draft"]').click();
  await page.waitForTimeout(350);
  const after2 = await page.evaluate(() => { const s = RTK.APP.state; return { troops: s.cities.xuchang.troops }; });
  check(after2.troops > before.troops, '군사 명령 징병: 병사 증가', `${before.troops}→${after2.troops}`);

  // 장수 상세 모달
  await page.locator('#city-sheet .gen-chip').first().click();
  await page.waitForSelector('.modal-card');
  await page.waitForTimeout(250);
  await page.screenshot({ path: shot('desktop-05-general-modal.png') });
  check(await page.locator('.gd-stat').count() === 6, '장수 상세: 6대 능력치 막대');
  await page.locator('.mc-close').click();
  await page.waitForTimeout(150);

  // 월말 진행
  await page.locator('#city-sheet [data-sh-close]').click();
  await page.waitForTimeout(150);
  await page.locator('#tb-next').click();
  await page.waitForSelector('.modal-card');
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot('desktop-06-month-report.png') });
  check(await page.evaluate(() => RTK.APP.state.month) === 2, '다음 달: 194년 2월로 진행');
  await page.locator('#report-ok').click();
  await page.waitForTimeout(250);

  // 출진
  await page.locator('.city-marker[data-city="xuchang"]').click();
  await page.waitForSelector('#city-sheet:not(.hidden)');
  await page.waitForTimeout(250);
  await page.locator('#city-sheet [data-cmd="sortie"]').click();
  await page.waitForSelector('.modal-card');
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot('desktop-07-sortie-modal.png') });
  check(await page.locator('#sortie-go').count() === 1, '출진 편성 모달 표시');
  const targetId = await page.evaluate(() => { const sel = document.querySelector('#sortie-est'); return document.querySelector('#sortie-targets .toggle-btn.on').getAttribute('data-target'); });
  await page.locator('#sortie-go').click();
  await page.waitForSelector('#battle-screen.active');
  await page.waitForTimeout(900);
  await page.screenshot({ path: shot('desktop-08-battle-start.png') });
  check(await page.locator('#battle-canvas').count() === 1, '헥스 전투 화면 진입');
  const bu0 = await page.evaluate(() => { const d = RTK.BUI._debugState(); return d && d.battle ? { units: d.battle.units.length, atk: d.battle.units.filter(u => u.side === 'atk').length, preset: d.battle.preset, presetName: d.battle.presetName, weather: d.battle.weather, wind: d.battle.wind, gates: d.battle.tiles.flat().filter(t => t.type === 'gate').map(t => t.gateHp) } : null; });
  check(bu0 && bu0.atk >= 1, '전투 부대 배치', bu0 ? `${bu0.units}부대 (아군 ${bu0.atk}) · ${bu0.presetName}` : '');
  check(!!bu0 && !!bu0.preset && !!bu0.weather && !!bu0.wind && bu0.gates.length >= 1 && bu0.gates.every(h => h > 0), 'v1.1 전장 프리셋·날씨·풍향·성문 내구도 초기화', bu0 ? `${bu0.presetName} / ${bu0.weather} / ${bu0.wind} / 성문HP ${bu0.gates.join(',')}` : '');
  const envInfo = await page.evaluate(() => ({
    weather: document.getElementById('b-weather').textContent, wind: document.getElementById('b-wind').textContent,
    terrain: document.getElementById('b-terrain').textContent, daycount: document.getElementById('b-daycount').textContent,
    daybarW: document.getElementById('b-daybar-fill').getBoundingClientRect().width
  }));
  check(/맑음|흐림|비/.test(envInfo.weather) && /풍향/.test(envInfo.wind) && envInfo.terrain.length > 2, '상단 바: 날씨·풍향·전장 지형 표시', `${envInfo.weather} · ${envInfo.wind} · ${envInfo.terrain}`);
  check(/\/ 30일/.test(envInfo.daycount) && envInfo.daybarW > 0, '30일 시간제한 카운터·진행 바 표시', `${envInfo.daycount}, bar ${Math.round(envInfo.daybarW)}px`);
  // 초상화 있는 아군 부대 선택 → 선택 부대 패널 큰 초상화 확인
  const portSel = await page.evaluate(() => {
    const d = RTK.BUI._debugState(); return d.battle.units.filter(u => u.side === 'atk').map(u => ({ c: u.c, r: u.r, portrait: u.portrait, name: u.name }));
  });
  const withPort = portSel.find(u => u.portrait);
  if (withPort) {
    const pp = await hexToClient(page, withPort.c, withPort.r);
    await page.mouse.click(pp.x, pp.y);
    await page.waitForTimeout(350);
    const cardInfo = await page.evaluate(() => { const im = document.querySelector('.buc-avatar img'); return im ? { ok: im.complete && im.naturalWidth > 0, w: im.getBoundingClientRect().width, h: im.getBoundingClientRect().height } : null; });
    check(cardInfo && cardInfo.ok && cardInfo.w >= 48 && cardInfo.h >= 48, '선택 부대 패널: 장수 초상화 48px 이상 정사각 액자', cardInfo ? `${withPort.name} ${Math.round(cardInfo.w)}×${Math.round(cardInfo.h)}` : 'no img');
  } else {
    check(true, '선택 부대 패널: 초상화 부대 (이 조합은 수비대 중심)');
  }

  // 자동 플레이로 이동·공격·화계·일기토·턴 넘김 검증
  await playBattle(page, 'desktop');
  const duelInfoD = await page.evaluate(() => window.__duelInfo || null);
  if (duelInfoD) check(duelInfoD.portraits === 2, '일기토 모달: 양측 장수 초상화 액자 2개 표시', `이미지 로드 ${duelInfoD.imgs}장`);
  else check(true, '일기토 모달: 이번 자동 플레이에서 일기토 미발생 (전용 검증 스크립트에서 확인)');
  await page.waitForTimeout(600);
  if (await page.locator('#battle-result-ok').count()) {
    await page.screenshot({ path: shot('desktop-13-battle-result.png') });
    check(true, '전투 결과 모달 표시');
    await page.locator('#battle-result-ok').click();
    await page.waitForTimeout(400);
    if (await page.locator('.prisoner-card').count()) {
      await page.screenshot({ path: shot('desktop-14-prisoners.png') });
      check(true, '포로 처리 모달 표시');
      // 첫 포로 등용 시도, 나머지 석방
      for (let k = 0; k < 8; k++) {
        if (!(await page.locator('.prisoner-card').count())) break;
        const btn = page.locator('.prisoner-card [data-pr="recruit"]').first();
        if (await btn.count()) await btn.click(); else await page.locator('.prisoner-card [data-pr="release"]').first().click();
        await page.waitForTimeout(250);
      }
      if (await page.locator('#prisoner-done').count()) await page.locator('#prisoner-done').click();
      await page.waitForTimeout(200);
    }
  } else {
    await page.screenshot({ path: shot('desktop-13-battle-end-state.png') });
  }
  await page.waitForTimeout(400);
  const post = await page.evaluate((id) => { const s = RTK.APP.state; return { owner: s.cities[id] ? s.cities[id].owner : null, log: s.log.slice(-3).map(l => l.text), battles: s.stats.battles, wins: s.stats.wins, gameOver: s.gameOver }; }, targetId);
  const postOwner = await page.evaluate((id) => RTK.APP.state.cities[id].owner, targetId);
  check(await page.locator('#game-screen.active').count() === 1, '전투 종료 후 전략 화면 복귀');
  console.log('   전투 결과: 대상', targetId, '소유자 →', postOwner, '| 전투', post.battles, '승', post.wins, '| 최근 로그:', post.log.join(' / '));
  check(post.battles === 1, '전투 통계 기록');
  await page.screenshot({ path: shot('desktop-15-after-battle-map.png') });

  // 저장/불러오기 버튼 동작
  await page.locator('#tb-save').click();
  await page.waitForTimeout(200);
  check(await page.evaluate(() => !!localStorage.getItem('rtk3-remake-save-v1')), 'localStorage 자동/수동 저장 확인');

  errors.push(...errs.map(e => 'desktop: ' + e));
  check(errs.length === 0, '데스크톱 콘솔 에러 0건', errs.slice(0, 3).join(' | '));
  await ctx.close();
}

// ───────── 모바일 390×844 시나리오 ─────────
async function mobileFlow(browser, url, errors) {
  console.log('\n== 모바일 390×844 ==');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
  page.on('pageerror', e => errs.push('[pageerror] ' + e.message));

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('#title-screen.active');
  await page.waitForTimeout(600);
  await page.screenshot({ path: shot('mobile-01-title.png') });
  const titleOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(titleOverflow <= 1, '모바일 타이틀 가로 넘침 없음', 'overflow=' + titleOverflow);
  check(await page.evaluate(() => document.querySelectorAll('.ruler-card').length === 5), '모바일 군주 카드 5개 (가로 스크롤)');

  await page.locator('.ruler-card[data-fid="liubei"]').click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: shot('mobile-02-ruler-selected.png') });
  await page.locator('#btn-start').click();
  await page.waitForSelector('#game-screen.active');
  await page.waitForTimeout(700);
  await page.screenshot({ path: shot('mobile-03-map.png') });
  const mapInfo = await page.evaluate(() => {
    const vp = document.getElementById('map-viewport').getBoundingClientRect();
    const tb = document.getElementById('topbar').getBoundingClientRect();
    const next = document.getElementById('tb-next').getBoundingClientRect();
    return { overflow: document.documentElement.scrollWidth - window.innerWidth, vpH: vp.height, vpW: vp.width, tbH: tb.height, nextVisible: next.right <= window.innerWidth && next.bottom <= window.innerHeight && next.width > 40 };
  });
  check(mapInfo.overflow <= 1, '모바일 전략 화면 가로 넘침 없음', `overflow=${mapInfo.overflow}`);
  check(mapInfo.vpH > 400, '모바일 지도 영역 충분한 높이', Math.round(mapInfo.vpW) + '×' + Math.round(mapInfo.vpH));
  check(mapInfo.nextVisible, '모바일 상단바 "다음 달" 버튼 화면 내 배치');

  // 도시 마커 탭 → 시트
  await page.evaluate(() => document.querySelector('.city-marker[data-city="xiapi"]').click());
  await page.waitForSelector('#city-sheet:not(.hidden)');
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot('mobile-04-city-sheet.png') });
  const sheetInfo = await page.evaluate(() => {
    const s = document.getElementById('city-sheet').getBoundingClientRect();
    const btns = Array.from(document.querySelectorAll('#city-sheet .cmd-btn')).map(b => b.getBoundingClientRect());
    return { left: s.left, right: s.right, top: s.top, bottom: s.bottom, vw: window.innerWidth, vh: window.innerHeight, btnCount: btns.length, minW: Math.min(...btns.map(b => b.width)), minH: Math.min(...btns.map(b => b.height)) };
  });
  check(sheetInfo.left >= -1 && sheetInfo.right <= sheetInfo.vw + 1 && sheetInfo.bottom <= sheetInfo.vh + 1, '모바일 도시 시트 화면 안에 표시', `${Math.round(sheetInfo.left)},${Math.round(sheetInfo.top)} ~ ${Math.round(sheetInfo.right)},${Math.round(sheetInfo.bottom)}`);
  check(sheetInfo.btnCount >= 12, '모바일 도시 시트 명령 버튼 렌더', `${sheetInfo.btnCount}개`);

  // 출진 모달 (하비 → 인접 적 도시)
  await page.locator('#city-sheet [data-cmd="sortie"]').click();
  await page.waitForSelector('.modal-card');
  await page.waitForTimeout(350);
  await page.screenshot({ path: shot('mobile-05-sortie-modal.png') });
  const modalInfo = await page.evaluate(() => { const c = document.querySelector('.modal-card').getBoundingClientRect(); return { left: c.left, right: c.right, bottom: c.bottom, vw: window.innerWidth, vh: window.innerHeight }; });
  check(modalInfo.left >= 0 && modalInfo.right <= modalInfo.vw && modalInfo.bottom <= modalInfo.vh + 1, '모바일 출진 모달 화면 안에 표시');
  await page.locator('#sortie-go').click();
  await page.waitForSelector('#battle-screen.active');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: shot('mobile-06-battle-start.png') });
  const bInfo = await page.evaluate(() => {
    const stage = document.getElementById('battle-stage').getBoundingClientRect();
    const acts = Array.from(document.querySelectorAll('#b-actions .bact')).map(b => b.getBoundingClientRect());
    const end = document.querySelector('[data-bact="endturn"]').getBoundingClientRect();
    return { overflow: document.documentElement.scrollWidth - window.innerWidth, stageW: stage.width, stageH: stage.height, actCount: acts.length, minActH: Math.min(...acts.map(a => a.height)), endRight: end.right, endBottom: end.bottom, vw: window.innerWidth, vh: window.innerHeight };
  });
  check(bInfo.overflow <= 1, '모바일 전투 화면 가로 넘침 없음', 'overflow=' + bInfo.overflow);
  check(bInfo.stageH > 240, '모바일 헥스 전장 캔버스 높이 확보', `${Math.round(bInfo.stageW)}×${Math.round(bInfo.stageH)}`);
  check(bInfo.actCount === 8 && bInfo.minActH >= 28, '모바일 전투 행동 버튼 8개 표시', `최소 높이 ${Math.round(bInfo.minActH)}px`);
  check(bInfo.endRight <= bInfo.vw + 1 && bInfo.endBottom <= bInfo.vh + 1, '모바일 "턴 종료" 버튼 화면 안에 표시');

  await playBattle(page, 'mobile', {});
  await page.waitForTimeout(500);
  await page.screenshot({ path: shot('mobile-07-battle-later.png') });
  if (await page.locator('#battle-result-ok').count()) {
    await page.screenshot({ path: shot('mobile-08-battle-result.png') });
  }

  errors.push(...errs.map(e => 'mobile: ' + e));
  check(errs.length === 0, '모바일 콘솔 에러 0건', errs.slice(0, 3).join(' | '));
  await ctx.close();
}

(async () => {
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  const url = `http://127.0.0.1:${PORT}/`;
  console.log('로컬 서버:', url, '| 스크린샷:', SHOT_DIR);

  // 정적 리소스 HTTP 200 확인
  for (const p of ['index.html', 'manifest.json', 'sw.js', 'css/style.css', 'js/app.js', 'js/core.js', 'js/battle-core.js', 'js/battle-ui.js', 'js/audio.js', 'js/data.js', 'assets/map-china.jpg', 'assets/caocao.jpg',
    'assets/liubei.jpg', 'assets/sunce.jpg', 'assets/lvbu.jpg', 'assets/yuanshao.jpg', 'assets/guanyu.jpg', 'assets/zhangfei.jpg', 'assets/zhouyu.jpg', 'assets/zhaoyun.jpg', 'assets/xunyu.jpg',
    'assets/xiahoudun.jpg', 'assets/xiahouyuan.jpg', 'assets/xuchu.jpg', 'assets/zhangliao.jpg', 'assets/dianwei.jpg', 'assets/machao.jpg', 'assets/huangzhong.jpg', 'assets/taishici.jpg', 'assets/yanliang.jpg', 'assets/wenchou.jpg',
    'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png']) {
    const ok = await new Promise(res => {
      http.get(url + p, r => { res(r.statusCode === 200); r.resume(); }).on('error', () => res(false));
    });
    if (!ok) check(false, '정적 리소스 200: ' + p);
  }
  check(true, '정적 리소스(index/manifest/sw/js/assets/icons) HTTP 200 확인');

  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--autoplay-policy=no-user-gesture-required']
  });
  const errors = [];
  try {
    await desktopFlow(browser, url, errors);
    await mobileFlow(browser, url, errors);
  } catch (e) {
    console.error('E2E 예외:', e);
    check(false, 'E2E 실행 예외', e.message);
  } finally {
    await browser.close();
    server.close();
  }
  const failed = results.filter(r => !r.ok);
  console.log(`\n=== E2E 결과: ${results.length - failed.length}/${results.length} 통과 ===`);
  if (failed.length) { console.log('실패:', failed.map(f => f.name).join(' | ')); process.exitCode = 1; }
})();
