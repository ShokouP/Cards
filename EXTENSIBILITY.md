# CardForge SDD 扩展修改设计说明

## 架构概览

```
data/*.json          →  数据层（SDD 游戏数据）
server.py            →  FastAPI 网关（读写 JSON + 静态文件）
schemas.py           →  Pydantic 数据校验模型（可选）
auth.py              →  Token 鉴权（内存 session）
static/
  battle.js          →  GameState 战斗引擎（核心，Run 可复用）
  run.js             →  Roguelike Run 层（地图/节点/奖励/商店/休息/事件）
  app.js             →  管理后台 CRUD
  style.css          →  全站样式（CSS 变量驱动）
  *.html             →  各页面入口
```

**核心设计原则：**
- `battle.js` 的 `GameState` 是唯一战斗引擎，通过 `initFromRun()` 对外暴露扩展点
- 游戏数据全部 JSON 存储，`data/` 目录即数据库
- 前端纯 vanilla JS，无框架依赖，全局 class/函数复用
- CSS 变量（`:root` 第 3-17 行）统一视觉风格

---

## 一、如何新增一个 SDD 数据表

### 涉及文件

| 文件 | 操作 |
|------|------|
| `data/<table>.json` | 新建 JSON 数组文件 |
| `server.py` :34-44 | TABLES 字典加一行 |
| `schemas.py` | 可选：定义 Pydantic 模型用于校验 |
| `server.py` :77-97 | 可选：`_validate_refs()` 加跨表校验 |
| `static/app.js` :35-126 | 可选：SCHEMAS 加条目，管理后台可编辑 |

### 操作步骤

**1. 创建数据文件** `data/my_table.json`：
```json
[
  { "id": "entry_1", "nameKey": "my.entry.name", ... }
]
```

**2. 注册到 TABLES 字典**（`server.py` 第 34 行）：
```python
TABLES = {
    ...
    "my-table": ("my_table.json", None),  # None = 跳过 Pydantic 校验
}
```
- 如果需要校验，先在 `schemas.py` 定义模型类，把 `None` 换成 `MyTableRow`
- URL 路径自动为 `/api/my-table`（GET 公开，PUT 需登录）

**3. （可选）跨表引用校验**（`server.py` `_validate_refs()`）：
```python
for row in _read_table("my-table"):
    ref_id = row.get("someRef", "")
    if ref_id and ref_id not in known_ids:
        errors.append(f"MyTable '{row['id']}' references unknown '{ref_id}'")
```

**4. （可选）管理后台可编辑** — 在 `app.js` 的 `SCHEMAS` 对象中添加字段定义，并在 `index.html` 的 `<nav id="tabs">` 中添加 tab 按钮。

---

## 二、如何新增卡牌效果（Effect）

### 涉及文件

| 文件 | 操作 |
|------|------|
| `data/effects.json` | 新增一条效果定义 |
| `static/battle.js` :286-303 | `_executeEffect()` switch 加 case |
| `static/app.js` | SCHEMAS.effects.fields 的 options 加 executorType |

### 操作步骤

**1. 定义效果**（`data/effects.json`）：
```json
{ "id": "deal_aoe_damage", "executorType": "DealAoeDamageExecutor", ... }
```

**2. 实现执行器**（`battle.js` `_executeEffect()` 方法）：
```javascript
case 'DealAoeDamageExecutor':
  this._dealDamage(inv, source, target);    // 主目标
  this._dealDamage(inv, source, self);      // 溅射自身
  break;
```
约定：私有方法 `_methodName()` 负责具体逻辑；复杂效果提取为独立方法。

**3. 卡牌引用效果**（`data/cards.json`）：
```json
{ "id": "explosion", "effects": [{ "effectId": "deal_aoe_damage", "value": 8 }] }
```

---

## 三、如何新增 Buff 类型

### 涉及文件

| 文件 | 操作 |
|------|------|
| `data/buffs.json` | 新增一条 buff 定义 |
| `static/battle.js` :378-399 | `_triggerBuffs()` 加 handler 分支 |

### 操作步骤

**1. 定义 Buff**（`data/buffs.json`）：
```json
{ "id": "regeneration", "handlerType": "RegenerationBuffHandler", "stackPolicy": "Additive", "isDebuff": false }
```

