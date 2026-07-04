/* CardForge SDD — Admin UI Logic */

// ── Auth —────────────────────────────────────
function getToken() { return localStorage.getItem('cf_token'); }
function getUser() {
  const raw = localStorage.getItem('cf_user');
  return raw ? JSON.parse(raw) : null;
}

async function checkAuth() {
  const token = getToken();
  if (!token) { window.location.href = '/login.html'; return null; }
  try {
    const res = await fetch('/api/auth/me', { headers: { 'Authorization': `Bearer ${token}` } });
    if (!res.ok) { localStorage.clear(); window.location.href = '/login.html'; return null; }
    return await res.json();
  } catch { return null; }
}

function authHeaders() {
  return { 'Authorization': `Bearer ${getToken()}`, 'Content-Type': 'application/json' };
}

// ── State —───────────────────────────────────
const state = {
  table: 'cards',
  data: {},
  dirty: {},
  editingIdx: -1,
  user: null,
  matchList: [],
};

// ── Schema definitions —──────────────────────
const SCHEMAS = {
  cards: {
    label: 'Cards',
    fields: [
      { key: 'id', label: 'ID', type: 'string', required: true },
      { key: 'nameKey', label: 'Name Key', type: 'string', required: true },
      { key: 'descriptionKey', label: 'Description Key', type: 'string' },
      { key: 'type', label: 'Type', type: 'select', options: ['Attack','Skill','Power','Status','Curse'] },
      { key: 'rarity', label: 'Rarity', type: 'select', options: ['Basic','Common','Uncommon','Rare','Epic','Legendary'] },
      { key: 'element', label: 'Element', type: 'select', options: ['None','Fire','Ice','Lightning','Dark','Light'] },
      { key: 'cost', label: 'Cost', type: 'number' },
      { key: 'targetType', label: 'Target Type', type: 'select', options: ['None','Self','SingleEnemy','SingleAlly','AllEnemies','AllAllies','All','RandomEnemy','RandomAlly','LastAttacker','LowestHpAlly','HighestHpEnemy','CardOwner'] },
      { key: 'exhaust', label: 'Exhaust', type: 'bool' },
      { key: 'ethereal', label: 'Ethereal', type: 'bool' },
      { key: 'innate', label: 'Innate', type: 'bool' },
      { key: 'keywordIds', label: 'Keywords', type: 'string-array' },
      { key: 'effects', label: 'Effects', type: 'effects' },
      { key: 'customData', label: 'Custom Data', type: 'kv-pairs' },
    ],
    columns: ['id','nameKey','type','rarity','cost','targetType','effects'],
  },
  effects: {
    label: 'Effects', fields: [
      { key: 'id', label: 'ID', type: 'string', required: true },
      { key: 'executorType', label: 'Executor Type', type: 'select', options: ['DealDamageExecutor','HealExecutor','ApplyBuffExecutor','RemoveBuffExecutor','GainBlockExecutor','DrawCardsExecutor','GainManaExecutor'] },
      { key: 'displayNameKey', label: 'Display Name Key', type: 'string' },
      { key: 'defaultParams', label: 'Default Params', type: 'kv-pairs' },
    ], columns: ['id','executorType','displayNameKey'],
  },
  buffs: {
    label: 'Buffs', fields: [
      { key: 'id', label: 'ID', type: 'string', required: true },
      { key: 'handlerType', label: 'Handler Type', type: 'select', options: ['VulnerableBuffHandler','StrengthBuffHandler','PoisonBuffHandler','BurningBuffHandler','ThornsBuffHandler','RitualBuffHandler','RegenerationBuffHandler','MetallicizeBuffHandler'] },
      { key: 'nameKey', label: 'Name Key', type: 'string' },
      { key: 'descriptionKey', label: 'Description Key', type: 'string' },
      { key: 'stackPolicy', label: 'Stack Policy', type: 'select', options: ['Replace','Additive','Independent','Refresh','Max'] },
      { key: 'maxStacks', label: 'Max Stacks', type: 'number' },
      { key: 'isDebuff', label: 'Is Debuff', type: 'bool' },
      { key: 'params', label: 'Params', type: 'kv-pairs' },
    ], columns: ['id','handlerType','nameKey','stackPolicy','isDebuff'],
  },
  characters: {
    label: 'Characters', fields: [
      { key: 'id', label: 'ID', type: 'string', required: true },
      { key: 'nameKey', label: 'Name Key', type: 'string', required: true },
      { key: 'maxHp', label: 'Max HP', type: 'number' },
      { key: 'maxMana', label: 'Max Mana', type: 'number' },
      { key: 'startingMana', label: 'Starting Mana', type: 'number' },
      { key: 'manaGrowthPerTurn', label: 'Mana Growth/Turn', type: 'number' },
      { key: 'handSize', label: 'Hand Size', type: 'number' },
      { key: 'maxHandSize', label: 'Max Hand Size', type: 'number' },
      { key: 'startingDeck', label: 'Starting Deck', type: 'string-array' },
      { key: 'innateBuffIds', label: 'Innate Buffs', type: 'string-array' },
    ], columns: ['id','nameKey','maxHp','maxMana','startingDeck'],
  },
  'game-modes': {
    label: 'Game Modes', fields: [
      { key: 'id', label: 'ID', type: 'string', required: true },
      { key: 'nameKey', label: 'Name Key', type: 'string', required: true },
      { key: 'maxPlayers', label: 'Max Players', type: 'number' },
      { key: 'phaseOrder', label: 'Phase Order', type: 'string-array' },
      { key: 'rules', label: 'Rules', type: 'kv-pairs' },
    ], columns: ['id','nameKey','maxPlayers','phaseOrder'],
  },
  keywords: {
    label: 'Keywords', fields: [
      { key: 'id', label: 'ID', type: 'string', required: true },
      { key: 'nameKey', label: 'Name Key', type: 'string', required: true },
      { key: 'descriptionKey', label: 'Description Key', type: 'string' },
    ], columns: ['id','nameKey','descriptionKey'],
  },
  players: {
    label: 'Players',
    apiUrl: '/api/players',
    fields: [
      { key: 'id', label: 'ID', type: 'string', required: true },
      { key: 'username', label: 'Username', type: 'string', required: true },
      { key: 'displayName', label: 'Display Name', type: 'string' },
      { key: 'role', label: 'Role', type: 'select', options: ['player','admin'] },
      { key: 'password', label: 'Password (set on create/change)', type: 'string', hint: '留空则不修改' },
      { key: 'stats', label: 'Statistics', type: 'player-stats' },
      { key: 'collection', label: 'Collection', type: 'player-collection' },
    ],
    columns: ['id','username','displayName','role','stats'],
  },
  matches: {
    label: 'Matches',
    apiUrl: '/api/matches',
    fields: [], // matches use a custom viewer, not the generic editor
    columns: ['id','gameModeId','players','totalTurns','winnerId','startedAt'],
  },
};

