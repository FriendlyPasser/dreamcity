# 模块边界（#30）

玩法规则不在此文档；这里只约定**状态所有权**与**主入口拆分方向**，便于小步迁移。

## 状态所有权

| 状态 | 权威位置 | 谁可以改 | 谁只读 |
|---|---|---|---|
| 城市与模拟日 | Worker 内 `SimHost` | 仅 Worker 处理 `edit` / `load` / `tick` | 主线程经快照更新镜像 |
| 前台镜像 `city` / `sim` | `main.ts` | 本地预测 `applyEdit`；被快照覆盖 | 渲染、HUD、检查器 |
| 视图（相机、工具、图层、悬停） | `main.ts`（后续可迁 `input` / `camera`） | 输入与 UI 事件 | 渲染 |
| 持久化 | `save.ts`（IndexedDB）、`savefile.ts`（版本与校验）、`saving.ts`（存档编排，取 Worker 的权威状态） | 存档 API | 设置抽屉 |
| 表现层车辆 | `vehicles.ts` | 自有 `update`；不进存档 | 画面 |

操作确认（#10，`confirm.ts`）：撤销记录与成功提示以 Worker 回执为准；本拆分不改该协议。

增量快照（#59）：快照里的建筑只带上一份快照之后新增或改变的那些（`BuildingDelta.set`），外加全部建筑的 id 顺序（`Int32Array`，零拷贝转移）；载入后的第一份是全量（`full`）。主线程用 `BuildingMirror` 按顺序合并**每一份**快照，被确认协议判为过期（`stale`）的也合并，因为后面的增量建立在它上面，只是过期快照不覆盖镜像；旧城市（`old-city`）的快照直接丢弃，新城市会先发全量。道路、分区与分析图仍整份转移。

## 当前文件分工

- `core.ts` / `sim.ts` / `edits.ts` / `traffic.ts` / `progress.ts` / `goals.ts` / `blockers.ts` / `trends.ts`：纯逻辑，可在 Node 测试。
- `simhost.ts` + `sim.worker.ts`：权威步进与快照；`confirm.ts`：编辑回执与撤销账本。
- `simlink.ts`：主线程这一端的 Worker 通信（#59）。负责给编辑、载入、调速和存档 dump 编号发送；合并增量快照；分发回执；把快照标成「当前」或「过期」交给 `main.ts`；丢弃旧城市的消息。不碰 DOM，测试直接接真实的 `SimHost`（`tests/simlink.test.ts`）。
- `tools.ts`：工具 / 密度 / 图层目录与图标（无 DOM 副作用）。
- `shell.ts`：`mountShell()` 一次挂上 HTML 壳。
- `main.ts`：启动、组装、把输入意图转成编辑、渲染循环；收到快照和回执后更新镜像，并通知画面与 HUD。
- `hud.ts`：顶栏数字与插值、财政摘要、提醒与定位标记、趋势、需求浮层、新手引导和城市提示；持有文本缓存、已读提示与定位游标。通过 getter 读取当前镜像和视图，`snapshot` 在覆盖镜像前记录插值起点，`foodDays` / `update` 在快照应用后刷新派生信息；逐帧只调用 `hudFrame` 更新插值数字。工具操作、编辑、定位相机、存档和音效通过回调交回主入口，保持刷新与事件绑定顺序。
- `input.ts`：屏幕 / 格子 / 建筑拾取、指针手势、滚轮、快捷键与逐帧按键平移；通过回调发出悬停、拖画起点、释放、平移、缩放和按键命令，不调用 `act` 或修改模拟。`main.ts` 保留工具规则与编辑确认。捕获阶段的庆祝跳过独立绑定，维持事件顺序；按键集合规则复用 `keys.ts`。
- `ground.ts`：`GroundChunks` 管理地面、灯光与信息图层的分块缓存、脏标记和双 LOD；只读主入口提供的当前镜像与视图，不改模拟状态。
- `art.ts` / `ambience.ts` / `vehicles.ts`：渲染资源与表现。
- `inspect.ts`：检查器文案与问题收集（纯函数为主）。

## 初始化顺序

1. `mountShell()` → DOM  
2. Pixi `Application` → 挂到 `#scene`  
3. 创建示例城与 `SimState` → `loadWorker()`  
4. `resetChunks` / 相机归位 / 默认工具与图层  
5. 绑定输入与 ticker  

换城走 `replaceCity`：清精灵与车辆、清纹理缓存（#29）、重新 `loadWorker` 与分块。

## 下一步（不在本 PR）

- 输入与 HUD 已拆出；工具面板、建筑检查器、换城与存档界面、表现层渲染仍由主入口组装。
- ~~Worker 通信（`edit` / `onAck` / 存档 dump）从 `main.ts` 迁到单独文件~~：#59 已迁到 `simlink.ts`。
