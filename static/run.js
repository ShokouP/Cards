/* CardForge Run — Roguelike Run Engine */

const RUN_API = '/api';

// ── Global state ──────────────────────────
const R = {
  db: null,
  characterId: '',
  deck: [],
  maxHp: 80,
  currentHp: 80,
  gold: 100,
  relics: [],
  floor: 1,
  maxFloors: 3,
  nodesPerFloor: 4,      // 3 regular + 1 boss
  currentRow: 0,         // which column in the current floor we're on (0-3)
  floorNodes: [],        // 2D: [row][col] = node
  currentNode: null,
  score: 0,
  pathRow: 0,            // which row the player is on (0..2)
};

const NODE_TYPES = {
  battle: { icon: '⚔️', label: '战斗', cls: 'battle' },
  elite: { icon: '💀', label: '精英', cls: 'elite' },
  boss: { icon: '👑', label: 'Boss', cls: 'boss' },
  shop: { icon: '🛒', label: '商店', cls: 'shop' },
  rest: { icon: '🏕️', label: '休息', cls: 'rest' },
  event: { icon: '❓', label: '事件', cls: 'event' },
};

// ── Data loading ──────────────────────────
async function runLoadData() {
  const res = await Promise.all([
    fetch(`${RUN_API}/cards`).then(r => r.json()),
    fetch(`${RUN_API}/characters`).then(r => r.json()),
    fetch(`${RUN_API}/effects`).then(r => r.json()),
    fetch(`${RUN_API}/buffs`).then(r => r.json()),
    fetch(`${RUN_API}/enemies`).then(r => r.json()),
    fetch(`${RUN_API}/relics`).then(r => r.json()),
    fetch(`${RUN_API}/events`).then(r => r.json()),
  ]);
  R.db = {
    cards: Array.isArray(res[0]) ? res[0] : [],
    characters: Array.isArray(res[1]) ? res[1] : [],
    effects: Array.isArray(res[2]) ? res[2] : [],
    buffs: Array.isArray(res[3]) ? res[3] : [],
    enemies: Array.isArray(res[4]) ? res[4] : [],
    relics: Array.isArray(res[5]) ? res[5] : [],
    events: Array.isArray(res[6]) ? res[6] : [],
  };
}

function rLookup(list, id) { return list.find(x => x.id === id); }

// ── Init ──────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await runLoadData();
  renderCharSelect();
  wireRunUI();
});

// ── Character select ──────────────────────
function renderCharSelect() {
  const container = document.getElementById('run-char-select');
  container.innerHTML = '';
  for (const ch of (R.db.characters || [])) {
    const div = document.createElement('div');
    div.className = 'char-card';
    div.dataset.id = ch.id;
    div.innerHTML = `
      <div class="char-avatar">${ch.id === 'mage' ? '🔮' : '⚔️'}</div>
      <div class="char-name">${friendlyName(ch)}</div>
      <div class="char-hp">HP ${ch.maxHp || 80}</div>
      <div class="char-deck">${(ch.startingDeck || []).length} 张卡牌</div>
    `;
    div.addEventListener('click', () => {
      document.querySelectorAll('#run-char-select .char-card').forEach(c => c.classList.remove('selected'));
      div.classList.add('selected');
      document.getElementById('btn-run-start').disabled = false;
      document.getElementById('btn-run-start').textContent =
        `选择 ${friendlyName(ch)} 开始冒险`;
    });
    container.appendChild(div);
  }
}

function wireRunUI() {
  document.getElementById('btn-run-start').addEventListener('click', startRun);
  document.getElementById('btn-run-restart').addEventListener('click', () => window.location.reload());
  document.getElementById('btn-run-menu').addEventListener('click', () => window.location.reload());
}

