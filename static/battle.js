/* CardForge Battle — Game Engine (supports standalone + Run integration) */

const API = '/api';

// ── Data loading ──────────────────────────
async function loadData() {
  const res = await Promise.all([
    fetch(`${API}/cards`).then(r => r.json()),
    fetch(`${API}/characters`).then(r => r.json()),
    fetch(`${API}/effects`).then(r => r.json()),
    fetch(`${API}/buffs`).then(r => r.json()),
    fetch(`${API}/enemies`).then(r => r.json()),
    fetch(`${API}/relics`).then(r => r.json()),
  ]);
  const cards = Array.isArray(res[0]) ? res[0] : [];
  const characters = Array.isArray(res[1]) ? res[1] : [];
  const effects = Array.isArray(res[2]) ? res[2] : [];
  const buffs = Array.isArray(res[3]) ? res[3] : [];
  const enemies = Array.isArray(res[4]) ? res[4] : [];
  const relics = Array.isArray(res[5]) ? res[5] : [];
  return { cards, characters, effects, buffs, enemies, relics };
}

function friendlyName(obj) {
  if (!obj) return 'Unknown';
  const nk = obj.nameKey || '';
  // Plain non-dotted nameKey: use as-is
  if (nk && !nk.includes('.')) return nk;
  // Dotted localization key like card.strike.name -> derive from id
  if (nk.includes('.')) {
    const id = obj.id || '';
    if (id) return id.charAt(0).toUpperCase() + id.slice(1);
    const parts = nk.split('.');
    // Prefer the second-to-last segment if the last segment is a generic suffix
    const candidate = parts.length >= 2 ? parts[parts.length - 2] : parts[parts.length - 1];
    return candidate.charAt(0).toUpperCase() + candidate.slice(1);
  }
  const id = obj.id || '';
  return id.charAt(0).toUpperCase() + id.slice(1);
}

function lookup(list, id) { return list.find(x => x.id === id); }

// ── Shuffle ───────────────────────────────
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── Game State ────────────────────────────
class GameState {
  constructor() {
    this.db = null;
    this.turn = 1;
    this.phase = 'player';
    this.over = false;
    this.log = [];
    this.player = null;
    this.enemy = null;
    this.onChange = null;
    this.onEnd = null;       // callback for Run: (result, state) => ...
    this.relics = [];        // active relics from Run
    this.enemyData = null;   // enemy definition (for intent display)
    this.intentIndex = 0;    // current intent cycle index
    this.isRunMode = false;  // true when initialized from run.js
  }

  // Standalone battle (existing API, backward-compatible)
  async init(playerCharId, aiCharId) {
    this.isRunMode = false;
    this.db = await loadData();
    this.player = this._createHero('player', playerCharId);
    this.enemy = this._createEnemyHero('enemy', aiCharId);
    this._startTurn();
  }

  // Run-integrated battle
  async initFromRun(opts) {
    this.isRunMode = true;
    this.db = await loadData();
    this.relics = opts.relics || [];
    const ch = lookup(this.db.characters, opts.characterId);
    const deck = opts.deck.map(cid =>
      typeof cid === 'string' ? lookup(this.db.cards, cid) : cid
    ).filter(Boolean);
    this.player = {
      side: 'player',
      characterId: opts.characterId,
      name: ch ? friendlyName(ch) : 'Player',
      maxHp: opts.maxHp || 80,
      hp: opts.currentHp ?? opts.maxHp ?? 80,
      block: 0,
      maxMana: ch ? (ch.maxMana || 3) : 3,
      mana: ch ? (ch.startingMana ?? ch.maxMana ?? 3) : 3,
      manaGrowth: ch ? (ch.manaGrowthPerTurn || 0) : 0,
      handSize: ch ? (ch.handSize || 5) : 5,
      maxHandSize: ch ? (ch.maxHandSize || 10) : 10,
      deck: shuffle(deck),
      hand: [],
      discard: [],
      buffs: [],
    };
    // Apply character innate buffs
    if (ch && ch.innateBuffIds) {
      for (const bid of ch.innateBuffIds) {
        this.player.buffs.push({ id: bid, stacks: 1, duration: 99, source: 'innate' });
      }
    }
    // Create enemy from enemy data
    const ed = opts.enemy;
    this.enemyData = ed;
    this.intentIndex = 0;
    const enemyDeck = (ed.startingDeck || []).map(cid => lookup(this.db.cards, cid)).filter(Boolean);
    let enemyHp = ed.maxHp || 30;
    if (ed.tier === 'elite') enemyHp = Math.floor(enemyHp * 1.5);
    if (ed.tier === 'boss') enemyHp = Math.floor(enemyHp * 2.0);
    this.enemy = {
      side: 'enemy',
      characterId: ed.id,
      name: ed.nameKey || ed.id,
      maxHp: enemyHp,
      hp: enemyHp,
      block: 0,
      maxMana: ed.maxMana || 3,
      mana: ed.maxMana || 3,
      manaGrowth: 0,
      handSize: ed.handSize || 3,
      maxHandSize: ed.handSize || 3,
      deck: shuffle(enemyDeck),
      hand: [],
      discard: [],
      buffs: [],
    };
    // Trigger relic onBattleStart hooks
    this._triggerRelicHooks('onBattleStart');
    this._startTurn();
    // Show first intent at battle start
    this._log(`👁 敌人意图: ${this._currentIntent().text}`);
  }

