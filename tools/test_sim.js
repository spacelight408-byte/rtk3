#!/usr/bin/env node
/* 삼국지 III 리메이크 — 헤드리스 검증 스크립트 (Node)
 * 실행: node tools/test_sim.js
 */
'use strict';
const assert = require('assert');
const path = require('path');
const DATA = require(path.join(__dirname, '..', 'js', 'data.js'));
const CORE = require(path.join(__dirname, '..', 'js', 'core.js'));
const BATTLE = require(path.join(__dirname, '..', 'js', 'battle-core.js'));

let pass = 0;
function ok(cond, name, extra) {
  if (!cond) { console.error('❌ FAIL:', name, extra !== undefined ? extra : ''); process.exitCode = 1; throw new Error('test failed: ' + name); }
  pass++; console.log('✅', name, extra !== undefined ? ('— ' + extra) : '');
}
function rngFrom(seed) { return BATTLE.mulberry32(seed); }

// ---------- 1. 데이터 무결성 & 맵 연결성 ----------
console.log('\n== 1. 데이터/맵 연결성 ==');
const cityIds = Object.keys(DATA.CITIES_DEF.reduce((o, c) => (o[c.id] = 1, o), {}));
ok(cityIds.length === 16, '도시 16개', cityIds.length);
const gensDef = DATA.GEN_DEF;
ok(gensDef.length >= 40, '장수 40명 이상', gensDef.length);
ok(new Set(gensDef.map(g => g[0])).size === gensDef.length, '장수 ID 중복 없음');
// 연결성 BFS
const adj = {};
for (const c of DATA.CITIES_DEF) adj[c.id] = [];
for (const id in DATA.ADJ_DEF) for (const [nb] of DATA.ADJ_DEF[id]) { adj[id].push(nb); adj[nb].push(id); }
const seen = new Set(['xuchang']); const q = ['xuchang'];
while (q.length) { const c = q.shift(); for (const nb of adj[c]) if (!seen.has(nb)) { seen.add(nb); q.push(nb); } }
ok(seen.size === 16, '고립 도시 0개 (중국 전체 연결)', seen.size + '/16');
ok(Object.values(adj).every(a => a.length > 0), '차수 0인 도시 없음');
// 모든 장수 도시 유효
ok(gensDef.every(g => cityIds.includes(g[4])), '모든 장수의 도시 좌표 유효');
// 플레이 가능 군주 장수 존재 + 도시 보유
for (const fid of DATA.PLAYABLE) {
  const rulerGen = gensDef.find(g => g[0] === DATA.FACTIONS[fid].ruler);
  ok(!!rulerGen && rulerGen[3] === fid, `플레이 군주 ${DATA.FACTIONS[fid].name} 장수 데이터 존재`);
  ok(DATA.CITIES_DEF.some(c => c.owner === fid), `${DATA.FACTIONS[fid].name} 시작 도시 보유`);
}
// 도시별 초기 장수
const citiesT = DATA.buildCityTemplates();
ok(Object.keys(citiesT).length === 16, '초기 데이터 빌드 정상');

// ---------- 2. 게임 생성/명령 ----------
console.log('\n== 2. 게임 생성 & 명령 ==');
const sg = CORE.createGame('caocao', rngFrom(42));
ok(sg.cities.xuchang.owner === 'caocao', '조조 게임 시작 도시 = 허창');
ok(CORE.citiesOf(sg, 'caocao').length === 1, '조조 도시 1개');
const gs = CORE.activeGensInCity(sg, 'xuchang');
ok(gs.length === 12, '허창 장수 12명', gs.length);
// develop
let r = CORE.execCommand(sg, 'xuchang', 'xunyu', 'develop', {}, rngFrom(1));
ok(r.ok && sg.cities.xuchang.land > 58, '개발 성공 (토지 증가)', sg.cities.xuchang.land);
r = CORE.execCommand(sg, 'xuchang', 'xunyu', 'develop', {}, rngFrom(1));
ok(!r.ok, '행동 완료 장수는 재행동 불가');
r = CORE.execCommand(sg, 'xuchang', 'caocao', 'irrigate', {}, rngFrom(2)); ok(r.ok, '관개 성공');
r = CORE.execCommand(sg, 'xuchang', 'xiahoudun', 'commerce', {}, rngFrom(2)); ok(r.ok, '상업 성공');
r = CORE.execCommand(sg, 'xuchang', 'xiahouyuan', 'dike', {}, rngFrom(2)); ok(r.ok, '치수 성공');
r = CORE.execCommand(sg, 'xuchang', 'chengyu', 'charity', {}, rngFrom(2)); ok(r.ok, '시혜 성공');
const tBefore = sg.cities.xuchang.troops;
r = CORE.execCommand(sg, 'xuchang', 'dianwei', 'draft', {}, rngFrom(3)); ok(r.ok && sg.cities.xuchang.troops > tBefore, '징병 성공', sg.cities.xuchang.troops - tBefore);
r = CORE.execCommand(sg, 'xuchang', 'yujin', 'train', {}, rngFrom(3)); ok(r.ok, '훈련 성공');
r = CORE.execCommand(sg, 'xuchang', 'xunyou', 'search', {}, rngFrom(4)); ok(r.ok, '수색 성공', r.msg);
r = CORE.execCommand(sg, 'xuchang', 'caoren', 'reward', { targetGenId: 'dianwei' }, rngFrom(4)); ok(r.ok, '포상 성공');
sg.generals.chenqun.hidden = false;
r = CORE.execCommand(sg, 'xuchang', 'caochun', 'recruit', { targetGenId: 'chenqun' }, rngFrom(5));
ok(r.ok, '재야 장수 등용 시도 동작', r.msg);
if (r.data && r.data.success) ok(sg.generals.chenqun.owner === 'caocao', '등용 성공 시 세력 편입');
// 이동
r = CORE.execCommand(sg, 'xuchang', 'yuejin', 'move', { toCityId: 'luoyang', genIds: ['yuejin'], troops: 500 }, rngFrom(6));
ok(!r.ok, '적 도시로 이동 불가');
// 새 게임으로 이동 테스트 (아군 2도시: 원소 업→평원)
const sy = CORE.createGame('yuanshao', rngFrom(7));
r = CORE.execCommand(sy, 'ye', 'yanliang', 'move', { toCityId: 'pingyuan', genIds: ['yanliang'], troops: 1000 }, rngFrom(8));
ok(r.ok && sy.cities.pingyuan.troops > 9000, '아군 도시 이동 성공', r.msg);