// ── Start run ─────────────────────────────
function startRun() {
  const selected = document.querySelector('#run-char-select .char-card.selected');
  if (!selected) return;
  const charId = selected.dataset.id;
  const ch = rLookup(R.db.characters, charId);
  if (!ch) return;

  R.characterId = charId;
  R.maxHp = ch.maxHp || 80;
  R.currentHp = R.maxHp;
  R.deck = (ch.startingDeck || []).map(cid => rLookup(R.db.cards, cid)).filter(Boolean);
  R.gold = 100;
  R.relics = [];
  R.floor = 1;
  R.currentRow = 0;
  R.score = 0;
  R.pathRow = 1; // middle row

  document.getElementById('run-select-screen').classList.add('hidden');
  document.getElementById('run-screen').classList.remove('hidden');

  generateFloor();
  renderHUD();
  renderMap();
}

// ── Map generation ────────────────────────
function generateFloor() {
  const rows = 3;
  const cols = R.nodesPerFloor; // 4: battle, X, X, boss
  const nodes = [];
  for (let r = 0; r < rows; r++) {
    nodes[r] = [];
    for (let c = 0; c < cols; c++) {
      if (c === cols - 1) {
        // Boss column — same boss for all rows
        const bosses = R.db.enemies.filter(e => e.tier === 'boss');
        const boss = bosses[Math.floor(Math.random() * bosses.length)] || R.db.enemies[R.db.enemies.length - 1];
        nodes[r][c] = { type: 'boss', enemy: boss, col: c, row: r, completed: false };
      } else {
        nodes[r][c] = generateNode(c, r);
      }
    }
  }
  R.floorNodes = nodes;
  R.currentRow = 0;
}

function generateNode(col, row) {
  // Column 0: always battle
  if (col === 0) {
    const normals = R.db.enemies.filter(e => e.tier === 'normal');
    const enemy = normals[Math.floor(Math.random() * normals.length)] || R.db.enemies[0];
    return { type: 'battle', enemy, col, row, completed: false };
  }
  // Column 1-2: random node types (battle, elite, shop, rest, event)
  const pool = [];
  // 35% battle, 15% elite, 15% shop, 15% rest, 20% event
  for (let i = 0; i < 35; i++) pool.push('battle');
  for (let i = 0; i < 15; i++) pool.push('elite');
  for (let i = 0; i < 15; i++) pool.push('shop');
  for (let i = 0; i < 15; i++) pool.push('rest');
  for (let i = 0; i < 20; i++) pool.push('event');
  const type = pool[Math.floor(Math.random() * pool.length)];
  if (type === 'battle' || type === 'elite') {
    const tier = type === 'elite' ? 'elite' : 'normal';
    const pool2 = R.db.enemies.filter(e => e.tier === tier);
    const enemy = pool2[Math.floor(Math.random() * pool2.length)] || R.db.enemies[0];
    return { type, enemy, col, row, completed: false };
  }
  if (type === 'shop') return { type: 'shop', col, row, completed: false };
  if (type === 'rest') return { type: 'rest', col, row, completed: false };
  if (type === 'event') {
    const evt = R.db.events[Math.floor(Math.random() * R.db.events.length)];
    return { type: 'event', event: evt, col, row, completed: false };
  }
  // fallback
  const n = R.db.enemies.filter(e => e.tier === 'normal');
  return { type: 'battle', enemy: n[Math.floor(Math.random() * n.length)], col, row, completed: false };
}

// ── Map rendering ─────────────────────────
function renderMap() {
  document.getElementById('map-title').textContent = `第 ${R.floor} 层`;
  const grid = document.getElementById('map-grid');
  grid.innerHTML = '';

  // Draw rows with connections
  for (let r = 0; r < 3; r++) {
    const rowDiv = document.createElement('div');
    rowDiv.className = 'map-row';

    for (let c = 0; c < R.nodesPerFloor; c++) {
      const node = R.floorNodes[r][c];
      const nt = NODE_TYPES[node.type] || NODE_TYPES.battle;
      const btn = document.createElement('button');
      btn.className = `map-node ${nt.cls}`;
      btn.textContent = nt.icon;

      if (node.completed) {
        btn.classList.add('completed');
        btn.title = `${nt.label} — 已完成`;
      } else if (c === R.currentRow && (r === R.pathRow || canReach(r, c))) {
        btn.classList.add('available');
        btn.title = `${nt.label} — 点击进入`;
        btn.addEventListener('click', () => enterNode(r, c));
      } else {
        btn.classList.add('locked');
        btn.title = `${nt.label} — 不可到达`;
        btn.disabled = true;
      }

      rowDiv.appendChild(btn);

      // Arrow between columns (except last)
      if (c < R.nodesPerFloor - 1) {
        const arrow = document.createElement('span');
        arrow.className = 'map-arrow';
        arrow.textContent = '→';
        rowDiv.appendChild(arrow);
      }
    }
    grid.appendChild(rowDiv);
  }
}