**2. 实现 handler**（`battle.js` `_triggerBuffs()` 方法内）：
```javascript
if (hook === 'onTurnStart') {
  if (handler === 'RegenerationBuffHandler') {
    this._heal(hero, b.stacks);
    this._log(`  💚 ${b.id} 触发 — ${hero.name} 回复 ${b.stacks} 生命`);
  }
  // ... existing poison/burning logic
}
```

**注意**：当前已定义但未实现的 handlerType 有 `ThornsBuffHandler`、`RitualBuffHandler`、`RegenerationBuffHandler`、`MetallicizeBuffHandler` — 这些只在遗物中硬编码实现，Buff 系统内无对应逻辑。补完它们只需按上述模式添加分支。

---

## 四、如何新增遗物钩子（Relic Hook）

### 涉及文件

| 文件 | 操作 |
|------|------|
| `data/relics.json` | 遗物定义中加 hooks 字段 |
| `static/battle.js` :191-224 | `_triggerRelicHooks()` 加 hook 分支 |

### Hook 触发点（当前）

| Hook | 触发位置 | 已支持 action |
|------|---------|-------------|
| `onBattleStart` | `_triggerRelicHooks()` | `heal:N`, `block:N`, `buff:id:N` |
| `onTurnStart` | `_triggerRelicHooks()` | `mana:N` |
| `onDamageDealt` | `_dealDamage()` 内联 | `bonus:N` |
| `onDamageReceived` | `_dealDamage()` 内联 | `thorns:N` |
| `onTurnEnd` | `_endTurn()` 内联 | `heal:N` |
| `onDeath` | `_checkWin()` 内联 | `revive:N` |

### 操作步骤

**1. 定义遗物**（`data/relics.json`）：
```json
{ "id": "lucky_coin", "nameKey": "幸运币", "hooks": { "onKill": "gold:10" } }
```

**2. 实现 hook** — 两个模式：
- **集中式**：在 `_triggerRelicHooks()` 内加 `else if (hook === 'onKill')` 分支
- **内联式**：在游戏逻辑方法（如 `_checkWin`）中直接遍历 `this.relics` 并处理。适用于需要游戏上下文判断的 hook

**action 字符串约定**：`"类型:参数"` 用 `:` 分割，`parseInt()` 解析数值。

---

## 五、如何新增地图节点类型

### 涉及文件

| 文件 | 操作 |
|------|------|
| `static/run.js` :24-31 | `NODE_TYPES` 加条目 |
| `static/run.js` :144-175 | `generateNode()` 加生成逻辑 |
| `static/run.js` :235-250 | `enterNode()` switch 加 case |
| `static/run.js` | 新增 handler 函数（如 `showTreasure()`） |
| `static/style.css` :665-668 | 加 `.map-node.<cls>` 样式 |

### 操作步骤

**1. 注册节点类型**（`run.js` `NODE_TYPES`）：
```javascript
treasure: { icon: '💎', label: '宝箱', cls: 'treasure' },
```

**2. 加入生成池**（`run.js` `generateNode()` 概率池）：
```javascript
for (let i = 0; i < 10; i++) pool.push('treasure');  // 10% 概率
```

**3. 创建节点数据**：
```javascript
if (type === 'treasure') return { type: 'treasure', col, row, completed: false, gold: 30 + Math.floor(Math.random() * 40) };
```

**4. 实现节点入口**（`run.js` `enterNode()`）：
```javascript
case 'treasure': showTreasure(node); break;
```

**5. 编写 handler**（`run.js` 新增函数）：
```javascript
function showTreasure(node) {
  R.gold += node.gold;
  node.completed = true; R.currentRow++;
  renderHUD(); renderMap();
}
```

**6. 加样式**（`style.css`）：
```css
.map-node.treasure { background: rgba(255,215,0,0.15); border-color: gold; }
```

---

## 六、如何新增事件选项效果

### 涉及文件

| 文件 | 操作 |
|------|------|
| `data/events.json` | 事件 choice 中加 reward/cost 字段 |
| `static/run.js` :672-701 | `applyEventChoice()` 加 if 分支 |