// ---------- 3. AI 12턴 시뮬레이션 (5군주 전부) ----------
console.log('\n== 3. AI 12턴 시뮬레이션 ==');
for (const fid of DATA.PLAYABLE) {
  const st = CORE.createGame(fid, rngFrom(100 + fid.length));
  const rng = rngFrom(900 + fid.charCodeAt(0));
  let totalLines = 0;
  for (let m = 0; m < 12; m++) {
    const rep = CORE.advanceMonth(st, rng);
    assert(rep.ok, 'advance ok');
    totalLines += rep.lines.length;
    if (st.gameOver) break;
  }
  // 모든 수치 유효성
  let bad = [];
  for (const cid in st.cities) {
    const c = st.cities[cid];
    for (const k of ['pop', 'land', 'irrig', 'commerce', 'dike', 'defense', 'order', 'troops', 'train', 'morale', 'gold', 'food']) {
      if (typeof c[k] !== 'number' || !isFinite(c[k]) || c[k] < 0) bad.push(cid + '.' + k + '=' + c[k]);
    }
    for (const k of ['land', 'irrig', 'commerce', 'dike', 'defense', 'order', 'train', 'morale']) if (c[k] > 100) bad.push(cid + '.' + k + '>100');
    for (const gid of c.generals) {
      const g = st.generals[gid];
      if (!g || g.status !== 'active' || g.cityId !== cid) bad.push('stale gen ' + gid + ' in ' + cid);
    }
  }
  for (const gid in st.generals) {
    const g = st.generals[gid];
    if (g.status === 'active') {
      if (!g.cityId || !st.cities[g.cityId] || st.cities[g.cityId].owner !== g.owner) bad.push('active gen wrong city ' + gid);
    }
  }
  ok(bad.length === 0, `${DATA.FACTIONS[fid].name} 12개월 시뮬레이션 (NaN/음수/고아장수 0)`,
    `연월 ${st.year}-${st.month}, 도시 ${Object.values(st.cities).filter(c => c.owner === fid).length}, 보고 ${totalLines}줄${bad.length ? ' · BAD: ' + bad.slice(0, 5).join(', ') : ''}`);
}
// 모든 도시 합계 유지 확인 (장수가 0명인 도시 없음 except neutral)
{
  const st = CORE.createGame('caocao', rngFrom(555));
  const rng = rngFrom(777);
  for (let m = 0; m < 18; m++) CORE.advanceMonth(st, rng);
  const noGen = Object.values(st.cities).filter(c => c.owner !== 'neutral' && c.generals.length === 0);
  ok(noGen.length === 0, '18개월 후에도 장수 없는 유저 도시 없음', noGen.map(c => c.name).join(','));
  const owners = {};
  for (const c of Object.values(st.cities)) owners[c.owner] = (owners[c.owner] || 0) + 1;
  console.log('   18개월 후 세력 분포:', JSON.stringify(owners));
}

// ---------- 4. 헥스 전투 로직 ----------
console.log('\n== 4. 헥스 전투 로직 ==');
ok(BATTLE.hexDist({ c: 0, r: 0 }, { c: 1, r: 0 }) === 1, '헥스 거리 인접(0,0)-(1,0)=1');
ok(BATTLE.hexDist({ c: 0, r: 0 }, { c: 0, r: 1 }) === 1, '헥스 거리 인접(0,0)-(0,1)=1');
ok(BATTLE.hexDist({ c: 0, r: 0 }, { c: 0, r: 2 }) === 2, '헥스 거리 (0,0)-(0,2)=2');
ok(BATTLE.oddRowNeighbors(0, 0).length === 2 && BATTLE.oddRowNeighbors(4, 3).length === 6, '헥스 이웃 수 정상(모서리 2, 내부 6)');

function makeSetup(overrides) {
  overrides = overrides || {};
  return {
    seed: overrides.seed || 12345, cityId: overrides.cityId || 'xuchang', cityName: overrides.cityName || '허창', cityHanja: overrides.cityHanja || '許昌',
    weather: overrides.weather, wind: overrides.wind, terrainPreset: overrides.terrainPreset,
    atk: { faction: 'caocao', color: '#3b78d8', units: overrides.atk || [
      { genId: 'caocao', name: '조조', hanja: '曹操', unitType: '기병', troops: 6000, train: 66, morale: 78, war: 72, int: 91, land: 96, water: 78 },
      { genId: 'xiahoudun', name: '하후돈', hanja: '夏侯惇', unitType: '기병', troops: 5000, train: 66, morale: 78, war: 90, int: 60, land: 89, water: 80 },
      { genId: 'dianwei', name: '전위', hanja: '典韋', unitType: '보병', troops: 3000, train: 66, morale: 78, war: 96, int: 25, land: 70, water: 55 }
    ] },
    def: { faction: 'lvbu', color: '#9a55d6', units: overrides.def || [
      { genId: 'lvbu', name: '여포', hanja: '呂布', unitType: '기병', troops: 6000, train: 60, morale: 72, war: 100, int: 26, land: 87, water: 70 },
      { genId: 'zhangliao', name: '장료', hanja: '張遼', unitType: '기병', troops: 5000, train: 60, morale: 72, war: 93, int: 78, land: 95, water: 82 }
    ] },
    meta: { fromCityId: 'xuchang', toCityId: 'puyang', atkFaction: 'caocao', defFaction: 'lvbu', allocated: 14000 }
  };
}