function canReach(r, c) {
  // Player can only move to adjacent columns from their path row
  if (c !== R.currentRow) return false;
  // Can reach same row, or one row above/below
  return Math.abs(r - R.pathRow) <= 1;
}

// ── Enter node ────────────────────────────
function enterNode(r, c) {
  R.pathRow = r;
  const node = R.floorNodes[r][c];
  R.currentNode = node;

  switch (node.type) {
    case 'battle':
    case 'elite':
    case 'boss':
      startRunBattle(node);
      break;
    case 'shop':
      showShop(node);
      break;
    case 'rest':
      showRest(node);
      break;
    case 'event':
      showEvent(node);
      break;
  }
}

// ── Run battle ────────────────────────────
function startRunBattle(node) {
  document.getElementById('map-container').classList.add('hidden');
  document.getElementById('node-panel').classList.add('hidden');

  // Build battle HTML
  const battleDiv = document.getElementById('run-battle');
  battleDiv.classList.remove('hidden');
  battleDiv.innerHTML = `
    <div class="battle-hero enemy">
      <div class="hero-info">
        <span class="hero-name" id="enemy-name">—</span>
        <span class="hero-hp" id="enemy-hp">—</span>
        <div class="hp-bar"><div class="hp-fill" id="enemy-hp-bar"></div></div>
      </div>
      <div class="hero-stats">
        <span class="stat" id="enemy-block">🛡 0</span>
        <span class="stat" id="enemy-mana">⚡ 0</span>
        <span class="stat" id="enemy-buffs"></span>
        <span class="stat intent-display" id="enemy-intent"></span>
      </div>
      <div class="deck-counts">
        <span>抽牌堆: <b id="enemy-draw-count">0</b></span>
        <span>弃牌堆: <b id="enemy-discard-count">0</b></span>
        <span>手牌: <b id="enemy-hand-count">0</b></span>
      </div>
    </div>
    <div id="battle-log"><div id="log-entries"></div></div>
    <div class="battle-hero player-hero">
      <div class="hero-info">
        <span class="hero-name" id="player-name">—</span>
        <span class="hero-hp" id="player-hp">—</span>
        <div class="hp-bar"><div class="hp-fill" id="player-hp-bar"></div></div>
      </div>
      <div class="hero-stats">
        <span class="stat" id="player-block">🛡 0</span>
        <span class="stat" id="player-mana">⚡ 0</span>
        <span class="stat" id="player-buffs"></span>
      </div>
    </div>
    <div id="player-hand"></div>
    <div class="deck-counts">
      <span>抽牌堆: <b id="player-draw-count">0</b></span>
      <span>弃牌堆: <b id="player-discard-count">0</b></span>
    </div>
    <div id="battle-actions">
      <button id="btn-end-turn" class="primary">结束回合</button>
      <button id="btn-forfeit" class="danger">认输</button>
    </div>
  `;

  const g = new GameState();
  g.onChange = () => render(g);
  g.onEnd = (result, info) => {
    R.currentHp = info.playerHp;
    R.score += info.reward.gold || 0;
    if (result === 'victory') {
      R.gold += info.reward.gold || 0;
      node.completed = true;
      R.currentRow++;
      R.score += 100;
    }
    // Clean up battle DOM
    battleDiv.classList.add('hidden');
    battleDiv.innerHTML = '';
    document.getElementById('map-container').classList.remove('hidden');

    if (result === 'defeat') {
      showRunResult('defeat');
      return;
    }

    // Check if floor complete
    if (R.currentRow >= R.nodesPerFloor) {
      if (R.floor >= R.maxFloors) {
        showRunResult('victory');
        return;
      }
      R.floor++;
      generateFloor();
    }

    renderHUD();
    renderMap();

    // Show reward for battle nodes
    if (node.type !== 'shop' && node.type !== 'rest' && node.type !== 'event') {
      showReward(node);
    }
  };

  g.initFromRun({
    characterId: R.characterId,
    deck: R.deck,
    maxHp: R.maxHp,
    currentHp: R.currentHp,
    relics: R.relics,
    enemy: node.enemy,
  }).then(() => {
    render(g);
    document.getElementById('btn-end-turn').addEventListener('click', () => {
      if (g.phase !== 'player' || g.over) return;
      g.endTurn();
      render(g);
    });
    document.getElementById('btn-forfeit').addEventListener('click', () => {
      g._gameOver('defeat');
      render(g);
    });
  });
}

