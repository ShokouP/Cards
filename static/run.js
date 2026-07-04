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
  mapRows: 5,
  mapCols: 5,
  floorNodes: [],        // 2D: [row][col] = node | null
  currentNode: null,
  score: 0,
};

const NODE_TYPES = {
  start: { icon: '🏁', label: '起点', cls: 'start' },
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
  R.score = 0;

  document.getElementById('run-select-screen').classList.add('hidden');
  document.getElementById('run-screen').classList.remove('hidden');

  generateFloor();
  renderHUD();
  renderMap();
}

// ── Map generation ────────────────────────
function createBaseNode(col, row, type = 'unset') {
  return {
    type,
    col,
    row,
    completed: false,
    reachable: false,
    onPath: false,
    parents: [],
    children: [],
    enemy: null,
    event: null,
  };
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function generateFloor() {
  const rows = R.mapRows;
  const cols = R.mapCols;
  const nodes = Array.from({ length: rows }, () => Array(cols).fill(null));

  // Start in middle of column 0
  const startRow = Math.floor(rows / 2);
  nodes[startRow][0] = createBaseNode(0, startRow, 'start');

  // Boss at column cols-1, random row
  const bossRow = randInt(0, rows - 1);
  nodes[bossRow][cols - 1] = createBaseNode(cols - 1, bossRow, 'boss');

  // Build a guaranteed main path from start to boss, then add branches/dead-ends
  let r = startRow;
  for (let c = 1; c < cols - 1; c++) {
    if (r < bossRow) r++;
    else if (r > bossRow) r--;
    else if (Math.random() < 0.3) r = Math.max(0, Math.min(rows - 1, r + randInt(-1, 1)));
    if (!nodes[r][c]) nodes[r][c] = createBaseNode(c, r, 'unset');
  }

  // Ensure the final step before boss connects the main path to boss
  if (!nodes[bossRow][cols - 2]) {
    nodes[bossRow][cols - 2] = createBaseNode(cols - 2, bossRow, 'unset');
  }

  // Also guarantee a chain of edges from start to the pre-boss node by
  // filling any gaps in the main path with adjacent rows.
  for (let c = 1; c < cols - 2; c++) {
    let hasNodeInCol = false;
    for (let rr = 0; rr < rows; rr++) if (nodes[rr][c]) { hasNodeInCol = true; break; }
    if (!hasNodeInCol) {
      const prev = nodes.find(row => row[c - 1])?.[c - 1];
      const fillR = prev ? Math.max(0, Math.min(rows - 1, prev.row + randInt(-1, 1))) : startRow;
      nodes[fillR][c] = createBaseNode(c, fillR, 'unset');
    }
  }

  // Add 1-2 alternate branch paths that may rejoin or wander
  const branchCount = randInt(1, 3);
  for (let b = 0; b < branchCount; b++) {
    let br = startRow;
    for (let c = 1; c < cols - 1; c++) {
      const delta = randInt(-1, 1);
      br = Math.max(0, Math.min(rows - 1, br + delta));
      if (!nodes[br][c]) nodes[br][c] = createBaseNode(c, br, 'unset');
    }
  }

  // Scatter dead-end nodes
  for (let c = 1; c < cols - 1; c++) {
    for (let r = 0; r < rows; r++) {
      if (!nodes[r][c] && Math.random() < 0.22) {
        nodes[r][c] = createBaseNode(c, r, 'unset');
      }
    }
  }

  buildEdges(nodes, rows, cols);
  markPathReachability(nodes, startRow, bossRow);
  assignNodeTypes(nodes, R.floor);
  ensureRestAndShop(nodes);
  ensureColumn1Battle(nodes);

  R.floorNodes = nodes;
  R.currentNode = nodes[startRow][0];
  R.currentNode.reachable = true;
  updateReachable(nodes, R.currentNode);
}

function buildEdges(nodes, rows, cols) {
  for (let c = 0; c < cols - 1; c++) {
    for (let r = 0; r < rows; r++) {
      const node = nodes[r][c];
      if (!node) continue;
      for (let dr = -1; dr <= 1; dr++) {
        const r2 = r + dr;
        if (r2 < 0 || r2 >= rows) continue;
        const next = nodes[r2][c + 1];
        if (!next) continue;
        node.children.push(next);
        next.parents.push(node);
      }
    }
  }
}

function markPathReachability(nodes, startRow, bossRow) {
  const start = nodes[startRow][0];
  const boss = nodes[bossRow][R.mapCols - 1];
  if (!start || !boss) return;

  // First mark all nodes reachable from start
  const visited = new Set();
  const queue = [start];
  visited.add(start);
  while (queue.length) {
    const n = queue.shift();
    for (const child of n.children) {
      if (!visited.has(child)) {
        visited.add(child);
        queue.push(child);
      }
    }
  }

  // Then prune: a node is truly on a path to boss only if it can reach boss
  const canReachBoss = new Set();
  const backQueue = [boss];
  canReachBoss.add(boss);
  while (backQueue.length) {
    const n = backQueue.shift();
    for (const parent of n.parents) {
      if (!canReachBoss.has(parent)) {
        canReachBoss.add(parent);
        backQueue.push(parent);
      }
    }
  }

  for (const n of visited) {
    n.onPath = canReachBoss.has(n);
  }
  start.onPath = true;
  boss.onPath = true;
}

function assignNodeTypes(nodes, floorNumber) {
  const rows = R.mapRows;
  const cols = R.mapCols;
  const weights = [
    { type: 'battle', w: 55 },
    { type: 'event', w: 13 },
    { type: 'elite', w: 12 + (floorNumber >= 2 ? 4 : 0) },
    { type: 'rest', w: 10 },
    { type: 'shop', w: 10 },
  ];

  for (let c = 1; c < cols - 1; c++) {
    for (let r = 0; r < rows; r++) {
      const node = nodes[r][c];
      if (!node || node.type !== 'unset') continue;

      if (c === 1) {
        node.type = 'battle';
        attachEnemy(node, 'normal');
        continue;
      }

      let type = weightedType(weights);
      let attempts = 0;
      while (attempts < 15 && hasConstraintViolation(nodes, r, c, type)) {
        type = weightedType(weights);
        attempts++;
      }
      node.type = type;

      if (type === 'battle' || type === 'elite') {
        attachEnemy(node, type === 'elite' ? 'elite' : 'normal');
      } else if (type === 'event') {
        const evt = R.db.events[Math.floor(Math.random() * R.db.events.length)];
        node.event = evt;
      }
    }
  }
}

function weightedType(weights) {
  const total = weights.reduce((s, x) => s + x.w, 0);
  let roll = Math.random() * total;
  for (const x of weights) {
    if (roll < x.w) return x.type;
    roll -= x.w;
  }
  return weights[weights.length - 1].type;
}

function hasConstraintViolation(nodes, r, c, type) {
  if (!['rest', 'shop', 'elite'].includes(type)) return false;
  const neighbors = [
    nodes[r - 1]?.[c], nodes[r + 1]?.[c],
    nodes[r]?.[c - 1], nodes[r]?.[c + 1],
    nodes[r - 1]?.[c - 1], nodes[r + 1]?.[c - 1],
    nodes[r - 1]?.[c + 1], nodes[r + 1]?.[c + 1],
  ];
  return neighbors.some(n => n && ['rest', 'shop', 'elite'].includes(n.type));
}

function ensureRestAndShop(nodes) {
  const flat = nodes.flat().filter(Boolean);
  const hasRest = flat.some(n => n.type === 'rest');
  const hasShop = flat.some(n => n.type === 'shop');
  const replacable = flat.filter(n => n.onPath && n.type !== 'boss' && n.type !== 'start' && n.col > 1 && n.col < R.mapCols - 1);
  if (!hasRest && replacable.length) {
    const pick = replacable[randInt(0, replacable.length - 1)];
    pick.type = 'rest';
  }
  if (!hasShop && replacable.length) {
    const candidates = replacable.filter(n => n.type !== 'rest');
    const pick = candidates[randInt(0, candidates.length - 1)] || replacable[randInt(0, replacable.length - 1)];
    if (pick) pick.type = 'shop';
  }
}

function ensureColumn1Battle(nodes) {
  for (let r = 0; r < R.mapRows; r++) {
    const node = nodes[r][1];
    if (node && node.type !== 'battle') {
      node.type = 'battle';
      attachEnemy(node, 'normal');
    }
  }
}

function attachEnemy(node, tier) {
  const pool = R.db.enemies.filter(e => e.tier === tier);
  const enemy = pool[Math.floor(Math.random() * pool.length)] || R.db.enemies[0];
  node.enemy = enemy;
}

function updateReachable(nodes, current) {
  for (let r = 0; r < R.mapRows; r++) {
    for (let c = 0; c < R.mapCols; c++) {
      const n = nodes[r][c];
      if (!n) continue;
      n.reachable = !n.completed && n.onPath && current.children.includes(n);
    }
  }
  if (current) current.reachable = false;
}

// ── Map rendering ─────────────────────────
const MAP_GAP_X = 96;
const MAP_GAP_Y = 72;
const MAP_NODE_SIZE = 48;

function renderMap() {
  document.getElementById('map-title').textContent = `第 ${R.floor} 层`;
  const grid = document.getElementById('map-grid');
  grid.innerHTML = '';

  const width = (R.mapCols - 1) * MAP_GAP_X + MAP_NODE_SIZE;
  const height = (R.mapRows - 1) * MAP_GAP_Y + MAP_NODE_SIZE;
  grid.style.width = `${width}px`;
  grid.style.height = `${height}px`;

  // Lines first
  const linesLayer = document.createElement('div');
  linesLayer.className = 'map-lines-layer';
  for (let c = 0; c < R.mapCols - 1; c++) {
    for (let r = 0; r < R.mapRows; r++) {
      const node = R.floorNodes[r][c];
      if (!node) continue;
      for (const child of node.children) {
        const highlight = node.onPath && child.onPath;
        const line = createMapLine(node, child, highlight);
        linesLayer.appendChild(line);
      }
    }
  }
  grid.appendChild(linesLayer);

  // Nodes
  for (let c = 0; c < R.mapCols; c++) {
    for (let r = 0; r < R.mapRows; r++) {
      const node = R.floorNodes[r][c];
      if (!node) continue;
      const el = createMapNodeElement(node);
      grid.appendChild(el);
    }
  }
}

function createMapNodeElement(node) {
  const nt = NODE_TYPES[node.type] || NODE_TYPES.battle;
  const btn = document.createElement('button');
  btn.className = `map-node ${nt.cls}`;
  if (!node.onPath) btn.classList.add('dead-end');
  if (node === R.currentNode) btn.classList.add('current');
  else if (node.completed) btn.classList.add('completed');
  else if (node.reachable) btn.classList.add('reachable');
  else btn.classList.add('locked');

  btn.textContent = nt.icon;
  btn.title = nt.label;
  btn.style.left = `${node.col * MAP_GAP_X}px`;
  btn.style.top = `${node.row * MAP_GAP_Y}px`;

  if (node.reachable) {
    btn.addEventListener('click', () => enterNode(node));
  }
  return btn;
}

function createMapLine(from, to, highlight) {
  const x1 = from.col * MAP_GAP_X + MAP_NODE_SIZE / 2;
  const y1 = from.row * MAP_GAP_Y + MAP_NODE_SIZE / 2;
  const x2 = to.col * MAP_GAP_X + MAP_NODE_SIZE / 2;
  const y2 = to.row * MAP_GAP_Y + MAP_NODE_SIZE / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx) * (180 / Math.PI);

  const div = document.createElement('div');
  div.className = 'map-line' + (highlight ? ' active' : '');
  div.style.left = `${x1}px`;
  div.style.top = `${y1}px`;
  div.style.width = `${length}px`;
  div.style.transform = `rotate(${angle}deg)`;
  return div;
}