  _createHero(side, charId) {
    const ch = lookup(this.db.characters, charId);
    if (!ch) throw new Error(`Unknown character: ${charId}`);
    const deck = shuffle(
      ch.startingDeck.map(cid => lookup(this.db.cards, cid)).filter(Boolean)
    );
    const hero = {
      side,
      characterId: ch.id,
      name: friendlyName(ch),
      maxHp: ch.maxHp || 80,
      hp: ch.maxHp || 80,
      block: 0,
      maxMana: ch.maxMana || 3,
      mana: ch.startingMana ?? (ch.maxMana || 3),
      manaGrowth: ch.manaGrowthPerTurn || 0,
      handSize: ch.handSize || 5,
      maxHandSize: ch.maxHandSize || 10,
      deck,
      hand: [],
      discard: [],
      buffs: [],
    };
    if (ch.innateBuffIds) {
      for (const bid of ch.innateBuffIds) {
        hero.buffs.push({ id: bid, stacks: 1, duration: 99, source: 'innate' });
      }
    }
    return hero;
  }

  _createEnemyHero(side, charId) {
    // In standalone mode, use character as enemy; in run mode this is overridden
    return this._createHero(side, charId);
  }

  // ── Intent system ────────────────────────
  _currentIntent() {
    if (!this.enemyData || !this.enemyData.intents) return { text: '', cards: [] };
    return this.enemyData.intents[this.intentIndex % this.enemyData.intents.length];
  }

  _nextIntent() {
    const prev = this._currentIntent();
    this.intentIndex++;
    const next = this._currentIntent();
    if (prev !== next) {
      this._log(`👁 敌人意图: ${next.text}`);
    }
  }

  // ── Relic hooks ──────────────────────────
  _triggerRelicHooks(hook, ctx) {
    for (const relic of this.relics) {
      const def = lookup(this.db.relics, typeof relic === 'string' ? relic : relic.id);
      if (!def || !def.hooks || !def.hooks[hook]) continue;
      const action = def.hooks[hook];
      if (hook === 'onBattleStart') {
        if (action.startsWith('heal:')) {
          const amt = parseInt(action.split(':')[1]);
          this._heal(this.player, amt);
          this._log(`  🏺 ${def.nameKey}: 回复 ${amt} 点生命`);
        } else if (action.startsWith('block:')) {
          const amt = parseInt(action.split(':')[1]);
          this._gainBlock(this.player, amt);
          this._log(`  🏺 ${def.nameKey}: 获得 ${amt} 点护甲`);
        } else if (action.startsWith('buff:')) {
          const parts = action.split(':');
          const bid = parts[1], stacks = parseInt(parts[2]);
          this._applyBuffRaw(this.player, bid, stacks, 99);
          this._log(`  🏺 ${def.nameKey}: 获得 ${bid} x${stacks}`);
        }
      } else if (hook === 'onTurnStart') {
        if (action.startsWith('mana:')) {
          const amt = parseInt(action.split(':')[1]);
          this.player.mana += amt;
          this._log(`  🏺 ${def.nameKey}: 额外 +${amt} 法力`);
        }
      } else if (hook === 'onDamageDealt') {
        if (action.startsWith('bonus:') && ctx && ctx.damage > 0) {
          const bonus = parseInt(action.split(':')[1]);
          // Applied inline in _dealDamage via ctx check
        }
      }
    }
  }

