# 模块边界（#30）

玩法规则不在此文档；这里只约定**状态所有权**与**主入口拆分方向**，便于小步迁移。

## 状态所有权

| 状态 | 权威位置 | 谁可以改 | 谁只读 |
|---|---|---|---|
| 城市与模拟日 | Worker 内 `SimHost` | 仅 Worker 处理 `edit` / `load` / `tick` | 主线程经快照更新镜像 |
| 前台镜像 `city` / `sim` | `main.ts` | 本地预测 `applyEdit`；被快照覆盖 | 渲染、HUD、检查器 |
| 视图（相机、工具、图层、悬停） | `main.ts`（后续可迁 `input` / `camera`） | 输入与 UI 事件 | 渲染 |
| 持久化 | `save.ts`（#24/#25 栈上会扩） | 存档 API | 设置抽屉 |
| 表现层车辆 | `vehicles.ts` | 自有 `update`；不进存档 | 画面 |

操作确认（#10）落地后：撤销记录与成功提示以 Worker 回执为准；本拆分不改该协议。

## 当前文件分工

- `core.ts` / `sim.ts` / `edits.ts` / `traffic.ts` / `progress.ts`：纯模拟，可在 Node 测试。
- `simhost.ts` + `sim.worker.ts`：权威步进与快照。
- `tools.ts`：工具 / 密度 / 图层目录与图标（无 DOM 副作用）。
- `shell.ts`：`mountShell()` 一次挂上 HTML 壳。
- `main.ts`：启动、组装、输入、渲染循环、Worker 接线（后续继续抽出 ground / input / hud）。
- `art.ts` / `ambience.ts` / `vehicles.ts`：渲染资源与表现。
- `inspect.ts`：检查器文案与问题收集（纯函数为主）。

## 初始化顺序

1. `mountShell()` → DOM  
2. Pixi `Application` → 挂到 `#scene`  
3. 创建示例城与 `SimState` → `loadWorker()`  
4. `resetChunks` / 相机归位 / 默认工具与图层  
5. 绑定输入与 ticker  

换城走 `replaceCity`：清精灵与车辆、（若已合 #29）清纹理缓存、重新 `loadWorker` 与分块。

## 下一步（不在本 PR）

- 抽出地面分块 `GroundChunks`、输入/`PanKeys`（与 #8 对齐）、HUD 更新器。
- 模拟通信与确认账本在 #10 合入后单独迁文件，避免与未合并栈打架。