// ── Init ———————————————————————————————————
document.addEventListener('DOMContentLoaded', async () => {
  state.user = await checkAuth();
  if (!state.user) return;
  renderUserBar();
  setupTabs();
  document.getElementById('search').addEventListener('input', renderTable);
  document.getElementById('btn-add').addEventListener('click', onAdd);
  document.getElementById('btn-save-all').addEventListener('click', onSaveAll);
  document.getElementById('btn-export').addEventListener('click', onExport);
  document.getElementById('btn-validate').addEventListener('click', onValidate);
  document.getElementById('btn-close-editor').addEventListener('click', closeEditor);
  document.getElementById('btn-save-item').addEventListener('click', onSaveItem);
  document.getElementById('btn-cancel-item').addEventListener('click', closeEditor);
  document.getElementById('btn-logout').addEventListener('click', onLogout);
  document.getElementById('btn-close-replay').addEventListener('click', closeReplay);

  // Overlay click
  const overlay = document.getElementById('overlay');
  overlay.addEventListener('click', () => { closeEditor(); closeReplay(); });
  overlay.classList.add('hidden');

  // Show/hide admin tabs
  if (state.user.role === 'admin') {
    document.querySelectorAll('.admin-only').forEach(b => b.style.display = 'inline-block');
  }

  loadTable('cards');
});

function renderUserBar() {
  if (!state.user) return;
  document.getElementById('user-display').textContent =
    `${state.user.displayName || state.user.username} (${state.user.role})`;
}

async function onLogout() {
  await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders() }).catch(() => {});
  localStorage.clear();
  window.location.href = '/login.html';
}

