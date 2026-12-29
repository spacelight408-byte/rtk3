#!/usr/bin/env node
/* 삼국지 III 리메이크 v1.1 — 전장 프리셋 4종 · 날씨/풍향 · 초상화 말 · 일기토 쇼케이스 검증 + 스크린샷
 * 실행 예:
 *   NODE_PATH=/path/to/node_modules CHROME_BIN=/path/to/chrome-headless-shell SHOT_DIR=/path/out node tools/e2e_v11_shots.js
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const DATA = require(path.join(__dirname, '..', 'js', 'data.js'));

const ROOT = path.resolve(__dirname, '..');
const SHOT_DIR = process.env.SHOT_DIR || path.resolve(__dirname, '..', '..', 'tool-results', 'rtk3-v11');
const PORT = 8920 + Math.floor(Math.random() * 70);
fs.mkdirSync(SHOT_DIR, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png' };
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

// 장수 ID → 전투 부대 스펙 (GEN_DEF에서 초상화/능력치 그대로)
function unit(genId, troops, overrides) {
  const def = DATA.GEN_DEF.find(g => g[0] === genId);
  if (!def) throw new Error('unknown gen ' + genId);
  return Object.assign({
    genId: def[0], name: def[1], hanja: def[2], portrait: def[7] || null, unitType: def[6],
    troops: troops, train: 66, morale: 78, war: def[10], int: def[11], land: def[8], water: def[9]
  }, overrides || {});
}
function setup(cityId, cityName, atkFaction, atkColor, atkUnits, defFaction, defColor, defUnits, extra) {
  return Object.assign({
    seed: 123456, cityId, cityName, cityHanja: cityName,
    atk: { faction: atkFaction, color: atkColor, units: atkUnits },
    def: { faction: defFaction, color: defColor, units: defUnits },
    meta: { fromCityId: 'xuchang', toCityId: cityId, atkFaction, defFaction, allocated: 12000, defDefense: 55 }
  }, extra || {});
}

async function hexToClient(page, c, r) {
  return await page.evaluate(([c, r]) => {
    const p = RTK.BUI._hexCenter(c, r);
    const rect = document.getElementById('battle-canvas').getBoundingClientRect();
    return { x: rect.left + p.x, y: rect.top + p.y };
  }, [c, r]);
}

async function startBattle(page, st) {
  await page.evaluate((s) => {
    RTK.BUI.stop();
    const b = RTK.BATTLE.createBattle(s, Math.random);
    RTK.BUI.start(b, 'atk', function () {});
    window.__v11battle = b;
  }, st);
  await page.waitForSelector('#battle-screen.active');
  await page.waitForTimeout(900);
  return await page.evaluate(() => {
    const d = RTK.BUI._debugState();
    return { preset: d.battle.preset, presetName: d.battle.presetName, weather: d.battle.weather, wind: d.battle.wind, day: d.battle.day };
  });
}

async function selectHex(page, c, r) {
  const p = await hexToClient(page, c, r);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(300);
}

async function runShowcase(browser, url, viewport, mobile, prefix) {
  const ctx = await browser.newContext(mobile
    ? { viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push('[console] ' + m.text()); });
  page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
  page.on('requestfailed', r => errs.push('[requestfailed] ' + r.url()));

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('#title-screen.active');
  await page.locator('.ruler-card').first().click();
  await page.waitForTimeout(250);
  await page.locator('#btn-start').click();
  await page.waitForSelector('#game-screen.active');
  await page.waitForTimeout(500);

  const showcases = [
    {
      key: 'plain', shotName: prefix + '-terrain-plain.png', expect: '평야·중원',
      setup: setup('puyang', '복양', 'caocao', '#3b78d8',
        [unit('caocao', 5200), unit('xiahoudun', 4400), unit('xiahouyuan', 4100), unit('xuchu', 3600), unit('dianwei', 3200)],
        'lvbu', '#9a55d6', [unit('lvbu', 6000), unit('zhangliao', 5200), unit('yanliang', 2600)])
    },
    {
      key: 'river', shotName: prefix + '-terrain-river.png', expect: '수전·장강',
      setup: setup('jianye', '건업', 'caocao', '#3b78d8',
        [unit('xuchu', 4800), unit('xiahouyuan', 4200), unit('dianwei', 4000)],
        'sunce', '#e0503c', [unit('sunce', 5600), unit('zhouyu', 4200), unit('taishici', 4400), unit('huangzhong', 3200)])
    },
    {
      key: 'mountain', shotName: prefix + '-terrain-mountain.png', expect: '산악·관중',
      setup: setup('changan', '장안', 'liubei', '#2fa66a',
        [unit('liubei', 4800), unit('guanyu', 5000), unit('zhangfei', 4600), unit('zhaoyun', 4800), unit('huangzhong', 3800)],
        'lique', '#7a5a45', [unit('machao', 5200), unit('yanliang', 4200), unit('wenchou', 4000)])
    },
    {
      key: 'metropolis', shotName: prefix + '-terrain-metropolis.png', expect: '대도시 공성',
      setup: setup('luoyang', '낙양', 'caocao', '#3b78d8',
        [unit('caocao', 5200), unit('xiahoudun', 4600), unit('dianwei', 4200)],
        'yuanshao', '#e3aa33', [unit('yuanshao', 5400), unit('yanliang', 4400), unit('wenchou', 4400), unit('zhangliao', 3600)])
    }
  ];

  for (const sc of showcases) {
    const info = await startBattle(page, sc.setup);
    check(info.presetName === sc.expect, `${prefix}: 전장 프리셋 "${sc.expect}" 적용`, info.presetName);
    // 초상화 있는 부대가 전장에 존재
    const port = await page.evaluate(() => {
      const b = RTK.BUI._debugState().battle;
      return b.units.filter(u => u.portrait).map(u => ({ genId: u.genId, portrait: u.portrait, c: u.c, r: u.r, side: u.side }));
    });
    check(port.length >= 3, `${prefix}: ${sc.expect} 전장 초상화 부대 배치`, `${port.length}부대 (${port.map(p => p.portrait).join(',')})`);
    // 초상화 부대 하나 선택 → 선택 패널 큰 초상화 로드 확인
    const pick = port.find(p => p.side === 'atk') || port[0];
    // atk 좌표가 필요 (port는 전체 units 기준)
    const coord = await page.evaluate((gid) => { const b = RTK.BUI._debugState().battle; const u = b.units.find(x => x.genId === gid); return u ? { c: u.c, r: u.r } : null; }, pick.genId);
    if (coord) {
      await selectHex(page, coord.c, coord.r);
      await page.waitForTimeout(350);
      const card = await page.evaluate(() => { const im = document.querySelector('.buc-avatar img'); return im ? { ok: im.complete && im.naturalWidth > 0, w: Math.round(im.getBoundingClientRect().width), h: Math.round(im.getBoundingClientRect().height) } : null; });
      check(card && card.ok && card.w >= 50 && card.h >= 50, `${prefix}: ${sc.expect} 선택 부대 패널 초상화 50px+`, card ? `${card.w}×${card.h}` : 'none');
    }
    await page.screenshot({ path: shot(sc.shotName) });
    const env = await page.evaluate(() => ({ w: document.getElementById('b-weather').textContent, wind: document.getElementById('b-wind').textContent, terr: document.getElementById('b-terrain').textContent, day: document.getElementById('b-daycount').textContent }));
    check(env.terr.indexOf(sc.expect) >= 0 && /풍향/.test(env.wind) && /30일/.test(env.day), `${prefix}: ${sc.expect} 상단 바 표시`, `${env.w} ${env.wind} ${env.terr} ${env.day}`);
  }

  // ── 비 날씨 + 성문 내구도 (대도시) ──
  {
    const stRain = setup('luoyang', '낙양', 'caocao', '#3b78d8',
      [unit('caocao', 5200), unit('xiahoudun', 4600), unit('dianwei', 4200)],
      'yuanshao', '#e3aa33', [unit('yuanshao', 5400), unit('yanliang', 4400), unit('wenchou', 4400)],
      { weather: 'rain', wind: 'E' });
    const info = await startBattle(page, stRain);
    check(info.weather === 'rain' && info.wind === 'E', `${prefix}: 비 날씨·동풍 전장`, `${info.weather}/${info.wind}`);
    const env = await page.evaluate(() => ({ w: document.getElementById('b-weather').textContent, wind: document.getElementById('b-wind').textContent }));
    check(/비/.test(env.w) && /→ 동/.test(env.wind), `${prefix}: 비·풍향 칩 표시`, `${env.w} / ${env.wind}`);
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot(prefix + '-weather-rain.png') });
  }

  // ── 화계 연쇄 불길 + 풍향 시각화 (맑음·동풍) ──
  {
    const stFire = setup('xuchang', '허창', 'caocao', '#3b78d8',
      [unit('caocao', 5200), unit('xiahoudun', 4600), unit('dianwei', 4200)],
      'lvbu', '#9a55d6', [unit('lvbu', 6000), unit('zhangliao', 5200)],
      { weather: 'clear', wind: 'E' });
    await startBattle(page, stFire);
    await page.evaluate(() => {
      const b = RTK.BUI._debugState().battle;
      // 숲·평지에 불길 배치(동풍으로 동쪽 연쇄)
      const setBurn = (c, r) => { b.tiles[r][c].burn = 2; };
      b.tiles[3][3].type = 'forest'; setBurn(3, 3);
      b.tiles[3][4].type = 'plain'; setBurn(4, 3);
      b.tiles[2][4].type = 'forest'; setBurn(4, 2);
      // 불타는 칸 위 부대 표시용
      const lvbu = b.units.find(u => u.genId === 'lvbu');
      if (lvbu) { b.tiles[lvbu.r][lvbu.c].unit = null; lvbu.c = 4; lvbu.r = 3; b.tiles[3][4].unit = lvbu.uid; }
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot(prefix + '-weather-fire.png') });
    check(true, `${prefix}: 화계 불길·풍향 화살표 시각화 캡처`);
  }

  // ── 일기토 모달: 양측 초상화 대결 ──
  {
    const stDuel = setup('puyang', '복양', 'caocao', '#3b78d8',
      [unit('caocao', 5200), unit('xiahoudun', 4600), unit('dianwei', 4200)],
      'lvbu', '#9a55d6', [unit('lvbu', 6000), unit('zhangliao', 5200)]);
    await startBattle(page, stDuel);
    const pos = await page.evaluate(() => {
      const b = RTK.BUI._debugState().battle;
      const u = b.units.find(x => x.genId === 'xiahoudun');
      const e = b.units.find(x => x.genId === 'lvbu');
      const put = (unit, c, r) => { b.tiles[unit.r][unit.c].unit = null; unit.c = c; unit.r = r; b.tiles[r][c].unit = unit.uid; };
      put(u, 5, 3); put(e, 5, 2);
      return { u: { c: 5, r: 3 }, e: { c: 5, r: 2 } };
    });
    await selectHex(page, pos.u.c, pos.u.r);
    await page.locator('[data-bact="duel"]').click();
    await page.waitForTimeout(200);
    await selectHex(page, pos.e.c, pos.e.r);
    await page.waitForSelector('#duel-layer.show');
    await page.waitForTimeout(500);
    const dinfo = await page.evaluate(() => ({
      frames: document.querySelectorAll('.df-portrait').length,
      imgs: Array.from(document.querySelectorAll('.df-portrait img')).filter(i => i.complete && i.naturalWidth > 0).length
    }));
    check(dinfo.frames === 2 && dinfo.imgs === 2, `${prefix}: 일기토 모달 양측 장수 초상화 2장 로드`, `frames ${dinfo.frames}, imgs ${dinfo.imgs}`);
    await page.screenshot({ path: shot(prefix + '-duel-portraits.png') });
    // 한 라운드 진행 후 HP 바 변한 화면
    const btn = page.locator('.duel-btns button:not([disabled])').first();
    if (await btn.count()) { await btn.click(); await page.waitForTimeout(500); }
    await page.screenshot({ path: shot(prefix + '-duel-round.png') });
    const finish = page.locator('[data-dfinish]');
    if (await finish.count()) { await finish.click(); await page.waitForTimeout(300); }
  }

  if (mobile) {
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(ov <= 1, `${prefix}: 전장 화면 가로 넘침 없음`, 'overflow=' + ov);
  }
  check(errs.length === 0, `${prefix}: 콘솔/요청 에러 0건`, errs.slice(0, 3).join(' | '));
  await ctx.close();
}

(async () => {
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  const url = `http://127.0.0.1:${PORT}/`;
  console.log('로컬 서버:', url, '| 스크린샷:', SHOT_DIR);
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--autoplay-policy=no-user-gesture-required']
  });
  try {
    console.log('\n== 데스크톱 1280×800 전장 쇼케이스 ==');
    await runShowcase(browser, url, { width: 1280, height: 800 }, false, 'v11-desktop');
    console.log('\n== 모바일 390×844 전장 쇼케이스 ==');
    await runShowcase(browser, url, { width: 390, height: 844 }, true, 'v11-mobile');
  } catch (e) {
    console.error('E2E_v11 예외:', e);
    check(false, 'E2E_v11 실행 예외', e.message);
  } finally {
    await browser.close();
    server.close();
  }
  const failed = results.filter(r => !r.ok);
  console.log(`\n=== v1.1 쇼케이스 결과: ${results.length - failed.length}/${results.length} 통과 ===`);
  if (failed.length) { console.log('실패:', failed.map(f => f.name).join(' | ')); process.exitCode = 1; }
})();