// ── Reward screen ─────────────────────────
function showReward(node) {
  const tier = node.type === 'boss' ? 'Rare' : node.type === 'elite' ? 'Uncommon' : 'Common';
  // Get 3 random cards filtered by tier
  let pool = R.db.cards.filter(c => {
    if (tier === 'Rare') return c.rarity === 'Rare';
    if (tier === 'Uncommon') return c.rarity === 'Uncommon' || c.rarity === 'Common';
    return true; // common gets all
  });
  if (pool.length < 3) pool = R.db.cards;
  const choices = shuffleArr(pool).slice(0, 3);

  const panel = document.getElementById('node-panel');
  panel.classList.remove('hidden');
  panel.innerHTML = `
    <div class="panel-card">
      <h3>🏆 选择一张卡牌加入牌组</h3>
      <div class="reward-cards">
        ${choices.map((c, i) => `
          <div class="card reward-card-option" data-idx="${i}">
            <div class="card-cost">${c.cost ?? 0}</div>
            <div class="card-name">${friendlyName(c)}</div>
            <div class="card-type">${c.rarity || c.type || ''}</div>
            <div class="card-desc">${(c.effects || []).map(e => e.effectId + (e.value ? ' ' + e.value : '')).join(', ')}</div>
          </div>
        `).join('')}
      </div>
      <div style="text-align:center;margin-top:12px;">
        <button id="btn-skip-reward">跳过</button>
      </div>
    </div>
  `;

  panel.querySelectorAll('.reward-card-option').forEach(el => {
    el.addEventListener('click', () => {
      const card = choices[parseInt(el.dataset.idx)];
      R.deck.push(card);
      panel.classList.add('hidden');
      panel.innerHTML = '';
    });
  });
  document.getElementById('btn-skip-reward').addEventListener('click', () => {
    panel.classList.add('hidden');
    panel.innerHTML = '';
  });

  // Relic reward for elite/boss
  if (node.type === 'elite' || node.type === 'boss') {
    const relicPool = R.db.relics.filter(r => !R.relics.find(rr => (rr.id || rr) === r.id));
    if (relicPool.length > 0) {
      const relic = relicPool[Math.floor(Math.random() * relicPool.length)];
      R.relics.push(relic);
      const relicNote = document.createElement('div');
      relicNote.className = 'relic-reward-note';
      relicNote.innerHTML = `<p>🏺 获得遗物: <b>${relic.nameKey}</b> — ${relic.descriptionKey}</p>`;
      panel.querySelector('.panel-card').appendChild(relicNote);
    }
  }

  renderHUD();
}