// ── Data loading ——————————————————————————
async function loadTable(table) {
  state.table = table;
  const schema = SCHEMAS[table];
  // Show/hide toolbar buttons per table type
  const isDataTable = TABLES[table] !== undefined;
  const isPlayers = table === 'players';
  const isMatches = table === 'matches';
  document.getElementById('btn-add').style.display = (isDataTable || isPlayers) ? '' : 'none';
  document.getElementById('btn-save-all').style.display = isDataTable ? '' : 'none';
  document.getElementById('btn-export').style.display = isDataTable ? '' : 'none';
  document.getElementById('btn-validate').style.display = isDataTable ? '' : 'none';

  if (!state.data[table]) {
    try {
      const url = schema.apiUrl || `/api/${table}`;
      const res = await fetch(url, { headers: { 'Authorization': `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      state.data[table] = await res.json();
      state.dirty[table] = false;
    } catch (err) {
      showStatus(`加载失败: ${err.message}`, 'error');
      state.data[table] = [];
    }
  }
  if (isMatches) renderMatchList();
  else renderTable();
}

function getRows() { return state.data[state.table] || []; }

// ── Generic table rendering ———————————————
function renderTable() {
  const rows = getRows();
  const schema = SCHEMAS[state.table];
  const cols = schema.columns;
  const search = document.getElementById('search').value.toLowerCase();
  const filtered = rows.filter(r =>
    !search || cols.some(c => String(r[c] ?? '').toLowerCase().includes(search)));

  const thead = document.querySelector('#data-table thead');
  thead.innerHTML = '<tr>' + cols.map(c => `<th>${c}</th>`).join('') + '<th>操作</th></tr>';
  const tbody = document.querySelector('#data-table tbody');
  tbody.innerHTML = '';

  for (const [_, row] of filtered.entries()) {
    const realIdx = rows.indexOf(row);
    const tr = document.createElement('tr');
    if (realIdx === state.editingIdx) tr.classList.add('selected');
    for (const c of cols) {
      const td = document.createElement('td');
      td.textContent = formatCell(row[c], c);
      tr.appendChild(td);
    }
    const tdA = document.createElement('td');
    tdA.className = 'actions';
    const btnEdit = document.createElement('button');
    btnEdit.className = 'small'; btnEdit.textContent = '编辑';
    btnEdit.addEventListener('click', () => openEditor(realIdx));
    const btnDup = document.createElement('button');
    btnDup.className = 'small'; btnDup.textContent = '复制';
    btnDup.addEventListener('click', () => { const c = JSON.parse(JSON.stringify(row)); c.id += '_copy'; rows.push(c); state.dirty[state.table] = true; openEditor(rows.length-1); renderTable(); });
    const btnDel = document.createElement('button');
    btnDel.className = 'small danger'; btnDel.textContent = '删';
    btnDel.addEventListener('click', async () => {
      if (!confirm(`删除 "${row.id}"?`)) return;
      // For players/matches, call DELETE API
      if (state.table === 'matches') {
        await fetch(`/api/matches/${row.id}`, { method: 'DELETE', headers: authHeaders() });
      }
      if (state.table === 'players') {
        await fetch(`/api/players/${row.id}`, { method: 'DELETE', headers: authHeaders() }).catch(() => {});
        // Just remove from local state — server currently has no DELETE endpoint for players, so remove locally
      }
      rows.splice(realIdx, 1);
      state.dirty[state.table] = true;
      if (state.editingIdx === realIdx) closeEditor();
      else if (state.editingIdx > realIdx) state.editingIdx--;
      renderTable();
    });
    tdA.appendChild(btnEdit); tdA.appendChild(btnDup); tdA.appendChild(btnDel);
    tr.appendChild(tdA);
    tbody.appendChild(tr);
  }
}

function formatCell(val, col) {
  if (val === undefined || val === null) return '';
  if (col === 'players' && Array.isArray(val)) {
    return val.map(p => `${p.playerId}(${p.characterId || '?'}) ${p.result || ''}`).join(' vs ');
  }
  if (col === 'stats' && typeof val === 'object') {
    return `W:${val.wins||0} L:${val.losses||0} WR:${((val.winRate||0)*100).toFixed(0)}%`;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return '[]';
    if (typeof val[0] === 'object') return val.map(o => o.effectId || o.id || JSON.stringify(o)).join(', ');
    return val.join(', ');
  }
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

// ── Match list (custom) ———————————————————
async function renderMatchList() {
  const matches = state.data['matches'] || [];
  const search = document.getElementById('search').value.toLowerCase();
  const filtered = matches.filter(m => !search || m.id.toLowerCase().includes(search) || (m.players||[]).some(p => p.playerId.toLowerCase().includes(search)));

  const thead = document.querySelector('#data-table thead');
  thead.innerHTML = '<tr><th>ID</th><th>Mode</th><th>Players</th><th>Turns</th><th>Winner</th><th>Started</th><th>操作</th></tr>';
  const tbody = document.querySelector('#data-table tbody');
  tbody.innerHTML = '';

  for (const m of filtered) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${m.id}</td><td>${m.gameModeId||''}</td><td>${(m.players||[]).map(p => `${p.playerId}(${p.characterId}) ${p.result}`).join(' vs ')}</td><td>${m.totalTurns||0}</td><td>${m.winnerId||'?'}</td><td>${(m.startedAt||'').slice(0,16)}</td>`;
    const tdA = document.createElement('td');
    tdA.className = 'actions';
    const btnView = document.createElement('button');
    btnView.className = 'small'; btnView.textContent = '回放';
    btnView.addEventListener('click', () => openReplay(m.id));
    const btnDel = document.createElement('button');
    btnDel.className = 'small danger'; btnDel.textContent = '删';
    btnDel.addEventListener('click', async () => {
      if (!confirm(`删除对局 "${m.id}"?`)) return;
      await fetch(`/api/matches/${m.id}`, { method: 'DELETE', headers: authHeaders() });
      state.data['matches'] = state.data['matches'].filter(x => x.id !== m.id);
      renderMatchList();
    });
    tdA.appendChild(btnView); tdA.appendChild(btnDel);
    tr.appendChild(tdA);
    tbody.appendChild(tr);
  }
}

// ── Match replay viewer —────────────────——
async function openReplay(matchId) {
  try {
    const res = await fetch(`/api/matches/${matchId}`, { headers: { 'Authorization': `Bearer ${getToken()}` } });
    if (!res.ok) throw new Error('Not found');
    const match = await res.json();
    document.getElementById('replay-title').textContent = `对局回放 — ${match.id}`;
    const content = document.getElementById('replay-content');
    content.innerHTML = buildReplayHTML(match);
    document.getElementById('replay-viewer').classList.remove('hidden');
    document.getElementById('overlay').classList.remove('hidden');
  } catch (err) { showStatus(`加载对局失败: ${err.message}`, 'error'); }
}

function closeReplay() {
  document.getElementById('replay-viewer').classList.add('hidden');
  document.getElementById('overlay').classList.add('hidden');
}

function buildReplayHTML(match) {
  const turns = match.turns || [];
  if (turns.length === 0) return '<p>无回合数据</p>';

  let html = `<div class="replay-summary">
    <span>模式: ${match.gameModeId}</span>
    <span>总回合: ${match.totalTurns}</span>
    <span>胜者: ${match.winnerId || '?'}</span>
    <span>时间: ${(match.startedAt||'').slice(0,16)} — ${(match.endedAt||'').slice(0,16)}</span>
  </div>`;

  html += '<div class="replay-timeline">';
  for (const turn of turns) {
    html += `<div class="turn-block">
      <div class="turn-header">Turn ${turn.turnNumber} — ${turn.playerId} (${turn.phase || ''})</div>`;

    // Actions
    for (const act of (turn.actions || [])) {
      html += `<div class="turn-action">
        <span class="action-icon">${act.type === 'playCard' ? '🂡' : '◆'}</span>
        <span class="action-desc"><b>${act.type}</b>: ${act.cardId || ''} → ${act.targetPlayerId || ''}</span>`;
      const r = act.results || {};
      if (Object.keys(r.hpDeltas || {}).length > 0) {
        for (const [pid, delta] of Object.entries(r.hpDeltas)) {
          const cls = delta < 0 ? 'hp-loss' : 'hp-gain';
          html += `<span class="${cls}">${pid}: ${delta > 0 ? '+' : ''}${delta} HP</span>`;
        }
      }
      if (r.blockGained) html += `<span class="block-gain">+${r.blockGained} Block</span>`;
      if ((r.appliedBuffIds || []).length > 0) html += `<span>Buff: ${r.appliedBuffIds.join(', ')}</span>`;
      html += '</div>';
    }

    // Buff triggers
    for (const bt of (turn.buffTriggers || [])) {
      html += `<div class="turn-buff-trigger">
        <span class="buff-icon">⟳</span> ${bt.buffId}: ${bt.sourcePlayerId} → ${bt.targetPlayerId} (${bt.hpDelta || 0} HP)
      </div>`;
    }

    // End state
    if (turn.endState) {
      html += '<div class="turn-endstate">';
      for (const [pid, st] of Object.entries(turn.endState)) {
        const buffs = (st.buffs || []).join(', ');
        html += `<div class="endstate-player">
          <b>${pid}</b>: HP ${st.hp}/${st.maxHp || '?'} | Block ${st.block||0} | Mana ${st.mana||0}${buffs ? ' | Buffs: ' + buffs : ''}
        </div>`;
      }
      html += '</div>';
    }

    html += '</div>';
  }
  html += '</div>';
  return html;
}

// ── Editor ————————————————————————————————
function openEditor(idx) {
  state.editingIdx = idx;
  const row = getRows()[idx];
  const schema = SCHEMAS[state.table];
  document.getElementById('editor-title').textContent = `编辑 ${schema.label} — ${row.id || '新增'}`;
  const fieldsDiv = document.getElementById('editor-fields');
  fieldsDiv.innerHTML = '';

  for (const field of schema.fields) {
    const div = document.createElement('div');
    div.className = 'field';
    const label = document.createElement('label');
    label.textContent = field.label + (field.required ? ' *' : '');
    div.appendChild(label);
    const value = row[field.key];

    if (field.type === 'bool') {
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!value; cb.dataset.key = field.key;
      cb.addEventListener('change', () => { row[field.key] = cb.checked; markDirty(); });
      const sp = document.createElement('span'); sp.className = 'checkbox-label'; sp.textContent = value ? '是' : '否';
      cb.addEventListener('change', () => { sp.textContent = cb.checked ? '是' : '否'; });
      div.appendChild(cb); div.appendChild(sp);
    } else if (field.type === 'number') {
      const inp = document.createElement('input'); inp.type = 'number'; inp.value = value ?? 0; inp.dataset.key = field.key;
      inp.addEventListener('input', () => { row[field.key] = Number(inp.value); markDirty(); });
      div.appendChild(inp);
    } else if (field.type === 'select') {
      const sel = document.createElement('select'); sel.dataset.key = field.key;
      for (const opt of field.options) { const o = document.createElement('option'); o.value = opt; o.textContent = opt; if (opt === value) o.selected = true; sel.appendChild(o); }
      sel.addEventListener('change', () => { row[field.key] = sel.value; markDirty(); });
      div.appendChild(sel);
    } else if (field.type === 'string-array') {
      div.appendChild(buildStringArrayEditor(row, field.key));
    } else if (field.type === 'effects') {
      div.appendChild(buildEffectsEditor(row));
    } else if (field.type === 'kv-pairs') {
      div.appendChild(buildKvEditor(row, field.key));
    } else if (field.type === 'player-stats') {
      div.appendChild(buildKvEditor(row, field.key));
    } else if (field.type === 'player-collection') {
      div.appendChild(buildCollectionEditor(row));
    } else {
      const inp = document.createElement('input'); inp.type = 'text'; inp.value = value ?? ''; inp.dataset.key = field.key;
      inp.addEventListener('input', () => { row[field.key] = inp.value; markDirty(); });
      div.appendChild(inp);
      if (field.hint) { const h = document.createElement('div'); h.className = 'hint'; h.textContent = field.hint; div.appendChild(h); }
    }
    fieldsDiv.appendChild(div);
  }

  document.getElementById('overlay').classList.remove('hidden');
  document.getElementById('editor-panel').classList.remove('hidden');
}

function closeEditor() {
  state.editingIdx = -1;
  document.getElementById('editor-panel').classList.add('hidden');
  document.getElementById('overlay').classList.add('hidden');
  renderTable();
}

function buildCollectionEditor(row) {
  const col = row.collection || (row.collection = { unlockedCharacters: [], unlockedCards: [] });
  const container = document.createElement('div');

  function render() {
    container.innerHTML = '';
    for (const [key, arr] of [['Characters', 'unlockedCharacters'], ['Cards', 'unlockedCards']]) {
      const sec = document.createElement('div');
      sec.style.marginBottom = '8px';
      const lbl = document.createElement('label');
      lbl.textContent = `Unlocked ${key}`; lbl.style.fontSize = '0.7rem'; lbl.style.color = 'var(--fg-dim)'; lbl.style.display = 'block';
      sec.appendChild(lbl);
      const lst = document.createElement('div'); lst.className = 'sub-list';
      for (const [i, v] of (col[arr] || []).entries()) {
        const di = document.createElement('div'); di.className = 'sub-item';
        const inp = document.createElement('input'); inp.type = 'text'; inp.value = v;
        inp.style.cssText = 'flex:1;background:var(--input-bg);border:1px solid var(--border);color:var(--fg);padding:4px 8px;border-radius:var(--radius);font-size:0.8rem;';
        inp.addEventListener('input', () => { col[arr][i] = inp.value; markDirty(); });
        di.appendChild(inp);
        const btn = document.createElement('button'); btn.className = 'small danger'; btn.textContent = '✕';
        btn.addEventListener('click', () => { col[arr].splice(i, 1); markDirty(); render(); });
        di.appendChild(btn); lst.appendChild(di);
      }
      sec.appendChild(lst);
      const addB = document.createElement('button'); addB.className = 'small'; addB.textContent = `+ 添加${key}`; addB.style.marginTop = '4px';
      addB.addEventListener('click', () => { (col[arr] || (col[arr] = [])).push(''); markDirty(); render(); });
      sec.appendChild(addB);
      container.appendChild(sec);
    }
  }
  render();
  return container;
}

// ── Sub-editors (reused) —————————————————
function buildStringArrayEditor(row, key) {
  const arr = row[key] || (row[key] = []);
  const container = document.createElement('div');
  function render() {
    container.innerHTML = '';
    const list = document.createElement('div'); list.className = 'sub-list';
    for (const [i, item] of arr.entries()) {
      const div = document.createElement('div'); div.className = 'sub-item';
      const inp = document.createElement('input'); inp.type = 'text'; inp.value = item;
      inp.style.cssText = 'flex:1;background:var(--input-bg);border:1px solid var(--border);color:var(--fg);padding:4px 8px;border-radius:var(--radius);font-size:0.8rem;';
      inp.addEventListener('input', () => { arr[i] = inp.value; markDirty(); });
      div.appendChild(inp);
      const btn = document.createElement('button'); btn.className = 'small danger'; btn.textContent = '✕';
      btn.addEventListener('click', () => { arr.splice(i, 1); markDirty(); render(); });
      div.appendChild(btn); list.appendChild(div);
    }
    container.appendChild(list);
    const addRow = document.createElement('div'); addRow.className = 'sub-add';
    const addBtn = document.createElement('button'); addBtn.className = 'small'; addBtn.textContent = '+ 添加';
    addBtn.addEventListener('click', () => { arr.push(''); markDirty(); render(); });
    addRow.appendChild(addBtn); container.appendChild(addRow);
  }
  render(); return container;
}

function buildEffectsEditor(row) {
  const arr = row.effects || (row.effects = []);
  const container = document.createElement('div');
  const effectList = state.data['effects'] || [];
  function render() {
    container.innerHTML = '';
    const list = document.createElement('div'); list.className = 'sub-list';
    for (const [i, inv] of arr.entries()) {
      const div = document.createElement('div'); div.className = 'sub-item';
      div.style.cssText = 'flex-direction:column;align-items:stretch;gap:4px;padding:8px 10px;';
      const row1 = document.createElement('div'); row1.style.cssText = 'display:flex;gap:8px;align-items:center;';
      const sel = document.createElement('select'); sel.style.cssText = 'flex:1;background:var(--input-bg);border:1px solid var(--border);color:var(--fg);padding:4px 8px;border-radius:var(--radius);font-size:0.8rem;';
      for (const ef of effectList) { const o = document.createElement('option'); o.value = ef.id; o.textContent = `${ef.id} (${ef.executorType})`; if (ef.id === inv.effectId) o.selected = true; sel.appendChild(o); }
      sel.addEventListener('change', () => { inv.effectId = sel.value; markDirty(); });
      row1.appendChild(sel);
      const btnDel = document.createElement('button'); btnDel.className = 'small danger'; btnDel.textContent = '✕';
      btnDel.addEventListener('click', () => { arr.splice(i, 1); markDirty(); render(); });
      row1.appendChild(btnDel); div.appendChild(row1);
      const row2 = document.createElement('div'); row2.style.cssText = 'display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:6px;';
      for (const [lbl, k, t] of [['Value','value','number'],['Sec.Value','secondaryValue','number'],['Repeat','repeat','number'],['OverrideTarget','overrideTarget','text']]) {
        const wrap = document.createElement('div');
        const lblEl = document.createElement('label'); lblEl.textContent = lbl; lblEl.style.cssText = 'font-size:0.65rem;color:var(--fg-dim);display:block;';
        const inp = document.createElement('input'); inp.type = t; inp.value = inv[k] ?? (t === 'number' ? 0 : '');
        inp.style.cssText = 'width:100%;background:var(--input-bg);border:1px solid var(--border);color:var(--fg);padding:3px 6px;border-radius:var(--radius);font-size:0.75rem;';
        inp.addEventListener('input', () => { inv[k] = t === 'number' ? Number(inp.value) : inp.value; markDirty(); });
        wrap.appendChild(lblEl); wrap.appendChild(inp); row2.appendChild(wrap);
      }
      div.appendChild(row2);
      const row3 = document.createElement('div');
      const lblC = document.createElement('label'); lblC.textContent = 'Condition'; lblC.style.cssText = 'font-size:0.65rem;color:var(--fg-dim);display:block;';
      const inpC = document.createElement('input'); inpC.type = 'text'; inpC.value = inv.conditionExpression ?? ''; inpC.placeholder = 'e.g. owner.block > 0';
      inpC.style.cssText = 'width:100%;background:var(--input-bg);border:1px solid var(--border);color:var(--fg);padding:3px 6px;border-radius:var(--radius);font-size:0.75rem;';
      inpC.addEventListener('input', () => { inv.conditionExpression = inpC.value || null; markDirty(); });
      row3.appendChild(lblC); row3.appendChild(inpC); div.appendChild(row3);
      const params = inv.parameters || (inv.parameters = {});
      div.appendChild(buildInlineKvEditor(params));
      list.appendChild(div);
    }
    container.appendChild(list);
    const addRow = document.createElement('div'); addRow.className = 'sub-add';
    const addBtn = document.createElement('button'); addBtn.className = 'small'; addBtn.textContent = '+ 添加效果';
    addBtn.addEventListener('click', () => { arr.push({ effectId:'',value:0,secondaryValue:0,overrideTarget:'',repeat:1,conditionExpression:null,parameters:{} }); markDirty(); render(); });
    addRow.appendChild(addBtn); container.appendChild(addRow);
  }
  render(); return container;
}

function buildKvEditor(row, key) {
  const obj = row[key] || (row[key] = {});
  return buildInlineKvEditor(obj);
}

function buildInlineKvEditor(obj) {
  const wrap = document.createElement('div'); wrap.style.marginTop = '4px';
  function render() {
    wrap.innerHTML = '';
    const keys = Object.keys(obj);
    const list = document.createElement('div'); list.className = 'sub-list'; list.style.fontSize = '0.75rem';
    for (const key of keys) {
      const div = document.createElement('div'); div.className = 'sub-item'; div.style.padding = '3px 8px';
      const ki = document.createElement('input'); ki.type = 'text'; ki.value = key;
      ki.style.cssText = 'width:40%;background:var(--input-bg);border:1px solid var(--border);color:var(--fg);padding:2px 6px;border-radius:var(--radius);font-size:0.72rem;';
      ki.addEventListener('change', () => { const nk = ki.value; if (nk && nk !== key) { obj[nk] = obj[key]; delete obj[key]; } markDirty(); render(); });
      div.appendChild(ki);
      const vi = document.createElement('input'); vi.type = 'text'; vi.value = obj[key];
      vi.style.cssText = 'width:50%;margin-left:4px;background:var(--input-bg);border:1px solid var(--border);color:var(--fg);padding:2px 6px;border-radius:var(--radius);font-size:0.72rem;';
      vi.addEventListener('input', () => { obj[key] = vi.value; markDirty(); });
      div.appendChild(vi);
      const bd = document.createElement('button'); bd.className = 'small danger'; bd.textContent = '✕'; bd.style.cssText = 'padding:1px 6px;font-size:0.7rem;';
      bd.addEventListener('click', () => { delete obj[key]; markDirty(); render(); });
      div.appendChild(bd); list.appendChild(div);
    }
    wrap.appendChild(list);
    const ar = document.createElement('div'); ar.className = 'sub-add';
    const ab = document.createElement('button'); ab.className = 'small'; ab.textContent = '+ 添加参数'; ab.style.fontSize = '0.7rem';
    ab.addEventListener('click', () => { obj['newKey'] = ''; markDirty(); render(); });
    ar.appendChild(ab); wrap.appendChild(ar);
  }
  render(); return wrap;
}

function markDirty() { state.dirty[state.table] = true; }

// ── Actions ———————————————————————————————
function onAdd() {
  const rows = getRows();
  const schema = SCHEMAS[state.table];
  const row = {};
  for (const f of schema.fields) {
    if (f.type === 'bool') row[f.key] = false;
    else if (f.type === 'number') row[f.key] = 0;
    else if (f.type === 'string-array' || f.type === 'effects') row[f.key] = [];
    else if (f.type === 'kv-pairs' || f.type === 'player-stats' || f.type === 'player-collection') row[f.key] = {};
    else row[f.key] = '';
  }
  rows.push(row);
  state.dirty[state.table] = true;
  openEditor(rows.length - 1);
  renderTable();
}

async function onSaveItem() {
  const row = getRows()[state.editingIdx];
  const table = state.table;

  // For players: use PUT /api/players/{id}
  if (table === 'players') {
    try {
      const res = await fetch(`/api/players/${row.id}`, {
        method: 'PUT', headers: authHeaders(), body: JSON.stringify(row),
      });
      if (!res.ok) { const d = await res.json().catch(()=>({})); showStatus(`保存失败: ${d.detail||res.statusText}`, 'error'); return; }
      state.dirty[table] = false;
      showStatus('已保存', 'success');
      const refresh = await fetch('/api/players', { headers: { 'Authorization': `Bearer ${getToken()}` } });
      state.data[table] = await refresh.json();
    } catch (err) { showStatus(`保存失败: ${err.message}`, 'error'); }
  }

  markDirty();
  closeEditor();
}

async function onSaveAll() {
  const table = state.table;
  const rows = state.data[table];
  if (!rows || table === 'matches' || table === 'players') return; // matches use POST to create, players use per-item save

  try {
    const res = await fetch(`/api/${table}`, {
      method: 'PUT', headers: authHeaders(), body: JSON.stringify(rows),
    });
    if (!res.ok) { const d = await res.json().catch(()=>({})); showStatus(`保存失败: ${res.status} ${d.detail||res.statusText}`, 'error'); return; }
    state.dirty[table] = false;
    showStatus(`已保存 ${rows.length} 条记录`, 'success');
    const refresh = await fetch(`/api/${table}`, { headers: { 'Authorization': `Bearer ${getToken()}` } });
    state.data[table] = await refresh.json();
    renderTable();
  } catch (err) { showStatus(`保存失败: ${err.message}`, 'error'); }
}

function onExport() { window.open('/api/export', '_blank'); }

async function onValidate() {
  try {
    const res = await fetch('/api/validate/refs', { headers: { 'Authorization': `Bearer ${getToken()}` } });
    const r = await res.json();
    showStatus(r.valid ? '引用完整性校验通过' : `引用错误 (${r.errors.length}): ${r.errors.join('; ')}`, r.valid ? 'success' : 'error');
  } catch (err) { showStatus(`校验失败: ${err.message}`, 'error'); }
}

// ── Helpers ———————————————————————————————
function setupTabs() {
  document.querySelectorAll('#tabs button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#tabs button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      closeEditor(); closeReplay();
      loadTable(btn.dataset.table);
    });
  });
}

function showStatus(msg, cls) {
  const el = document.getElementById('status');
  el.textContent = msg; el.className = cls || '';
  setTimeout(() => { el.textContent = ''; el.className = ''; }, 5000);
}

// Data tables that support PUT (the original 6)
const TABLES = { cards:1, effects:1, buffs:1, characters:1, 'game-modes':1, keywords:1 };