  _applyBuffRaw(target, buffId, stacks, duration) {
    const existing = target.buffs.find(b => b.id === buffId);
    if (existing) {
      existing.stacks += stacks;
      existing.duration = Math.max(existing.duration, duration);
    } else {
      target.buffs.push({ id: buffId, stacks, duration, source: 'relic' });
    }
  }

  // ── Turn management ──────────────────────
  _startTurn() {
    const hero = this.phase === 'player' ? this.player : this.enemy;
    hero.block = 0;
    hero.mana = hero.maxMana + hero.manaGrowth;
    this._triggerBuffs('onTurnStart', hero);
    if (this.phase === 'player') {
      this._triggerRelicHooks('onTurnStart');
    }
    this._drawCards(hero, hero.handSize);
    this._log(`${hero.name} 的回合 — 抽牌`);
    if (this.phase === 'ai' && this.isRunMode) {
      this._nextIntent();
    }
  }

  _drawCards(hero, n) {
    for (let i = 0; i < n; i++) {
      if (hero.deck.length === 0) {
        if (hero.discard.length === 0) break;
        hero.deck = shuffle(hero.discard);
        hero.discard = [];
        this._log(`${hero.name} 重新洗牌`);
      }
      if (hero.hand.length >= hero.maxHandSize) break;
      const card = hero.deck.pop();
      hero.hand.push(card);
    }
  }

  // ── Play card ───────────────────────────
  playCard(handIndex) {
    if (this.over) return;
    const hero = this.phase === 'player' ? this.player : this.enemy;
    if (handIndex < 0 || handIndex >= hero.hand.length) return;
    const card = hero.hand[handIndex];
    const cost = card.cost || 0;
    if (hero.mana < cost) return;
    hero.mana -= cost;
    hero.hand.splice(handIndex, 1);
    const target = this.phase === 'player' ? this.enemy : this.player;
    const self = hero;
    this._log(`${hero.name} 打出 [${friendlyName(card)}] (费用 ${cost})`);
    for (const inv of (card.effects || [])) {
      this._executeEffect(inv, hero, self, target);
    }
    hero.discard.push(card);
    this._checkWin();
  }

  _executeEffect(inv, source, self, target) {
    const eff = lookup(this.db.effects, inv.effectId);
    if (!eff) { this._log(`  未知效果: ${inv.effectId}`); return; }
    let v = inv.value || 1;
    if (inv.parameters && inv.parameters.dynamicValue) {
      const dv = inv.parameters.dynamicValue;
      if (dv === 'owner.block') v = self.block;
    }
    switch (eff.executorType) {
      case 'DealDamageExecutor': this._dealDamage(inv, source, target); break;
      case 'HealExecutor': this._heal(self, v); break;
      case 'GainBlockExecutor': this._gainBlock(self, v); break;
      case 'DrawCardsExecutor': this._drawCards(self, v); break;
      case 'GainManaExecutor': self.mana += v; break;
      case 'ApplyBuffExecutor': this._applyBuff(inv, source, target); break;
      default: this._log(`  未实现: ${eff.executorType}`);
    }
  }

  // ── Damage ──────────────────────────────
  _dealDamage(inv, source, target) {
    let damage = inv.value || 0;
    const strength = source.buffs.filter(b => b.id === 'strength');
    const strBonus = strength.reduce((s, b) => s + b.stacks, 0);
    damage += strBonus;
    // Relic bonus on damage dealt
    for (const relic of this.relics) {
      const def = lookup(this.db.relics, typeof relic === 'string' ? relic : relic.id);
      if (def && def.hooks && def.hooks.onDamageDealt && def.hooks.onDamageDealt.startsWith('bonus:')) {
        damage += parseInt(def.hooks.onDamageDealt.split(':')[1]);
      }
    }
    const vuln = target.buffs.filter(b => b.id === 'vulnerable');
    if (vuln.length > 0) {
      damage = Math.floor(damage * 1.5);
      this._log(`  易伤加成 → ${damage} 伤害`);
    }
    const blocked = Math.min(target.block, damage);
    const remaining = damage - blocked;
    target.block -= blocked;
    target.hp -= remaining;
    if (blocked > 0) this._log(`  🛡 护甲抵挡 ${blocked} 点`);
    if (remaining > 0) this._log(`  ⚔ ${target.name} 受到 ${remaining} 点伤害 (HP: ${target.hp})`);
    this._triggerBuffs('onDamageReceived', target, { damage: remaining, source });
    this._triggerBuffs('onDamageDealt', source, { damage, target });
    // Relic: thorns on damage received
    if (target.side === 'player') {
      for (const relic of this.relics) {
        const def = lookup(this.db.relics, typeof relic === 'string' ? relic : relic.id);
        if (def && def.hooks && def.hooks.onDamageReceived && def.hooks.onDamageReceived.startsWith('thorns:')) {
          const thornDmg = parseInt(def.hooks.onDamageReceived.split(':')[1]);
          if (source && source !== target && remaining > 0) {
            source.hp -= thornDmg;
            this._log(`  🏺 ${def.nameKey}: 反弹 ${thornDmg} 伤害`);
          }
        }
      }
    }
    if (vuln.length > 0) this._tickBuff(vuln[0]);
  }

