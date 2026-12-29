/* 삼국지 III 리메이크 — 전략 코어 (턴/내정/인사/출진/AI/월말 정산)
 * UI 비의존. Node 단위 검증용으로 module.exports 지원.
 */
(function (root) {
  'use strict';
  const DATA = (typeof module !== 'undefined' && module.exports)
    ? require('./data.js')
    : root.RTK.DATA;

  const SAVE_KEY = 'rtk3-remake-save-v1';
  const MAX_TROOPS_PER_POP = 60; // 인구 1(천)당 최대 병력

  // ---------- 유틸 ----------
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function ri(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }
  function rf(rng, a, b) { return a + rng() * (b - a); }
  function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : 0; }

  function pushLog(state, text, kind) {
    state.log.push({ year: state.year, month: state.month, text, kind: kind || 'info' });
    if (state.log.length > 160) state.log.splice(0, state.log.length - 160);
  }

  // ---------- 생성 ----------
  function createGame(rulerId, rng) {
    rng = rng || Math.random;
    if (!DATA.FACTIONS[rulerId] || !DATA.FACTIONS[rulerId].playable) throw new Error('invalid ruler: ' + rulerId);
    const cities = DATA.buildCityTemplates();
    const generals = DATA.buildGeneralTemplates();
    for (const gid in generals) {
      const g = generals[gid];
      if (g.status === 'active' && cities[g.cityId]) cities[g.cityId].generals.push(gid);
    }
    const state = {
      version: 1,
      year: 194, month: 1,
      rulerId,
      cities, generals,
      prisoners: {},          // holderFaction -> [genId]
      log: [], sound: true,
      gameOver: null,
      turnCount: 0,
      stats: { battles: 0, wins: 0, capturedCities: 0, recruited: 0 },
      createdAt: Date.now()
    };
    for (const cid in cities) cities[cid].governorId = cities[cid].governorId || null;
    pushLog(state, `${DATA.FACTIONS[rulerId].name} 공, 드디어 천하에 깃발을 세우다. (194년 1월)`, 'good');
    pushLog(state, '천하 16주가 군웅의 손에 나뉘어 있다. 중원을 통일하라!', 'info');
    return state;
  }

  // ---------- 조회 ----------
  function getCity(state, id) { return state.cities[id]; }
  function getGen(state, id) { return state.generals[id]; }
  function factionOfCity(state, cityId) { return state.cities[cityId].owner; }
  function citiesOf(state, fid) { return Object.values(state.cities).filter(c => c.owner === fid); }
  function activeGensInCity(state, cityId) {
    const c = state.cities[cityId];
    if (!c) return [];
    return c.generals.map(id => state.generals[id]).filter(g => g && g.status === 'active' && g.cityId === cityId);
  }
  function prisonersOf(state, fid) {
    return (state.prisoners[fid] || []).map(id => state.generals[id]).filter(Boolean);
  }
  function freeGensInCity(state, cityId) {
    return Object.values(state.generals).filter(g => g.status === 'free' && g.cityId === cityId);
  }
  function factionSummary(state, fid) {
    const cs = citiesOf(state, fid);
    let troops = 0, gold = 0, food = 0;
    for (const c of cs) { troops += c.troops; gold += c.gold; food += c.food; }
    return { cities: cs.length, troops, gold, food, name: DATA.FACTIONS[fid] ? DATA.FACTIONS[fid].name : fid };
  }
  function factionColor(state, fid) {
    const f = DATA.FACTIONS[fid];
    return f ? f.color : '#8b8170';
  }
  function factionName(state, fid) {
    const f = DATA.FACTIONS[fid];
    return f ? f.name : fid;
  }
  function generalPower(g) {
    if (!g) return 0;
    return (g.land + g.water + g.war + g.int + g.pol + g.cha) / 6;
  }
  function maxTroopsFor(city) { return Math.floor(city.pop * MAX_TROOPS_PER_POP); }

  // ---------- 명령 ----------
  function fail(msg) { return { ok: false, msg }; }
  function done(msg, data) { return { ok: true, msg, data: data || null }; }

  function checkActor(state, cityId, genId) {
    const city = state.cities[cityId];
    if (!city) return { err: fail('도시가 없습니다.') };
    const gen = state.generals[genId];
    if (!gen || gen.status !== 'active' || gen.cityId !== cityId) return { err: fail('이 도시에 없는 장수입니다.') };
    if (gen.owner !== city.owner) return { err: fail('소속이 다릅니다.') };
    if (gen.acted) return { err: fail(`${gen.name}은(는) 이번 달에 이미 행동했습니다.`) };
    return { city, gen };
  }

  function execCommand(state, cityId, genId, cmd, params, rng) {
    rng = rng || Math.random;
    params = params || {};
    const city = state.cities[cityId];
    if (!city) return fail('도시가 없습니다.');
    if (cmd === 'info') return done('정보', { city });

    const a = checkActor(state, cityId, genId);
    if (a.err) return a.err;
    const gen = a.gen;

    switch (cmd) {
      case 'develop': {
        const cost = 100;
        if (city.land >= 100) return fail('토지가 이미 최대입니다.');
        if (city.gold < cost) return fail(`금이 부족합니다. (필요 ${cost})`);
        city.gold -= cost;
        const gain = Math.min(100 - city.land, 2 + Math.floor((gen.pol * 0.65 + gen.int * 0.35) / 26) + ri(rng, 0, 2));
        city.land += gain;
        gen.acted = true;
        const msg = `${gen.name}의 개발: 토지 +${gain} (${city.land})`;
        pushLog(state, `[${city.name}] ${msg}`, 'econ');
        return done(msg, { gain });
      }
      case 'irrigate': {
        const cost = 100;
        if (city.irrig >= 100) return fail('관개가 이미 최대입니다.');
        if (city.gold < cost) return fail(`금이 부족합니다. (필요 ${cost})`);
        city.gold -= cost;
        const gain = Math.min(100 - city.irrig, 2 + Math.floor((gen.int * 0.6 + gen.pol * 0.4) / 26) + ri(rng, 0, 2));
        city.irrig += gain;
        gen.acted = true;
        const msg = `${gen.name}의 관개 사업: 관개 +${gain} (${city.irrig})`;
        pushLog(state, `[${city.name}] ${msg}`, 'econ');
        return done(msg, { gain });
      }
      case 'commerce': {
        const cost = 100;
        if (city.commerce >= 100) return fail('상업이 이미 최대입니다.');
        if (city.gold < cost) return fail(`금이 부족합니다. (필요 ${cost})`);
        city.gold -= cost;
        const gain = Math.min(100 - city.commerce, 2 + Math.floor((gen.pol * 0.55 + gen.cha * 0.4) / 26) + ri(rng, 0, 2));
        city.commerce += gain;
        gen.acted = true;
        const msg = `${gen.name}의 상업 진흥: 상업 +${gain} (${city.commerce})`;
        pushLog(state, `[${city.name}] ${msg}`, 'econ');
        return done(msg, { gain });
      }
      case 'dike': {
        const cost = 80;
        if (city.dike >= 100) return fail('치수가 이미 최대입니다.');
        if (city.gold < cost) return fail(`금이 부족합니다. (필요 ${cost})`);
        city.gold -= cost;
        const gain = Math.min(100 - city.dike, 2 + Math.floor((gen.pol * 0.5 + gen.int * 0.5) / 26) + ri(rng, 0, 2));
        city.dike += gain;
        gen.acted = true;
        const msg = `${gen.name}의 치수 공사: 치수 +${gain} (${city.dike})`;
        pushLog(state, `[${city.name}] ${msg}`, 'econ');
        return done(msg, { gain });
      }
      case 'charity': {
        const cost = 200;
        if (city.food < cost) return fail(`군량이 부족합니다. (필요 ${cost})`);
        if (city.order >= 100) return fail('민심이 이미 최대입니다.');
        city.food -= cost;
        const gain = Math.min(100 - city.order, 3 + Math.floor(gen.pol / 22) + ri(rng, 0, 2));
        city.order += gain;
        city.pop += Math.min(5, Math.floor(gain / 3));
        gen.acted = true;
        const msg = `${gen.name}의 시혜: 민심 +${gain} (${city.order})`;
        pushLog(state, `[${city.name}] ${msg}`, 'good');
        return done(msg, { gain });
      }
      case 'draft': {
        const cost = 150;
        if (city.gold < cost) return fail(`금이 부족합니다. (필요 ${cost})`);
        const cap = maxTroopsFor(city) - city.troops;
        if (cap < 200) return fail('징병할 수 있는 인구 여력이 없습니다.');
        let amount = Math.floor(400 + gen.cha * 18 + gen.land * 8 + city.order * 4);
        amount = Math.max(200, Math.min(cap, amount));
        city.gold -= cost;
        const oldT = city.troops;
        city.train = Math.round((city.train * oldT + 25 * amount) / (oldT + amount));
        city.morale = clamp(city.morale - 2, 10, 100);
        city.troops += amount;
        city.order = clamp(city.order - 3, 0, 100);
        city.pop = Math.max(20, city.pop - Math.round(amount / 120));
        gen.acted = true;
        const msg = `${gen.name}의 징병: 병사 +${amount}명 (총 ${city.troops}명)`;
        pushLog(state, `[${city.name}] ${msg}`, 'info');
        return done(msg, { amount });
      }
      case 'train': {
        const cost = 30;
        if (city.gold < cost) return fail(`금이 부족합니다. (필요 ${cost})`);
        if (city.train >= 100 && city.morale >= 100) return fail('훈련과 사기가 이미 최고입니다.');
        city.gold -= cost;
        const gain = Math.min(100 - city.train, 3 + Math.floor(gen.land / 14) + ri(rng, 0, 2));
        city.train += gain;
        city.morale = clamp(city.morale + 2, 0, 100);
        gen.acted = true;
        const msg = `${gen.name}의 훈련: 훈련 +${gain} (${city.train}), 사기 +2`;
        pushLog(state, `[${city.name}] ${msg}`, 'info');
        return done(msg, { gain });
      }
      case 'search': {
        const free = freeGensInCity(state, cityId);
        const hidden = free.filter(g => g.hidden);
        const chanceFind = clamp(0.45 + (gen.int + gen.cha) / 500, 0.3, 0.92);
        if (hidden.length && rng() < chanceFind) {
          // 등용 가능한 재야 장수 공개 (가장 먼저 발견)
          const found = hidden[Math.floor(rng() * hidden.length)];
          found.hidden = false;
          gen.acted = true;
          const msg = `${gen.name}의 수색: 재야의 인재를 찾았습니다 — ${found.name}(${found.hanja})!`;
          pushLog(state, `[${city.name}] ${msg}`, 'good');
          return done(msg, { found: found.id, type: 'general' });
        }
        if (rng() < 0.32) {
          const gold = ri(rng, 80, 320);
          city.gold += gold;
          gen.acted = true;
          const msg = `${gen.name}의 수색: 숨은 금 ${gold}을(를) 발견했습니다.`;
          pushLog(state, `[${city.name}] ${msg}`, 'good');
          return done(msg, { gold, type: 'gold' });
        }
        gen.acted = true;
        const msg = `${gen.name}의 수색: 별다른 소득이 없었습니다.`;
        pushLog(state, `[${city.name}] ${msg}`, 'info');
        return done(msg, { type: 'none' });
      }
      case 'recruit': {
        const targetId = params.targetGenId;
        const target = state.generals[targetId];
        if (!target) return fail('대상 장수가 없습니다.');
        const cost = 80;
        if (city.gold < cost) return fail(`금이 부족합니다. (필요 ${cost})`);
        if (target.status === 'free' && target.cityId === cityId && !target.hidden) {
          const ch = clamp(0.34 + (gen.cha - target.cha) / 230 + (gen.pol - target.int * 0.3) / 320 + (gen.role === '군주' ? 0.10 : 0), 0.08, 0.93);
          city.gold -= cost;
          gen.acted = true;
          if (rng() < ch) {
            target.owner = city.owner; target.cityId = cityId; target.status = 'active';
            target.loyalty = clamp(55 + Math.floor(gen.cha / 6), 40, 90);
            target.acted = true; target.hidden = false;
            city.generals.push(target.id);
            state.stats.recruited++;
            const msg = `${gen.name}의 설득 끝에 ${target.name}(${target.hanja})이(가) 합류했습니다!`;
            pushLog(state, `[${city.name}] ${msg}`, 'good');
            return done(msg, { success: true, targetId });
          }
          const msg = `${target.name}이(가) 등용을 거절했습니다. (${Math.round(ch * 100)}%)`;
          pushLog(state, `[${city.name}] ${msg}`, 'info');
          return done(msg, { success: false, targetId });
        }
        if (target.status === 'captured' && target.capturedBy === city.owner) {
          const ch = clamp(0.28 + (gen.cha - target.war * 0.45 - target.int * 0.2) / 170 + gen.pol / 320, 0.05, 0.9);
          city.gold -= cost;
          gen.acted = true;
          if (rng() < ch) {
            const arr = state.prisoners[city.owner] || [];
            state.prisoners[city.owner] = arr.filter(id => id !== target.id);
            target.owner = city.owner; target.cityId = cityId; target.status = 'active';
            target.capturedBy = null; target.hidden = false;
            target.loyalty = clamp(50 + Math.floor(gen.cha / 7), 35, 88);
            target.acted = true;
            city.generals.push(target.id);
            state.stats.recruited++;
            const msg = `포로 ${target.name}(${target.hanja})이(가) 항복하여 아군이 되었습니다!`;
            pushLog(state, `[${city.name}] ${msg}`, 'good');
            return done(msg, { success: true, targetId });
          }
          const msg = `포로 ${target.name}이(가) 고개를 숙이지 않았습니다. (${Math.round(ch * 100)}%)`;
          pushLog(state, `[${city.name}] ${msg}`, 'info');
          return done(msg, { success: false, targetId });
        }
        return fail('등용할 수 있는 대상이 아닙니다. (수색으로 재야 장수를 먼저 발견하거나 포로를 선택하세요)');
      }
      case 'reward': {
        const targetId = params.targetGenId;
        const target = state.generals[targetId];
        if (!target || target.status !== 'active' || target.cityId !== cityId || target.owner !== city.owner) return fail('포상할 대상이 이 도시에 없습니다.');
        if (target.id === gen.id) return fail('자기 자신은 포상할 수 없습니다.');
        if (target.loyalty >= 100) return fail(`${target.name}의 충성도가 이미 최고입니다.`);
        const cost = 140;
        if (city.gold < cost) return fail(`금이 부족합니다. (필요 ${cost})`);
        city.gold -= cost;
        const gain = Math.min(100 - target.loyalty, 6 + Math.floor(gen.cha / 14) + ri(rng, 0, 2));
        target.loyalty += gain;
        gen.acted = true;
        const msg = `${gen.name}의 포상: ${target.name}의 충성도 +${gain} (${target.loyalty})`;
        pushLog(state, `[${city.name}] ${msg}`, 'good');
        return done(msg, { gain, targetId });
      }
      case 'move': {
        const toId = params.toCityId;
        const to = state.cities[toId];
        if (!to) return fail('이동할 도시가 없습니다.');
        const link = city.adj[toId];
        if (!link) return fail('인접한 도시가 아닙니다.');
        if (to.owner !== city.owner) return fail('아군 도시로만 이동할 수 있습니다.');
        const ids = Array.isArray(params.genIds) ? params.genIds : [genId];
        if (!ids.includes(genId)) return fail('이동 장수에 행동 장수가 포함되어야 합니다.');
        const movers = [];
        for (const id of ids) {
          const g = state.generals[id];
          if (!g || g.status !== 'active' || g.cityId !== cityId || g.owner !== city.owner) return fail('이동할 수 없는 장수가 포함되어 있습니다.');
          if (g.acted && g.id !== genId && !params.force) return fail(`${g.name}은(는) 이미 행동했습니다.`);
          movers.push(g);
        }
        let troops = Math.floor(num(params.troops));
        troops = clamp(troops, 0, city.troops);
        city.troops -= troops;
        city.generals = city.generals.filter(id => !ids.includes(id));
        const oldToT = to.troops;
        if (troops > 0) {
          to.train = Math.round((to.train * oldToT + city.train * troops) / (oldToT + troops));
          to.morale = Math.round((to.morale * oldToT + city.morale * troops) / (oldToT + troops));
          to.troops += troops;
        }
        for (const g of movers) {
          g.cityId = toId; g.acted = true;
          if (!to.generals.includes(g.id)) to.generals.push(g.id);
        }
        if (city.generals.length && (!city.generals.includes(city.governorId))) {
          city.governorId = pickGovernor(state, cityId);
        }
        if (!to.governorId) to.governorId = pickGovernor(state, toId);
        const msg = `${movers.map(g => g.name).join(', ')} 등 ${movers.length}명과 병사 ${troops}명이 ${city.name}→${to.name}으로 이동`;
        pushLog(state, msg, 'info');
        return done(msg, { troops });
      }
      default:
        return fail('알 수 없는 명령: ' + cmd);
    }
  }

  function pickGovernor(state, cityId) {
    const c = state.cities[cityId];
    const gs = activeGensInCity(state, cityId);
    if (!gs.length) return null;
    const rulerId = DATA.FACTIONS[c.owner] ? DATA.FACTIONS[c.owner].ruler : null;
    for (const g of gs) if (g.id === rulerId) return g.id;
    gs.sort((a, b) => (b.pol + b.cha + b.int) - (a.pol + a.cha + a.int));
    return gs[0].id;
  }

  // ---------- 출진 준비 ----------
  function prepareBattle(state, fromCityId, toCityId, genIds, troops, rng) {
    rng = rng || Math.random;
    const from = state.cities[fromCityId];
    const to = state.cities[toCityId];
    if (!from || !to) return { ok: false, msg: '도시 정보 오류' };
    if (!from.adj[toCityId]) return { ok: false, msg: '인접하지 않은 도시입니다.' };
    if (to.owner === from.owner) return { ok: false, msg: '아군 도시입니다. 이동 명령을 사용하세요.' };
    if (!Array.isArray(genIds) || !genIds.length) return { ok: false, msg: '출진할 장수를 선택하세요.' };
    if (genIds.length > 5) return { ok: false, msg: '출진 장수는 최대 5명입니다.' };
    const atkGens = [];
    for (const id of genIds) {
      const g = state.generals[id];
      if (!g || g.status !== 'active' || g.cityId !== fromCityId || g.owner !== from.owner) return { ok: false, msg: '출진할 수 없는 장수입니다.' };
      if (g.acted) return { ok: false, msg: `${g.name}은(는) 이미 이번 달에 행동했습니다.` };
      atkGens.push(g);
    }
    troops = Math.floor(clamp(num(troops), 100, from.troops));
    if (troops < 100) return { ok: false, msg: '병사가 부족합니다.' };

    // 병력 배분 (장수의 육지 지휘·무력 비례)
    const weights = atkGens.map(g => Math.max(20, g.land + g.war * 0.5));
    const sumW = weights.reduce((a, b) => a + b, 0);
    let remain = troops;
    const atkUnits = atkGens.map((g, i) => {
      let t = i === atkGens.length - 1 ? remain : Math.floor(troops * weights[i] / sumW);
      t = Math.max(50, t); remain -= t;
      return {
        genId: g.id, name: g.name, hanja: g.hanja, portrait: g.portrait || null,
        unitType: g.unit || '보병', troops: t, train: from.train, morale: from.morale,
        war: g.war, int: g.int, land: g.land, water: g.water, isGarrison: false
      };
    });
    // 합계 보정
    let totalA = atkUnits.reduce((a, u) => a + u.troops, 0);
    if (totalA > troops) atkUnits[0].troops = Math.max(50, atkUnits[0].troops - (totalA - troops));
    troops = atkUnits.reduce((a, u) => a + u.troops, 0);

    // 수비측
    let defGens = activeGensInCity(state, toCityId).slice();
    // 태수 우선, 이후 육지 지휘 순
    defGens.sort((a, b) => (b.id === to.governorId ? 1 : 0) - (a.id === to.governorId ? 1 : 0) || b.land - a.land);
    defGens = defGens.slice(0, 5);
    let defUnits = [];
    if (defGens.length === 0) {
      // 중립 도시/장수 없는 도시: 수비대장 생성 (실제 장수 아님)
      defUnits.push({
        genId: null, name: '수비대장', hanja: '守', portrait: null, unitType: '보병',
        troops: Math.max(200, to.troops), train: to.train, morale: to.morale,
        war: Math.round(45 + to.defense * 0.3), int: 45, land: 55, water: 45, isGarrison: true
      });
    } else {
      const wts = defGens.map(g => Math.max(20, g.land + g.war * 0.5));
      const sw = wts.reduce((a, b) => a + b, 0) || 1;
      let rem = Math.max(200, to.troops);
      defUnits = defGens.map((g, i) => {
        let t = i === defGens.length - 1 ? rem : Math.floor(to.troops * wts[i] / sw);
        t = Math.max(50, Math.min(rem, t)); rem -= t;
        return {
          genId: g.id, name: g.name, hanja: g.hanja, portrait: g.portrait || null,
          unitType: g.unit || '보병', troops: t, train: to.train, morale: to.morale,
          war: g.war, int: g.int, land: g.land, water: g.water, isGarrison: false
        };
      });
    }

    const setup = {
      seed: Math.floor(rng() * 1e9),
      cityId: toCityId, cityName: to.name, cityHanja: to.hanja,
      atk: { faction: from.owner, color: factionColor(state, from.owner), units: atkUnits },
      def: { faction: to.owner, color: factionColor(state, to.owner), units: defUnits },
      meta: { fromCityId, toCityId, atkFaction: from.owner, defFaction: to.owner, allocated: troops, defDefense: to.defense }
    };
    // 출진 병력은 즉시 도시에서 차감
    from.troops -= troops;
    return { ok: true, setup };
  }

  // ---------- 전투 결과 반영 ----------
  function applyBattleResult(state, battle, rng) {
    rng = rng || Math.random;
    const meta = battle.meta;
    const from = state.cities[meta.fromCityId];
    const to = state.cities[meta.toCityId];
    const atkFaction = meta.atkFaction;
    const defFaction = meta.defFaction;
    const report = { winner: battle.winner, lines: [], capturedGens: [], playerWon: battle.winner === 'atk', cityCaptured: false };
    const res = battle.result || (root.RTK && root.RTK.BATTLE ? root.RTK.BATTLE.getResult(battle) : null);
    const atkAlive = [], defAlive = [];
    let atkTroops = 0, defTroops = 0;
    for (const u of battle.units) {
      if (u.side === 'atk') {
        if (u.troops > 0 && u.alive) { atkAlive.push(u); atkTroops += u.troops; }
      } else {
        if (u.troops > 0 && u.alive) { defAlive.push(u); defTroops += u.troops; }
      }
    }
    // 포로 정리
    const captured = [];
    for (const cap of (battle.captured || [])) {
      const g = state.generals[cap.genId];
      if (!g) continue;
      if (cap.side === 'atk') captured.push({ genId: cap.genId, side: 'atk' });
      else captured.push({ genId: cap.genId, side: 'def' });
    }
    const capturedIds = new Set(captured.map(c => c.genId));

    if (battle.winner === 'atk') {
      // 공격측 승리: 도시 점령
      report.cityCaptured = true;
      const defGensBefore = to.generals.slice();
      const prevOwner = to.owner;
      to.owner = atkFaction;
      to.order = clamp(to.order - 10, 5, 100);
      to.defense = clamp(to.defense - 12, 10, 100);
      to.troops = Math.max(0, atkTroops);
      const avgTrain = atkAlive.length ? Math.round(atkAlive.reduce((s, u) => s + u.train, 0) / atkAlive.length) : to.train;
      const avgMorale = atkAlive.length ? Math.round(atkAlive.reduce((s, u) => s + u.morale, 0) / atkAlive.length) : 60;
      to.train = clamp(avgTrain, 10, 100);
      to.morale = clamp(avgMorale, 10, 100);
      // 공격 장수 이동
      for (const u of atkAlive) {
        if (!u.genId) continue;
        const g = state.generals[u.genId];
        if (!g) continue;
        if (g.cityId === meta.fromCityId) {
          const arr = from.generals;
          const idx = arr.indexOf(g.id); if (idx >= 0) arr.splice(idx, 1);
        } else if (g.cityId && state.cities[g.cityId]) {
          const arr = state.cities[g.cityId].generals;
          const idx = arr.indexOf(g.id); if (idx >= 0) arr.splice(idx, 1);
        }
        g.cityId = meta.toCityId; g.acted = true;
        if (!to.generals.includes(g.id)) to.generals.push(g.id);
      }
      // 공격 장수 중 포로가 된 이들
      for (const c of captured) {
        if (c.side !== 'atk') continue;
        const g = state.generals[c.genId];
        if (!g) continue;
        removeFromCityLists(state, g.id);
        g.status = 'captured'; g.cityId = null; g.owner = null; g.capturedBy = defFaction;
        if (!state.prisoners[defFaction]) state.prisoners[defFaction] = [];
        if (!state.prisoners[defFaction].includes(g.id)) state.prisoners[defFaction].push(g.id);
      }
      // 수비 장수 전원 포로 (도시 함락)
      for (const gid of defGensBefore) {
        const g = state.generals[gid];
        if (!g) continue;
        removeFromCityLists(state, gid);
        g.status = 'captured'; g.cityId = null; g.owner = null; g.capturedBy = atkFaction;
        if (!state.prisoners[atkFaction]) state.prisoners[atkFaction] = [];
        if (!state.prisoners[atkFaction].includes(gid)) state.prisoners[atkFaction].push(gid);
        if (!report.capturedGens.includes(gid)) report.capturedGens.push(gid);
      }
      to.governorId = pickGovernor(state, meta.toCityId);
      if (from.generals.length) from.governorId = pickGovernor(state, meta.fromCityId);
      state.stats.capturedCities++;
      pushLog(state, `⚔ ${factionName(state, atkFaction)}군이 ${to.name}을(를) 점령했다! (${to.hanja})`, 'battle');
      report.lines.push(`${to.name} 점령! 잔여 병력 ${atkTroops}명.`);
    } else {
      // 수비측 승리: 공격측 잔여 병력 귀환
      from.troops += atkTroops;
      for (const u of atkAlive) {
        if (!u.genId) continue;
        const g = state.generals[u.genId];
        if (g) { g.cityId = meta.fromCityId; g.acted = true; }
      }
      // 수비측 잔여 병력 도시로
      to.troops = Math.max(0, defTroops);
      to.morale = clamp(to.morale + 6, 10, 100);
      to.defense = clamp(to.defense - 4, 10, 100);
      // 수비측 포로 (게릴라에게 잡힌 공격 장수) → defFaction 수용
      for (const c of captured) {
        if (c.side !== 'atk') continue;
        const g = state.generals[c.genId];
        if (!g) continue;
        removeFromCityLists(state, g.id);
        g.status = 'captured'; g.cityId = null; g.owner = null; g.capturedBy = defFaction;
        if (!state.prisoners[defFaction]) state.prisoners[defFaction] = [];
        if (!state.prisoners[defFaction].includes(g.id)) state.prisoners[defFaction].push(g.id);
      }
      for (const u of defAlive) {
        if (!u.genId) continue;
        const g = state.generals[u.genId];
        if (g) g.acted = true;
      }
      if (!to.generals.includes(to.governorId)) to.governorId = pickGovernor(state, meta.toCityId);
      pushLog(state, `⚔ ${factionName(state, atkFaction)}군의 ${to.name} 공격이 격퇴되었다.`, 'battle');
      report.lines.push(`${to.name} 수비 성공! 적 잔여 병력 ${atkTroops}명 귀환.`);
    }
    report.atkTroops = atkTroops;
    report.defTroops = defTroops;
    return report;
  }

  function removeFromCityLists(state, genId) {
    for (const cid in state.cities) {
      const arr = state.cities[cid].generals;
      const i = arr.indexOf(genId);
      if (i >= 0) arr.splice(i, 1);
    }
  }

  // 플레이어 포로 처리: action = 'recruit' | 'release' | 'execute'
  function handlePrisoner(state, factionId, genId, action, rng) {
    rng = rng || Math.random;
    const arr = state.prisoners[factionId] || [];
    if (!arr.includes(genId)) return fail('포로 목록에 없습니다.');
    const g = state.generals[genId];
    if (!g) return fail('장수가 없습니다.');
    if (action === 'execute') {
      state.prisoners[factionId] = arr.filter(id => id !== genId);
      g.status = 'dead'; g.owner = null; g.cityId = null; g.capturedBy = null;
      pushLog(state, `${g.name}을(를) 처단했다.`, 'bad');
      return done(`${g.name} 처단`, { action });
    }
    if (action === 'release') {
      state.prisoners[factionId] = arr.filter(id => id !== genId);
      g.status = 'free'; g.owner = null; g.capturedBy = null; g.hidden = false;
      // 빈 도시 하나에 재야로 배치 (본거지 있으면 그곳)
      const home = state.cities[g.appearCity || ''] ? g.appearCity : (DATA.GEN_DEF.find(a => a[0] === genId) ? DATA.GEN_DEF.find(a => a[0] === genId)[4] : 'luoyang');
      g.cityId = state.cities[home] ? home : 'luoyang';
      pushLog(state, `${g.name}을(를) 석방했다.`, 'info');
      return done(`${g.name} 석방`, { action });
    }
    if (action === 'recruit') {
      // 등용 시도
      const ch = 0.5;
      if (rng() < ch) {
        state.prisoners[factionId] = arr.filter(id => id !== genId);
        g.status = 'active'; g.owner = factionId; g.capturedBy = null; g.hidden = false;
        // 소유 도시 중 하나에 배치
        const cs = citiesOf(state, factionId);
        const city = cs.find(c => c.id === state.lastBattleCity) || (state.rulerId === factionId ? cs[0] : cs[0]);
        if (!city) return fail('배치할 도시가 없습니다.');
        g.cityId = city.id; g.loyalty = clamp(55 + ri(rng, 0, 10), 40, 90); g.acted = true;
        if (!city.generals.includes(g.id)) city.generals.push(g.id);
        state.stats.recruited++;
        pushLog(state, `포로 ${g.name}(${g.hanja})이(가) 귀순했다!`, 'good');
        return done(`${g.name} 귀순!`, { action, success: true });
      }
      pushLog(state, `${g.name}이(가) 끝내 귀순을 거부했다.`, 'info');
      return done(`${g.name} 거부`, { action, success: false });
    }
    return fail('알 수 없는 처리');
  }

  // ---------- AI 자동 전투 ----------
  function autoResolve(state, atkFaction, fromCityId, toCityId, rng) {
    rng = rng || Math.random;
    const from = state.cities[fromCityId];
    const to = state.cities[toCityId];
    const atkGens = activeGensInCity(state, fromCityId).slice();
    if (atkGens.length < 2) return null;
    atkGens.sort((a, b) => generalPower(b) - generalPower(a));
    // 태수(또는 최고 장수 1명)는 본거지에 남긴다
    const stayId = from.generals.includes(from.governorId) ? from.governorId : atkGens[atkGens.length - 1].id;
    const useAtk = atkGens.filter(g => g.id !== stayId).slice(0, 5);
    if (!useAtk.length) return null;
    const attackTroops = Math.max(200, Math.floor(from.troops * 0.72));
    const defGens = activeGensInCity(state, toCityId).slice();
    const defTroops = to.troops;
    const defBonus = 1.12 + to.defense / 320;

    const atkPower = attackTroops * (0.55 + avg(useAtk.map(g => (g.land + g.war) / 2)) / 190) * (0.72 + from.train / 300) * (0.82 + from.morale / 420) * rf(rng, 0.85, 1.15);
    const defPower = defTroops * (0.55 + (defGens.length ? avg(defGens.map(g => (g.land + g.war) / 2)) : 45) / 190) * (0.72 + to.train / 300) * (0.82 + to.morale / 420) * defBonus * rf(rng, 0.85, 1.15);

    const atkWins = atkPower > defPower;
    const reportLines = [];
    if (atkWins) {
      const keepAtk = rf(rng, 0.40, 0.68);
      const surv = Math.max(100, Math.floor(attackTroops * keepAtk));
      from.troops = Math.max(0, from.troops - attackTroops);
      // 패한 수비 장수 처리
      const caps = [];
      for (const g of defGens) {
        removeFromCityLists(state, g.id);
        if (rng() < 0.62) {
          g.status = 'captured'; g.cityId = null; g.owner = null; g.capturedBy = atkFaction;
          if (!state.prisoners[atkFaction]) state.prisoners[atkFaction] = [];
          state.prisoners[atkFaction].push(g.id);
          caps.push(g.id);
        } else {
          // 도망: 인접한 아군 도시 또는 재야
          const flight = Object.keys(to.adj).find(nb => state.cities[nb].owner === to.owner && state.cities[nb].id !== toCityId);
          if (flight) {
            g.cityId = flight; g.acted = true;
            if (!state.cities[flight].generals.includes(g.id)) state.cities[flight].generals.push(g.id);
          } else {
            g.status = 'free'; g.owner = null; g.cityId = toCityId; g.hidden = false; g.capturedBy = null;
          }
        }
      }
      // 공격 장수 이동
      for (const g of useAtk) {
        if (g.cityId === fromCityId) from.generals = from.generals.filter(id => id !== g.id);
        g.cityId = toCityId; g.acted = true;
        if (!to.generals.includes(g.id)) to.generals.push(g.id);
      }
      const prevDefName = factionName(state, to.owner);
      const prevFromMorale = from.morale;
      const prevFromTrain = from.train;
      to.owner = atkFaction;
      to.troops = surv;
      to.order = clamp(to.order - 10, 5, 100);
      to.defense = clamp(to.defense - 12, 10, 100);
      to.morale = clamp(prevFromMorale + 5, 20, 100);
      to.train = prevFromTrain;
      to.generals = to.generals.filter(id => state.generals[id] && state.generals[id].status === 'active' && state.generals[id].cityId === toCityId);
      to.governorId = pickGovernor(state, toCityId);
      if (from.generals.length) from.governorId = pickGovernor(state, fromCityId);
      state.stats.capturedCities++;
      const line = `⚔ ${factionName(state, atkFaction)}군이 ${to.name}을(를) 함락! (${prevDefName} 패배, 포로 ${caps.length}명)`;
      pushLog(state, `⚔ ${factionName(state, atkFaction)}군이 ${to.name}을(를) 점령했다!`, 'battle');
      reportLines.push(line);
      // AI 승자의 포로 처리 (귀순/석방)
      aiHandlePrisoners(state, atkFaction, caps, rng);
      return { ok: true, winner: 'atk', toCityId, lines: reportLines, fromCityId, atkFaction, defFaction: to.owner };
    } else {
      const keepAtk = rf(rng, 0.25, 0.55);
      const back = Math.max(100, Math.floor(attackTroops * keepAtk));
      from.troops = from.troops - attackTroops + back;
      for (const g of useAtk) g.acted = true;
      const caps = [];
      for (const g of useAtk) {
        if (rng() < 0.18) {
          removeFromCityLists(state, g.id);
          g.status = 'captured'; g.cityId = null; g.owner = null; g.capturedBy = to.owner;
          if (!state.prisoners[to.owner]) state.prisoners[to.owner] = [];
          state.prisoners[to.owner].push(g.id);
          caps.push(g.id);
        }
      }
      const defLoss = Math.floor(defTroops * rf(rng, 0.10, 0.28));
      to.troops = Math.max(100, defTroops - defLoss);
      to.morale = clamp(to.morale + 4, 10, 100);
      to.defense = clamp(to.defense - 4, 10, 100);
      for (const g of defGens) g.acted = true;
      if (!to.generals.includes(to.governorId)) to.governorId = pickGovernor(state, toCityId);
      const line = `⚔ ${factionName(state, atkFaction)} ${from.name}군이 ${to.name}을(를) 공격했으나 격퇴됨.`;
      pushLog(state, `⚔ ${factionName(state, from.owner)}군의 ${to.name} 공격이 격퇴되었다.`, 'battle');
      reportLines.push(line);
      aiHandlePrisoners(state, to.owner, caps, rng);
      return { ok: true, winner: 'def', toCityId, lines: reportLines, fromCityId, atkFaction, defFaction: to.owner };
    }
  }

  function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }

  function aiHandlePrisoners(state, factionId, genIds, rng) {
    if (!genIds || !genIds.length) return;
    for (const gid of genIds) {
      const g = state.generals[gid];
      if (!g || g.status !== 'captured') continue;
      const r = rng();
      if (r < 0.45) {
        // 귀순
        const arr = state.prisoners[factionId] || [];
        state.prisoners[factionId] = arr.filter(id => id !== gid);
        const cs = citiesOf(state, factionId);
        const city = cs[0];
        if (!city) { g.status = 'free'; g.owner = null; g.capturedBy = null; g.cityId = g.cityId || 'luoyang'; continue; }
        g.status = 'active'; g.owner = factionId; g.capturedBy = null; g.cityId = city.id; g.loyalty = 60 + ri(rng, 0, 8); g.acted = true;
        if (!city.generals.includes(gid)) city.generals.push(gid);
        pushLog(state, `${g.name}이(가) ${factionName(state, factionId)}군에 귀순했다.`, 'info');
      } else if (r < 0.85) {
        const arr = state.prisoners[factionId] || [];
        state.prisoners[factionId] = arr.filter(id => id !== gid);
        g.status = 'free'; g.owner = null; g.capturedBy = null; g.hidden = !(rng() < 0.5);
        const def = DATA.GEN_DEF.find(a => a[0] === gid);
        g.cityId = (def && state.cities[def[4]]) ? def[4] : 'luoyang';
      } else {
        const arr = state.prisoners[factionId] || [];
        state.prisoners[factionId] = arr.filter(id => id !== gid);
        g.status = 'dead'; g.owner = null; g.cityId = null; g.capturedBy = null;
        pushLog(state, `${g.name}이(가) 처형되었다.`, 'bad');
      }
    }
  }

  // ---------- AI 월간 행동 ----------
  function runAIMonth(state, rng) {
    rng = rng || Math.random;
    const report = [];
    const aiFactions = Object.keys(DATA.FACTIONS).filter(f => f !== state.rulerId && f !== 'neutral' && DATA.FACTIONS[f].playable !== undefined);
    // 순서 섞기
    for (let i = aiFactions.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = aiFactions[i]; aiFactions[i] = aiFactions[j]; aiFactions[j] = t;
    }
    for (const fid of aiFactions) {
      const cs = citiesOf(state, fid);
      if (!cs.length) continue;
      // 내정
      for (const city of cs) {
        let guard = 0;
        while (guard++ < 12) {
          const idle = activeGensInCity(state, city.id).filter(g => !g.acted);
          if (!idle.length) break;
          idle.sort((a, b) => (b.pol + b.int + b.cha) - (a.pol + a.int + a.cha));
          const g = idle[0];
          let cmd = null, params = {};
          const reserve = 120;
          if (city.order < 50 && city.food > 350) cmd = 'charity';
          else if (city.gold > reserve + 100 && city.land < 68) cmd = 'develop';
          else if (city.gold > reserve + 100 && city.commerce < 66) cmd = 'commerce';
          else if (city.gold > reserve + 100 && city.irrig < 62) cmd = 'irrigate';
          else if (city.gold > reserve + 80 && city.dike < 52) cmd = 'dike';
          else if (city.gold > 380 && city.troops < Math.min(maxTroopsFor(city) - 500, city.pop * 38)) cmd = 'draft';
          else if (city.gold > reserve + 30 && city.train < 72) cmd = 'train';
          else if (city.gold > reserve + 140) {
            // 충성도 낮은 장수 포상
            const low = activeGensInCity(state, city.id).filter(x => x.loyalty < 78 && x.id !== g.id)
              .sort((a, b) => a.loyalty - b.loyalty)[0];
            if (low) { cmd = 'reward'; params = { targetGenId: low.id }; }
          }
          if (!cmd) {
            // 수색
            if (freeGensInCity(state, city.id).some(x => x.hidden)) cmd = 'search';
            else break;
          }
          const res = execCommand(state, city.id, g.id, cmd, params, rng);
          if (!res.ok) { g.acted = true; }
          if (cmd === 'search' && res.data && res.data.found) {
            // AI 즉시 등용 시도는 다음 달 (간단히)
          }
        }
        // 재야 장수 등용 시도 (발견된 경우)
        const freeReady = freeGensInCity(state, city.id).filter(x => !x.hidden);
        if (freeReady.length) {
          const idle = activeGensInCity(state, city.id).filter(g => !g.acted).sort((a, b) => b.cha - a.cha)[0];
          if (idle && city.gold >= 80) {
            execCommand(state, city.id, idle.id, 'recruit', { targetGenId: freeReady[0].id }, rng);
          }
        }
      }
      // 군사 행동 (한 세력당 최대 1회 출진)
      let invaded = false;
      const myCities = citiesOf(state, fid).slice().sort((a, b) => b.troops - a.troops);
      for (const city of myCities) {
        if (invaded) break;
        if (city.troops < 4500) continue;
        const gens = activeGensInCity(state, city.id);
        const idleGens = gens.filter(g => !g.acted);
        if (gens.length < 2 || idleGens.length < 1) continue;
        if (rng() > 0.42) continue;
        const targets = Object.keys(city.adj).map(id => state.cities[id]).filter(t => t.owner !== fid);
        // 약한 도시 우선 (중립 포함)
        targets.sort((a, b) => (a.troops + a.defense * 100) - (b.troops + b.defense * 100));
        for (const t of targets) {
          if (!t.adj[city.id]) continue;
          const myPower = city.troops * (0.72 + city.train / 300) * (0.85 + city.morale / 400);
          const tGens = activeGensInCity(state, t.id);
          const defAvg = tGens.length ? avg(tGens.map(g => (g.land + g.war) / 2)) : 40;
          const tPower = t.troops * (0.55 + defAvg / 190) * (0.72 + t.train / 300) * (1.12 + t.defense / 320);
          if (myPower > tPower * 1.12) {
            const res = autoResolve(state, fid, city.id, t.id, rng);
            if (res) {
              invaded = true;
              for (const line of res.lines) report.push({ kind: 'battle', text: line });
              if (res.toCityId && t.owner === state.rulerId) { /* handled */ }
            }
            break;
          }
        }
      }
    }
    return report;
  }

  // ---------- 월말 정산 / 다음 달 ----------
  function advanceMonth(state, rng) {
    rng = rng || Math.random;
    if (state.gameOver) return { ok: false, msg: '게임이 이미 종료되었습니다.' };
    const lines = [];
    const playerFid = state.rulerId;

    // 1) AI 행동
    const aiLines = runAIMonth(state, rng);
    for (const l of aiLines) lines.push(l);

    // 2) 월 이동
    state.month++;
    if (state.month > 12) { state.month = 1; state.year++; }
    state.turnCount++;

    // 3) 행동 초기화
    for (const gid in state.generals) state.generals[gid].acted = false;

    // 4) 월별 군량 소비
    for (const cid in state.cities) {
      const c = state.cities[cid];
      const eat = Math.floor(c.troops / 55);
      c.food -= eat;
      if (c.food < 0) {
        c.food = 0;
        const desert = Math.floor(c.troops * 0.05);
        c.troops = Math.max(0, c.troops - desert);
        c.order = clamp(c.order - 3, 0, 100);
        if (c.owner === playerFid) lines.push({ kind: 'bad', text: `[${c.name}] 군량 부족! 병사 ${desert}명이 탈영하고 민심이 흔들렸습니다.` });
      }
      // 인구 자연 증가
      if (c.order > 55 && c.pop < 520) c.pop = Math.min(520, c.pop + (c.monthGrowth || 0) + (rng() < 0.35 ? 1 : 0));
    }

    // 5) 1월 / 7월 세금·수확
    const isTax = (state.month === 1 || state.month === 7);
    let harvestNote = '';
    if (isTax) {
      let totalGold = 0, totalFood = 0;
      const badEvents = [];
      for (const cid in state.cities) {
        const c = state.cities[cid];
        // 풍년/흉년 (7월 수확에만 반영, 1월은 지난 가을 결산 개념이지만 둘 다 변동)
        let factor = 1;
        const r = rng();
        if (r < 0.16) factor = 1.35;
        else if (r < 0.32) factor = 0.65;
        let gold = Math.floor(c.commerce * 9 * (0.65 + c.order / 250) + c.pop * 0.7);
        let food = Math.floor((c.land * 32 + c.irrig * 14 + c.pop * 1.5) * factor);
        // 홍수 (치수 낮으면 위험, 6~7월)
        if ((state.month === 7) && rng() < Math.max(0, (55 - c.dike)) / 420 + 0.02) {
          const loss = Math.floor(food * 0.35);
          food -= loss; c.land = clamp(c.land - 2, 5, 100); c.order = clamp(c.order - 4, 0, 100);
          if (c.owner === playerFid) badEvents.push({ kind: 'bad', text: `[${c.name}] 홍수 발생! 수확 피해 ${loss}석, 토지 -2, 민심 -4 (치수 ${c.dike})` });
        }
        // 역병
        if (rng() < (c.order < 50 ? 0.035 : 0.012) && c.pop > 150) {
          c.pop = Math.max(30, Math.floor(c.pop * 0.94));
          c.troops = Math.floor(c.troops * 0.96);
          c.order = clamp(c.order - 5, 0, 100);
          if (c.owner === playerFid) badEvents.push({ kind: 'bad', text: `[${c.name}] 역병이 돌았습니다! 인구·병사 감소, 민심 -5` });
        }
        c.gold += gold; c.food += Math.max(0, food);
        if (c.owner === playerFid) { totalGold += gold; totalFood += Math.max(0, food); }
      }
      lines.push({ kind: 'econ', text: `${state.year}년 ${state.month}월 정산 — 세금 +${totalGold}금, 수확 +${totalFood}석` });
      for (const e of badEvents) lines.push(e);
    }

    // 6) 봉급/유지비 없음. 소규모 사건 (재해 없는 달)
    if (!isTax && rng() < 0.25) {
      const ev = rng();
      const playerCities = citiesOf(state, playerFid);
      if (playerCities.length) {
        const c = playerCities[Math.floor(rng() * playerCities.length)];
        if (ev < 0.4) { c.pop += 3; lines.push({ kind: 'good', text: `[${c.name}] 유민이 흘러들어 인구가 늘었습니다. (+3천)` }); }
        else if (ev < 0.7) { c.order = clamp(c.order + 3, 0, 100); lines.push({ kind: 'good', text: `[${c.name}] 지방 관리들의 선정으로 민심이 올랐습니다. (+3)` }); }
        else { c.gold += 160; lines.push({ kind: 'good', text: `[${c.name}] 상인들이 세금을 바쳤습니다. (+160금)` }); }
      }
    }

    // 7) 승패 판정
    const check = checkGameOver(state);
    if (check) lines.push({ kind: check === 'victory' ? 'good' : 'bad', text: check === 'victory' ? '천하통일! 모든 도시를 손에 넣었습니다.' : '보유 도시가 모두 함락되었습니다...' });

    return { ok: true, year: state.year, month: state.month, lines };
  }

  function checkGameOver(state) {
    if (state.gameOver) return state.gameOver;
    const cs = citiesOf(state, state.rulerId);
    if (cs.length === 0) { state.gameOver = 'defeat'; return 'defeat'; }
    if (cs.length >= Object.keys(state.cities).length) { state.gameOver = 'victory'; return 'victory'; }
    return null;
  }

  const CORE = {
    SAVE_KEY, MAX_TROOPS_PER_POP,
    createGame, execCommand, prepareBattle, applyBattleResult, handlePrisoner,
    autoResolve, runAIMonth, advanceMonth, checkGameOver,
    getCity, getGen, citiesOf, activeGensInCity, prisonersOf, freeGensInCity,
    factionSummary, factionColor, factionName, generalPower, maxTroopsFor,
    pickGovernor, pushLog, removeFromCityLists, aiHandlePrisoners, ri, rf, clamp
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CORE;
  else { root.RTK = root.RTK || {}; root.RTK.CORE = CORE; }
})(typeof window !== 'undefined' ? window : globalThis);
