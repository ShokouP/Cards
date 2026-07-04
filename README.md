# CardForge SDD

数据驱动的卡牌 Roguelike 游戏系统。Python FastAPI 后端 + 纯 HTML/vanilla JS 前端，游戏数据全部 JSON 文件存储，零外部前端依赖。

## 快速开始

```bash
pip install -r requirements.txt
python -m uvicorn server:app --host 0.0.0.0 --port 8000
```

浏览器打开 `http://localhost:8000`：

| 页面 | 路径 | 功能 |
|------|------|------|
| 管理后台 | `/index.html` | SDD 数据表 CRUD + 校验 + 导出 ZIP |
| 登录 | `/login.html` | 管理员/玩家账号登录 |
| 对战 | `/battle.html` | 单局 1v1 卡牌对战（选角色 → 打 AI） |
| 冒险 | `/run.html` | 完整 Roguelike 跑团（地图/奖励/商店/事件/遗物） |

默认管理员：`admin` / `admin`

## 项目结构

```
├── data/                   # SDD 游戏数据（JSON，即数据库）
│   ├── cards.json          # 卡牌定义（效果引用、费用、稀有度）
│   ├── effects.json        # 效果执行器（伤害/治疗/护甲/抽牌/法力/Buff）
│   ├── buffs.json          # Buff 类型（中毒/灼烧/易伤/力量/荆棘/再生/金属化/仪式）
│   ├── characters.json     # 角色（HP、法力、初始牌组、固有 Buff）
│   ├── enemies.json        # 敌人（含意图模式 -> Run 系统用）
│   ├── relics.json         # 遗物（含钩子效果 -> onBattleStart 等）
│   ├── events.json         # 随机事件（选项 + 代价/奖励）
│   ├── game_modes.json     # 游戏模式
│   └── keywords.json       # 关键词
├── static/                 # 前端
│   ├── battle.js           # GameState 战斗引擎（Run 可复用）
│   ├── run.js              # Roguelike Run 层（地图/节点/奖励/商店/休息/事件）
│   ├── app.js              # 管理后台 CRUD
│   ├── style.css           # 全站样式（CSS 变量驱动）
│   ├── index.html          # 管理后台
│   ├── battle.html         # 独立对战页
│   ├── run.html            # Run 冒险页
│   └── login.html          # 登录页
├── server.py               # FastAPI 网关（表读写 + 静态文件）
├── schemas.py              # Pydantic 数据校验模型
├── auth.py                 # Token 鉴权（内存 session）
├── EXTENSIBILITY.md        # 扩展修改设计说明
└── requirements.txt        # Python 依赖
```

## 架构

```
data/*.json  ──→  FastAPI (server.py)  ──→  admin UI (app.js)
                                    ──→  battle engine (battle.js)
                                              ↑
                                         run.js (Run 层封装)
```

- **Battle Engine** (`GameState` 类)：回合管理、效果分发（switch on `executorType`）、Buff 钩子、遗物钩子、AI 决策、意图系统。通过 `initFromRun()` 对外暴露扩展点。
- **Run 层**：地图生成（3 层 × 4 列节点图）、路线选择、战斗/精英/Boss/商店/休息/事件节点、三选一奖励、卡牌升级、遗物收集、HP/金币跨战斗保留。
- **数据层**：`server.py` 中 `TABLES` 字典统一注册，新增表只需加一行 entry。GET 公开、PUT 需登录。写入自动备份。

## 初始游戏数据

| 表 | 数量 | 内容 |
|----|------|------|
| cards | 8 | strike, defend, bash, fireball, healing_light, poison_strike, draw_power, shield_bash |
| effects | 7 | deal_damage, heal, apply_buff, remove_buff, gain_block, draw_cards, gain_mana |
| buffs | 8 | vulnerable, strength, poison, thorns, burning, ritual, regeneration, metallicize |
| characters | 2 | Ironclad (80HP/3法力/10牌), Mage (60HP/4法力/8牌) |
| enemies | 6 | 3 普通 + 2 精英 + 2 Boss（均含意图模式） |
| relics | 8 | 血瓶/石制护符/狂怒吊坠/法力水晶/荆棘甲/凤凰羽毛/战鼓/治疗图腾 |
| events | 5 | 神秘商人/远古祭坛/训练假人/诅咒之泉/赌徒精灵 |

## 已验证功能

- [x] 管理后台 6 张核心表 CRUD + 编辑器 + 备份 + 引用校验 + ZIP 导出
- [x] 管理员/玩家双角色登录 + 权限控制
- [x] 玩家数据持久化 + 对局记录（含完整回合回放）
- [x] 单局对战 MVP：选角 → 抽牌 → 打牌 → 效果结算 → Buff 触发 → AI 自动 → 胜负
- [x] Run 系统：选角 → 地图路线 → 战斗(含敌人意图) → 奖励/商店/休息/事件 → 结算
- [x] 遗物钩子系统：onBattleStart / onTurnStart / onTurnEnd / onDamageDealt / onDamageReceived / onDeath
- [x] 敌人意图公示：每回合开始前显示敌人本回合行动文字

## 技术栈

| 层 | 技术 |
|----|------|
| 后端 | Python 3.12, FastAPI, Uvicorn, Pydantic |
| 前端 | HTML5, CSS3, Vanilla JavaScript (ES2020+) |
| 存储 | JSON 文件（`data/` 目录） |
| 鉴权 | SHA-256 密码哈希, `secrets.token_hex(32)` token, 内存 session |

## License

MIT