  _heal(target, amount) {
    const healed = Math.min(amount, target.maxHp - target.hp);
    target.hp += healed;
    this._log(`  💚 ${target.name} 回复 ${healed} 点生命 (HP: ${target.hp})`);
  }

  _gainBlock(target, amount) {
    target.block += amount;
    this._log(`  🛡 ${target.name} 获得 ${amount} 点护甲`);
  }

  // ── Buff system ─────────────────────────
  _applyBuff(inv, source, target) {
    const buffDef = lookup(this.db.buffs, inv.parameters?.buffId_ref || '');
    if (!buffDef) { this._log(`  未知 Buff: ${inv.parameters?.buffId_ref}`); return; }
    const stacks = inv.value || 1;
    const duration = parseInt(inv.parameters?.duration) || 1;
    const existing = target.buffs.find(b => b.id === buffDef.id);
    if (existing) {
      if (buffDef.stackPolicy === 'Additive') {
        existing.stacks += stacks;
        existing.duration = Math.max(existing.duration, duration);
      } else if (buffDef.stackPolicy === 'Refresh') {
        existing.duration = duration;
      }
    } else {
      target.buffs.push({ id: buffDef.id, stacks, duration, source: source.side });
    }
    this._log(`  ✦ ${target.name} 获得 ${buffDef.id} x${stacks} (${duration}回合)`);
  }

  _triggerBuffs(hook, hero, ctx) {
    for (const b of hero.buffs) {
      const def = lookup(this.db.buffs, b.id);
      if (!def) continue;
      const handler = def.handlerType;
      if (hook === 'onTurnStart') {
        if (handler === 'PoisonBuffHandler' || handler === 'BurningBuffHandler') {
          const dmg = b.stacks;
          hero.hp -= dmg;
          this._log(`  🔥 ${b.id} 触发 — ${hero.name} 受到 ${dmg} 点伤害`);
          b.stacks = Math.max(0, b.stacks - 1);
          if (b.stacks <= 0) this._removeBuff(hero, b);
        }
        b.duration--;
        if (b.duration <= 0) {
          this._log(`  ⌛ ${hero.name} 的 ${b.id} 已过期`);
          this._removeBuff(hero, b);
        }
      }
    }
    hero.buffs = hero.buffs.filter(b => b.duration > 0 && b.stacks > 0);
  }

  _tickBuff(buff) {
    buff.duration = Math.max(0, buff.duration - 1);
  }

  _removeBuff(hero, buff) {
    const idx = hero.buffs.indexOf(buff);
    if (idx >= 0) hero.buffs.splice(idx, 1);
  }

  // ── AI ──────────────────────────────────
  autoPlay() {
    if (this.phase !== 'ai' || this.over) return;
    const ai = this.enemy;
    const sorted = ai.hand.map((c, i) => ({ card: c, idx: i }))
      .sort((a, b) => {
        const aAtk = this._isAttack(a.card) ? 1 : 0;
        const bAtk = this._isAttack(b.card) ? 1 : 0;
        if (aAtk !== bAtk) return bAtk - aAtk;
        return (b.card.cost || 0) - (a.card.cost || 0);
      });
    for (const { card, idx } of sorted) {
      if (ai.mana < (card.cost || 0)) continue;
      if (ai.hand.length === 0) break;
      const realIdx = ai.hand.indexOf(card);
      if (realIdx < 0) continue;
      this.playCard(realIdx);
      if (this.over) return;
    }
    this._endTurn();
  }

  _isAttack(card) { return (card.effects || []).some(e => e.effectId === 'deal_damage'); }

  // ── End turn ─────────────────────────────
  endTurn() {
    if (this.phase !== 'player' || this.over) return;
    this._endTurn();
  }