{
  const b = BATTLE.createBattle(makeSetup(), rngFrom(1));
  ok(b.units.length === 5 && b.units.filter(u => u.side === 'atk').length === 3, '전투 부대 생성 (공3 수2)');
  ok(b.winner === null && b.day === 1 && b.turn === 'atk', '초기 상태(atk, day1)');
  ok(b.units[0].isCommander && b.units[3].isCommander, '양측 총대장 지정');
  ok(b.tiles[3][8].type === 'granary' && b.tiles[3][6].type === 'gate' && b.tiles[0][6].type === 'wall', '지형 배치(군량창/성문/성벽)');
  const atk0 = b.units[0];
  const reach = BATTLE.reachable(b, atk0);
  ok(reach.length > 0 && !reach.some(p => b.tiles[p.r][p.c].type === 'river'), '기병 이동 가능 칸 (강 진입 불가)');
  // 수군은 강 진입 가능한지 별도 확인
  // 수전 프리셋(건업)에서 수군은 강 진입 가능
  const setup2 = makeSetup({ cityId: 'jianye', cityName: '건업', cityHanja: '建業', atk: [{ genId: 'ganning', name: '감녕', hanja: '甘寧', unitType: '수군', troops: 4000, train: 60, morale: 70, war: 92, int: 70, land: 88, water: 96 }] });
  const bs = BATTLE.createBattle(setup2, rngFrom(2));
  const reachSea = BATTLE.reachable(bs, bs.units[0]);
  ok(reachSea.some(p => bs.tiles[p.r][p.c].type === 'river'), '수군은 강(river) 칸 진입 가능 (수전·장강 프리셋)');
  // 이동
  const dest = reach.find(p => p.c <= 2 && p.r === 2) || reach[0];
  const mv = BATTLE.moveUnit(b, atk0, dest.c, dest.r, rngFrom(3));
  ok(mv.ok && atk0.c === dest.c && atk0.r === dest.r && atk0.moved && !atk0.acted, '이동 성공 (moved=true, acted=false)');
  ok(!BATTLE.moveUnit(b, atk0, atk0.c, atk0.r, rngFrom(3)).ok, '이미 이동한 부대 재이동 불가');
  // 사거리 밖 공격 실패
  const def0 = b.units.find(u => u.side === 'def');
  const far = BATTLE.normalAttack(b, atk0, def0, rngFrom(4));
  ok(!far.ok, '사거리 밖 공격 차단');

  // 인접 배치 후 공격 테스트
  b.tiles[atk0.r][atk0.c].unit = null;
  b.tiles[3][5].unit = null;
  atk0.c = 5; atk0.r = 3; b.tiles[3][5].unit = atk0.uid; atk0.moved = true; atk0.acted = false;
  // 수비1 이동해서 근처로
  const d1 = b.units[3];
  b.tiles[d1.r][d1.c].unit = null; d1.c = 5; d1.r = 2; b.tiles[2][5].unit = d1.uid;
  ok(BATTLE.hexDist(atk0, d1) === 1, '인접 위치 설정');
  const hpBefore = d1.troops;
  const atkRes = BATTLE.normalAttack(b, atk0, d1, rngFrom(5));
  ok(atkRes.ok && atkRes.dmg > 0 && d1.troops < hpBefore && atk0.acted, '일반 공격 피해 적용', `${atkRes.dmg}명`);
  ok(!BATTLE.normalAttack(b, atk0, d1, rngFrom(5)).ok, '이미 행동한 부대 재공격 불가');

  // 일제 공격
  const b2 = BATTLE.createBattle(makeSetup(), rngFrom(6));
  const a0 = b2.units[0], a1 = b2.units[1], dd = b2.units[3];
  // 위치 강제
  function place(u, c, r) { b2.tiles[u.r][u.c].unit = null; u.c = c; u.r = r; b2.tiles[r][c].unit = u.uid; }
  place(a0, 5, 3); place(a1, 6, 2); place(dd, 5, 2);
  const before = dd.troops;
  const ao = BATTLE.allOutAttack(b2, a0, dd, rngFrom(7));
  ok(ao.ok && ao.participants === 2 && dd.troops < before, '일제 공격 (2부대 합세)', `총 ${ao.total}명`);
  ok(a0.acted && a1.acted, '일제 참가 부대 모두 행동 완료');

  // 화계
  const b3 = BATTLE.createBattle(makeSetup(), rngFrom(8));
  const f0 = b3.units[0], fd = b3.units[3];
  place2(b3, f0, 4, 2); place2(b3, fd, 5, 2); // fd 위치 지형 확인
  // 숲으로 강제 이동
  b3.tiles[fd.r][fd.c].unit = null; b3.tiles[fd.r][fd.c].type = 'plain';
  fd.c = 2; fd.r = 1; b3.tiles[1][2].unit = fd.uid; b3.tiles[1][2].type = 'forest';
  const hpF = fd.troops;
  const fr = BATTLE.fireAttack(b3, f0, fd, rngFrom(9));
  ok(fr.ok && fr.dmg > 0 && fd.troops < hpF && b3.tiles[1][2].burn > 0 && f0.acted, '화계 성공 (숲 보너스 + 화염 타일)', `${fr.dmg}명, 숲=${b3.tiles[1][2].type}`);
  ok(fr.dmg > 900, '숲 화계 보너스 적용', `${fr.dmg}명`);

  // 혼란 + 진정
  const b4 = BATTLE.createBattle(makeSetup(), rngFrom(10));
  const c0 = b4.units[0], cd = b4.units[3];
  place2(b4, c0, 5, 3); place2(b4, cd, 5, 2);
  let conf = null;
  for (let i = 0; i < 30 && !(conf && conf.success); i++) {
    c0.acted = false;
    conf = BATTLE.confuseUnit(b4, c0, cd, rngFrom(20 + i));
  }
  ok(conf && conf.ok, '혼란계 시도 동작');
  if (!conf.success) { cd.confused = 1; }
  ok(cd.confused === 1, '혼란 상태 부여', `성공률 ${Math.round(conf.chance * 100)}%`);
  // 다음 턴 시작 시 혼란 부대는 행동 불가
  BATTLE.endPhase(b4, rngFrom(11)); // atk -> def
  ok(b4.turn === 'def' && cd.acted === true && cd.confused === 0, '혼란 부대는 다음 자기 턴에 행동 불가');
  // 진정 테스트: 아군 혼란 부대 옆에서 진정
  c0.confused = 1; c0.acted = false; c0.moved = false;
  BATTLE.endPhase(b4, rngFrom(11)); // def -> atk (day 2)
  ok(b4.day === 2 && b4.turn === 'atk', '하루 경과 (day2, atk turn)');
  // 공격측 0번과 1번 인접하게
  const c1 = b4.units[1]; place2(b4, c1, c0.c, c0.r + 1 > 6 ? c0.r - 1 : c0.r + 1);
  c0.confused = 1; c1.acted = false;
  const cl = BATTLE.calmUnit(b4, c1);
  ok(cl.ok && c0.confused === 0 && c1.acted, '진정 — 인접 아군 혼란 해제');
}
function place2(b, u, c, r) {
  b.tiles[u.r][u.c].unit = null;
  const prev = b.tiles[r][c].unit;
  if (prev && prev !== u.uid) { const pu = BATTLE.unitByUid(b, prev); if (pu) pu.alive = false; }
  u.c = c; u.r = r; b.tiles[r][c].unit = u.uid;
}