// ── Shop ──────────────────────────────────
function showShop(node) {
  const panel = document.getElementById('node-panel');
  panel.classList.remove('hidden');

  // 3 cards for sale
  const cardPool = shuffleArr(R.db.cards).slice(0, 3).map(c => ({
    ...c,
    price: cardPrice(c),
  }));
  // 1 relic
  const availRelics = R.db.relics.filter(r => !R.relics.find(rr => (rr.id || rr) === r.id));
  const shopRelic = availRelics.length > 0 ? availRelics[Math.floor(Math.random() * availRelics.length)] : null;

  panel.innerHTML = `
    <div class="panel-card shop-panel">
      <h3>🛒 商店 — 金币: 💰 ${R.gold}</h3>
      <h4>卡牌</h4>
      <div class="shop-items">
        ${cardPool.map((c, i) => `
          <div class="shop-item" data-type="card" data-idx="${i}">
            <div class="card" style="width:110px;">
              <div class="card-cost">${c.cost ?? 0}</div>
              <div class="card-name">${friendlyName(c)}</div>
              <div class="card-desc">${(c.effects || []).map(e => e.effectId).join(', ')}</div>
            </div>
            <span class="shop-price">💰 ${c.price}</span>
            <button class="small primary shop-buy-btn" data-type="card" data-idx="${i}">购买</button>
          </div>
        `).join('')}
      </div>
      ${shopRelic ? `
      <h4>遗物</h4>
      <div class="shop-items">
        <div class="shop-item" data-type="relic">
          <div class="relic-card">
            <b>${shopRelic.nameKey}</b>
            <p class="relic-desc">${shopRelic.descriptionKey}</p>
          </div>
          <span class="shop-price">💰 ${shopRelic.price || 80}</span>
          <button class="small primary shop-buy-btn" data-type="relic">购买</button>
        </div>
      </div>
      ` : ''}
      <h4>服务</h4>
      <div class="shop-items">
        <div class="shop-item">
          <span>🗑 移除一张牌</span>
          <span class="shop-price">💰 75</span>
          <button class="small danger shop-remove-btn">移除卡牌</button>
        </div>
      </div>
      <div style="text-align:center;margin-top:16px;">
        <button id="btn-leave-shop" class="primary">离开商店</button>
      </div>
    </div>
  `;

  // Buy card
  panel.querySelectorAll('.shop-buy-btn[data-type="card"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const card = cardPool[parseInt(btn.dataset.idx)];
      if (R.gold >= card.price) {
        R.gold -= card.price;
        R.deck.push(card);
        cardPool.splice(parseInt(btn.dataset.idx), 1);
        renderHUD();
        showShop(node); // re-render
      }
    });
  });

  // Buy relic
  const relicBtn = panel.querySelector('.shop-buy-btn[data-type="relic"]');
  if (relicBtn && shopRelic) {
    relicBtn.addEventListener('click', () => {
      const price = shopRelic.price || 80;
      if (R.gold >= price) {
        R.gold -= price;
        R.relics.push(shopRelic);
        renderHUD();
        showShop(node); // re-render
      }
    });
  }

  // Remove card
  const removeBtn = panel.querySelector('.shop-remove-btn');
  if (removeBtn) {
    removeBtn.addEventListener('click', () => {
      if (R.gold < 75) return;
      showDeckPicker(card => {
        R.gold -= 75;
        const idx = R.deck.indexOf(card);
        if (idx >= 0) R.deck.splice(idx, 1);
        renderHUD();
        showShop(node);
      });
    });
  }

  document.getElementById('btn-leave-shop').addEventListener('click', () => {
    node.completed = true;
    R.currentRow++;
    panel.classList.add('hidden');
    panel.innerHTML = '';
    if (R.currentRow >= R.nodesPerFloor) advanceFloor();
    renderMap();
  });
}

function cardPrice(card) {
  if (card.rarity === 'Rare') return 90 + Math.floor(Math.random() * 30);
  if (card.rarity === 'Uncommon') return 55 + Math.floor(Math.random() * 25);
  return 30 + Math.floor(Math.random() * 20);
}