  _endTurn() {
    const hero = this.phase === 'player' ? this.player : this.enemy;
    while (hero.hand.length > 0) {
      hero.discard.push(hero.hand.pop());
    }
    hero.block = 0;
    this._log(`${hero.name} 结束回合`);
    // Relic: onTurnEnd for player
    if (this.phase === 'player') {
      for (const relic of this.relics) {
        const def = lookup(this.db.relics, typeof relic === 'string' ? relic : relic.id);
        if (def && def.hooks && def.hooks.onTurnEnd && def.hooks.onTurnEnd.startsWith('heal:')) {
          const amt = parseInt(def.hooks.onTurnEnd.split(':')[1]);
          this._heal(this.player, amt);
        }
      }
    }
    if (this._checkWin()) return;
    if (this.phase === 'player') {
      this.phase = 'ai';
      this._startTurn();
      setTimeout(() => this.autoPlay(), 800);
    } else {
      this.phase = 'player';
      this.turn++;
      this._startTurn();
    }
  }

  _checkWin() {
    if (this.player.hp <= 0) {
      // Check revive relic
      for (const relic of this.relics) {
        const def = lookup(this.db.relics, typeof relic === 'string' ? relic : relic.id);
        if (def && def.hooks && def.hooks.onDeath && def.hooks.onDeath.startsWith('revive:')) {
          const pct = parseInt(def.hooks.onDeath.split(':')[1]);
          const healAmt = Math.floor(this.player.maxHp * pct / 100);
          this.player.hp = healAmt;
          this._log(`  🏺 ${def.nameKey}: 复活！回复 ${healAmt} 生命`);
          // Remove the used relic
          const idx = this.relics.findIndex(r => (typeof r === 'string' ? r : r.id) === def.id);
          if (idx >= 0) this.relics.splice(idx, 1);
          return false;
        }
      }
      this._gameOver('defeat');
      return true;
    }
    if (this.enemy.hp <= 0) { this._gameOver('victory'); return true; }
    return false;
  }

  _gameOver(result) {
    this.over = true;
    // onEnd callback for Run mode
    if (this.isRunMode && this.onEnd) {
      const enemyDef = this.enemyData;
      const reward = {
        gold: enemyDef ? (enemyDef.goldReward || 0) : 0,
        enemyTier: enemyDef ? (enemyDef.tier || 'normal') : 'normal',
      };
      this.onEnd(result, {
        playerHp: this.player.hp,
        playerMaxHp: this.player.maxHp,
        turn: this.turn,
        reward,
      });
      return;
    }
    // Standalone mode: show overlay
    const el = document.getElementById('result-overlay');
    const txt = document.getElementById('result-text');
    const det = document.getElementById('result-detail');
    if (el && txt && det) {
      if (result === 'victory') {
        txt.textContent = '胜利！';
        det.textContent = `你在 ${this.turn} 回合内击败了 ${this.enemy.name}`;
      } else {
        txt.textContent = '败北';
        det.textContent = `你被 ${this.enemy.name} 击败了... 坚持了 ${this.turn} 回合`;
      }
      el.classList.remove('hidden');
    }
  }

  _log(msg) {
    this.log.push(msg);
    if (this.log.length > 20) this.log.shift();
    if (this.onChange) this.onChange();
  }
}

// ── Standalone Battle UI ──────────────────
let game = null;

document.addEventListener('DOMContentLoaded', () => {
  const charCards = document.querySelectorAll('.char-card');
  const btnStart = document.getElementById('btn-start');
  const btnEndTurn = document.getElementById('btn-end-turn');
  const btnForfeit = document.getElementById('btn-forfeit');
  const btnRestart = document.getElementById('btn-restart');

  // Only wire up standalone UI if elements exist
  if (!charCards.length && !btnStart) return;

  charCards.forEach(card => {
    card.addEventListener('click', () => {
      charCards.forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      btnStart.disabled = false;
      btnStart.textContent =
        `选择 ${card.querySelector('.char-name').textContent} 开始对战`;
    });
  });

  if (btnStart) {
    btnStart.addEventListener('click', async () => {
      const selected = document.querySelector('.char-card.selected');
      if (!selected) return;
      const charId = selected.dataset.id;
      const aiId = charId === 'ironclad' ? 'mage' : 'ironclad';
      document.getElementById('select-screen').classList.add('hidden');
      document.getElementById('battle-screen').classList.remove('hidden');
      game = new GameState();
      game.onChange = render;
      await game.init(charId, aiId);
      render();
    });
  }

  if (btnEndTurn) {
    btnEndTurn.addEventListener('click', () => {
      if (!game || game.phase !== 'player' || game.over) return;
      game.endTurn();
      render();
    });
  }

  if (btnForfeit) {
    btnForfeit.addEventListener('click', () => {
      if (game) { game._gameOver('defeat'); render(); }
    });
  }

  if (btnRestart) {
    btnRestart.addEventListener('click', () => { window.location.reload(); });
  }
});