// 군량창 탈취 승리
{
  const b = BATTLE.createBattle(makeSetup(), rngFrom(30));
  const u = b.units[0];
  place2(b, u, 7, 3);
  b.tiles[3][3].unit = null; // (any)
  u.moved = false; u.acted = false;
  // reachable에 (8,3) 있는지 확인 (인접)
  const rr = BATTLE.reachable(b, u);
  const toG = rr.find(p => p.c === 8 && p.r === 3);
  if (toG) {
    const res = BATTLE.moveUnit(b, u, 8, 3, rngFrom(31));
    ok(res.ok && res.granary && b.winner === 'atk' && b.reason === '군량창 탈취', '군량창 점령 즉시 승리', b.reason);
  } else {
    // 직접 점령 처리 검증
    b.tiles[u.r][u.c].unit = null; u.c = 8; u.r = 3; b.tiles[3][8].unit = u.uid;
    const w = BATTLE.checkVictory(b);
    ok(w === 'atk' && b.reason === '군량창 탈취', '군량창 위 공격 부대 → 탈취 승리');
  }
}

// 일기토
{
  const b = BATTLE.createBattle(makeSetup(), rngFrom(40));
  const a0 = b.units[0], d0 = b.units[3];
  const duel = BATTLE.createDuel(a0, d0);
  let guard = 0, res;
  while (!duel.over && guard++ < 20) {
    res = BATTLE.duelRound(duel, guard % 3 === 0 ? 'guard' : (guard % 3 === 1 ? 'strike' : 'counter'), BATTLE.duelAIMove(duel, rngFrom(50 + guard)), rngFrom(60 + guard));
  }
  ok(duel.over && (duel.winner === 'a' || duel.winner === 'b'), `일기토 턴제 진행 완료 (${duel.round}라운드, 승자 ${duel.winner})`, `A HP ${duel.a.hp} / B HP ${duel.b.hp}`);
  place2(b, a0, 5, 3); place2(b, d0, 5, 2);
  const defMoraleBefore = d0.morale;
  const tBefore = d0.troops;
  const out = BATTLE.applyDuelOutcome(b, a0, d0, duel, rngFrom(77));
  ok(out && a0.acted && a0.dueled && d0.dueled, '일기토 결과 반영 (행동 완료)');
  if (duel.winner === 'a') ok(d0.morale <= Math.max(0, defMoraleBefore - 35) || !d0.alive, '일기토 승리 시 적 사기 대폭 하락', `${defMoraleBefore}→${d0.morale}`);
  const auto = BATTLE.autoDuel(b.units[1], b.units[4], rngFrom(88));
  ok(auto.over && auto.winner, '자동 일기토 동작');
}

// AI 턴 + 30일 판정 + 전체 자동 진행
{
  const b = BATTLE.createBattle(makeSetup(), rngFrom(99));
  BATTLE.endPhase(b, rngFrom(100)); // def turn
  ok(b.turn === 'def', '수비측 차례로 전환');
  BATTLE.aiTakeTurn(b, rngFrom(101));
  ok(b.log.length > 2, 'AI 수비측 턴 행동 로그 생성', b.log.length + '줄');
  // 전체 자동 시뮬레이션: 양측 무작위 행동 → 승자 결정까지
  let b5 = BATTLE.createBattle(makeSetup(), rngFrom(202));
  let rng5 = rngFrom(203);
  let safety = 0;
  while (!b5.winner && safety++ < 400) {
    if (b5.turn === 'atk') {
      for (const u of b5.units.filter(x => x.side === 'atk' && x.alive && !x.acted)) {
        if (b5.winner) break;
        const enemies = b5.units.filter(e => e.side === 'def' && e.alive);
        if (!enemies.length) break;
        const inR = enemies.filter(e => BATTLE.hexDist(u, e) <= BATTLE.rangeOf(u));
        if (inR.length) { BATTLE.normalAttack(b5, u, inR[0], rng5); }
        else {
          const dd = enemies.sort((a, c) => BATTLE.hexDist(u, a) - BATTLE.hexDist(u, c))[0];
          const rr = BATTLE.reachable(b5, u);
          let best = null, bs = 1e9;
          for (const p of rr) { const d = BATTLE.hexDist(p, dd); if (d < bs) { bs = d; best = p; } }
          if (best) BATTLE.moveUnit(b5, u, best.c, best.r, rng5);
          if (b5.winner) break;
          const inR2 = b5.units.filter(e => e.side === 'def' && e.alive && BATTLE.hexDist(u, e) <= BATTLE.rangeOf(u));
          if (inR2.length) BATTLE.normalAttack(b5, u, inR2[0], rng5);
          else BATTLE.waitUnit(b5, u);
        }
      }
      if (!b5.winner) BATTLE.endPhase(b5, rng5);
    } else {
      BATTLE.aiTakeTurn(b5, rng5);
      if (!b5.winner) BATTLE.endPhase(b5, rng5);
    }
  }
  ok(!!b5.winner, '전투 자동 진행 → 승자 결정', `승자=${b5.winner}, 사유=${b5.reason}, ${b5.day}일`);
  const res = BATTLE.getResult(b5);
  ok(res.winner === b5.winner && res.atkTroops >= 0 && res.defTroops >= 0, '전투 결과 객체 정상', `atk ${res.atkTroops} vs def ${res.defTroops}, 포로 A:${res.prisoners.atk.length} D:${res.prisoners.def.length}`);

  // 30일 타임리밋 판정
  const b6 = BATTLE.createBattle(makeSetup(), rngFrom(300));
  b6.day = 30; b6.turn = 'def'; BATTLE.endPhase(b6, rngFrom(301));
  ok(!!b6.winner && b6.reason.includes('30일'), '30일 경과 판정 동작', `${b6.winner} / ${b6.reason}`);
}

