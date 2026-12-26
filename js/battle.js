// Active-time battle system.
'use strict';

const ELEMENTS = ['fire', 'ice', 'bolt', 'water', 'earth', 'holy', 'dark'];

function heroBattler(m) {
  const st = stats(m), c = CAST[m.id];
  return {
    m, id: m.id, name: c.name, isEnemy: false, job: c.job, look: c.look, lv: m.lv,
    get hp() { return m.hp; }, set hp(v) { m.hp = v; }, get mp() { return m.mp; }, set mp(v) { m.mp = v; },
    get burst() { return m.burst; }, set burst(v) { m.burst = v; },
    maxhp: st.maxhp, maxmp: st.maxmp, str: st.str, atk: st.atk, mag: st.mag, def: st.def, mdef: st.mdef, spd: st.spd,
    weaponEl: st.el, ward: st.ward, el: {}, status: m.status, atb: rand(10, 60), ox: 0, oy: 0, flash: 0, pose: null
  };
}

class BattleScene {
  constructor(enemyIds, opts = {}) {
    this.opaque = true; this.opts = opts;
    this.heroes = S.party.map(id => heroBattler(S.members[id]));
    this.enemies = [];
    for (const id of enemyIds) this.addEnemy(id);
    for (const e of [...this.enemies]) if (ENEMIES[e.id].minions) for (const mid of ENEMIES[e.id].minions) this.addEnemy(mid);
    this.layoutEnemies();
    this.ready = []; this.queue = []; this.busy = false; this.state = 'intro'; this.t = 0;
    this.pops = []; this.fx = []; this.banner = null; this.menu = null; this.result = null;
    this.won = { exp: 0, gil: 0, items: [] };
    this.bg = opts.bg || 'grass';
    if (opts.preemptive) for (const h of this.heroes) h.atb = 90;
  }
  addEnemy(id) {
    if (this.enemies.length >= 6) return null;
    const e = makeEnemy(id); e.ox = 0; e.oy = 0; e.flash = 0; e.alpha = 1; e.dead = false;
    this.enemies.push(e); return e;
  }
  layoutEnemies() {
    const list = this.enemies.filter(e => !e.dead || e.alpha > 0);
    const boss = list.find(e => e.boss);
    let slots;
    if (boss) {
      boss.cx = 70; boss.cy = 92;
      const others = list.filter(e => e !== boss);
      slots = [[150, 60], [150, 120], [135, 92], [30, 40], [30, 140]];
      others.forEach((e, i) => { e.cx = slots[i % slots.length][0]; e.cy = slots[i % slots.length][1]; });
    } else {
      const n = list.length;
      slots = n === 1 ? [[90, 92]] : n === 2 ? [[70, 70], [110, 115]] : n === 3 ? [[50, 60], [120, 80], [70, 125]]
        : n === 4 ? [[45, 55], [125, 55], [45, 120], [125, 120]] : [[40, 50], [115, 45], [80, 92], [40, 135], [120, 135], [150, 92]];
      list.forEach((e, i) => { e.cx = slots[i][0]; e.cy = slots[i][1]; });
    }
    this.heroes.forEach((h, i) => { h.cx = 258 + i * 8; h.cy = 46 + i * 30; });
    for (const b of [...list, ...this.heroes]) { b.sx = b.cx; b.sy = b.cy; }
  }
  get v3() { return R3.ok ? this.view || (this.view = new BattleView(this)) : null; } // the 3D stage, or null in 2D mode
  get aliveHeroes() { return this.heroes.filter(h => h.hp > 0); }
  get aliveEnemies() { return this.enemies.filter(e => !e.dead); }

  enter() {
    Music.play(this.opts.music || (this.opts.boss ? 'boss' : 'battle'));
  }

  // ------------------------------------------------------------ main loop
  update() {
    this.t++;
    for (const p of this.pops) p.t++;
    this.pops = this.pops.filter(p => p.t < 50);
    for (const f of this.fx) f.t++;
    this.fx = this.fx.filter(f => f.t < f.dur);
    for (const e of this.enemies) { if (e.flash > 0) e.flash--; if (e.dead && e.alpha > 0) e.alpha -= R3.ok ? 0.012 : 0.04; }
    for (const h of this.heroes) if (h.flash > 0) h.flash--;
    if (this.state === 'intro') {
      if (this.t > 30) { this.state = 'main'; if (this.opts.intro) this.say(this.opts.intro, 90); }
      return;
    }
    if (this.state === 'victory' || this.state === 'defeat' || this.state === 'fled') {
      if (this.state === 'victory' && this.victoryPages) return this.updateVictory();
      if (this.t > 60 && (Input.pressed('a') || this.state !== 'victory')) this.finish();
      return;
    }
    const paused = this.busy || (this.menu && this.menu.sub);
    if (!paused) this.tickAtb();
    if (this.menu) this.updateMenu();
    else if (this.ready.length) this.openMenu(this.ready[0]);
    if (!this.busy && this.queue.length) this.runNext();
  }
  speedMul() { return [0.55, 0.8, 1.05, 1.4, 1.8][S.config.battleSpeed] || 1; }
  tickAtb() {
    const k = 0.0145 * this.speedMul();
    for (const b of [...this.aliveHeroes, ...this.aliveEnemies]) {
      if (b.atb >= 100) continue;
      const st = b.status; let rate = (b.spd + 20) * k;
      if (st.haste) rate *= 1.5; if (st.slow) rate *= 0.5;
      b.atb = Math.min(100, b.atb + rate);
      if (b.atb >= 100) {
        if (st.sleep) { b.atb = 0; this.tickStatus(b, true); continue; }
        if (b.isEnemy) this.queue.push(this.enemyAI(b));
        else if (!this.ready.includes(b)) this.ready.push(b);
      }
    }
    if (this.t % 60 === 0) for (const b of [...this.aliveHeroes, ...this.aliveEnemies]) if (b.status.regen) {
      const amt = Math.max(1, Math.floor(b.maxhp * 0.04)); b.hp = Math.min(b.maxhp, b.hp + amt); this.pop(b, amt, '#80ff80');
    }
  }

  // ------------------------------------------------------------ player command menu
  openMenu(h) {
    if (h.hp <= 0 || h.status.sleep) { this.ready.shift(); return; }
    const job = JOBS[h.job];
    const cmds = [
      h.burst >= 100 ? { id: 'burst', label: 'BURST!', color: '#ffe040' } : { id: 'attack', label: 'Attack' },
      { id: 'skill', label: job.menu }, { id: 'item', label: 'Item' }, { id: 'defend', label: 'Defend' }
    ];
    if (!this.opts.noRun) cmds.push({ id: 'run', label: 'Run' });
    this.menu = { h, cmds, i: 0, sub: null };
    Sound.play('cursor');
  }
  updateMenu() {
    const M = this.menu, h = M.h;
    if (h.hp <= 0 || h.status.sleep) { this.ready = this.ready.filter(x => x !== h); this.menu = null; return; }
    if (M.sub === 'skill' || M.sub === 'item') {
      M.list.update();
      if (Input.pressed('a')) {
        const it = M.list.cur; if (!it) return;
        if (it.disabled) { Sound.play('error'); return; }
        Sound.play('confirm');
        M.pending = it.act; this.beginTarget(it.target);
      } else if (Input.pressed('b')) { Sound.play('cancel'); M.sub = null; }
      return;
    }
    if (M.sub === 'target') return this.updateTarget();
    // root
    if (Input.pressed('up')) { M.i = (M.i + M.cmds.length - 1) % M.cmds.length; Sound.play('cursor'); }
    if (Input.pressed('down')) { M.i = (M.i + 1) % M.cmds.length; Sound.play('cursor'); }
    if (Input.pressed('right') || Input.pressed('left')) { // cycle between ready heroes
      if (this.ready.length > 1) { this.ready.push(this.ready.shift()); this.menu = null; Sound.play('cursor'); return; }
    }
    if (Input.pressed('a')) {
      const c = M.cmds[M.i].id; Sound.play('confirm');
      if (c === 'attack') { M.pending = { skill: 'attack' }; this.beginTarget('enemy'); }
      else if (c === 'burst') { M.pending = { burst: true }; this.beginTarget(JOBS[h.job].burst === 'single' ? 'enemy' : 'enemies'); }
      else if (c === 'defend') this.commit({ defend: true }, []);
      else if (c === 'run') this.commit({ run: true }, []);
      else if (c === 'skill') {
        const items = knownSkills(h.m).map(id => {
          const s = SKILLS[id];
          const silenced = h.status.silence && (s.kind === 'magic' || s.kind === 'heal' || s.kind === 'revive');
          return { label: s.name, right: s.mp, act: { skill: id }, target: s.target, disabled: h.mp < s.mp || silenced };
        });
        if (!items.length) { Sound.play('error'); return; }
        M.list = new ListBox(0, 168, 176, 4, items); M.sub = 'skill';
      } else if (c === 'item') {
        const items = Object.keys(S.inv).filter(id => ITEMS[id] && !ITEMS[id].field && S.inv[id] > 0).map(id => {
          const u = ITEMS[id].use;
          const target = u.dmg ? (u.all ? 'enemies' : 'enemy') : u.revive ? 'ko' : u.all ? 'allies' : 'ally';
          return { label: ITEMS[id].name, right: S.inv[id], act: { item: id }, target };
        });
        if (!items.length) { Sound.play('error'); return; }
        M.list = new ListBox(0, 168, 176, 4, items); M.sub = 'item';
      }
    }
  }
  beginTarget(type) {
    const M = this.menu, h = M.h;
    M.ttype = type; M.prevSub = M.sub; M.sub = 'target';
    if (type === 'enemy') { M.pool = this.aliveEnemies; M.ti = 0; }
    else if (type === 'ally') { M.pool = this.heroes.filter(x => x.hp > 0); M.ti = Math.max(0, M.pool.indexOf(h)); }
    else if (type === 'ko') {
      M.pool = this.heroes.filter(x => x.hp <= 0);
      if (!M.pool.length) { Sound.play('error'); M.sub = M.prevSub; return; }
      M.ti = 0;
    } else M.pool = null; // group / self: just confirm
  }
  updateTarget() {
    const M = this.menu;
    if (M.pool) {
      M.pool = M.pool.filter(x => M.ttype === 'ko' ? x.hp <= 0 : (x.isEnemy ? !x.dead : x.hp > 0));
      if (!M.pool.length) { M.sub = M.prevSub; return; }
      M.ti = clamp(M.ti, 0, M.pool.length - 1);
      const n = M.pool.length;
      if (Input.pressed('up') || Input.pressed('left')) { M.ti = (M.ti + n - 1) % n; Sound.play('cursor'); }
      if (Input.pressed('down') || Input.pressed('right')) { M.ti = (M.ti + 1) % n; Sound.play('cursor'); }
    }
    if (Input.pressed('a')) {
      Sound.play('confirm');
      const t = M.ttype, h = M.h;
      const targets = M.pool ? [M.pool[M.ti]] : t === 'self' ? [h] : t === 'allies' ? this.heroes.filter(x => x.hp > 0) : this.aliveEnemies;
      this.commit(M.pending, targets);
    } else if (Input.pressed('b')) { Sound.play('cancel'); M.sub = M.prevSub; }
  }
  commit(act, targets) {
    const h = this.menu.h;
    this.queue.push({ actor: h, ...act, targets });
    this.ready = this.ready.filter(x => x !== h);
    h.atb = -1000; // waiting for the action to run
    this.menu = null;
  }

