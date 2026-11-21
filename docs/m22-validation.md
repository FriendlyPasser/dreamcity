# M22 验收记录：生活的样子与年度事件（#111 第五步）

## 范围与数值

- 年度按春季结算年计算，在 3 月 1 日自然增长后记录 `yearReport`，原报告移入 `yearPrev`。人口包括出生、入学、长大、老人离开、实际迁入 / 迁出和当前人口；入学为结算前儿童数的 `1/12` 四舍五入（`ENTRY_SHARE`）。实际迁移和借款 / 提前还本只做观察累加，不改变入住、经济或随机流。
- 财政汇总最近至多 12 个已结算月份，保留实际月数；收入含已经入账的奖励与节庆，支出含账本费用，借入与本金单列，不重复算支出。首年不足一年不补造月份；没有月份时只说「账本里还没有结算过的月份，等月底再来看看。」借还都为零时不写债务句。
- 存档版本 34：旧存档年度累计为零、无历史报告；校验人口、金额、类别与年份，撤销、worker 快照、存取文件保留本年 / 上年。年度提醒常驻城市提示区，点击打开人口面板，或单独关闭。人口面板的「年度小结」并列显示本年与上年。
- 城市小事仍使用原 `eventRng` 和两项选择。入学式：四月，小学 / 高中实际覆盖范围儿童至少 24；成人式：一月，成年人口至少 60、最近春季长大至少 8；婚礼：春 / 秋，街区成年人占比至少 75%、成年人口至少 16；金婚：住宅老人占比至少 45%、人数至少 8。阈值集中在 `AGE_EVENT`，效果为小额开支及幸福度变化。
- 呈现小人不进入模拟或存档：7–9 点孩子三人一组沿道路走向最近可达学校，9–17 点老人到公园 / 城市公园 / 小广场坐下或散步，17–19 点成年人从工作场所沿路回家。每 8 名对应居民采样约 1 人，每组最多 40 人；一处公园最多 8 人，没有可达目的地则不画。孩子黄帽小书包，老人灰发手杖，坐姿带长椅；与既有路人一起按深度排序。使用本地随机流，`prefers-reduced-motion: reduce` 时新小人全部为零。
- `window.dreamcity.pedestrians` 是冻结的只读可见人数快照，分别计 `child` / `elder` / `adult`；`pedestrianSpots` 提供只读画面坐标，供摄像机和端到端断言使用。
- 住宅声音保持按建筑 ID 稳定选择；儿童占比至少 30% 签「放学路上的孩子」，老人至少 40% 签「住了很多年的老人」，成年人至少 70% 且当天实际迁入路线终点匹配住宅临街点时签「刚搬来的年轻夫妇」。有紧急问题时保留原诉求，只换年龄署名。
- 心愿沿用原间隔、上限与兑现流程。儿童至少 8 人且占比至少 30% 的街区，优先选作公园请求地点，并给公园候选双倍权重。老人至少 8 人且占比至少 40% 的街区，诊所覆盖不足 20% 且 4 格近邻内无公交 / 电车站时可请求「老人想走得近一些」；诊所覆盖达到 20% 或附近建站即可兑现。新 `elder` 类型通过原 `WISH_KINDS` 存档校验。

## 截图与复现

入口：`e2e/life.spec.ts`，通过实际文件导入 UI 装载 `e2e/life-city.ts` 生成的经营城市，再点击年度提示、心愿定位和事件选择。原型为示例城市，初始分成儿童较多 / 老人较多两个街区、留出诊所需求，随后逐日实际运行 541 天，不伪造月账或年度报告。早期按正常婉拒流程腾出心愿名额，直到老人自然提出请求，之后保留；不是直接插入心愿。摄像机和呈现时钟只用于定格时段；年龄事件继续实际运行至随机选中，再通过导入打开对话框，没有用 `queueEvent` 强制指定。

实际账本：18 个月历史；本次 3 月报告包含 12 个月，收入 ¥36,947、支出 ¥15,264；上一报告包含最初 6 个月，收入 ¥19,802、支出 ¥7,632。两次报告都有真实非零收入与支出，比较时明确保留各自已结算月数。事件城市同样保留这两次报告。

最终证据目录：`/home/ubuntu/yearbook-evidence/final/`。

| 证据 | 文件 |
|---|---|
| 放大清晨孩子去学校 | `morning-children.png` |
| 公园里坐着 / 散步的老人 | `park-elders.png` |
| 尚未关闭的年度提醒 | `1440x900-annual-notice.png` |
| 非零财政与上年对照 | `{1440x900,1280x800,960x600,390x844}-annual-comparison.png` |
| 实际选中的新年龄事件 | `age-event.png` |
| 老人署名的住宅卡片 | `1440x900-age-voice.png` |
| 老人诊所 / 车站心愿 | `1440x900-elder-wish.png` |

