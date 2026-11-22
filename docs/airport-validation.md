# 地方小机场验收（#108 第 5 步）

## 数值与边界

- 都会 **8000 人**，公共 → 大型 · 客运 → 地方小机场；**6×6 正方形**、一侧临街、每城一座。造价 **¥36,000**，月维护 **¥900**，按现有对外运输预算结算；比 ¥12,000 / ¥300 的火车站高一档。自由建造全部解锁免费，撤销退款；第二座提示已有坐标。
- 游客运力 **1500 人/天**（火车站 600、码头 300），进入相同的 `arrivalSites`、道路与公共交通采样。实际到访仍受景点、节日等吸引力限制，不凭空制造满载旅客，也不额外给迁入名额。卡片显示本站约到访量，游客栏提示机场运力，财政对外运输维护下列出小机场。
- **精选空运 ≤12 台电器/天，每台额外 ¥0.48**：从机场同一路网、已遵守进口零件、加工与 #103 货运上限的实际电器出口中挑选，不另造货、不重复记出口数量、不取孤立路网货物。不绕过城外通路/货运上限；无货不空运。相对普通 ¥0.48 出口底价翻倍（已有货运设施的价格加成保留），最高额外营业额 ¥5.76/天。溢价进入科技园营业额、利润、工业税和出口总额；企业货款不是市政府全部收入。机场断街停止客运和精选空运。
- 噪音：机场**占地边缘 12 格**、最高 **0.65**，沿用 `stamp` 的棋盘距离与 `1-distance/13` 衰减，范围外不变；工坊为 4 格 / 0.3。接既有噪音场降低附近地价/健康需求与心情，没有第二套自制罚分。噪音纳入分析缓存的建筑签名，拆除会清除。
- `airport` 没有新增持久字段；主线大学版本 39 之后，仅新增 **39→40** 版本迁移，兼容此前迁移链。存档仅为机场允许 6 格，并继续要求精确 6×6、每城一座；其它建筑的尺寸限制没有放宽。全量/增量 Worker 快照与 dump 使用同一 Building 数据。

## 地面、建筑与飞机

跑道与滑行坪逐格画在 `src/ground.ts` 的可见 chunk，不画进建筑纹理。专用占地标记使机场被其它建筑替换时也重画地面，浏览器地面 shadow 由 Uint8 升到 Uint16（256×256 多 64 KiB，不属于 Worker 分析缓冲）。后侧低矮航站楼、窗灯与小塔台才是 `art.ts` 精灵；它们不覆盖前侧跑道。夜间跑道边灯走 lampLayer，冬天屋顶和场地覆雪、跑道保留清理后的灰面。

`vehicles.ts` 使用建筑 id 与表现时钟的 48 秒循环：降落、滑行、停靠、起飞、留空；每机场最多一架。仅临街开放机场显示飞机。它不使用模拟 RNG、不进存档；实际速度为零时整架飞机的绘制坐标不变（不是只检查飞机数量）。不做航线管理、多跑道或大型枢纽。

## 真实界面验证

Feature：`airport`，使用 verify-dreamcity harness 自建实例，doctor 返回 `healthy: true`，导入不含机场的河风小城仅作自由建造准备。实际点公共 → 大型 · 客运 → 地方小机场，H 收起面板，画布点 `(26,106)`，等待 Worker 确认；读占地对角 `(31,111)` 为 airport。没有 setter 代建机场。飞机通过真实速度按钮运行后暂停捕捉，不用 setter 注入；时间 / 季节 setter 只准备视觉条件。近景 1.5、远景 .65、日夜、冬季、卡片与飞机六张已目视检查，最后 cleanup。

截图是自由建造，所以月维护显示免费，经营模式 ¥900 由单测检查。没有验证自然增长到 8000 人。飞机 e2e 沿用节日测试的 `setDayMs([Infinity,Infinity,Infinity,Infinity])` 固定 Worker 日历，只隔离表现时钟；仍通过速度按钮运行、暂停，并非自然长时间经营验收。模拟效果和无机场确定性另由单测覆盖。

![近景白天](airport-day.png)
![远景](airport-far.png)
![夜间跑道边灯](airport-night.png)
![冬季](airport-winter.png)
![建筑卡](airport-card.png)
![小飞机](airport-plane.png)

## 回归与性能

```text
npm test
# tests 568
# pass 568
# fail 0

npm run build
✓ built in 4.70s

PW_SWIFTSHADER=1 npx playwright test airport.spec.ts tourism.spec.ts facilities.spec.ts
1 failed
7 passed (4.2m)

PW_SWIFTSHADER=1 npx playwright test airport.spec.ts
1 passed (2.1m)
```

原组合运行的机场用例、以及一次仅调整卡片落点的重跑，都在恢复自然日历后碰到同一个页面异常，未将其忽略：

```text
TypeError: Cannot read properties of undefined (reading 'x')
```

浏览器异常栈从 `chainBlockers` / `growthBlockers` 经情景提示、render、mapChanged 回到 `onSnapshot`。核查 `step()` 先分析、后自然弃置建筑，返回的 `res.analysis` 仍可能含已移除 id；`SimHost.advance()` 把它和新建筑列表一并发布；主线程先替换列表和分析再刷新提示，`chainBlockers()` 对已不存在的建筑取 `b.x`。在 **原版 main b5b8e05、没有机场** 的相同 `tourismCity()` 上逐日 step，建筑被移除时立即 `growthBlockers(city, sim, result.analysis)`，复现：

```text
base b5b8e05 no airport 50 removed [ 3 ]
TypeError: Cannot read properties of undefined (reading 'x')
    at spot (.../src/blockers.ts:100:131)
    at chainBlockers (.../src/blockers.ts:101:102)
    at growthBlockers (.../src/blockers.ts:89:26)
```

这是独立的旧分析 / 自然弃置提示问题，本次没有修改它，也没有声称自然运行已无报错。新机场表现测试固定日历后通过；原来通过的旅游 / 设施七项输入未变，没有重复跑。建议另行给提示读取加已删除建筑防护及回归测试。

无机场路径不改商品产量/出口数量，也不重录既有黄金指纹。完整标准场景性能对比见 [性能基线](perf-baseline.md)；这些场景未预置机场，不代表有机场后城市经济或 WebGL 帧率。