  // ------------------------------------------------------------ enemy AI
  enemyAI(e) {
    e.atb = -1000;
    let skills = e.skills;
    for (const ph of e.phases) if (e.hp / e.maxhp < ph.below) skills = ph.skills;
    if (!e.phaseAnnounced && skills !== e.skills && e.boss) { e.phaseAnnounced = true; }
    let total = skills.reduce((a, s) => a + s[1], 0), r = Math.random() * total, id = skills[0][0];
    for (const [sid, w] of skills) { if ((r -= w) < 0) { id = sid; break; } }
    const s = SKILLS[id];
    if (s.kind === 'summon' && this.aliveEnemies.length >= 4) id = 'attack';
    if (s.kind === 'buff' && s.st && e.status[s.st[0]]) id = 'attack';
    if (s.kind === 'heal' && e.hp > e.maxhp * 0.6) id = 'attack';
    if (e.status.silence && SKILLS[id].kind === 'magic') id = 'attack';
    const sk = SKILLS[id];
    const foes = this.aliveHeroes;
    let targets;
    if (sk.target === 'enemy') targets = [pick(foes)];
    else if (sk.target === 'enemies') targets = foes;
    else targets = [e];
    return { actor: e, skill: id, targets };
  }

  // ------------------------------------------------------------ action execution
  async runNext() {
    const act = this.queue.shift();
    const a = act.actor;
    if ((a.isEnemy && a.dead) || (!a.isEnemy && a.hp <= 0) || this.state !== 'main') return;
    if (a.status.sleep) { a.atb = 0; return; }
    if (!this.aliveHeroes.length || !this.aliveEnemies.length) return;
    this.busy = true; this.acting = a;
    try { await this.perform(act); } catch (err) { console.error(err); }
    this.acting = null; this.bursting = false;
    a.atb = 0;
    if (!a.isEnemy) a.burst = Math.min(100, a.burst + 3);
    this.tickStatus(a);
    this.busy = false;
    this.checkEnd();
  }
  retarget(act) {
    const a = act.actor;
    const side = t => t.isEnemy ? this.aliveEnemies : this.aliveHeroes;
    return act.targets.map(t => {
      if (!t) return null;
      if (act.skill && SKILLS[act.skill].target === 'ko') return t.hp <= 0 ? t : null;
      if (act.item && ITEMS[act.item].use.revive) return t.hp <= 0 ? t : null;
      if (t.isEnemy ? !t.dead : t.hp > 0) return t;
      const alt = side(t); return alt.length ? pick(alt) : null;
    }).filter((t, i, arr) => t && arr.indexOf(t) === i);
  }
  async perform(act) {
    const a = act.actor;
    if (act.defend) { a.status.defend = 1; this.say(a.name + ' defends.', 40); await sleep(30); return; }
    if (act.run) {
      const ps = avg(this.aliveHeroes.map(h => h.spd)), es = avg(this.aliveEnemies.map(e => e.spd));
      if (Math.random() < clamp(0.55 + (ps - es) * 0.03, 0.2, 0.95)) {
        this.say('Escaped!', 50); Sound.play('stairs');
        if (R3.ok) { this.state = 'fled'; this.t = 0; return; }
        for (let i = 0; i < 20; i++) { for (const h of this.heroes) h.ox += 2; await sleep(1); }
        this.state = 'fled'; this.t = 0; return;
      }
      this.say("Couldn't escape!", 50); Sound.play('error'); await sleep(40); return;
    }
    if (act.burst) return this.performBurst(act);
    if (act.item) return this.performItem(act);
    const s = SKILLS[act.skill];
    if (!a.isEnemy && s.mp) {
      if (a.mp < s.mp) { this.say('Not enough MP!', 40); await sleep(30); return; }
      a.mp -= s.mp;
    }
    let targets = this.retarget(act);
    if (!targets.length) return;
    if (act.skill !== 'attack') this.say(s.name, 50);
    await this.approach(a, s.kind === 'phys' || s.kind === 'steal' ? 'attack' : 'cast', targets, act.skill, s);
    if (!a.isEnemy && act.skill === 'attack' && chance(0.35)) Sound.clip((CAST[a.id].clips || {}).attack);
    if (s.kind === 'summon') {
      const ids = ENEMIES[a.id].summons || [];
      for (const id of ids) { const e = this.addEnemy(id); if (e) e.atb = 0; }
      this.layoutEnemies(); Sound.play('dark'); await sleep(30);
    } else {
      const v = this.v3, phys = s.kind === 'phys' || s.kind === 'steal';
      if (v) await v.strike(a, targets, s);
      this.effect(s.fx, targets, a, s);
      await sleep(v && phys && s.fx !== 'quake' ? 1 : v ? { flare: 16, dark: 32, ice: 14 }[s.fx] || 12 : 18);
      const hits = s.hits || 1;
      for (let k = 0; k < hits; k++) {
        for (const t of targets) {
          if (t.isEnemy ? t.dead : (t.hp <= 0 && s.kind !== 'revive')) continue;
          this.applySkill(a, t, act.skill, s);
        }
        if (hits > 1) { const left = targets.filter(t => t.hp > 0); await sleep(v ? 4 : 12); if (k < hits - 1 && left.length) { if (v) await v.strike(a, left, s); this.effect(s.fx, left, a, s); } }
      }
      await sleep(v && !phys ? 30 : 20);
    }
    await this.retreat(a);
    await this.reapDead();
  }
  applySkill(a, t, id, s) {
    switch (s.kind) {
      case 'phys': case 'magic': case 'drain': {
        const r = calcDamage(a, t, s, this);
        if (r.miss) { this.pop(t, 'Miss', '#c0c0ff'); Sound.play('miss'); break; }
        this.damage(t, r.dmg, r.crit);
        if (s.kind === 'drain' && r.dmg > 0) { a.hp = Math.min(a.maxhp, a.hp + r.dmg); this.pop(a, r.dmg, '#80ff80'); }
        if (s.st && r.dmg >= 0 && t.hp > 0) this.tryStatus(t, s.st[0], s.st[1]);
        if (s.steal && t.isEnemy) this.trySteal(a, t);
        break;
      }
      case 'heal': {
        const amt = Math.round(s.pow * (a.mag + a.lv) / 4 * rand(0.95, 1.05));
        if (!t.isEnemy && t.hp > 0) { t.hp = Math.min(t.maxhp, t.hp + amt); this.pop(t, amt, '#80ff80'); }
        else if (t.isEnemy) { t.hp = Math.min(t.maxhp, t.hp + amt); this.pop(t, amt, '#80ff80'); }
        break;
      }
      case 'revive': if (t.hp <= 0) { t.hp = Math.max(1, Math.floor(t.maxhp * s.pow)); t.atb = 0; t.status = t.m.status = {}; this.pop(t, 'Revived', '#80ff80'); } break;
      case 'cure': for (const k in t.status) if (STATUS[k] && STATUS[k].bad) delete t.status[k]; this.pop(t, 'Cured', '#80ff80'); break;
      case 'buff': t.status[s.st[0]] = STATUS[s.st[0]].turns; this.pop(t, STATUS[s.st[0]].name, STATUS[s.st[0]].col); Sound.play('buff'); break;
      case 'debuff': this.tryStatus(t, s.st[0], s.st[1], true); break;
      case 'steal': this.trySteal(a, t); break;
    }
  }
  tryStatus(t, st, p, verbose) {
    if (t.boss && (st === 'death' || st === 'sleep' || st === 'silence')) { if (verbose) { this.pop(t, 'Immune', '#c0c0c0'); } return; }
    if (t.boss) p *= 0.4;
    if (t.ward && t.ward.includes(st)) { if (verbose) this.pop(t, 'Warded', '#c0c0c0'); return; }
    if (!chance(p)) { if (verbose) { this.pop(t, 'Miss', '#c0c0ff'); Sound.play('miss'); } return; }
    if (st === 'death') { this.damage(t, t.hp, true); return; }
    t.status[st] = STATUS[st].turns; this.pop(t, STATUS[st].name, STATUS[st].col); Sound.play('debuff');
  }
  trySteal(a, t) {
    if (!t.steal) { this.say('Nothing to steal.', 40); return; }
    const p = clamp(0.4 + (a.lv - t.lv) * 0.03 + (a.spd - t.spd) * 0.01, 0.15, 0.9) * (t.boss ? 0.6 : 1);
    if (chance(p)) { addItem(t.steal, 1); this.say('Stole ' + itemDef(t.steal).name + '!', 60); Sound.play('steal'); t.steal = null; }
    else this.say("Couldn't steal.", 40);
  }
  damage(t, dmg, crit) {
    if (dmg < 0) { t.hp = Math.min(t.maxhp, t.hp - dmg); this.pop(t, -dmg, '#80ff80'); return; }
    t.hp = Math.max(0, t.hp - dmg);
    t.flash = 10; if (this.v3) this.v3.hurt(t, dmg, crit); this.pop(t, dmg, crit ? '#ffe040' : '#fff', crit);
    if (t.isEnemy && t.fleeAt && t.hp > 0 && t.hp < t.maxhp * t.fleeAt) { t.hp = 0; t.fled = true; this.say(t.name + ' ran away!', 90); }
    Sound.play(crit ? 'crit' : 'hit'); if (crit) G.shake = 8;
    if (t.status.sleep) delete t.status.sleep;
    if (!t.isEnemy) {
      t.burst = Math.min(100, t.burst + dmg / t.maxhp * 150);
      if (t.hp <= 0) { t.status = t.m.status = {}; t.atb = 0; this.ready = this.ready.filter(x => x !== t); Sound.play('die'); Sound.clip((CAST[t.id].clips || {}).ko); }
      else if (dmg > t.maxhp * 0.3 && chance(0.5)) Sound.clip((CAST[t.id].clips || {}).hurt);
    }
  }
  async reapDead() {
    let any = false;
    for (const e of this.enemies) if (!e.dead && e.hp <= 0) {
      e.dead = true; any = true; if (this.v3) this.v3.died(e); Sound.play(e.fled ? 'stairs' : 'enemydie');
      this.won.exp += e.exp; this.won.gil += e.gil;
      if (e.drop && chance(e.drop[1])) this.won.items.push(e.drop[0]);
    }
    if (any) await sleep(this.v3 ? 45 : 25);
  }
  tickStatus(b, skipped) {
    if (b.status.defend && !skipped) delete b.status.defend;
    for (const k of Object.keys(b.status)) {
      if (k === 'defend') continue;
      if (k === 'poison' && b.hp > 0) { const d = Math.max(1, Math.floor(b.maxhp * (b.boss ? 0.02 : 0.06))); b.hp = Math.max(b.isEnemy ? 0 : 1, b.hp - d); this.pop(b, d, '#c080ff'); }
      if (--b.status[k] <= 0) delete b.status[k];
    }
    if (b.isEnemy && b.hp <= 0) this.reapDead().then(() => this.checkEnd());
  }
  async performItem(act) {
    const a = act.actor, d = ITEMS[act.item], u = d.use;
    if (!S.inv[act.item]) { this.say('None left!', 40); await sleep(30); return; }
    addItem(act.item, -1);
    let targets = this.retarget(act);
    this.say(d.name, 50); const s = u.dmg ? { kind: 'magic', fx: u.fx || 'fire', el: u.el } : { kind: 'heal', fx: 'heal' };
    await this.approach(a, 'cast', targets, null, s);
    if (!targets.length) { await this.retreat(a); return; }
    if (this.v3) await this.v3.strike(a, targets, s);
    if (u.dmg) {
      this.effect(u.fx || 'fire', targets, a, s); await sleep(20);
      for (const t of targets) { const m = elemMul(t, u.el); this.damage(t, Math.round(u.dmg * m * rand(0.95, 1.05)), false); }
    } else {
      this.effect('heal', targets, a); await sleep(16);
      for (const t of targets) {
        if (u.revive) { if (t.hp <= 0) { t.hp = Math.max(1, Math.floor(t.maxhp * u.revive)); t.atb = 0; this.pop(t, 'Revived', '#80ff80'); } continue; }
        if (t.hp <= 0) continue;
        if (u.hp) { const v = Math.min(u.hp, t.maxhp - t.hp); t.hp += v; this.pop(t, v, '#80ff80'); }
        if (u.mp) { const v = Math.min(u.mp, t.maxmp - t.mp); t.mp += v; this.pop(t, v + ' MP', '#80c0ff', false, 10); }
        if (u.cure) { for (const c of u.cure) delete t.status[c]; this.pop(t, 'Cured', '#80ff80'); }
      }
    }
    await sleep(20);
    await this.retreat(a);
    await this.reapDead();
  }
  async performBurst(act) {
    const a = act.actor, c = CAST[a.id];
    a.burst = 0; this.bursting = true;
    this.say(c.burstName || 'Burst', 80);
    Sound.clip((c.clips || {}).burst); Sound.play('burst'); if (R3.ok) { POST.flash = 0.5; POST.hit(0.8); } else G.flash = 12;
    const bt = JOBS[a.job].burst, foes = bt === 'heal' ? this.heroes : bt === 'single' ? this.retarget(act) : this.aliveEnemies, v = this.v3;
    await this.approach(a, 'cast', foes, null, { kind: 'magic', fx: bt === 'heal' ? 'heal' : 'flare', el: 'fire' }); await sleep(v ? 34 : 20);
    if (v && bt !== 'heal' && foes.length) { this.bursting = false; a.act = null; const id = bt === 'single' ? 'dragonfist' : bt === 'all' ? 'mortar' : 'attack'; await v.approach(a, foes, id, SKILLS[id], 'fire'); if (bt !== 'multi') await v.strike(a, foes, SKILLS[id]); }
    else if (v) v.cut('targets', a);
    if (bt === 'heal') {
      this.effect('holy', this.heroes, a); await sleep(20);
      for (const t of this.heroes) {
        if (t.hp <= 0) { t.hp = Math.floor(t.maxhp * 0.5); t.atb = 0; this.pop(t, 'Revived', '#80ff80'); continue; }
        const v = t.maxhp - t.hp; t.hp = t.maxhp; this.pop(t, v, '#80ff80');
        for (const k in t.status) if (STATUS[k] && STATUS[k].bad) delete t.status[k];
        t.status.regen = STATUS.regen.turns;
      }
    } else if (bt === 'single') {
      const t = this.retarget(act)[0] || pick(this.aliveEnemies);
      if (t) { this.effect(v ? 'flare' : 'holy', [t], a); await sleep(14); const r = calcDamage(a, t, { kind: 'phys', pow: 4.2, el: 'holy' }, this, true); this.damage(t, r.dmg, true); G.shake = 14; }
    } else if (bt === 'all') {
      this.effect('flare', this.aliveEnemies, a); await sleep(20);
      for (const t of this.aliveEnemies) { const r = calcDamage(a, t, { kind: 'magic', pow: 26 + a.lv * 1.4 }, this, true); this.damage(t, r.dmg, false); }
      G.shake = 14;
    } else {
      for (let i = 0; i < 7; i++) {
        const alive = this.aliveEnemies.filter(e => e.hp > 0); if (!alive.length) break;
        const t = pick(alive); if (v) { v.target = [t]; await v.strike(a, [t], { hits: 7 }); } this.effect('slash', [t], a, { kind: 'phys' }); await sleep(v ? 2 : 7);
        const r = calcDamage(a, t, { kind: 'phys', pow: 1.0 }, this, true); this.damage(t, r.dmg, false);
      }
    }
    await sleep(30);
    await this.retreat(a);
    await this.reapDead();
  }
  async approach(a, pose, targets = [], id, s = {}) {
    if (this.v3) return this.v3.approach(a, targets, id, s, s.el || (FXC[s.fx] ? s.fx : 'holy'));
    if (a.isEnemy) { a.flash = 0; for (let i = 0; i < 2; i++) { a.flash = 4; await sleep(8); } return; }
    a.pose = pose;
    for (let i = 0; i < 6; i++) { a.ox -= 3; await sleep(1); }
  }
  async retreat(a) {
    if (this.v3) return this.v3.retreat(a);
    if (a.isEnemy) return;
    for (let i = 0; i < 6; i++) { a.ox += 3; await sleep(1); }
    a.ox = 0; a.pose = null;
  }
  checkEnd() {
    if (this.state !== 'main') return;
    if (!this.aliveEnemies.length) this.victory();
    else if (!this.aliveHeroes.length) { this.state = 'defeat'; this.t = 0; Music.stop(); Sound.play('die'); }
  }
  victory() {
    this.state = 'victory'; this.t = 0; this.menu = null; this.ready = [];
    Music.play('victory');
    const alive = this.aliveHeroes;
    const pages = [];
    const lead = pick(alive); if (lead) Sound.clip((CAST[lead.id].clips || {}).victory);
    S.gil += this.won.gil;
    for (const it of this.won.items) addItem(it, 1);
    pages.push(['Victory!', `EXP ${this.won.exp}`, `Gil ${this.won.gil}`, ...this.won.items.map(i => 'Found ' + itemDef(i).name)]);
    for (const h of alive) {
      const r = gainExp(h.m, this.won.exp);
      if (r.levels) {
        const lines = [`${h.name} is now Lv ${h.m.lv}!`];
        for (const s of r.learned) lines.push('Learned ' + SKILLS[s].name + '!');
        pages.push(lines);
      }
    }
    for (const h of this.heroes) { for (const k in h.status) delete h.status[k]; }
    this.victoryPages = pages; this.vp = 0; this.vt = 0;
    S.battles++;
  }
  updateVictory() {
    this.vt++;
    if (this.vt === 1 && this.vp > 0) Sound.play('levelup');
    if (this.vt > 20 && (Input.pressed('a') || Input.pressed('b'))) {
      this.vp++; this.vt = 0;
      if (this.vp >= this.victoryPages.length) this.finish();
    }
  }
  finish() {
    if (this.result) return;
    for (const h of this.heroes) { for (const k in h.status) delete h.status[k]; if (h.hp > 0) h.hp = Math.max(1, h.hp); }
    this.result = this.state === 'victory' ? 'win' : this.state === 'fled' ? 'fled' : 'lose';
    Scenes.pop(this, this.result);
  }