### 操作步骤

**1. 定义事件选项**（`data/events.json`）：
```json
{ "text": "获得一张已升级的随机牌", "reward": { "randomUpgradedCard": true } }
```

**2. 实现奖励逻辑**（`run.js` `applyEventChoice()`）：
```javascript
if (choice.reward.randomUpgradedCard) {
  const pool = R.db.cards.filter(c => c.rarity !== 'Basic');
  const card = { ...pool[Math.floor(Math.random() * pool.length)] };
  upgradeCard(card);
  R.deck.push(card);
}
```

---

## 七、如何新增页面

### 涉及文件

| 文件 | 操作 |
|------|------|
| `static/<page>.html` | **新建**页面 HTML |
| `static/<page>.js` | **新建**页面逻辑（如需） |
| `static/style.css` | 追加页面相关样式 |
| 已有 HTML 文件 | 加导航链接 |

### 页面模板

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>CardForge — 页面名</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<div id="my-app">
  <header>
    <h1>CardForge</h1>
    <span class="subtitle">页面描述</span>
    <a href="index.html" style="color:var(--fg-dim);font-size:0.82rem;">返回管理</a>
  </header>
  <!-- 页面内容 -->
</div>
<script src="my-page.js"></script>
</body>
</html>
```

- 复用 `style.css` 的 CSS 变量和基础组件（按钮、表单、卡片等）
- 如需战斗引擎，`<script src="battle.js">` 先于自己的 JS 加载
- 服务器自动通过 `StaticFiles` 挂载，无需改 `server.py`

---

## 八、架构弱点 & 技术债务（已知风险点）

| 问题 | 影响 | 修复建议 |
|------|------|---------|
| `enemies/relics/events` 无 Pydantic 校验 | JSON 格式错误静默通过，运行时才报错 | 补 schemas.py 模型 |
| `_validate_refs()` 只校验 6 张旧表 | 新表引用断裂不报警 | 扩展 validate 覆盖新表 |
| 6 个 buff handlerType 只有 UI 选项无引擎实现 | admin UI 可选但选了无效 | 在 `_triggerBuffs()` 补完分支 |
| `battle.html` 与 `run.js` 内战斗 DOM 重复 | 改战斗布局需改两处 | 提取共用模板生成函数 |
| `lookup()`/`shuffle()`/`friendlyName()` 在多个 JS 文件中重复 | 如 bug 需多处修复 | 提取 `utils.js` |
| `applyEventChoice()` 靠字段名约定驱动 | 新 reward 类型要加 if 分支 | 改用 key→handler 映射表 |
| Run 参数硬编码（3 层, 4 节点/层） | 调整流程长度要改源码 | 提为 `RUN_CONFIG` 常量对象 |
| 战斗 DOM 靠 `id` 字符串耦合 battle.js 和 run.js | 改名会静默破坏渲染 | 统一为常量或模板函数 |
| Auth session 纯内存存储 | 服务重启全部登出 | 后续可换 Redis/文件持久化 |

---

## 九、关键扩展点速查表

| 扩展需求 | 入口位置 | 改几处 |
|---------|---------|-------|
| 新数据表 | `server.py` TABLES + `data/*.json` | 2 处 |
| 新效果类型 | `battle.js` _executeEffect switch | 1 处 |
| 新 Buff | `battle.js` _triggerBuffs + `data/buffs.json` | 2 处 |
| 新遗物 Hook | `battle.js` _triggerRelicHooks 或内联 | 1-2 处 |
| 新节点类型 | `run.js` NODE_TYPES + generateNode + enterNode + `style.css` | 4 处 |
| 新事件奖励 | `run.js` applyEventChoice + `data/events.json` | 2 处 |
| 新商店服务 | `run.js` showShop HTML 模板内 | 1 处 |
| 新页面 | 新 `.html` + `style.css` + 导航链接 | 3 处 |
| 修改 CSS 主题色 | `style.css` :root 变量 | 1 处 |
| 新角色 | `data/characters.json` + `cards.json`（如需新初始牌） | 1-2 处 |
| 新敌人 | `data/enemies.json`（定义意图 + 初始牌组） | 1 处 |