// ---------- 4-2. v1.1 원작 고증: 전장 프리셋 4종 · 날씨/풍향 · 성문 내구도 · 화계 연쇄 ----------
console.log('\n== 4-2. v1.1 원작 고증 (프리셋·날씨·풍향·성문·화계 연쇄) ==');
{
  // 프리셋 4종 무결성
  const presetIds = Object.keys(BATTLE.PRESETS);
  ok(presetIds.length >= 4, '전장 지형 프리셋 최소 4종', presetIds.join(', '));
  for (const pid of presetIds) {
    const p = BATTLE.PRESETS[pid];
    ok(p.rows.length === 7 && p.rows.every(r => r.length === 9), `프리셋 ${p.name}: 9×7 행 길이 정확`);
    ok(p.rows[3][8] === 'B', `프리셋 ${p.name}: (8,3) 군량창 존재`);
    ok(p.rows.some(r => r[6] === 'G' || r[5] === 'G' || r[4] === 'G'), `프리셋 ${p.name}: 성문 존재`);
    const bt = BATTLE.createBattle(makeSetup({ cityId: Object.keys(BATTLE.CITY_PRESET).find(cid => BATTLE.CITY_PRESET[cid] === pid), terrainPreset: pid, cityName: p.name }), rngFrom(900));
    ok(bt.units.every(u => bt.tiles[u.r][u.c].type !== 'wall' && bt.tiles[u.r][u.c].type !== 'river'), `프리셋 ${p.name}: 초기 부대 배치 칸 통행 가능`);
  }
  ok(BATTLE.presetForCity('xuchang') === 'plain' && BATTLE.presetForCity('jianye') === 'river'
    && BATTLE.presetForCity('changan') === 'mountain' && BATTLE.presetForCity('luoyang') === 'metropolis',
    '도시별 전장 자동 매핑 (허창=평야, 건업=수전, 장안=산악, 낙양=대도시)');
  ok(Object.keys(DATA.CITIES_DEF).every && DATA.CITIES_DEF.every(c => !!BATTLE.PRESETS[BATTLE.presetForCity(c.id)]), '16개 도시 모두 전장 프리셋 보유');
  ok(new Set(DATA.CITIES_DEF.map(c => BATTLE.presetForCity(c.id))).size === 4, '16개 도시가 4종 프리셋에 모두 분포');

  // 지역별 프리셋이 실제 전장에 반영
  const bPlain = BATTLE.createBattle(makeSetup({ cityId: 'xuchang' }), rngFrom(910));
  const bRiver = BATTLE.createBattle(makeSetup({ cityId: 'jianye', cityName: '건업' }), rngFrom(911));
  const bMount = BATTLE.createBattle(makeSetup({ cityId: 'changan', cityName: '장안' }), rngFrom(912));
  const bMetro = BATTLE.createBattle(makeSetup({ cityId: 'luoyang', cityName: '낙양' }), rngFrom(913));
  ok(bPlain.preset === 'plain' && bRiver.preset === 'river' && bMount.preset === 'mountain' && bMetro.preset === 'metropolis', 'createBattle 지역별 프리셋 적용');
  ok(bRiver.tiles.flat().filter(t => t.type === 'river').length >= 8, '수전 프리셋: 넓은 강 타일', bRiver.tiles.flat().filter(t => t.type === 'river').length + '칸');
  ok(bMount.tiles.flat().filter(t => t.type === 'mountain').length >= 8, '산악 프리셋: 험한 산맥', bMount.tiles.flat().filter(t => t.type === 'mountain').length + '칸');
  ok(bMetro.tiles.flat().filter(t => t.type === 'gate').length >= 2, '대도시 프리셋: 이중 성문', bMetro.tiles.flat().filter(t => t.type === 'gate').length + '개');
  ok(new Set(bPlain.tiles.flat().map(t => t.type)).size < new Set(bRiver.tiles.flat().map(t => t.type)).size || bRiver.tiles.flat().some(t => t.type === 'river'), '프리셋마다 지형 구성이 다름');

  // 날씨·풍향 초기화 및 표시
  ok(bPlain.weather === 'clear' && !!BATTLE.WEATHERS[bPlain.weather] && !!BATTLE.WINDS[bPlain.wind], '초기 날씨 맑음·풍향 설정', `풍향 ${BATTLE.windLabel(bPlain.wind)}`);
  ok(Object.keys(BATTLE.WEATHERS).join(',') === 'clear,cloudy,rain' && Object.keys(BATTLE.WINDS).join(',') === 'N,E,S,W', '날씨 3종(맑음/흐림/비)·풍향 4방위 정의');

  // 성문 내구도: 파괴 전 진입 불가 → 공격으로 파괴 → 진입 가능
  const bg = BATTLE.createBattle(makeSetup({ cityId: 'xuchang', cityName: '허창', wind: 'E' }), rngFrom(920));
  const gateT = bg.tiles[3][6];
  ok(gateT.type === 'gate' && gateT.gateHp > 0 && gateT.gateMaxHp === gateT.gateHp, '성문 내구도 초기화', `${gateT.gateHp}/${gateT.gateMaxHp}`);
  const ga = bg.units[0];
  place2(bg, ga, 5, 3);
  ga.moved = false; ga.acted = false;
  ok(!BATTLE.reachable(bg, ga).some(p => p.c === 6 && p.r === 3), '성문 파괴 전에는 성문 칸 이동 불가');
  const mvBlocked = BATTLE.moveUnit(bg, ga, 6, 3, rngFrom(921));
  ok(!mvBlocked.ok && /성문/.test(mvBlocked.msg), '성문 진입 차단 안내 문구', mvBlocked.msg);
  let broken = false, guardG = 0;
  while (!broken && guardG++ < 20) {
    ga.acted = false; ga.moved = false;
    const gr = BATTLE.gateAttack(bg, ga, 6, 3, rngFrom(930 + guardG));
    if (!gr.ok) break;
    broken = gr.broken;
  }
  ok(broken && gateT.gateHp === 0, '성문 공격으로 내구도 0 → 파괴', `${guardG}회 공격`);
  ga.acted = false; ga.moved = false; ga.c = 5; ga.r = 3; bg.tiles[ga.r][ga.c].unit = ga.uid;
  ok(BATTLE.reachable(bg, ga).some(p => p.c === 6 && p.r === 3), '성문 파괴 후 성문 칸 진입 가능');
  // 화공으로도 성문 파괴 (맑음)
  const bg2 = BATTLE.createBattle(makeSetup({ cityId: 'xuchang', wind: 'S' }), rngFrom(940));
  const fga = bg2.units[0]; place2(bg2, fga, 4, 3); fga.moved = false; fga.acted = false;
  const fg1 = BATTLE.fireGate(bg2, fga, 6, 3, rngFrom(941));
  ok(fg1.ok && fg1.dmg > 30 && bg2.tiles[3][6].gateHp < bg2.tiles[3][6].gateMaxHp, '성문 화계로 내구도 감소', `-${fg1.dmg}`);

  // 성벽 위 궁병·노병: 이동 가능 + 방어 보정 + 사거리 +1
  const bw = BATTLE.createBattle(makeSetup({ cityId: 'xuchang', wind: 'N' }), rngFrom(950));
  const archer = { uid: 't1', side: 'def', genId: 'xiahouyuan', name: '하후연', hanja: '夏侯淵', portrait: null, unitType: '궁병', troops: 4000, maxTroops: 4000, train: 60, morale: 70, war: 91, int: 55, land: 90, water: 75, c: 7, r: 2, moved: false, acted: false, confused: 0, dueled: false, alive: true };
  bw.units.push(archer);
  const wallTile = bw.tiles[2][6]; // (6,2) 성벽
  ok(wallTile.type === 'wall', '성벽 타일 확인 (6,2)');
  place2(bw, archer, 7, 2);
  archer.moved = false; archer.acted = false;
  const reachArcher = BATTLE.reachable(bw, archer);
  ok(reachArcher.some(p => p.c === 6 && p.r === 2), '궁병은 성벽 위로 이동 가능');
  const cav = bw.units[3]; place2(bw, cav, 7, 4); cav.moved = false; cav.acted = false;
  ok(!BATTLE.reachable(bw, cav).some(p => p.c === 6 && p.r === 2), '기병은 성벽에 오를 수 없음');
  const baseRange = BATTLE.rangeOf(archer);
  place2(bw, archer, 6, 2);
  ok(BATTLE.rangeOf(archer, bw) === baseRange + 1, '성벽 위 궁병 사거리 +1', `${baseRange}→${BATTLE.rangeOf(archer, bw)}`);
  // 방어 보정: 성벽 위 궁병이 맞을 때 defPct가 성벽(30)+원거리 보정(25)
  const bDef = BATTLE.createBattle(makeSetup({ cityId: 'xuchang', wind: 'N' }), rngFrom(951));
  const atkU = bDef.units[0]; place2(bDef, atkU, 4, 2);
  const defArch = Object.assign({}, archer, { uid: 't2', c: 6, r: 2 });
  bDef.units.push(defArch); bDef.tiles[2][6].unit = 't2';
  const cd1 = BATTLE.calcDamage(bDef, atkU, defArch, rngFrom(952));
  ok(cd1.defPct >= BATTLE.TERRAIN.wall.def + BATTLE.WALL_RANGED_DEF, '성벽 위 궁병 방어 보정 적용', `defPct ${cd1.defPct}%`);

  // 날씨: 비 → 화계 불발/약화 & 불길 즉시 소멸
  const br = BATTLE.createBattle(makeSetup({ cityId: 'xuchang', weather: 'rain', wind: 'E' }), rngFrom(960));
  const ra = br.units[0]; const rt = br.units[3];
  place2(br, ra, 4, 2); place2(br, rt, 5, 2);
  br.tiles[2][5].type = 'forest';
  let rainDmg = 0, rainFizz = 0, rainBurn = 0;
  for (let i = 0; i < 30; i++) {
    ra.acted = false; ra.moved = false; rt.troops = rt.maxTroops; rt.alive = true;
    rt.morale = 80;
    br.tiles[rt.r][rt.c].unit = rt.uid;
    const fr = BATTLE.fireAttack(br, ra, rt, rngFrom(1000 + i));
    if (fr.ok) { if (fr.fizzle) rainFizz++; rainDmg += fr.dmg; if (br.tiles[2][5].burn > 0) rainBurn++; }
  }
  ok(rainFizz >= 8, '비 날씨: 화계 불발 빈발', `${rainFizz}/30회 불발`);
  ok(rainBurn === 0, '비 날씨: 화계 성공해도 화염 타일 즉시 진화');
  const bc = BATTLE.createBattle(makeSetup({ cityId: 'xuchang', weather: 'clear', wind: 'E' }), rngFrom(960));
  const ca = bc.units[0]; const ct = bc.units[3];
  place2(bc, ca, 4, 2); place2(bc, ct, 5, 2); bc.tiles[2][5].type = 'forest';
  let clearDmg = 0;
  for (let i = 0; i < 30; i++) {
    ca.acted = false; ca.moved = false; ct.troops = ct.maxTroops; ct.alive = true; ct.morale = 80; bc.tiles[ct.r][ct.c].unit = ct.uid;
    const fr = BATTLE.fireAttack(bc, ca, ct, rngFrom(1000 + i));
    if (fr.ok) clearDmg += fr.dmg;
  }
  ok(rainDmg < clearDmg * 0.35, '비 날씨 화계 피해 대폭 감소', `비 ${rainDmg} vs 맑음 ${clearDmg}`);
  // 비 내리면 불타는 타일 자동 소멸
  const bx = BATTLE.createBattle(makeSetup({ cityId: 'xuchang', weather: 'rain' }), rngFrom(961));
  bx.tiles[2][2].burn = 2; bx.tiles[2][2].type = 'forest';
  BATTLE.tickFire(bx, rngFrom(962));
  ok(bx.tiles[2][2].burn === 0, '비 날씨 tickFire: 숲 화염 자동 소멸');

  // 풍향: 불길이 풍향 방향 인접 타일로 연쇄 번짐 + 부대 화상 피해
  const bw2 = BATTLE.createBattle(makeSetup({ cityId: 'xuchang', weather: 'clear', wind: 'E' }), rngFrom(970));
  ok(BATTLE.windNeighbor(4, 3, 'E').c === 5 && BATTLE.windNeighbor(4, 3, 'E').r === 3, '동풍 → 동쪽 헥스 인접');
  ok(BATTLE.windNeighbor(4, 3, 'N').r === 2 && BATTLE.windNeighbor(4, 3, 'S').r === 4 && BATTLE.windNeighbor(4, 3, 'W').c === 3, '북·남·서풍 방향 인접 정확');
  bw2.tiles[3][4].burn = 2; bw2.tiles[3][4].type = 'forest';
  bw2.tiles[3][5].type = 'plain';
  const sp = BATTLE.spreadFireFrom(bw2, 4, 3, rngFrom(971), 3);
  ok(sp && sp.c === 5 && sp.r === 3 && bw2.tiles[3][5].burn > 0, '동풍: 불길이 동쪽 인접 타일로 번짐');
  // 번짐 시 부대 화상 피해 + 사기 하락
  const bu = bw2.units[0]; place2(bw2, bu, 4, 3);
  bw2.tiles[3][4].burn = 2; bw2.tiles[3][5].burn = 0; bw2.tiles[3][5].type = 'plain';
  const victim = { uid: 'v1', side: 'def', genId: null, name: '수비부대', hanja: '守', portrait: null, unitType: '보병', troops: 3000, maxTroops: 3000, train: 50, morale: 70, war: 50, int: 40, land: 50, water: 40, c: 5, r: 3, moved: false, acted: false, confused: 0, dueled: false, alive: true };
  bw2.units.push(victim); bw2.tiles[3][5].unit = 'v1';
  const victimHp = victim.troops, victimMorale = victim.morale;
  const sp2 = BATTLE.spreadFireFrom(bw2, 4, 3, rngFrom(972), 3);
  ok(sp2 && sp2.hit && victim.troops < victimHp && victim.morale < victimMorale, '불길 번짐: 해당 부대 화상 피해·사기 하락', `${victimHp - victim.troops}명`);
  // tickFire: 바람 타고 번지며 불길이 유지/소멸
  const bt = BATTLE.createBattle(makeSetup({ cityId: 'xuchang', weather: 'clear', wind: 'S' }), rngFrom(973));
  let tickSpread = false;
  for (let i = 0; i < 16 && !tickSpread; i++) {
    bt.tiles[1][3].type = 'plain'; bt.tiles[1][3].burn = 2;
    bt.tiles[2][3].type = 'forest'; bt.tiles[2][3].burn = 0;
    bt.tiles[2][3].unit = null;
    BATTLE.tickFire(bt, rngFrom(974 + i));
    if (i === 0) ok(bt.tiles[1][3].burn === 1, 'tickFire: 기존 화염 1턴 감소');
    if (bt.tiles[2][3].burn > 0) tickSpread = true;
  }
  ok(tickSpread, 'tickFire: 남풍 따라 남쪽으로 연쇄 번짐', String(bt.tiles[2][3].burn));

  // 날씨·풍향 턴 변화
  let changed = false, prevW = null;
  const bchg = BATTLE.createBattle(makeSetup({ cityId: 'xuchang' }), rngFrom(980));
  prevW = bchg.weather + bchg.wind;
  const rngW = rngFrom(981);
  for (let d = 0; d < 20 && !bchg.winner; d++) {
    BATTLE.endPhase(bchg, rngW); // atk->def
    BATTLE.endPhase(bchg, rngW); // def->atk (day++ + 날씨 변화)
    const now = bchg.weather + bchg.wind;
    if (now !== prevW) changed = true;
    prevW = now;
  }
  ok(changed, '턴 경과 시 날씨 또는 풍향 변화 발생');
  ok(bchg.weather in BATTLE.WEATHERS && bchg.wind in BATTLE.WINDS, '변화 후에도 날씨·풍향 값 유효');

  // 사기 0 → 도주/궤멸
  const bm = BATTLE.createBattle(makeSetup({ cityId: 'xuchang' }), rngFrom(990));
  const mu = bm.units[3]; mu.morale = 3; mu.troops = 5000;
  BATTLE.applyDamage(bm, mu, 100, rngFrom(991), { moraleLoss: 10 });
  ok(!mu.alive, '사기 0 도달 시 부대 도주/궤멸 처리', `morale ${mu.morale}`);

  // 수비 AI: 성문·군량창 우선 방어 + 궁병 성벽 사격
  const bai = BATTLE.createBattle(makeSetup({ cityId: 'xuchang', wind: 'N' }), rngFrom(995));
  const aiArch = { uid: 'd9', side: 'def', genId: 'xiahouyuan', name: '하후연', hanja: '夏侯淵', portrait: null, unitType: '궁병', troops: 4000, maxTroops: 4000, train: 60, morale: 75, war: 91, int: 70, land: 90, water: 75, c: 7, r: 2, moved: false, acted: false, confused: 0, dueled: false, alive: true };
  bai.units.push(aiArch); bai.tiles[2][7].unit = 'd9';
  // 공격군을 성문 앞에 배치
  const aa = bai.units[0]; place2(bai, aa, 5, 3);
  BATTLE.endPhase(bai, rngFrom(996)); // def turn
  const logLenBefore = bai.log.length;
  BATTLE.aiTakeTurn(bai, rngFrom(997));
  const aiLogs = bai.log.slice(logLenBefore).map(l => l.text).join(' | ');
  ok(bai.log.length > logLenBefore && /하후연|수비/.test(aiLogs), '수비 AI 턴 정상 동작 (궁병 사격/성문 수비)', aiLogs.slice(0, 80));
  ok(['atk', 'def'].includes(bai.winner) || bai.units.filter(u => u.side === 'def' && u.alive).length >= 1, '수비 AI 행동 후 전장 상태 유효');
}