  // ------------------------------------------------------------ feedback helpers
  say(text, frames = 60) { this.banner = { text, until: this.t + frames }; }
  pop(b, v, col = '#fff', big = false, dy = 0) { this.pops.push({ x: b.cx + b.ox + rand(-4, 4), y: b.cy - 6 + dy, v: String(v), col, t: 0, big }); }
  effect(type, targets, from, s) {
    if (this.v3) this.v3.effect(type, targets, from, s && s.el, s && (s.kind === 'phys' || s.kind === 'steal'));
    else for (const t of targets) this.fx.push({ type, x: t.cx, y: t.cy, t: 0, dur: 30, size: t.isEnemy ? (t.size * 8) : 16 });
    const snd = { slash: 'slash', bigslash: 'slash', hit: 'hit', beam: 'slash', fire: 'fire', ice: 'ice', bolt: 'bolt', holy: 'holy', dark: 'dark',
      heal: 'heal', buff: 'buff', debuff: 'debuff', flare: 'burst', quake: 'quake', steal: 'steal' }[type];
    if (snd && snd !== 'hit') Sound.play(snd);
    if (type === 'quake') G.shake = 20;
    if (!R3.ok && (type === 'flare' || type === 'bolt')) G.flash = 6;
  }

  // ------------------------------------------------------------ drawing
  draw() {
    if (R3.ok) { this.v3.draw(); this.drawOverlay(); return; }
    drawBattleBg(this.bg, this.opts.scene, this.t);
    const intro = Math.min(1, this.t / 30);
    // enemies
    for (const e of this.enemies) {
      if (e.alpha <= 0) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, e.alpha);
      const x = e.cx - (1 - intro) * 200;
      if (e.dead) { ctx.filter = 'brightness(2) saturate(0)'; }
      if (e.flash > 0 && e.flash % 4 < 2) ctx.filter = 'brightness(3)';
      if (e.kind === 'human') {
        const look = CAST[e.cast].look, sc = e.size, spr = charSprite(look, 'right', 0, e.flash ? 'attack' : 'walk');
        ctx.drawImage(spr, x - 8 * sc, e.cy - 8 * sc, 16 * sc, 16 * sc);
      } else {
        const sc = e.size, spr = monSprite(e.kind, e.pal);
        const bob = e.dead ? 0 : Math.sin((this.t + e.cx) / 12) * (e.kind === 'bat' || e.kind === 'wraith' || e.kind === 'eye' ? 2 : 0.5);
        ctx.drawImage(spr, x - 8 * sc, e.cy - 8 * sc + bob, 16 * sc, 16 * sc);
      }
      ctx.restore();
      if (e.status.sleep && !e.dead) txt('z', e.cx + e.size * 6, e.cy - e.size * 8 - (this.t / 4 % 8), '#a0a0ff');
    }
    // heroes
    for (const h of this.heroes) {
      const x = h.cx + h.ox + (1 - intro) * 100, y = h.cy;
      ctx.save();
      if (h.flash > 0 && h.flash % 4 < 2) ctx.filter = 'brightness(3)';
      if (h.hp <= 0) {
        ctx.filter = 'grayscale(1) brightness(0.7)';
        ctx.translate(x, y + 8); ctx.rotate(-Math.PI / 2);
        ctx.drawImage(charSprite(h.look, 'left', 0, 'hurt'), -16, -16, 32, 32);
      } else {
        const ready = this.menu && this.menu.h === h;
        const pose = h.pose || (h.hp < h.maxhp * 0.25 || h.status.sleep ? 'hurt' : 'walk');
        const fr = ready ? Math.floor(this.t / 8) % 4 : 0;
        const spr = charSprite(h.look, 'left', fr, pose);
        ctx.drawImage(spr, x - 16, y - 16, 32, 32);
        if (h.status.protect) { ctx.globalAlpha = 0.3; ctx.strokeStyle = '#ffe040'; ctx.strokeRect(x - 15, y - 16, 30, 32); }
      }
      ctx.restore();
      if (h.status.sleep && h.hp > 0) txt('z', x + 10, y - 20 - (this.t / 4 % 8), '#a0a0ff');
      if (h.status.poison && h.hp > 0) { ctx.fillStyle = '#c060ff'; ctx.fillRect(x - 14, y - 18, 3, 3); }
    }
    this.drawOverlay();
  }
  drawOverlay() {
    for (const f of this.fx) drawFx(f);
    const boss = this.enemies.find(e => e.boss && !e.dead);
    if (boss && this.state === 'main') { const w = 190, x = SW / 2 - w / 2; txt(boss.name, SW / 2, 7, '#ffe2b0', 'center', 11, DISPLAY_FONT); bar(x, 22, w, 3.4, boss.hp / boss.maxhp, '#e0443c'); }
    for (const p of this.pops) {
      const big = p.big, num = /^-?\d/.test(p.v), k = p.t < 7 ? 1 + (1 - p.t / 7) * (big ? 1.5 : 0.8) : 1, y = p.y - 4 - Math.min(10, p.t * 0.9) - (p.t > 34 ? (p.t - 34) * 0.4 : 0);
      ctx.save(); ctx.globalAlpha = p.t > 38 ? (50 - p.t) / 12 : 1; ctx.translate(p.x, y); ctx.scale(k, k);
      ctx.font = `${num ? 'italic ' : ''}700 ${big ? 21 : num ? 15 : 11}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = big ? 3 : 2.2; ctx.strokeStyle = 'rgba(8,8,20,0.8)'; ctx.strokeText(p.v, 0, 0); ctx.fillStyle = p.col; ctx.fillText(p.v, 0, 0);
      if (big && num) { ctx.font = `700 6.5px ${FONT}`; ctx.fillStyle = '#fff4d0'; ctx.strokeText('CRITICAL', 0, -13); ctx.fillText('CRITICAL', 0, -13); } ctx.restore();
    }
    if (this.banner && this.t < this.banner.until && this.state !== 'victory') { const w = textW(this.banner.text, 11) + 40, y = boss ? 31 : 8, g = ctx.createLinearGradient(SW / 2 - w / 2, 0, SW / 2 + w / 2, 0); g.addColorStop(0, 'rgba(6,10,24,0)'); g.addColorStop(0.2, 'rgba(6,10,24,0.78)'); g.addColorStop(0.8, 'rgba(6,10,24,0.78)'); g.addColorStop(1, 'rgba(6,10,24,0)'); ctx.fillStyle = g; ctx.fillRect(SW / 2 - w / 2, y, w, 18); txt(this.banner.text, SW / 2, y + 3.5, '#fff', 'center', 11); }
    if (this.state !== 'victory') { this.drawPanel(); if (this.menu) this.drawMenu(); }
    else if (this.victoryPages && this.vp < this.victoryPages.length) {
      const lines = this.victoryPages[this.vp], h = lines.length * 14 + 20, y = SH - h - 14; win(60, y, 200, h);
      lines.forEach((l, i) => txt(l, SW / 2, y + 9 + i * 14 + (i ? 3 : 0), i === 0 ? '#ffe080' : '#fff', 'center', i ? 10 : 13, i ? FONT : DISPLAY_FONT));
    }
    if (this.state === 'defeat') txt('The party has fallen', SW / 2, 100, '#ff9a90', 'center', 20, DISPLAY_FONT);
  }
  drawPanel() {
    const w = 170, rh = 19, h = this.heroes.length * rh + 9, x = SW + VX - w - 7, y = SH - h - 7; win(x, y, w, h);
    this.heroes.forEach((b, i) => {
      const yy = y + 5 + i * rh, on = this.menu && this.menu.h === b, ko = b.hp <= 0, low = b.hp < b.maxhp / 4;
      if (on) { const g = ctx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, 'rgba(255,196,90,0.30)'); g.addColorStop(1, 'rgba(255,196,90,0)'); ctx.fillStyle = g; ctx.fillRect(x + 1.5, yy - 1, w - 3, rh - 1); }
      drawPortrait(b.id, x + 6, yy + 0.5, 15);
      txt(b.name.split(' ')[0].slice(0, 9), x + 26, yy, ko ? '#ff7a70' : on ? '#ffe0a0' : '#fff', 'left', 9.5);
      txt(String(b.hp), x + 104, yy - 0.5, ko ? '#ff7a70' : low ? '#ffd040' : '#fff', 'right', 10); bar(x + 66, yy + 11.5, 38, 2.4, b.hp / b.maxhp, low ? '#ff8a3a' : '#5ad08a');
      txt(String(b.mp), x + 132, yy - 0.5, '#a8ccff', 'right', 10); bar(x + 110, yy + 11.5, 22, 2.4, b.mp / b.maxmp, '#4a90f0');
      const full = b.atb >= 100, bu = b.burst >= 100; bar(x + 26, yy + 11.5, 34, 2.4, ko ? 0 : b.atb < 0 ? 1 : b.atb / 100, full || b.atb < 0 ? '#ffd27a' : '#d8e0f0');
      const cx = x + w - 15, cy = yy + 8, r = 5.6; ctx.lineWidth = 1.7; ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.29); ctx.stroke(); // burst gauge
      if (b.burst > 1) { ctx.save(); ctx.strokeStyle = bu ? '#ffe890' : '#ff8a3a'; if (bu) { ctx.shadowColor = '#ffb040'; ctx.shadowBlur = (8 + 5 * Math.sin(G.frame / 6)) * PX / 3; } ctx.beginPath(); ctx.arc(cx, cy, r, -1.57, -1.57 + 6.283 * Math.min(1, b.burst / 100)); ctx.stroke(); ctx.restore(); if (bu) txt('B', cx, cy - 4, '#ffe890', 'center', 7); }
    });
  }
  drawMenu() {
    const M = this.menu, x = -VX + 7, h = M.cmds.length * 13 + 10, y = SH - h - 7; win(x, y, 78, h);
    M.cmds.forEach((c, i) => txt(c.label, x + 17, y + 5.5 + i * 13, c.color || (M.i === i ? '#ffe9c0' : '#dfe6f6'))); if (!M.sub) cursor(x + 3, y + 5.5 + M.i * 13, 70);
    if (M.sub === 'skill' || M.sub === 'item' || (M.sub === 'target' && (M.prevSub === 'skill' || M.prevSub === 'item'))) {
      M.list.x = x + 81; M.list.w = 132; M.list.y = SH - 7 - (M.list.rows * M.list.rowH + 12); M.list.draw(M.sub !== 'target');
      const cur = M.list.cur;
      if (cur && M.sub !== 'target') { const d = cur.act.skill ? SKILLS[cur.act.skill] : ITEMS[cur.act.item], desc = d.desc || (cur.act.skill ? skillDesc(d) : ''); if (desc) { win(x, M.list.y - 24, 213, 21); txt(desc, x + 9, M.list.y - 19, '#dfe6f6', 'left', 9); } }
    }
    if (M.sub === 'target') {
      const list = M.pool ? [M.pool[M.ti]] : M.ttype === 'self' ? [M.h] : M.ttype === 'allies' ? this.aliveHeroes : this.aliveEnemies;
      for (const t of list) { // a gold marker over each target; foes also show their name and health
        if (!t) continue; const tx = t.cx, ty = Math.max(16, (t.top != null ? t.top : t.cy - t.size * 8) - 6 + Math.sin(G.frame / 8) * 1.5);
        ctx.save(); ctx.fillStyle = '#ffd27a'; ctx.shadowColor = '#ffa030'; ctx.shadowBlur = 8 * PX / 3; ctx.beginPath(); ctx.moveTo(tx - 5, ty - 7); ctx.lineTo(tx, ty - 4.5); ctx.lineTo(tx + 5, ty - 7); ctx.lineTo(tx, ty + 1); ctx.closePath(); ctx.fill(); ctx.restore();
        if (t.isEnemy && !t.boss) { const w = Math.max(56, textW(t.name, 9) + 12), py = ty - 25 < 2 ? ty + 4 : ty - 26; win(tx - w / 2, py, w, 17); txt(t.name, tx, py + 2, '#fff', 'center', 9); bar(tx - w / 2 + 5, py + 12.4, w - 10, 1.8, t.hp / t.maxhp, '#e0443c'); }
      }
    }
  }
}

function skillDesc(d) {
  const who = { enemy: 'one foe', enemies: 'all foes', ally: 'one ally', allies: 'the party', self: 'self', ko: 'a fallen ally' }[d.target];
  const what = d.kind === 'magic' ? (d.el ? d.el[0].toUpperCase() + d.el.slice(1) + ' magic' : 'Pure magic') : d.kind === 'heal' ? 'Restores HP' : d.kind === 'phys' ? 'Physical attack' : d.kind;
  return `${what} on ${who}.`;
}
function avg(a) { return a.reduce((x, y) => x + y, 0) / Math.max(1, a.length); }
function elemMul(t, el) {
  if (!el) return 1;
  const m = t.el && t.el[el];
  return m === undefined ? 1 : m;
}
function calcDamage(a, t, s, battle, noMiss) {
  let dmg, crit = false;
  const el = s.el || (s === SKILLS.attack ? a.weaponEl : null);
  if (s.kind === 'phys') {
    const hitP = (a.status.blind ? 0.5 : 0.96) - (t.isEnemy ? 0 : 0.02);
    if (!noMiss && !chance(hitP)) return { miss: true };
    const atk = a.isEnemy ? a.str : a.str + a.atk;
    dmg = atk * (a.isEnemy ? 1.1 + a.lv * 0.055 : 1.2 + a.lv * 0.08) * (s.pow || 1) * 60 / (60 + t.def);
    if (a.status.brave) dmg *= 1.5;
    if (t.status.protect) dmg *= 0.5;
    if (chance(a.job === 'brawler' ? 0.12 : 0.06)) { crit = true; dmg *= 1.8; }
  } else {
    dmg = (s.pow || 10) * (a.mag + a.lv) / 6 * 60 / (60 + t.mdef);
    if (t.status.shell) dmg *= 0.5;
  }
  if (t.status.defend) dmg *= 0.5;
  const m = elemMul(t, el);
  dmg = Math.round(dmg * m * rand(0.92, 1.08));
  if (m > 0 && dmg < 1) dmg = 1;
  if (m < 0) return { dmg, crit: false };          // absorbed: negative = healing
  return { dmg: Math.min(9999, dmg), crit };
}

// ------------------------------------------------------------ backgrounds & effects
// ------------------------------------------------------------ 3D battle view: staging, acting, camera
// How each move is performed: act, frames until it lands (at rate 1), playback rate, and whether the fighter
// runs up to the target (melee) or attacks from where they stand.
const ACT_HIT = { punch: 11, jab: 4, uppercut: 14, kick: 12, slash: 13, thrust: 16, shoot: 6, wave: 44, throw_: 10, monster: 12 };
const MOVES = {
  groundwave: { acts: ['wave'], rate: 1.7, wave: 'ki' }, knucklerush: { acts: ['punch', 'uppercut'], melee: 1, el: 'fire' }, risingtackle: { acts: ['uppercut'], melee: 1, el: 'ki', leap: 1 },
  geyser: { acts: ['wave'], rate: 1.7 }, triplegeyser: { acts: ['wave'], rate: 1.7 }, crackshoot: { acts: ['kick'], melee: 1, el: 'fire', leap: 1, spin: 1 }, risingdragon: { acts: ['uppercut'], melee: 1, el: 'fire', leap: 1 },
  whirlwind: { acts: ['kick'], melee: 1, spin: 3, el: 'ki' }, steal: { acts: ['jab'], melee: 1 }, kiblast: { acts: ['wave'], rate: 1.7, shot: 'ki', s: 0.26 }, kiburst: { acts: ['wave'], rate: 1.3, shot: 'ki', s: 0.5 },
  dragonfist: { acts: ['uppercut'], melee: 1, el: 'fire', leap: 1 }, grenade: { acts: ['throw_'], shot: 'fire', s: 0.12, arc: 1.8 }, mortar: { acts: ['shoot'], shot: 'fire', s: 0.2, arc: 4 }
};
class BattleView {
  constructor(b) {
    this.b = b; this.scene = buildStage(b.bg, b.enemies.length);
    const still = b.opts.scene && Img.get(CONFIG.scenes[b.opts.scene]);
    if (still) { const tex = new THREE.Texture(still); tex.encoding = THREE.sRGBEncoding; tex.needsUpdate = true; this.scene.background = tex; this.scene.children[0].visible = false; this.scene.fog = null; }
    this.cam = stageCamera(); this.cam.setViewOffset(VW, SH, 0, 14, VW, SH); // the action sits a little above the command windows
    this.pos = V3(-5, 6.5, -7); this.look = V3(0, 1, 0); this.fov = 40; this.kick = 0; this.shot = { mode: 'idle', t: 0 };
    this.fx = new VFX(this.scene); this.t = b.t; this.freeze = 0;
    for (const x of [...b.heroes, ...b.enemies]) this.model(x);
    try { R3.renderer.compile(this.scene, this.cam); } catch (e) { /* only a warm-up */ }
  }
  model(x) {
    if (x.model) return x.model; let m, sc;
    if (!x.isEnemy) { m = buildCharacter(x.look, x.id, x.job); sc = 1; }
    else if (x.kind === 'human') { m = buildCharacter(CAST[x.cast].look, x.cast, null); sc = 1 + (x.size - 2) * 0.16; }
    else { m = buildMonster(x.kind, x.pal, x.form); sc = 1 + (x.size - 2) * 0.4; }
    m.scale.setScalar(sc); m.userData.base = sc; x.h = (m.userData.h || 1.8) * sc; x.p3 = this.home(x); x.yaw = x.isEnemy ? 0 : Math.PI; m.position.copy(x.p3); this.scene.add(m); return (x.model = m);
  }
  home(x) {
    if (x.isEnemy) return V3((x.sy - 92) / 19, 0, -1.8 - (160 - x.sx) / 32);
    const n = this.b.heroes.length, i = this.b.heroes.indexOf(x); return V3((i - (n - 1) / 2) * 1.55 + 0.4, 0, 3.0 + i * 0.28);
  }
  // ---- things the battle script waits for
  moveOf(a, id, s) {
    if (MOVES[id]) return MOVES[id]; const gun = !a.isEnemy && a.job === 'gunner';
    if (gun && s.kind === 'phys') return { acts: ['shoot'], gun: 1 };
    if (s.kind !== 'phys' && s.kind !== 'steal') return { cast: 1 };
    if (!a.isEnemy) return a.job === 'monk' ? { acts: ['kick', 'punch'], melee: 1 } : { acts: ['punch', 'uppercut', 'jab'], melee: 1 };
    if (a.kind === 'jetski') return { acts: ['monster'], melee: 1 };
    const st = a.kind === 'human' ? a.model && a.model.userData.style : null; return st ? { acts: st === 'sword' ? ['slash', 'thrust'] : st === 'gun' ? ['shoot'] : ['punch', 'kick'], melee: st !== 'gun', gun: st === 'gun' ? 1 : 0 } : { acts: ['monster'], melee: 1 };
  }
  go(x, to, dur, arc = 0, run = true, back = false) { x.tw = { a: x.p3.clone(), b: to, t: 0, dur, arc, run, back }; return sleep(dur); }
  centre(L, y = 0) { const c = V3(); for (const t of L) c.add(t.p3); c.multiplyScalar(1 / Math.max(1, L.length)); c.y = y; return c; }
  async approach(a, targets, id, s, el) {
    const mv = a.mv = this.moveOf(a, id, s); a.k = 0; this.target = targets;
    if (mv.melee && targets.length) {
      const c = this.centre(targets), d = a.p3.clone().sub(c).setY(0).normalize(), one = targets.length === 1, beast = one && (targets[0].isEnemy ? !/human|thug|knight/.test(targets[0].kind) : 0), reach = (one ? Math.max(0.75, targets[0].h * 0.3) + (beast ? 0.4 : 0) + (a.isEnemy ? Math.max(0.35, a.h * 0.28) : 0.3) : 1.5) + (a.kind === 'jetski' ? a.h * 0.8 : 0), to = c.addScaledVector(d, reach), dist = to.distanceTo(a.p3);
      this.cut('chase', a); this.fx.dust(a.p3, 8, 0.3); await this.go(a, to, Math.round(clamp(dist * 3.4, 12, 22)));
    } else if (mv.acts) { this.cut('side', a); if (mv.shot || mv.wave) this.fx.gather(a.p3.clone().add(V3(0, a.h * 0.5, 0)), mv.shot || mv.wave, 30, 0.9); await sleep(10); }
    else { this.cut('caster', a); a.act = { name: 'cast', t: 0, rate: 1 }; this.fx.circle(a.p3, el, 1.15, 62, 0.9); this.fx.gather(a.p3.clone().add(V3(0, a.h * 0.8, 0)), el, 34, 1.3); this.fx.light(a.p3.clone().setY(a.h * 0.6), el, 5, 0.97); await sleep(26); }
  }
  // plays one blow and resolves at the moment it lands
  async strike(a, targets, s) {
    const mv = a.mv; if (!mv || !mv.acts) { this.cut('targets', a); return sleep(4); }
    const name = mv.acts[a.k++ % mv.acts.length], rate = (mv.rate || 1.05) * (s.hits > 1 ? 1.35 : 1), hit = Math.ceil(ACT_HIT[name] / rate); a.act = { name: name === 'monster' ? 'attack' : name, t: 0, rate, spin: mv.spin, leap: mv.leap, trail: mv.melee && !a.isEnemy ? mv.el || 'hit' : null };
    await sleep(hit); if (a.isEnemy && a.kind !== 'human' && a.kind !== 'thug') Sound.play('slash');
    const from = this.hand(a), aim = t => t.p3.clone().add(V3(0, t.h * 0.55, 0));
    if (mv.gun) { Sound.play('hit'); for (const t of targets) for (let i = 0; i < 3; i++) this.fx.at(i * 2, () => this.fx.tracer(this.hand(a), aim(t).add(V3(rand(-0.15, 0.15), rand(-0.2, 0.2), 0)))); await sleep(3); this.cut('targets', a); }
    else if (mv.shot) { for (const t of targets) this.fx.shot(from.clone(), aim(t), mv.shot, mv.arc ? 20 : 13, mv.s, mv.arc || 0); this.cut('targets', a); await sleep(mv.arc ? 20 : 13); }
    else if (mv.wave) { const c = targets[0].p3.clone(), n = 9; for (let i = 0; i <= n; i++) this.fx.at(i * 1.5, () => { const p = a.p3.clone().lerp(c, (i + 1) / (n + 1)); this.fx.flames(p, 7, 0.12, 0.075, 'ki'); this.fx.light(p.setY(0.3), 'ki', 7); }); this.cut('targets', a); await sleep(14); }
  }
  hand(a) { const P = a.model.userData.P, v = V3(); if (P && P.muzzle) P.muzzle.getWorldPosition(v); else if (P && P.arms) P.arms[0].hand.getWorldPosition(v); else { v.copy(a.p3); v.y = a.h * 0.6; v.z += a.isEnemy ? 0.4 : -0.4; } return v; }
  async retreat(a) {
    if (this.v3) return this.v3.retreat(a);
    const away = a.p3.distanceTo(this.home(a)) > 0.3; await sleep(6); a.act = null; this.cut('idle');
    if (away) { this.fx.dust(a.p3, 6, 0.25); await this.go(a, this.home(a), 15, 0.55, false, true); this.fx.dust(a.p3, 6, 0.25); }
  }
  // ---- things that happen to people
  effect(type, targets, from, el, phys) {
    for (const t of targets) { const p = t.p3.clone();
      if (phys && ['slash', 'bigslash', 'hit', 'beam', 'bolt'].includes(type)) { const c = p.clone().add(V3(0, t.h * 0.55, from ? Math.sign(from.p3.z - p.z) * 0.25 : 0)), e = (from && from.mv && from.mv.el) || (type === 'beam' ? 'ki' : 'hit'); this.fx.strikeHit(c, e, type === 'bigslash' || type === 'bolt', this.cam, type !== 'hit' && from && (from.isEnemy || type === 'bigslash')); if (type === 'bolt') { this.fx.flames(c, 20, 0.3, 0.05); this.fx.smoke(c, 6, 0.7); } }
      else if (type === 'holy' && from && from.mv && from.mv.shot === 'ki') { this.fx.cast('ki', p, t.h, el); this.fx.smoke(p.clone().setY(0.2), 6, 0.6); }
      else this.fx.cast(type === 'beam' || type === 'slash' || type === 'bigslash' || type === 'hit' ? 'ki' : type, p, t.h, el);
    }
    if (type === 'flare' && targets.length) { POST.flash = 0.35; POST.hit(0.7); }
    if (type === 'bolt' && !phys) POST.flash = 0.25;
  }
  hurt(t, dmg, crit) {
    if (t.act && this.b.acting === t) return; t.act = t.status.defend ? null : { name: 'hurt', t: 0, rate: 1 }; const big = crit || dmg > t.maxhp * 0.25; this.freeze = Math.max(this.freeze, big ? 7 : 3); this.kick = Math.max(this.kick, big ? 6 : 2.5); t.push = (t.push || 0) + (big ? 0.22 : 0.1);
    const v = t.p3.clone(); v.y = t.h * 0.5; v.project(this.cam); if (big) POST.hit(0.6, [v.x / 2 + 0.5, v.y / 2 + 0.5]);
  }
  died(e) { e.dieT = 0; e.act = e.fled ? null : { name: 'die', t: 0, rate: 1 }; if (e.fled) { e.yaw = Math.PI; this.go(e, e.p3.clone().add(V3(rand(-2, 2), 0, -13)), 80); } }
  cut(mode, a) { this.shot = { mode, a, t: 0 }; }
  // ---- per frame
  draw() {
    const b = this.b; let dt = clamp(b.t - this.t, 0, 4); this.t = b.t; this.fx.step(this.freeze > 0 ? dt * 0.25 : dt);
    if (this.freeze > 0) { this.freeze -= dt; dt = 0; } const t = (this.pt = (this.pt || 0) + dt);
    for (const x of [...b.heroes, ...b.enemies]) this.actor(x, t, dt);
    this.camera(b.t); this.clear();
    R3.render(this.scene, this.cam);
  }
  actor(x, t, dt) {
    const m = this.model(x), b = this.b; if (x.isEnemy && x.dead && x.dieT > 74) { m.visible = false; this.anchor(x, m); return; }
    let run = false, back = false, yaw = x.isEnemy ? 0 : Math.PI, lift = 0; const home = this.home(x);
    if (x.tw) { const w = x.tw; w.t += dt; const k = Math.min(1, w.t / w.dur), e = w.run ? k : k * k * (3 - 2 * k); x.p3.lerpVectors(w.a, w.b, e); lift = Math.sin(k * Math.PI) * w.arc; run = w.run; back = w.back; const d = w.b.clone().sub(w.a); if (w.run && d.lengthSq() > 0.05) yaw = Math.atan2(d.x, d.z); if (k >= 1) x.tw = null; }
    else if (!x.act && b.acting !== x && !x.dead) x.p3.lerp(home, 1 - Math.pow(0.9, dt)); // settle back into the line
    if (b.acting === x && !x.tw && this.target && this.target.length && this.target[0] !== x) { const c = this.centre(this.target).sub(x.p3); if (c.lengthSq() > 0.05) yaw = Math.atan2(c.x, c.z); }
    if (!x.isEnemy && b.state === 'fled') { yaw = 0; run = true; x.p3.z += 0.09 * dt; }
    let d = yaw - x.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); x.yaw += d * (1 - Math.pow(0.75, dt));
    if (x.push) { x.push *= Math.pow(0.86, dt); if (x.push < 0.004) x.push = 0; }
    const A = x.act; let spin = 0; if (A) { A.t += dt * A.rate; if (A.name === 'hurt' && A.t > 30) x.act = null; if (A.spin && A.t > 5) spin = Math.min(1, (A.t - 5) / (10 * A.spin)) * 6.283 * A.spin; if (A.leap) lift += Math.sin(clamp((A.t - 9) / 26, 0, 1) * Math.PI) * 0.3; if (A.trail && A.t < 24 && dt) { const P = m.userData.P, v = V3(); (/kick/.test(A.name) && m.userData.bones ? m.userData.bones[HUMAN.bone.foot_r] : P.arms[0].hand).getWorldPosition(v); const C = FXC[A.trail]; this.fx.many(3, () => ({ p: v.clone().add(V3(rand(-0.04, 0.04), rand(-0.04, 0.04), rand(-0.04, 0.04))), life: rand(7, 14), s0: 0.13, s1: 0.02, c0: C[1], c1: C[2], a: 0.55, type: A.trail === 'fire' ? 1 : 0 })); } }
    const z = (x.isEnemy ? -1 : 1) * (x.push || 0); m.position.set(x.p3.x, lift, x.p3.z + z); m.rotation.y = x.yaw + spin;
    if (!x.isEnemy || x.kind === 'human') {
      const ko = !x.isEnemy && x.hp <= 0, st = ko || (x.dead && !x.fled) ? 'ko' : A ? A.name === 'attack' ? 'punch' : A.name : run ? 'run' : back ? 'idle' : b.state === 'victory' && !x.isEnemy ? 'victory' : x.status.defend ? 'guard' : x.status.sleep || (!x.isEnemy && x.hp < x.maxhp / 4) ? 'kneel' : 'idle';
      poseCharacter(m, st, st === 'run' ? t * 1.15 : A && st !== 'ko' ? A.t : t + m.userData.seed);
    } else animateMonster(m, t, A ? { name: A.name === 'guard' ? 'hurt' : A.name, t: A.t } : run ? { name: 'run', t } : undefined);
    if (x.dead) { const h = x.dieT; x.dieT += dt; if (!x.fled && h < 24 && x.dieT >= 24) this.fx.dissolve(m, x.h, x.pal && x.pal[0]); if (!x.fled && x.dieT > 24) { const k = smooth(24, 74, x.dieT), s = m.userData.base; m.position.y -= k * 0.25; m.scale.set(s * (1 - k * 0.5), s * (1 - k * 0.97) + 0.001, s * (1 - k * 0.5)); } }
    if (dt && !x.dead) this.auras(x);
    this.anchor(x, m);
  }
  auras(x) {
    if (x.aura) this.fx.many(1, () => { const a = rand(0, 6.28); return { p: V3(x.p3.x + Math.cos(a) * 0.5, rand(0, 0.6), x.p3.z + Math.sin(a) * 0.5), v: V3(0, rand(0.01, 0.03), 0), life: rand(30, 60), s0: 0.25, s1: 0.5, c0: [0.35, 0.05, 0.7], a: 0.35, type: 1, add: 0.6, swirl: [x.p3, 0.03, 0] }; });
    if (Math.random() < 0.12) for (const k in x.status) if (STATUS[k] && x.hp > 0) { const c = lin(STATUS[k].col), up = STATUS[k].bad ? 0.012 : 0.025; this.fx.one({ p: V3(x.p3.x + rand(-0.35, 0.35), rand(0.1, x.h * 0.8), x.p3.z + rand(-0.35, 0.35)), v: V3(0, up, 0), life: 40, s0: 0.06, s1: 0.015, c0: [c.r * 5, c.g * 5, c.b * 5], type: STATUS[k].bad ? 0 : 3 }); }
  }
  camera(t) {
    const b = this.b, S0 = this.shot; S0.t++; let mode = S0.mode, a = S0.a, p, l, f = 38, k = 0.075, foc = [7, 0.35];
    if (b.state === 'victory') mode = 'victory'; else if (b.state === 'defeat') mode = 'defeat'; else if (b.t < 70) mode = 'intro'; else if (!b.busy) mode = 'idle';
    const T = this.target && this.target.length ? this.target : b.enemies.filter(e => !e.dead), c = this.centre(T), side = V3(1, 0, 0);
    const foes = b.enemies.filter(e => !e.dead), tall = Math.max(1.8, ...foes.map(e => e.h)), wide = clamp(tall - 1.8, 0, 2);
    switch (mode) {
      case 'intro': { const q = b.t / 70, e = 1 - Math.pow(1 - q, 3); p = V3(-4.5 + 10.1 * e, 5.2 - 2.85 * e, -3.5 + 10.5 * e); l = V3(0, 0.95, -0.1); k = 1; f = 40; break; }
      case 'victory': { const live = b.heroes.filter(h => h.hp > 0), h = this.centre(live.length ? live : b.heroes); const s = Math.sin(b.t * 0.006); p = V3(h.x - 1.7 + s * 0.6, 1.2, h.z - 5.7); l = V3(h.x, 1.12, h.z); f = 36; k = 0.05; foc = [1.4, 0.9]; break; }
      case 'defeat': p = V3(3, 5.5, 8); l = V3(0.4, 0, 3); k = 0.02; break;
      case 'chase': case 'side': { const q = a.p3, sx = q.x + c.x > 0.8 ? 1 : 1, m = q.clone().lerp(c, 0.5), dist = clamp(q.distanceTo(c), 1.5, 6), g = Math.max(a.h, T[0] ? T[0].h : 1.8); p = V3(m.x + sx * (2.6 + dist * 0.5 + (g - 1.8)), 1.25 + dist * 0.09, m.z + (a.isEnemy ? -0.4 : 1.6)); l = V3(m.x, 0.95 + (g - 1.8) * 0.25, m.z); f = 40; k = 0.12; foc = [2.4, 0.8]; break; }
      case 'caster': { const q = a.p3, s = a.isEnemy ? 1 : -1, r = 1.9 + a.h * 1.05; p = V3(q.x + 1.5, 0.7 + a.h * 0.1, q.z + s * r); l = V3(q.x, a.h * 0.66, q.z); f = 42; k = S0.t < 2 ? 1 : 0.06; foc = [1.1, 1]; break; }
      case 'targets': { const s = T[0] && T[0].isEnemy ? 1 : -1, sp = T.length > 1 ? 2.2 : 0, h = Math.max(...T.map(x => x.h), 1.8); p = V3(c.x + 2.2, 1.35 + h * 0.15, c.z + s * (3.5 + sp + (h - 1.8) * 1.1)); l = V3(c.x, h * 0.45, c.z); f = 40; k = S0.t < 2 && a && !a.mv?.melee ? 1 : 0.1; foc = [2.4 + sp, 0.8]; break; }
      default: { const h = b.menu && b.menu.h, hx = h && h.p3 ? h.p3.x : 0.4, tg = b.menu && b.menu.sub === 'target' && b.menu.pool && b.menu.pool[b.menu.ti]; p = V3(5.6 + hx * 0.2 + Math.sin(t * 0.004) * 0.5, 2.35 + wide * 0.3, 7.0 + wide * 0.7); l = V3(-0.1 + hx * 0.1, 0.95 + wide * 0.25, -0.1); if (tg && tg.p3) l.lerp(V3(tg.p3.x, tg.h * 0.45, tg.p3.z), 0.3); k = 0.05; }
    }
    if (b.bursting && mode === 'caster') { const an = 2.2 + S0.t * 0.03; p = V3(a.p3.x + Math.sin(an) * 3.6, 0.75, a.p3.z + Math.cos(an) * 3.6); k = 0.25; }
    this.pos.lerp(p, k); this.look.lerp(l, Math.min(1, k * 1.3)); this.fov += (f - this.fov) * Math.min(1, k * 1.4); this.kick *= 0.86;
    this.cam.fov = this.fov - this.kick; this.cam.position.copy(this.pos); this.cam.position.x += Math.sin(t * 0.021) * 0.02; this.cam.position.y += Math.sin(t * 0.017) * 0.015; this.cam.lookAt(this.look); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    this.scene.userData.focus = { d: this.cam.position.distanceTo(this.look), range: foc[0], k: foc[1] };
  }
  // nobody else stands between the camera and the action
  clear() {
    const b = this.b, A = this.shot.a, on = b.busy && A && this.shot.mode !== 'idle' && b.t >= 70, T = this.target || [], end = on && (this.shot.mode === 'caster' ? A.p3 : this.shot.mode === 'targets' ? this.centre(T) : A.p3.clone().lerp(this.centre(T), 0.5)), c = this.cam.position;
    for (const x of [...b.heroes, ...b.enemies]) { if (!x.model || (x.dead && x.dieT > 74)) continue; let show = true; if (on && x !== A && !T.includes(x)) { if (x.p3.distanceTo(V3(c.x, 0, c.z)) < 2.3 + x.h * 0.3) show = false; const d = end.clone().sub(c).setY(0), L = d.length(), q = x.p3.clone().sub(c).setY(0), k = q.dot(d) / (L * L); if (k > -0.1 && k < 0.92 && q.addScaledVector(d, -k).length() < 0.45 + L * 0.13 + x.h * 0.12) show = false; } x.model.visible = show; }
  }
  anchor(x, m) { const q = new THREE.Vector3(m.position.x, x.h * 0.55, m.position.z), [px, py] = R3.project(q, this.cam); q.y = x.h * 1.08; const top = R3.project(q, this.cam); x.cx = px; x.cy = py; x.top = top[1]; }
}

const BATTLE_BG = {
  grass: ['#5a90e0', '#a0d0f0', '#4a9a3a', '#3a7a2a'], woods: ['#1a3a2a', '#2a5a3a', '#2a5a22', '#1a4012'],
  cave: ['#0a1018', '#1a2a3a', '#3a4a5a', '#2a3440'], snow: ['#8090c0', '#d0e0f8', '#e8eef8', '#c0d0e8'],
  ice: ['#102040', '#3060a0', '#a0c8e8', '#7aa0c8'], desert: ['#e09050', '#f0d090', '#e0c070', '#c8a050'],
  ruins: ['#200808', '#602010', '#a07040', '#7a4a2a'], waste: ['#100010', '#402040', '#3a2a40', '#2a1a30'],
  rift: ['#000000', '#300040', '#3a2a4a', '#1a0a2a'], shrine: ['#202028', '#505060', '#909098', '#707078']
};
function drawBattleBg(key, sceneKey, t) {
  const img = sceneKey && Img.get(CONFIG.scenes[sceneKey]);
  if (img) {
    const s = Math.max(SW / img.naturalWidth, 164 / img.naturalHeight);
    ctx.save(); ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, (SW - img.naturalWidth * s) / 2, (164 - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 0, SW, 164); ctx.restore();
    return;
  }
  const c = BATTLE_BG[key] || BATTLE_BG.grass;
  let g = ctx.createLinearGradient(0, 0, 0, 80); g.addColorStop(0, c[0]); g.addColorStop(1, c[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, SW, 80);
  ctx.fillStyle = shade(c[1], -0.25);
  ctx.beginPath(); ctx.moveTo(0, 80);
  for (let x = 0; x <= SW; x += 20) ctx.lineTo(x, 62 - Math.abs(Math.sin(x * 0.02 + key.length)) * 22);
  ctx.lineTo(SW, 80); ctx.fill();
  g = ctx.createLinearGradient(0, 80, 0, 164); g.addColorStop(0, c[3]); g.addColorStop(1, c[2]);
  ctx.fillStyle = g; ctx.fillRect(0, 80, SW, 84);
  ctx.fillStyle = shade(c[2], 0.12);
  for (let i = 0; i < 18; i++) { const y = 84 + (i * 37 % 80), x = (i * 71 + 13) % SW; ctx.fillRect(x, y, 10 + (i % 3) * 6, 1); }
}
function drawFx(f) {
  const p = f.t / f.dur, x = f.x, y = f.y, s = f.size;
  ctx.save();
  switch (f.type) {
    case 'slash': case 'bigslash': case 'beam': {
      ctx.strokeStyle = f.type === 'beam' ? '#a0e0ff' : '#ffffff'; ctx.lineWidth = f.type === 'bigslash' ? 3 : 2;
      ctx.globalAlpha = 1 - p; const k = Math.min(1, p * 3);
      ctx.beginPath(); ctx.moveTo(x - s, y - s); ctx.lineTo(x - s + 2 * s * k, y - s + 2 * s * k); ctx.stroke();
      if (f.type !== 'slash') { ctx.beginPath(); ctx.moveTo(x + s, y - s); ctx.lineTo(x + s - 2 * s * k, y - s + 2 * s * k); ctx.stroke(); }
      break;
    }
    case 'hit': ctx.fillStyle = '#fff'; ctx.globalAlpha = 1 - p; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; ctx.fillRect(x + Math.cos(a) * s * p, y + Math.sin(a) * s * p, 2, 2); } break;
    case 'fire': for (let i = 0; i < 14; i++) { const a = i * 2.4, r = s * p * (0.4 + (i % 4) * 0.2); ctx.fillStyle = i % 3 ? '#ff8020' : '#ffe040'; ctx.globalAlpha = 1 - p; ctx.fillRect(x + Math.cos(a) * r - 2, y + Math.sin(a) * r - 2 - p * 10, 4, 4); } break;
    case 'ice': ctx.fillStyle = '#c0f0ff'; ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 1 - p * 0.8;
      for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28 + p, r = s * (1 - p) + 4; ctx.fillRect(x + Math.cos(a) * r - 2, y + Math.sin(a) * r - 4, 3, 8); } break;
    case 'bolt': ctx.strokeStyle = p < 0.5 ? '#ffff80' : '#ffffff'; ctx.lineWidth = 2; ctx.globalAlpha = 1 - p;
      ctx.beginPath(); ctx.moveTo(x, 0); for (let yy = 0; yy < y; yy += 12) ctx.lineTo(x + (Math.random() * 12 - 6), yy); ctx.lineTo(x, y); ctx.stroke(); break;
    case 'holy': ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 1 - p;
      for (let i = 0; i < 10; i++) { const a = i / 10 * 6.28 + p * 3, r = s * (1 - p); ctx.fillRect(x + Math.cos(a) * r - 1, y + Math.sin(a) * r - 1, 3, 3); }
      ctx.globalAlpha = (1 - p) * 0.4; ctx.beginPath(); ctx.arc(x, y, s * p, 0, 6.28); ctx.fill(); break;
    case 'dark': ctx.fillStyle = '#8020c0'; ctx.globalAlpha = (1 - p) * 0.8;
      for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28 - p * 4, r = s * (1 - p) * 1.2; ctx.fillRect(x + Math.cos(a) * r - 2, y + Math.sin(a) * r - 2, 4, 4); } break;
    case 'heal': ctx.fillStyle = '#80ff80'; ctx.globalAlpha = 1 - p;
      for (let i = 0; i < 8; i++) ctx.fillRect(x - 10 + (i * 7) % 20, y + 10 - p * 30 - (i % 3) * 5, 2, 4); break;
    case 'buff': ctx.strokeStyle = '#ffe080'; ctx.globalAlpha = 1 - p; ctx.beginPath(); ctx.ellipse(x, y + 10 - p * 24, 14, 4, 0, 0, 6.28); ctx.stroke(); break;
    case 'debuff': ctx.strokeStyle = '#c080ff'; ctx.globalAlpha = 1 - p; ctx.beginPath(); ctx.ellipse(x, y - 14 + p * 24, s * 0.8, 4, 0, 0, 6.28); ctx.stroke(); break;
    case 'flare': ctx.globalAlpha = 1 - p; ctx.fillStyle = p < 0.3 ? '#ffffff' : '#ff6020';
      ctx.beginPath(); ctx.arc(x, y, s * (0.3 + p), 0, 6.28); ctx.fill(); ctx.fillStyle = '#ffe080'; ctx.beginPath(); ctx.arc(x, y, s * p * 0.6, 0, 6.28); ctx.fill(); break;
    case 'quake': ctx.fillStyle = '#806040'; ctx.globalAlpha = 1 - p; for (let i = 0; i < 6; i++) ctx.fillRect(x - 16 + i * 6, y + 8 - Math.abs(Math.sin(p * 10 + i)) * 12, 4, 4); break;
    case 'steal': ctx.fillStyle = '#ffe040'; ctx.globalAlpha = 1 - p; ctx.fillRect(x - 2 + p * 30, y - 2 - p * 20, 4, 4); break;
  }
  ctx.restore();
}