function canReach(node) {
  if (!node || node.completed || !R.currentNode) return false;
  return R.currentNode.children.includes(node);
}

// ── Enter node ────────────────────────────
function enterNode(node) {
  if (!canReach(node)) return;
  R.currentNode = node;
  updateReachable(R.floorNodes, R.currentNode);
  renderMap();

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

    updateReachable(R.floorNodes, R.currentNode);
    renderMap();

    // Check if boss defeated -> floor advance or victory
    if (node.type === 'boss') {
      if (R.floor >= R.maxFloors) {
        showRunResult('victory');
        return;
      }
      advanceFloor();
      renderHUD();
      renderMap();
      return;
    }

    renderHUD();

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
    panel.classList.add('hidden');
    panel.innerHTML = '';
    updateReachable(R.floorNodes, R.currentNode);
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
    panel.classList.add('hidden'); panel.innerHTML = '';
    updateReachable(R.floorNodes, R.currentNode);
    renderHUD();
    renderMap();
  });

  document.getElementById('btn-rest-upgrade').addEventListener('click', () => {
    showDeckPicker(card => {
      upgradeCard(card);
      node.completed = true;
      panel.classList.add('hidden'); panel.innerHTML = '';
      updateReachable(R.floorNodes, R.currentNode);
      renderHUD();
      renderMap();
    });
  });

  document.getElementById('btn-rest-leave').addEventListener('click', () => {
    node.completed = true;
    panel.classList.add('hidden'); panel.innerHTML = '';
    updateReachable(R.floorNodes, R.currentNode);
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
  if (!evt) {
    node.completed = true;
    updateReachable(R.floorNodes, R.currentNode);
    renderMap();
    return;
  }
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
      panel.classList.add('hidden'); panel.innerHTML = '';
      updateReachable(R.floorNodes, R.currentNode);
      renderHUD();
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