## 验收覆盖

| 验收项 | 检查 |
|---|---|
| 人口 / 财政年度数字、迁移累积、结算重置、首年与比较文案 | `tests/yearbook.test.ts` |
| v33 迁移、撤销、存取文件、worker 结构化克隆 | `yearbook`、`worker-clone`、`chains`、`tourism` 单测 |
| 四种年龄事件的日期 / 覆盖 / 占比 / 人数门槛，原选择与独立随机流 | `tests/life.test.ts`、`tests/festivals.test.ts` |
| 小人时段、三种人口缩放、上限、三人同行、道路方向、最近学校、无路、减弱动态 | `tests/life.test.ts`；`e2e/life.spec.ts` 实测可见人数大于零和减弱动态为零 |
| 年龄署名稳定、保留原诉求、真实迁入条件 | `tests/life.test.ts`、原 `tests/voice.test.ts` |
| 老人心愿生成 / 建诊所或车站兑现 / 奖励 / 存档；儿童偏好公园 | `tests/life.test.ts`、原 `tests/wishes.test.ts` |
| 常驻提示、打开和关闭、四种视口无横向溢出、非零年度对照、心愿定位住宅卡 | `e2e/yearbook.spec.ts`、`e2e/life.spec.ts`、`e2e/people.spec.ts` |

黄金指纹没有重新钉值。原有「每种事件都可出现」夹具增加年龄街区与已长大人数，旧版本回归夹具按 v34 迁移规则期望空年度累计，旅游存档版本断言更新为 34；不改变经济 / 人口 / 随机数期望。

## 检查命令与性能

```sh
npm run build
npm test
PW_SWIFTSHADER=1 npx playwright test e2e/life.spec.ts e2e/yearbook.spec.ts e2e/people.spec.ts e2e/festivals.spec.ts
PW_SWIFTSHADER=1 npm run check
npm run perf
```

完整 `npm test`（`npm run check` 内执行）：

```text
1..505
# tests 505
# suites 0
# pass 505
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 315537.942266
```

单独的新生活 e2e：

```text
6 passed (2.8m)
```

生产构建（含 TypeScript）：

```text
✓ built in 3.99s
```

保留 Vite 的已知非阻断大 chunk 提示，没有改构建配置隐藏警告。

完整 `PW_SWIFTSHADER=1 npm run check` 已运行结束，**不是全绿**：

```text
12 failed
126 passed (1.6h)
```

其中本次新生活、年度小结及相关人口 / 节庆共 17 个 e2e（含四种视口）全部通过。其余失败没有通过改旧 e2e 断言隐藏：

| 旧 e2e | 本次完整检查中的错误 |
|---|---|
| `challenge:101`、`flow:6` | `Target crashed`；`worker process exited unexpectedly (code=null, signal=SIGKILL)` |
| `flow:225` 电车 | `[data-transit]` 期望 5，实际 6 |
| `freebuild:8`、`visual:80` | `tvtower` 实际 `undefined`；`placed.length` 实际 0 |
| `industry:109,141` | 运行中等待产业警示 / 财政文本至 180 秒超时 |
| `ledger:5` 四种视口 | 桌面运行中趋势元素点击不稳定超时；手机 `.led-row` 期望 14，实际 15 |
| `services:4`（1280×800） | 期望 toast「服务缺口」，已被节日 / 换季提示替换为「冬天到了。」 |

完整日志：`/home/ubuntu/life-check.log`。旧用例的无 Part 2 对照使用独立 worktree `0d440fd`、独立 4174 预览端口；不修改本分支的 Playwright 配置。对照挑选九个代表用例（各失败文件及账本桌面 / 手机），结果 `9 failed`；另跑 1280×800 服务用例，结果 `1 failed`。电车 5 / 6、电视塔未落成、产业文本、账本 14 / 15、大型设施为零、服务提示被节庆 / 换季替换均在无 Part 2 时复现；挑战也超时，建城流程也 `Target crashed`，但不能据此确定每一次崩溃的内存根因。日志：`/home/ubuntu/life-baseline-e2e.log` 和 `/home/ubuntu/life-baseline-services.log`。这些旧失败未纳入本次修改范围，完整检查仍按失败报告。

性能的同机前后 `step` / `host.advance` 与结算日额外采样见 [性能基线](perf-baseline.md)。Node 性能不包含浏览器绘制；真实 GPU、桌面 Tauri 和长期浏览器帧率不在本次验证内。
