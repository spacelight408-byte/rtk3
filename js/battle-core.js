/* 삼국지 III 리메이크 — 헥스(육각) 턴제 전투 코어
 * 9열 × 7행 odd-r 오프셋 헥스. UI(Canvas) 없이도 Node에서 완전 검증 가능.
 * 지형: 평지·숲·산·강·다리·성문·성벽·군량창 / 병과: 보병·기병·궁병·노병·수군
 * 행동: 이동·공격·일제·화계·혼란·진정·대기·일기토
 */
(function (root) {
  'use strict';
  const DATA = (typeof module !== 'undefined' && module.exports)
    ? require('./data.js')
    : root.RTK.DATA;

  const COLS = 9, ROWS = 7;
  const MAX_DAYS = 30;

  // 지형 정의: def = 피해 감소 %, move = {병과별 진입 비용}
  const TERRAIN = {
    plain:   { id: 'plain',   name: '평지',   def: 0,  move: { '보병': 1, '기병': 1, '궁병': 1, '노병': 1, '수군': 1 } },
    forest:  { id: 'forest',  name: '숲',     def: 20, move: { '보병': 2, '기병': 3, '궁병': 2, '노병': 2, '수군': 2 } },
    mountain:{ id: 'mountain',name: '산',     def: 40, move: { '보병': 3, '기병': 4, '궁병': 3, '노병': 3, '수군': 3 } },
    river:   { id: 'river',   name: '강',     def: 0,  move: { '보병': Infinity, '기병': Infinity, '궁병': Infinity, '노병': Infinity, '수군': 2 } },
    bridge:  { id: 'bridge',  name: '다리',   def: 5,  move: { '보병': 1, '기병': 1, '궁병': 1, '노병': 1, '수군': 1 } },
    wall:    { id: 'wall',    name: '성벽',   def: 0,  move: { '보병': Infinity, '기병': Infinity, '궁병': Infinity, '노병': Infinity, '수군': Infinity } },
    gate:    { id: 'gate',    name: '성문',   def: 25, move: { '보병': 1, '기병': 1, '궁병': 1, '노병': 1, '수군': 1 } },
    granary: { id: 'granary', name: '군량창', def: 10, move: { '보병': 1, '기병': 1, '궁병': 1, '노병': 1, '수군': 1 } }
  };

  const CHAR_TO_TERRAIN = { '.': 'plain', 'F': 'forest', 'M': 'mountain', '~': 'river', '=': 'bridge', '#': 'wall', 'G': 'gate', 'B': 'granary' };
  // 9x7 기본 전장 (공격측 좌측, 수비측 우측 성내)
  const BASE_ROWS = [
    '..F~..#..',
    '...~.F#..',
    '.M.~..#..',
    '...=..G.B',
    '..F~.F#..',
    '...~..#..',
    '.M....#..'
  ];
  const GRANARY = { c: 8, r: 3 };
  const ATK_SLOTS = [{ c: 0, r: 2 }, { c: 0, r: 3 }, { c: 0, r: 4 }, { c: 1, r: 3 }, { c: 0, r: 1 }];
  const DEF_SLOTS = [{ c: 7, r: 2 }, { c: 7, r: 4 }, { c: 7, r: 1 }, { c: 7, r: 5 }, { c: 8, r: 5 }];

  // 병과 상성 (공격측 병과 → 대상 병과)
  const TYPE_ADV = {
    '보병': { '보병': 1.0,  '기병': 0.9,  '궁병': 1.25, '노병': 1.25, '수군': 1.0 },
    '기병': { '보병': 1.25, '기병': 1.0,  '궁병': 1.15, '노병': 0.9,  '수군': 1.0 },
    '궁병': { '보병': 0.95, '기병': 1.25, '궁병': 1.0,  '노병': 1.0,  '수군': 1.0 },
    '노병': { '보병': 1.1,  '기병': 1.35, '궁병': 0.9,  '노병': 1.0,  '수군': 1.0 },
    '수군': { '보병': 1.0,  '기병': 1.0,  '궁병': 1.0,  '노병': 1.0,  '수군': 1.0 }
  };

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function ri(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }
  function rf(rng, a, b) { return a + rng() * (b - a); }

  function mulberry32(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- 헥스 수학 (odd-r 오프셋) ----------
  function oddRowNeighbors(c, r) {
    const odd = r & 1;
    const dirs = odd
      ? [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]]
      : [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
    const out = [];
    for (const [dc, dr] of dirs) {
      const nc = c + dc, nr = r + dr;
      if (nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS) out.push({ c: nc, r: nr });
    }
    return out;
  }
  function toCube(c, r) {
    const x = c - (r - (r & 1)) / 2;
    const z = r;
    return { x, y: -x - z, z };
  }
  function hexDist(a, b) {
    const A = toCube(a.c, a.r), B = toCube(b.c, b.r);
    return Math.max(Math.abs(A.x - B.x), Math.abs(A.y - B.y), Math.abs(A.z - B.z));
  }
  function hexToPixel(c, r, size) {
    return {
      x: size * Math.sqrt(3) * (c + 0.5 * (r & 1)),
      y: size * 1.5 * r
    };
  }
  function battlePixelSize(size) {
    return { w: size * Math.sqrt(3) * (COLS + 0.5), h: size * (1.5 * (ROWS - 1) + 2) };
  }

  // ---------- 전투 생성 ----------
  function createBattle(setup, rng) {
    rng = rng || mulberry32(setup.seed || Date.now());
    const tiles = [];
    for (let r = 0; r < ROWS; r++) {
      tiles.push([]);
      for (let c = 0; c < COLS; c++) {
        const ch = BASE_ROWS[r][c];
        tiles[r].push({ c, r, type: CHAR_TO_TERRAIN[ch] || 'plain', unit: null, burn: 0 });
      }
    }
    // 시드 기반 소규모 지형 변주 (숲 3, 산 1) — 점유 예정 칸/핵심 칸 제외
    const reserved = new Set();
    for (const s of ATK_SLOTS.concat(DEF_SLOTS)) reserved.add(s.c + ',' + s.r);
    reserved.add(GRANARY.c + ',' + GRANARY.r);
    const candidates = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (tiles[r][c].type === 'plain' && !reserved.has(c + ',' + r) && !(c >= 6 && r >= 0)) candidates.push({ c, r });
    }
    // 셔플
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = candidates[i]; candidates[i] = candidates[j]; candidates[j] = t;
    }
    let idx = 0;
    for (let k = 0; k < 3 && idx < candidates.length; k++) {
      const p = candidates[idx++];
      tiles[p.r][p.c].type = 'forest';
    }
    if (idx < candidates.length) {
      const p = candidates[idx++];
      tiles[p.r][p.c].type = 'mountain';
    }

    const units = [];
    let uidN = 0;
    function addUnits(side, list, slots) {
      list.forEach((u, i) => {
        const slot = slots[i] || slots[slots.length - 1];
        const unit = {
          uid: side[0] + (uidN++),
          side,
          genId: u.genId || null,
          name: u.name, hanja: u.hanja || (u.name ? u.name[0] : '兵'),
          portrait: u.portrait || null,
          unitType: DATA.UNIT_TYPES[u.unitType] ? u.unitType : '보병',
          troops: Math.max(1, Math.round(u.troops)),
          maxTroops: Math.max(1, Math.round(u.troops)),
          train: clamp(u.train || 50, 0, 100),
          morale: clamp(u.morale || 60, 0, 100),
          war: u.war || 50, int: u.int || 50, land: u.land || 50, water: u.water || 50,
          isGarrison: !!u.isGarrison,
          isCommander: i === 0,
          c: slot.c, r: slot.r,
          moved: false, acted: false, confused: 0, dueled: false, alive: true
        };
        units.push(unit);
        tiles[slot.r][slot.c].unit = unit.uid;
      });
    }
    addUnits('atk', setup.atk.units, ATK_SLOTS);
    addUnits('def', setup.def.units, DEF_SLOTS);

    const b = {
      cols: COLS, rows: ROWS,
      tiles, units,
      day: 1, turn: 'atk',
      winner: null, reason: null,
      log: [],
      captured: [],
      meta: setup.meta || {},
      setup,
      cityName: setup.cityName, cityHanja: setup.cityHanja,
      atkName: DATA.FACTIONS[setup.atk.faction] ? DATA.FACTIONS[setup.atk.faction].name : setup.atk.faction,
      defName: DATA.FACTIONS[setup.def.faction] ? DATA.FACTIONS[setup.def.faction].name : setup.def.faction,
      lastEvents: []
    };
    blog(b, `⚔ ${b.atkName}군이 ${b.cityName}으로 출진! ${b.defName}군 수비대와 격돌한다.`, 'sys');
    return b;
  }

  function blog(b, text, kind) {
    const entry = { day: b.day, text, kind: kind || 'info' };
    b.log.push(entry);
    if (b.log.length > 200) b.log.splice(0, b.log.length - 200);
    return entry;
  }

  // ---------- 조회 ----------
  function unitByUid(b, uid) { return b.units.find(u => u.uid === uid); }
  function unitAt(b, c, r) {
    if (r < 0 || r >= b.rows || c < 0 || c >= b.cols) return null;
    const uid = b.tiles[r][c].unit;
    return uid ? unitByUid(b, uid) : null;
  }
  function rangeOf(u) { return DATA.UNIT_TYPES[u.unitType].range; }
  function moveOf(u) { return DATA.UNIT_TYPES[u.unitType].move; }
  function aliveUnits(b, side) { return b.units.filter(u => u.alive && u.side === side); }

  function reachable(b, unit) {
    if (!unit || !unit.alive || unit.acted) return [];
    const mp = moveOf(unit);
    const dist = {};
    const startKey = unit.c + ',' + unit.r;
    dist[startKey] = 0;
    const open = [{ c: unit.c, r: unit.r, cost: 0 }];
    const result = {};
    while (open.length) {
      open.sort((a, c) => a.cost - c.cost);
      const cur = open.shift();
      const key = cur.c + ',' + cur.r;
      if (cur.cost > dist[key]) continue;
      for (const nb of oddRowNeighbors(cur.c, cur.r)) {
        const t = b.tiles[nb.r][nb.c];
        const costStep = TERRAIN[t.type].move[unit.unitType];
        if (!isFinite(costStep)) continue;
        const nc = cur.cost + costStep;
        if (nc > mp) continue;
        const nk = nb.c + ',' + nb.r;
        // 점유 칸 통과 불가
        const occ = t.unit ? unitByUid(b, t.unit) : null;
        if (occ && occ.alive) continue;
        if (dist[nk] === undefined || nc < dist[nk]) {
          dist[nk] = nc;
          open.push({ c: nb.c, r: nb.r, cost: nc });
          result[nk] = { c: nb.c, r: nb.r, cost: nc };
        }
      }
    }
    return Object.values(result).sort((a, c) => a.cost - c.cost);
  }

  function targetableFrom(b, unit, fromC, fromR) {
    const range = rangeOf(unit);
    const pos = { c: fromC, r: fromR };
    return b.units.filter(u => u.alive && u.side !== unit.side && hexDist(pos, u) <= range);
  }

  // ---------- 전투 계산 ----------
  function calcDamage(b, actor, target, rng, scale) {
    scale = scale === undefined ? 1 : scale;
    const at = DATA.UNIT_TYPES[actor.unitType];
    const terrAtk = b.tiles[actor.r][actor.c].type;
    const terrDef = b.tiles[target.r][target.c].type;
    let adv = TYPE_ADV[actor.unitType][target.unitType] || 1.0;
    let terrainMod = 1.0;
    if (actor.unitType === '수군') terrainMod *= (terrAtk === 'river' || terrAtk === 'bridge') ? 1.3 : 0.9;
    if (target.unitType === '수군' && terrDef !== 'river' && terrDef !== 'bridge') adv *= 0.9;
    const defPct = TERRAIN[terrDef].def;
    const base = actor.troops * 0.13 * at.atk
      * (0.6 + actor.war / 150)
      * (0.7 + actor.train / 280)
      * (0.8 + actor.morale / 300)
      * adv * terrainMod
      * (1 - defPct / 130)
      * scale * rf(rng, 0.88, 1.12);
    return {
      dmg: Math.max(25, Math.round(base)),
      adv, defPct, terrainMod
    };
  }

  function applyDamage(b, target, dmg, rng, opts) {
    opts = opts || {};
    if (!target.alive) return 0;
    dmg = Math.max(0, Math.round(dmg));
    target.troops = Math.max(0, target.troops - dmg);
    target.morale = clamp(target.morale - (opts.moraleLoss === undefined ? 4 : opts.moraleLoss), 0, 100);
    if (target.troops <= 0) routUnit(b, target, rng, opts.forceCapture);
    return dmg;
  }

  function routUnit(b, unit, rng, forceCapture) {
    if (!unit.alive) return;
    unit.alive = false;
    unit.troops = 0;
    const t = b.tiles[unit.r][unit.c];
    if (t.unit === unit.uid) t.unit = null;
    let captured = false;
    if (unit.genId) {
      const ch = forceCapture ? 1 : (unit.isCommander ? 0.85 : 0.62);
      captured = rng() < ch;
      if (captured) {
        b.captured.push({ genId: unit.genId, side: unit.side });
        blog(b, `🏴 ${unit.isCommander ? '총대장 ' : ''}${unit.name} ${unit.troops <= 0 ? '부대 궤멸' : '패주'} — 적에게 생포되었다!`, 'bad');
      } else {
        blog(b, `💨 ${unit.isCommander ? '총대장 ' : ''}${unit.name} 부대가 흩어져 도주했다.`, 'info');
      }
    } else {
      blog(b, `💥 ${unit.name} 부대가 궤멸했다.`, 'info');
    }
    // 같은 편 사기 하락
    for (const ally of b.units) {
      if (ally.alive && ally.side === unit.side) ally.morale = clamp(ally.morale - (unit.isCommander ? 25 : 8), 0, 100);
    }
    checkVictory(b);
    return captured;
  }

  function setWinner(b, side, reason) {
    if (b.winner) return;
    b.winner = side;
    b.reason = reason;
    blog(b, side === 'atk' ? `🏆 승리! (${reason})` : `💀 패배... (${reason})`, side === 'atk' ? 'sys' : 'bad');
  }

  function checkVictory(b) {
    if (b.winner) return b.winner;
    const atkAlive = b.units.filter(u => u.side === 'atk' && u.alive);
    const defAlive = b.units.filter(u => u.side === 'def' && u.alive);
    if (!defAlive.length) { setWinner(b, 'atk', '적군 전멸'); return 'atk'; }
    if (!atkAlive.length) { setWinner(b, 'def', '아군 전멸'); return 'def'; }
    const defCmd = b.units.find(u => u.side === 'def' && u.isCommander);
    const atkCmd = b.units.find(u => u.side === 'atk' && u.isCommander);
    if (!defCmd || !defCmd.alive) { setWinner(b, 'atk', '적 총대장 격파'); return 'atk'; }
    if (!atkCmd || !atkCmd.alive) { setWinner(b, 'def', '아군 총대장 격파'); return 'def'; }
    const g = b.tiles[GRANARY.r][GRANARY.c];
    if (g.unit) {
      const gu = unitByUid(b, g.unit);
      if (gu && gu.alive && gu.side === 'atk') { setWinner(b, 'atk', '군량창 탈취'); return 'atk'; }
    }
    return null;
  }

  function enemyAtkAliveOnGranary(b) {
    const t = b.tiles[GRANARY.r][GRANARY.c];
    if (!t.unit) return false;
    const u = unitByUid(b, t.unit);
    return !!(u && u.alive && u.side === 'atk');
  }

  // ---------- 행동들 ----------
  function moveUnit(b, unit, c, r, rng) {
    if (b.winner) return { ok: false, msg: '전투가 종료되었습니다.' };
    if (!unit || !unit.alive) return { ok: false, msg: '부대가 없습니다.' };
    if (unit.side !== b.turn) return { ok: false, msg: '아군 차례가 아닙니다.' };
    if (unit.acted) return { ok: false, msg: '이미 행동한 부대입니다.' };
    if (unit.moved) return { ok: false, msg: '이미 이동했습니다.' };
    const options = reachable(b, unit);
    const hit = options.find(o => o.c === c && o.r === r);
    if (!hit) return { ok: false, msg: '이동할 수 없는 칸입니다.' };
    const from = { c: unit.c, r: unit.r };
    b.tiles[from.r][from.c].unit = null;
    unit.c = c; unit.r = r;
    b.tiles[r][c].unit = unit.uid;
    unit.moved = true;
    const terr = TERRAIN[b.tiles[r][c].type].name;
    blog(b, `🚶 ${unit.name}(${unit.unitType}) ${from.c},${from.r} → ${c},${r} [${terr}]`, 'move');
    let granary = false;
    if (c === GRANARY.c && r === GRANARY.r && unit.side === 'atk') {
      granary = true;
      blog(b, `🔥 아군이 군량창을 점령했다! 적군의 보급이 끊겼다.`, 'sys');
      setWinner(b, 'atk', '군량창 탈취');
    }
    return { ok: true, from, to: { c, r }, granary, winner: b.winner };
  }

  function normalAttack(b, actor, target, rng, opts) {
    opts = opts || {};
    if (b.winner) return { ok: false, msg: '전투가 종료되었습니다.' };
    if (!actor || !actor.alive || !target || !target.alive) return { ok: false, msg: '대상이 없습니다.' };
    if (actor.side !== b.turn) return { ok: false, msg: '아군 차례가 아닙니다.' };
    if (actor.acted) return { ok: false, msg: '이미 행동한 부대입니다.' };
    if (actor.side === target.side) return { ok: false, msg: '아군을 공격할 수 없습니다.' };
    const d = hexDist(actor, target);
    const range = rangeOf(actor);
    if (d > range) return { ok: false, msg: `사거리가 닿지 않습니다. (거리 ${d}, 사거리 ${range})` };

    const scale = opts.scale === undefined ? 1 : opts.scale;
    const calc = calcDamage(b, actor, target, rng, scale);
    const tBuffs = calc;
    const dmgDealt = applyDamage(b, target, calc.dmg, rng);
    let counter = 0;
    if (target.alive && d === 1) {
      // 근접 반격 (원거리 병과가 인접해서 쏠 경우 약한 반격)
      const isRanged = range > 1;
      const cScale = isRanged ? 0.14 : 0.2;
      counter = Math.round(actor.troops * cScale * (0.5 + target.war / 160) * (0.7 + target.train / 300) * rf(rng, 0.8, 1.2));
      counter = Math.min(counter, Math.round(actor.troops * 0.25));
      applyDamage(b, actor, counter, rng, { moraleLoss: 2 });
    }
    actor.acted = true;
    actor.moved = true;
    if (actor.alive) actor.morale = clamp(actor.morale + 2, 0, 100);
    const advText = tBuffs.adv > 1.05 ? ' ▲상성 우위' : (tBuffs.adv < 0.97 ? ' ▼상성 불리' : '');
    const defText = tBuffs.defPct > 0 ? ` (적 지형 방어 -${tBuffs.defPct}%)` : '';
    blog(b, `⚔ ${actor.name}(${actor.unitType}) → ${target.name}(${target.unitType}): ${dmgDealt}명 격감${counter ? `, 반격 ${counter}명` : ''}${advText}${defText}`,
      actor.side === 'atk' ? 'atk' : 'def');
    checkVictory(b);
    return { ok: true, dmg: dmgDealt, counter, killed: !target.alive, winner: b.winner };
  }

  function allOutAttack(b, actor, target, rng) {
    if (b.winner) return { ok: false, msg: '전투가 종료되었습니다.' };
    if (!actor || !actor.alive || !target || !target.alive) return { ok: false, msg: '대상이 없습니다.' };
    if (actor.side !== b.turn) return { ok: false, msg: '아군 차례가 아닙니다.' };
    if (actor.acted) return { ok: false, msg: '이미 행동한 부대입니다.' };
    if (actor.side === target.side) return { ok: false, msg: '아군을 공격할 수 없습니다.' };
    if (hexDist(actor, target) > rangeOf(actor)) return { ok: false, msg: '사거리가 닿지 않습니다.' };
    // 같은 편의 미행동 부대 중 사거리에 닿는 부대가 모두 합세 (일제 공격)
    const helpers = b.units.filter(u => u.alive && u.side === actor.side && !u.acted && u.uid !== actor.uid
      && hexDist(u, target) <= rangeOf(u));
    const participants = [actor].concat(helpers);
    const results = [];
    let total = 0;
    for (const p of participants) {
      if (!target.alive || b.winner) break;
      const r = normalAttack(b, p, target, rng, { scale: p.uid === actor.uid ? 1 : 0.78 });
      if (r.ok) { total += r.dmg; results.push({ uid: p.uid, name: p.name, dmg: r.dmg }); }
    }
    blog(b, `🏹 일제 공격! ${participants.length}개 부대 합세 — 총 ${total}명 격감`, actor.side === 'atk' ? 'atk' : 'def');
    return { ok: true, total, results, participants: participants.length, killed: !target.alive, winner: b.winner };
  }

  function fireAttack(b, actor, target, rng) {
    if (b.winner) return { ok: false, msg: '전투가 종료되었습니다.' };
    if (!actor || !actor.alive || !target || !target.alive) return { ok: false, msg: '대상이 없습니다.' };
    if (actor.side !== b.turn) return { ok: false, msg: '아군 차례가 아닙니다.' };
    if (actor.acted) return { ok: false, msg: '이미 행동한 부대입니다.' };
    if (actor.side === target.side) return { ok: false, msg: '화계는 적에게만 사용할 수 있습니다.' };
    if (hexDist(actor, target) > 3) return { ok: false, msg: '화계 사거리는 3헥스입니다.' };
    const terr = b.tiles[target.r][target.c].type;
    const mult = { forest: 1.8, plain: 1.0, mountain: 0.8, river: 0.4, bridge: 0.6, gate: 0.7, wall: 0.2, granary: 1.35 }[terr] || 1;
    const base = (140 + actor.int * 7.5) * mult * rf(rng, 0.85, 1.2);
    const dmg = Math.min(Math.round(target.maxTroops * 0.42), Math.round(base));
    applyDamage(b, target, dmg, rng, { moraleLoss: 9 });
    b.tiles[target.r][target.c].burn = 2;
    actor.acted = true; actor.moved = true;
    const terrName = TERRAIN[terr].name;
    const bonus = mult >= 1.5 ? ' 🔥숲 화계 대성공!' : '';
    blog(b, `🔥 ${actor.name}의 화계! ${target.name}에게 ${dmg}명 화상 피해 [${terrName}]${bonus}`, actor.side === 'atk' ? 'atk' : 'def');
    checkVictory(b);
    return { ok: true, dmg, burnTile: { c: target.c, r: target.r }, killed: !target.alive, winner: b.winner };
  }

  function confuseUnit(b, actor, target, rng) {
    if (b.winner) return { ok: false, msg: '전투가 종료되었습니다.' };
    if (!actor || !actor.alive || !target || !target.alive) return { ok: false, msg: '대상이 없습니다.' };
    if (actor.side !== b.turn) return { ok: false, msg: '아군 차례가 아닙니다.' };
    if (actor.acted) return { ok: false, msg: '이미 행동한 부대입니다.' };
    if (actor.side === target.side) return { ok: false, msg: '적에게만 사용할 수 있습니다.' };
    if (hexDist(actor, target) > 3) return { ok: false, msg: '혼란 사거리는 3헥스입니다.' };
    if (target.confused > 0) return { ok: false, msg: '이미 혼란 상태입니다.' };
    const ch = clamp(0.34 + (actor.int - target.int) / 160 + (target.side === 'atk' ? 0.05 : 0), 0.08, 0.9);
    actor.acted = true; actor.moved = true;
    if (rng() < ch) {
      target.confused = 1;
      target.morale = clamp(target.morale - 8, 0, 100);
      blog(b, `🌀 ${actor.name}의 혼란계! ${target.name} 부대가 혼란에 빠졌다. (성공률 ${Math.round(ch * 100)}%)`, actor.side === 'atk' ? 'atk' : 'def');
      return { ok: true, success: true, chance: ch };
    }
    blog(b, `🌀 ${actor.name}의 혼란계가 ${target.name}에게 통하지 않았다. (성공률 ${Math.round(ch * 100)}%)`, actor.side === 'atk' ? 'atk' : 'def');
    return { ok: true, success: false, chance: ch };
  }

  function calmUnit(b, unit) {
    if (b.winner) return { ok: false, msg: '전투가 종료되었습니다.' };
    if (!unit || !unit.alive || unit.acted) return { ok: false, msg: '행동할 수 없습니다.' };
    if (unit.side !== b.turn) return { ok: false, msg: '아군 차례가 아닙니다.' };
    const adj = [{ c: unit.c, r: unit.r }].concat(oddRowNeighbors(unit.c, unit.r));
    let cured = 0;
    for (const p of adj) {
      const u = unitAt(b, p.c, p.r);
      if (u && u.alive && u.side === unit.side && u.confused > 0) { u.confused = 0; cured++; }
    }
    if (!cured) return { ok: false, msg: '진정시킬 혼란 부대가 근처에 없습니다.' };
    unit.acted = true; unit.moved = true;
    blog(b, `✨ ${unit.name}의 진정 — ${cured}개 부대의 혼란이 풀렸다.`, unit.side === 'atk' ? 'atk' : 'def');
    return { ok: true, cured };
  }

  function waitUnit(b, unit) {
    if (b.winner) return { ok: false, msg: '전투가 종료되었습니다.' };
    if (!unit || !unit.alive || unit.acted) return { ok: false, msg: '행동할 수 없습니다.' };
    if (unit.side !== b.turn) return { ok: false, msg: '아군 차례가 아닙니다.' };
    unit.acted = true; unit.moved = true;
    unit.morale = clamp(unit.morale + 5, 0, 100);
    blog(b, `🛡 ${unit.name} 부대 대기 — 사기 +5 (${unit.morale})`, unit.side === 'atk' ? 'atk' : 'def');
    return { ok: true };
  }

  // ---------- 일기토 ----------
  function createDuel(a, bUnit) {
    return {
      a: { name: a.name, hanja: a.hanja, war: a.war, hp: 100, maxHp: 100 },
      b: { name: bUnit.name, hanja: bUnit.hanja, war: bUnit.war, hp: 100, maxHp: 100 },
      round: 0, over: false, winner: null, log: [],
      aUnit: a, bUnit: bUnit
    };
  }

  function duelMoveName(m) { return m === 'strike' ? '강공' : (m === 'guard' ? '방어' : '반격'); }

  function duelDamage(mover, opp, move, rng) {
    const f = clamp(0.62 + (mover.war - opp.war) / 160, 0.5, 1.6);
    if (move === 'strike') {
      if (rng() >= 0.74) return { dmg: 0, miss: true };
      return { dmg: Math.round((15 + rng() * 11) * f), miss: false };
    }
    if (move === 'guard') {
      return { dmg: Math.round((6 + rng() * 5) * f * 0.85), miss: false };
    }
    if (rng() >= 0.86) return { dmg: 0, miss: true };
    return { dmg: Math.round((10 + rng() * 7) * f), miss: false };
  }

  function duelRound(duel, moveA, moveB, rng) {
    if (duel.over) return { over: true, winner: duel.winner, events: [] };
    duel.round++;
    const events = [];
    const rawA = duelDamage(duel.a, duel.b, moveA, rng);
    const rawB = duelDamage(duel.b, duel.a, moveB, rng);
    let dmgToB = rawA.dmg, dmgToA = rawB.dmg;
    if (moveB === 'guard') dmgToB = Math.round(dmgToB * 0.45);
    if (moveA === 'guard') dmgToA = Math.round(dmgToA * 0.45);
    // 반격: 상대가 강공/반격일 때 추가 타격
    if (moveA === 'counter' && moveB !== 'guard' && !rawB.miss) {
      dmgToB += Math.round((6 + rng() * 6) * clamp(0.62 + (duel.a.war - duel.b.war) / 160, 0.5, 1.6));
    }
    if (moveB === 'counter' && moveA !== 'guard' && !rawA.miss) {
      dmgToA += Math.round((6 + rng() * 6) * clamp(0.62 + (duel.b.war - duel.a.war) / 160, 0.5, 1.6));
    }
    duel.a.hp = Math.max(0, duel.a.hp - dmgToA);
    duel.b.hp = Math.max(0, duel.b.hp - dmgToB);
    events.push(`${duel.a.name}: ${duelMoveName(moveA)}${rawA.miss ? ' (허공!)' : ''} → ${dmgToB} 피해`);
    events.push(`${duel.b.name}: ${duelMoveName(moveB)}${rawB.miss ? ' (허공!)' : ''} → ${dmgToA} 피해`);
    duel.log.push(`R${duel.round}: ${duel.a.name} ${duelMoveName(moveA)} / ${duel.b.name} ${duelMoveName(moveB)} — A ${duel.a.hp} vs B ${duel.b.hp}`);
    if (duel.a.hp <= 0 || duel.b.hp <= 0) {
      duel.over = true;
      if (duel.a.hp <= 0 && duel.b.hp <= 0) duel.winner = duel.a.hp >= duel.b.hp ? 'a' : 'b';
      else duel.winner = duel.a.hp <= 0 ? 'b' : 'a';
    } else if (duel.round >= 8) {
      duel.over = true;
      if (duel.a.hp > duel.b.hp) duel.winner = 'a';
      else if (duel.b.hp > duel.a.hp) duel.winner = 'b';
      else duel.winner = duel.a.war >= duel.b.war ? 'a' : 'b';
    }
    return { over: duel.over, winner: duel.winner, events, aHp: duel.a.hp, bHp: duel.b.hp, round: duel.round };
  }

  function duelAIMove(duel, rng) {
    const hp = duel.b.hp;
    const r = rng();
    if (hp < 32) return r < 0.5 ? 'guard' : (r < 0.82 ? 'counter' : 'strike');
    if (duel.a.hp < 30) return r < 0.6 ? 'strike' : (r < 0.85 ? 'counter' : 'guard');
    if (r < 0.44) return 'strike';
    if (r < 0.8) return 'counter';
    return 'guard';
  }

  // 자동 일기토 (테스트/AI용): 양측 무작위 전술로 끝까지
  function autoDuel(a, bUnit, rng) {
    const duel = createDuel(a, bUnit);
    let guard = 0;
    while (!duel.over && guard++ < 20) {
      duelRound(duel, rng() < 0.45 ? 'strike' : (rng() < 0.75 ? 'counter' : 'guard'), duelAIMove(duel, rng), rng);
    }
    if (!duel.over) duel.winner = duel.a.hp >= duel.b.hp ? 'a' : 'b';
    return duel;
  }

  // 일기토 결과 반영: 승리 시 적 사기 대폭 하락 + 생포 가능
  function applyDuelOutcome(b, actor, target, duel, rng, sideOfPlayer) {
    const playerSide = sideOfPlayer || 'atk';
    actor.acted = true; actor.moved = true;
    actor.dueled = true; target.dueled = true;
    const events = [];
    if (duel.winner === 'a') {
      const loss = Math.round(target.troops * 0.35);
      target.troops = Math.max(0, target.troops - loss);
      target.morale = clamp(target.morale - 35, 0, 100);
      actor.morale = clamp(actor.morale + 12, 0, 100);
      blog(b, `🗡 일기토 승리! ${actor.name}이(가) ${target.name}을(를) 꺾었다! 적 부대 ${loss}명 손실, 사기 -35`, actor.side === playerSide ? 'atk' : 'def');
      events.push(`승리! ${target.name} 부대 사기 -35`);
      const capture = target.troops <= 0 || rng() < 0.45;
      if (capture) {
        routUnit(b, target, rng, true);
        events.push(`${target.name} 생포!`);
      } else if (target.troops <= 0) {
        routUnit(b, target, rng, false);
      }
    } else if (duel.winner === 'b') {
      const loss = Math.round(actor.troops * 0.35);
      actor.troops = Math.max(0, actor.troops - loss);
      actor.morale = clamp(actor.morale - 35, 0, 100);
      target.morale = clamp(target.morale + 12, 0, 100);
      blog(b, `🗡 일기토 패배... ${actor.name}이(가) ${target.name}에게 패했다. 아군 ${loss}명 손실, 사기 -35`, actor.side === playerSide ? 'bad' : 'atk');
      events.push(`패배... ${actor.name} 부대 사기 -35`);
      if (actor.troops <= 0 || rng() < 0.28) {
        routUnit(b, actor, rng, true);
        events.push(`${actor.name} 생포...`);
      }
    } else {
      actor.morale = clamp(actor.morale - 8, 0, 100);
      target.morale = clamp(target.morale - 8, 0, 100);
      blog(b, `🗡 일기토 무승부 — 양군 모두 사기가 흔들렸다.`, 'info');
      events.push('무승부');
    }
    checkVictory(b);
    return { events, winner: duel.winner, captured: b.captured.slice() };
  }

  // ---------- 턴/라운드 ----------
  function startPhase(b, side, rng) {
    for (const u of b.units) {
      if (u.side !== side || !u.alive) continue;
      u.moved = false;
      u.acted = false;
      if (u.confused > 0) {
        u.confused--;
        u.acted = true;
        u.moved = true;
        blog(b, `🌀 ${u.name} 부대는 혼란에 빠져 이번 턴 행동하지 못했다.`, u.side === 'atk' ? 'def' : 'atk');
      }
    }
  }

  function tickFire(b, rng) {
    for (let r = 0; r < b.rows; r++) {
      for (let c = 0; c < b.cols; c++) {
        const t = b.tiles[r][c];
        if (t.burn > 0) {
          if (t.unit) {
            const u = unitByUid(b, t.unit);
            if (u && u.alive) {
              const dmg = ri(rng, 260, 520);
              applyDamage(b, u, dmg, rng, { moraleLoss: 4 });
              blog(b, `🔥 불길이 ${u.name} 부대를 덮쳤다! ${dmg}명 피해`, 'info');
            }
          }
          t.burn--;
          if (t.type === 'forest' && t.burn === 0) {
            // 탄 숲은 평지가 됨
            t.type = 'plain';
          }
        }
      }
    }
  }

  function timeLimitJudge(b) {
    if (b.winner) return;
    const atk = b.units.filter(u => u.side === 'atk' && u.alive).reduce((s, u) => s + u.troops, 0);
    const def = b.units.filter(u => u.side === 'def' && u.alive).reduce((s, u) => s + u.troops, 0);
    if (atk > def * 1.5) setWinner(b, 'atk', '30일 공방 끝에 우세 점령');
    else setWinner(b, 'def', '30일 방어 성공');
  }

  function endPhase(b, rng) {
    if (b.winner) return { winner: b.winner, turn: b.turn, day: b.day };
    checkVictory(b);
    if (b.winner) return { winner: b.winner, turn: b.turn, day: b.day };
    if (b.turn === 'atk') {
      b.turn = 'def';
      startPhase(b, 'def', rng);
      return { winner: null, turn: b.turn, day: b.day };
    }
    // 하루 종료
    tickFire(b, rng);
    if (b.winner) return { winner: b.winner, turn: b.turn, day: b.day };
    b.day++;
    if (b.day > MAX_DAYS) {
      timeLimitJudge(b);
      return { winner: b.winner, turn: b.turn, day: b.day };
    }
    b.turn = 'atk';
    startPhase(b, 'atk', rng);
    checkVictory(b);
    return { winner: b.winner, turn: b.turn, day: b.day };
  }

  function allActed(b, side) {
    return b.units.filter(u => u.side === side && u.alive).every(u => u.acted);
  }

  // ---------- AI (수비측) 행동 ----------
  function chooseTarget(u, targets) {
    // 약한 부대 우선, 총대장은 약간 우선
    return targets.slice().sort((a, c) => {
      const sa = a.troops - (a.isCommander ? a.troops * 0.15 : 0);
      const sc = c.troops - (c.isCommander ? c.troops * 0.15 : 0);
      return sa - sc;
    })[0];
  }

  function aiTakeTurn(b, rng) {
    rng = rng || Math.random;
    const side = b.turn;
    if (side === 'atk' || b.winner) return [];
    const events = [];
    const snapshot = () => ({ day: b.day, logLen: b.log.length });
    const units = b.units.filter(u => u.side === side && u.alive);
    for (const u of units) {
      if (b.winner) break;
      if (!u.alive || u.acted) continue;
      const enemies = b.units.filter(e => e.side === 'atk' && e.alive);
      if (!enemies.length) break;

      // 1) 현재 위치에서 공격 가능한 대상?
      let inRange = enemies.filter(e => hexDist(u, e) <= rangeOf(u));
      if (!inRange.length) {
        // 2) 화계/혼란 사거리(3) 내라면 가끔 시도
        const spellTargets = enemies.filter(e => hexDist(u, e) <= 3);
        if (spellTargets.length && u.int >= 68 && rng() < 0.28) {
          const t = chooseTarget(u, spellTargets);
          if (rng() < 0.6) fireAttack(b, u, t, rng);
          else confuseUnit(b, u, t, rng);
          continue;
        }
        // 3) 접근 이동
        const reach = reachable(b, u);
        const primary = chooseTarget(u, enemies);
        let best = null, bestScore = Infinity;
        for (const cell of reach) {
          const d = hexDist(cell, primary);
          const terr = b.tiles[cell.r][cell.c].type;
          const defV = TERRAIN[terr].def;
          let score = d * 10 - defV * 0.08 + rf(rng, 0, 0.3);
          // 성문/군량창 근처 방어 우선
          if (terr === 'gate' || terr === 'granary') score -= 1.5;
          if (score < bestScore) { bestScore = score; best = cell; }
        }
        if (best) {
          moveUnit(b, u, best.c, best.r, rng);
          if (b.winner) break;
        }
      }
      if (!u.alive || u.acted) continue;
      // 4) 공격
      inRange = enemies.filter(e => e.side === 'atk' && e.alive && hexDist(u, e) <= rangeOf(u));
      if (inRange.length) {
        const t = chooseTarget(u, inRange);
        if (u.int >= 72 && rng() < 0.16) fireAttack(b, u, t, rng);
        else normalAttack(b, u, t, rng);
      } else {
        const afterSpell = enemies.filter(e => e.side === 'atk' && e.alive && hexDist(u, e) <= 3);
        if (afterSpell.length && u.int >= 68 && rng() < 0.35) {
          const t = chooseTarget(u, afterSpell);
          if (rng() < 0.5) fireAttack(b, u, t, rng); else confuseUnit(b, u, t, rng);
        } else {
          waitUnit(b, u);
        }
      }
    }
    return events;
  }

  // ---------- 결과 ----------
  function getResult(b) {
    const survivors = { atk: [], def: [] };
    const losses = { atk: 0, def: 0 };
    for (const u of b.units) {
      losses[u.side] += (u.maxTroops - u.troops);
      if (u.alive && u.troops > 0) {
        survivors[u.side].push({ genId: u.genId, name: u.name, hanja: u.hanja, unitType: u.unitType, troops: u.troops, maxTroops: u.maxTroops });
      }
    }
    const prisonersOfAtk = b.captured.filter(c => c.side === 'def').map(c => c.genId).filter(Boolean);
    const prisonersOfDef = b.captured.filter(c => c.side === 'atk').map(c => c.genId).filter(Boolean);
    return {
      winner: b.winner, reason: b.reason, day: b.day,
      survivors, losses,
      prisoners: { atk: prisonersOfAtk, def: prisonersOfDef },
      atkTroops: survivors.atk.reduce((s, u) => s + u.troops, 0),
      defTroops: survivors.def.reduce((s, u) => s + u.troops, 0)
    };
  }

  const BATTLE = {
    COLS, ROWS, MAX_DAYS, TERRAIN, BASE_ROWS, GRANARY, ATK_SLOTS, DEF_SLOTS, TYPE_ADV,
    mulberry32, oddRowNeighbors, hexDist, hexToPixel, battlePixelSize, toCube,
    createBattle, unitByUid, unitAt, reachable, targetableFrom, rangeOf, moveOf, aliveUnits,
    calcDamage, moveUnit, normalAttack, allOutAttack, fireAttack, confuseUnit, calmUnit, waitUnit,
    createDuel, duelRound, duelAIMove, autoDuel, applyDuelOutcome, duelMoveName,
    startPhase, tickFire, endPhase, allActed, aiTakeTurn, checkVictory, getResult, setWinner, blog, enemyAtkAliveOnGranary
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = BATTLE;
  else { root.RTK = root.RTK || {}; root.RTK.BATTLE = BATTLE; }
})(typeof window !== 'undefined' ? window : globalThis);