// ── Rest ──────────────────────────────────
function showRest(node) {
  const panel = document.getElementById('node-panel');
  panel.classList.remove('hidden');
  panel.innerHTML = `
    <div class="panel-card rest-panel">
      <h3>🏕️ 休息点</h3>
      <p>当前 HP: ${R.currentHp}/${R.maxHp}</p>
      <div class="rest-options">
        <button id="btn-rest-heal" class="primary">💚 回复 30% 最大生命</button>
        <button id="btn-rest-upgrade" class="primary">⬆ 升级一张卡牌</button>
        <button id="btn-rest-leave">跳过休息</button>
      </div>
    </div>
  `;

  document.getElementById('btn-rest-heal').addEventListener('click', () => {
    const healAmt = Math.floor(R.maxHp * 0.3);
    R.currentHp = Math.min(R.maxHp, R.currentHp + healAmt);
    node.completed = true;
    R.currentRow++;
    panel.classList.add('hidden'); panel.innerHTML = '';
    renderHUD();
    if (R.currentRow >= R.nodesPerFloor) advanceFloor();
    renderMap();
  });

  document.getElementById('btn-rest-upgrade').addEventListener('click', () => {
    showDeckPicker(card => {
      upgradeCard(card);
      node.completed = true;
      R.currentRow++;
      panel.classList.add('hidden'); panel.innerHTML = '';
      renderHUD();
      if (R.currentRow >= R.nodesPerFloor) advanceFloor();
      renderMap();
    });
  });

  document.getElementById('btn-rest-leave').addEventListener('click', () => {
    node.completed = true;
    R.currentRow++;
    panel.classList.add('hidden'); panel.innerHTML = '';
    if (R.currentRow >= R.nodesPerFloor) advanceFloor();
    renderMap();
  });
}

// ── Card upgrade ──────────────────────────
function upgradeCard(card) {
  card.upgraded = true;
  card.nameKey = friendlyName(card) + '+';
  card.cost = Math.max(0, (card.cost || 0) - 1);
  for (const eff of (card.effects || [])) {
    const def = rLookup(R.db.effects, eff.effectId);
    if (!def) continue;
    if (def.executorType === 'DealDamageExecutor') {
      eff.value = (eff.value || 0) + 3;
    } else if (def.executorType === 'GainBlockExecutor') {
      eff.value = (eff.value || 0) + 2;
    }
  }
}

// ── Deck picker (for remove/upgrade) ──────
function showDeckPicker(callback) {
  const panel = document.getElementById('node-panel');
  panel.innerHTML = `
    <div class="panel-card">
      <h3>选择一张卡牌</h3>
      <div class="deck-picker-grid">
        ${R.deck.map((c, i) => `
          <div class="card deck-picker-card" data-idx="${i}">
            <div class="card-cost">${c.cost ?? 0}</div>
            <div class="card-name">${friendlyName(c)}</div>
            <div class="card-type">${c.upgraded ? '⭐已升级' : (c.rarity || c.type || '')}</div>
          </div>
        `).join('')}
      </div>
      <div style="text-align:center;margin-top:12px;">
        <button id="btn-cancel-pick">取消</button>
      </div>
    </div>
  `;
  panel.querySelectorAll('.deck-picker-card').forEach(el => {
    el.addEventListener('click', () => {
      const card = R.deck[parseInt(el.dataset.idx)];
      panel.innerHTML = '';
      callback(card);
    });
  });
  document.getElementById('btn-cancel-pick').addEventListener('click', () => {
    panel.innerHTML = '';
  });
}

// ── Event ─────────────────────────────────
function showEvent(node) {
  const evt = node.event;
  if (!evt) { node.completed = true; R.currentRow++; renderMap(); return; }
  const panel = document.getElementById('node-panel');
  panel.classList.remove('hidden');
  panel.innerHTML = `
    <div class="panel-card event-panel">
      <h3>❓ ${evt.nameKey || '事件'}</h3>
      <p class="event-text">${evt.text.replace(/\n/g, '<br>')}</p>
      <div class="event-choices">
        ${evt.choices.map((ch, i) => `
          <button class="event-choice-btn" data-idx="${i}">${ch.text}</button>
        `).join('')}
      </div>
    </div>
  `;

  panel.querySelectorAll('.event-choice-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const choice = evt.choices[parseInt(btn.dataset.idx)];
      applyEventChoice(choice);
      node.completed = true;
      R.currentRow++;
      panel.classList.add('hidden'); panel.innerHTML = '';
      renderHUD();
      if (R.currentRow >= R.nodesPerFloor) advanceFloor();
      renderMap();
    });
  });
}