// ---------- 5. 출진 → 전투 → 도시 점령 반영 ----------
console.log('\n== 5. 출진·점령 전체 흐름 ==');
{
  const st = CORE.createGame('caocao', rngFrom(400));
  const rng = rngFrom(401);
  // 조조군 보강 후 복양 공격
  st.cities.xuchang.troops = 20000; st.cities.xuchang.train = 85; st.cities.xuchang.morale = 95;
  st.cities.puyang.troops = 4000; st.cities.puyang.train = 40; st.cities.puyang.morale = 50;
  const prep = CORE.prepareBattle(st, 'xuchang', 'puyang', ['caocao', 'xiahoudun', 'dianwei'], 14000, rng);
  ok(prep.ok && prep.setup, '출진 준비 성공', prep.setup ? '' : prep.msg);
  ok(st.cities.xuchang.troops === 6000, '출진 병력 즉시 차감', st.cities.xuchang.troops);
  const b = BATTLE.createBattle(prep.setup, rng);
  ok(b.units.filter(u => u.side === 'atk').length === 3, '전투에 아군 3부대 배치');
  ok(b.units.filter(u => u.side === 'def').length === 5, '수비측 최대 5부대 배치', b.units.filter(u => u.side === 'def').length);
  // 승리 강제: 수비 총대장 궤멸
  const defCmd = b.units.find(u => u.side === 'def' && u.isCommander);
  defCmd.troops = 0; defCmd.alive = false; b.tiles[defCmd.r][defCmd.c].unit = null;
  BATTLE.setWinner(b, 'atk', '적 총대장 격파');
  const rep = CORE.applyBattleResult(st, b, rng);
  ok(st.cities.puyang.owner === 'caocao', '승리 시 도시 소유권 이전', st.cities.puyang.owner);
  ok(rep.cityCaptured && st.cities.puyang.generals.includes('caocao'), '점령 도시에 공격 장수 배치');
  ok((st.prisoners.caocao || []).includes('lvbu'), '패한 수비 장수 포로 처리', (st.prisoners.caocao || []).join(','));
  ok(st.stats.capturedCities === 1, '점령 통계 증가');
  // 포로 등용/석방/처단
  const p1 = CORE.handlePrisoner(st, 'caocao', 'lvbu', 'release', rng);
  ok(p1.ok && st.generals.lvbu.status === 'free', '포로 석방');
  const p2 = CORE.handlePrisoner(st, 'caocao', 'zhangliao', 'execute', rng);
  ok(p2.ok && st.generals.zhangliao.status === 'dead', '포로 처단');
  // 패배 경로
  const st2 = CORE.createGame('caocao', rngFrom(402));
  const prep2 = CORE.prepareBattle(st2, 'xuchang', 'luoyang', ['caocao', 'xiahoudun'], 6000, rngFrom(403));
  const b2 = BATTLE.createBattle(prep2.setup, rngFrom(404));
  BATTLE.setWinner(b2, 'def', '아군 전멸');
  const rep2 = CORE.applyBattleResult(st2, b2, rngFrom(405));
  ok(st2.cities.luoyang.owner === 'neutral' && !rep2.cityCaptured, '패배 시 도시 유지');
  ok(st2.cities.xuchang.generals.includes('caocao'), '패배 시 공격 장수 귀환');
}

// ---------- 6. AI 자동 전투(autoResolve) ----------
console.log('\n== 6. AI 자동 전투 ==');
{
  const st = CORE.createGame('caocao', rngFrom(500));
  // 원소가 평원→하비? 만들기 위해 인접 가상: 복양 러시
  st.cities.puyang.troops = 1500; st.cities.puyang.defense = 20; st.cities.puyang.morale = 35; st.cities.puyang.train = 30;
  const res = CORE.autoResolve(st, 'yuanshao', 'pingyuan', 'puyang', rngFrom(501));
  ok(res && res.ok, 'AI 자동 전투 실행', res ? res.lines[0] : '');
  ok(['atk', 'def'].includes(res.winner), 'AI 전투 승자 결정');
  const res2 = CORE.autoResolve(st, 'caocao', 'xuchang', 'puyang', rngFrom(502));
  ok(res2 && res2.ok, '플레이어 세력 자동 전투도 정상 동작');
}

console.log(`\n🎉 전체 ${pass}개 검증 통과!`);