function render(_game) {
  const g = _game || game;
  if (!g) return;
  const p = g.player, e = g.enemy;

  const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  const setHTML = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  const setWidth = (id, w) => { const el = document.getElementById(id); if (el) el.style.width = w; };

  setText('player-name', p.name);
  setText('player-hp', `HP ${p.hp}/${p.maxHp}`);
  setWidth('player-hp-bar', `${Math.max(0, p.hp / p.maxHp * 100)}%`);
  setText('player-block', `🛡 ${p.block}`);
  setText('player-mana', `⚡ ${p.mana}/${p.maxMana}`);
  setHTML('player-buffs', p.buffs.map(b =>
    `<span class="buff-tag${lookup(g.db.buffs, b.id)?.isDebuff ? ' debuff' : ''}" title="${b.id}: ${b.stacks} stacks, ${b.duration}t">${b.id}(${b.stacks})</span>`
  ).join(' '));
  setText('player-draw-count', p.deck.length);
  setText('player-discard-count', p.discard.length);

  setText('enemy-name', e.name);
  setText('enemy-hp', `HP ${e.hp}/${e.maxHp}`);
  setWidth('enemy-hp-bar', `${Math.max(0, e.hp / e.maxHp * 100)}%`);
  setText('enemy-block', `🛡 ${e.block}`);
  setText('enemy-mana', `⚡ ${e.mana}/${e.maxMana}`);
  setHTML('enemy-buffs', e.buffs.map(b =>
    `<span class="buff-tag${lookup(g.db.buffs, b.id)?.isDebuff ? ' debuff' : ''}" title="${b.id}: ${b.stacks} stacks, ${b.duration}t">${b.id}(${b.stacks})</span>`
  ).join(' '));
  setText('enemy-draw-count', e.deck.length);
  setText('enemy-discard-count', e.discard.length);
  setText('enemy-hand-count', e.hand.length);

  // Enemy intent display
  const intentEl = document.getElementById('enemy-intent');
  if (intentEl && g.isRunMode && g.enemyData) {
    intentEl.textContent = g._currentIntent().text;
    intentEl.classList.remove('hidden');
  } else if (intentEl) {
    intentEl.classList.add('hidden');
  }

  const handEl = document.getElementById('player-hand');
  if (handEl) {
    handEl.innerHTML = '';
    for (let i = 0; i < p.hand.length; i++) {
      const card = p.hand[i];
      const canPlay = g.phase === 'player' && p.mana >= (card.cost || 0) && !g.over;
      const div = document.createElement('div');
      div.className = 'card' + (canPlay ? ' playable' : ' unplayable');
      div.innerHTML = `
        <div class="card-cost">${card.cost ?? 0}</div>
        <div class="card-name">${friendlyName(card)}</div>
        <div class="card-type">${card.type || ''}</div>
        <div class="card-desc">${(card.effects || []).map(e => e.effectId + (e.value ? ' ' + e.value : '')).join(', ')}</div>
      `;
      if (canPlay) {
        div.addEventListener('click', () => { g.playCard(i); render(g); });
      }
      handEl.appendChild(div);
    }
  }

  const btnEnd = document.getElementById('btn-end-turn');
  if (btnEnd) btnEnd.disabled = g.phase !== 'player' || g.over;

  const logEl = document.getElementById('log-entries');
  if (logEl) {
    logEl.innerHTML = g.log.slice(-10).map(m => `<div class="log-line">${m}</div>`).join('');
    logEl.scrollTop = logEl.scrollHeight;
  }

  const heroEl = document.querySelector('.player-hero');
  const enemyEl = document.querySelector('.enemy');
  if (heroEl) heroEl.classList.toggle('active-turn', g.phase === 'player' && !g.over);
  if (enemyEl) enemyEl.classList.toggle('active-turn', g.phase === 'ai' && !g.over);
}