function applyEventChoice(choice) {
  if (choice.cost) {
    if (choice.cost.gold) R.gold = Math.max(0, R.gold - choice.cost.gold);
    if (choice.cost.hp) R.currentHp = Math.max(1, R.currentHp - choice.cost.hp);
    if (choice.cost.maxHp) R.maxHp = Math.max(1, R.maxHp - choice.cost.maxHp);
  }
  if (choice.reward) {
    if (choice.reward.gold) R.gold += choice.reward.gold;
    if (choice.reward.heal) R.currentHp = Math.min(R.maxHp, R.currentHp + choice.reward.heal);
    if (choice.reward.randomCardRarity) {
      const chance = choice.reward.chance ?? 1.0;
      if (Math.random() < chance) {
        let pool = R.db.cards.filter(c => c.rarity === choice.reward.randomCardRarity);
        if (pool.length === 0) pool = R.db.cards;
        const card = pool[Math.floor(Math.random() * pool.length)];
        R.deck.push(card);
      }
    }
    if (choice.reward.randomRelic) {
      const avail = R.db.relics.filter(r => !R.relics.find(rr => (rr.id || rr) === r.id));
      if (avail.length > 0) {
        R.relics.push(avail[Math.floor(Math.random() * avail.length)]);
      }
    }
    if (choice.reward.upgradeRandomCard) {
      const idx = Math.floor(Math.random() * R.deck.length);
      if (R.deck[idx]) upgradeCard(R.deck[idx]);
    }
  }
}

// ── Floor advancement ────────────────────
function advanceFloor() {
  if (R.floor >= R.maxFloors) {
    showRunResult('victory');
    return;
  }
  R.floor++;
  generateFloor();
}

// ── HUD ──────────────────────────────────
function renderHUD() {
  document.getElementById('hud-name').textContent = R.characterId;
  document.getElementById('hud-hp-bar').style.width = `${Math.max(0, R.currentHp / R.maxHp * 100)}%`;
  document.getElementById('hud-hp-text').textContent = `${R.currentHp}/${R.maxHp}`;
  document.getElementById('hud-gold').textContent = `💰 ${R.gold}`;
  document.getElementById('hud-floor').textContent = `第 ${R.floor}/${R.maxFloors} 层`;

  const relicsEl = document.getElementById('hud-relics');
  relicsEl.innerHTML = R.relics.map(r => {
    const def = typeof r === 'string' ? rLookup(R.db.relics, r) : r;
    return `<span class="relic-icon" title="${def ? def.nameKey + ': ' + def.descriptionKey : r}">🏺</span>`;
  }).join(' ');
}

// ── Run result ───────────────────────────
function showRunResult(result) {
  document.getElementById('map-container').classList.add('hidden');
  document.getElementById('node-panel').classList.add('hidden');
  const overlay = document.getElementById('run-result-overlay');
  overlay.classList.remove('hidden');

  const titleEl = document.getElementById('run-result-text');
  const detailEl = document.getElementById('run-result-detail');
  const statsEl = document.getElementById('run-result-stats');

  if (result === 'victory') {
    titleEl.textContent = '🎉 冒险成功！';
    detailEl.textContent = `你完成了全部 ${R.maxFloors} 层的挑战！`;
  } else {
    titleEl.textContent = '💀 冒险失败';
    detailEl.textContent = `你在第 ${R.floor} 层倒下了...`;
  }
  statsEl.innerHTML = `
    <p>分数: ${R.score + R.gold}</p>
    <p>金币: 💰 ${R.gold}</p>
    <p>遗物: ${R.relics.length} 件</p>
    <p>牌组: ${R.deck.length} 张</p>
  `;

  // Save match record
  saveRunRecord(result);
}

async function saveRunRecord(result) {
  try {
    const ts = new Date().toISOString();
    await fetch(`${RUN_API}/matches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: `run_${Date.now()}`,
        gameModeId: 'run',
        players: [{ playerId: R.characterId, characterId: R.characterId }],
        totalTurns: 0,
        startedAt: ts,
        endedAt: ts,
        winnerId: result === 'victory' ? R.characterId : '',
        runStats: {
          floor: R.floor,
          maxFloors: R.maxFloors,
          gold: R.gold,
          relics: R.relics.length,
          deckSize: R.deck.length,
          score: R.score + R.gold,
          result,
        },
      }),
    });
  } catch (e) { /* silent */ }
}

// ── Utility ──────────────────────────────
function shuffleArr(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
