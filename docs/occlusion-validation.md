# 大于 3×3 的遮挡验证（#1 第 7 项，第 1 步）

## 范围与约束

不改 `drawOrder` / `depthKey`，不新增玩家可建造种类。`tests/occlusion.test.ts` 穷举 1×1…8×8 正方形（包括大占地互相之间）与既有 2×1 / 1×2，在相对坐标 −18…18 内检查所有不相交、屏幕横向重叠的有前后关系的组合；保留排序一致性测试。行人按 1/8 格步长遍历每个正方形四侧，包括边界、并列深度键和前后各 3 格。

`main.ts/placeWalkers` 以 `depthKey <= 2(px+py)` 插槽，包含通勤行人与生活行人。**车辆并不使用这个规则**：`Vehicles.draw` 把汽车 / 货车 / 公交画到 `cars` Graphics，`world.addChild` 将其放在 `objects` 建筑层之下。此步保留该既有地面层策略，截图只验证沿道路行驶的普通汽车，没有声称所有车型都获得了行人的精确高度遮挡保证。

其他矩形（含 3×2、4×3、5×4、6×3、8×2）、不规则和可穿行建筑不支持本结论。后续大学用 4×4；小机场用 6×6 正方形地块，跑道在 `ground.ts` 地面层，只把航站楼 / 塔台作为建筑精灵；这两种设施尚未实现。

## 游戏画面

入口：verify-dreamcity 技能 `control-dreamcity launch --mode dev` → `browser open` → `doctor` → `browser eval --expr 'async d => { await d.occlusionFixture(6); }'`。新场景没有对应玩家工具，因此这里明确使用 **仅 `?e2e` 暴露的占地夹具**，不是建造流程验收。该夹具以现有住宅参数化画法绘制完整大占地（不是仅把排序框放大），周围放 1×1 / 2×2 / 3×3 小住宅、四侧环路；合成通勤起终点由真实 `Vehicles` 寻路与绘制，显示车辆和通勤行人。暂停模拟、固定晴天时钟，场景无城市 ID，不保存。NotoSansCJKsc-Regular.otf 安装到用户字体目录后截图。

目视检查：大住宅后方的较小住宅屋顶与墙面关系正常，后侧道路人物 / 汽车被大楼遮住，前方两条道路人物和汽车可见；夜晚窗灯与屋顶 / 墙面不穿插。屏幕是固定等距方向，前后侧指建筑四周道路，不是旋转视角。

![4×4，白天，前侧行人与车流](occlusion-4x4-day.png)
![6×6，白天，前后小住宅与环路](occlusion-6x6-day.png)
![6×6，夜晚，窗灯与车流](occlusion-6x6-night.png)
![8×8，白天，四侧道路](occlusion-8x8-day.png)

`e2e/occlusion.spec.ts` 检查 4 / 6 / 8 的真实夹具占地、非法尺寸拒绝、通勤行人在四侧均出现、存在车流，并附白天 / 夜晚截图；不是像素金图测试。

## 检查结果

- `node --import tsx --test tests/occlusion.test.ts`：3 passed，0 failed。
- `npm run build`：TypeScript 与 Vite 成功；保留现有的 >500 kB chunk 提醒。
- `PW_SWIFTSHADER=1 npx playwright test e2e/occlusion.spec.ts`：1 passed（55.9s）。
- `PW_SWIFTSHADER=1 npm run check`：单测 552 passed / 0 failed；浏览器 154 passed / 5 failed（1.3h）。失败为相册流程被 `event-dialog` 拦截、种树最大倾角 0.045 未超过 0.05、960×600 产业对话框未关闭，以及 960×600 / 390×844 引导卡与工具上下文条重叠。完整日志 `/home/ubuntu/occlusion-check.log`。这些不在本步修改范围内，没有修改断言来消除失败。
- 独立 worktree `92334c5` 原版构建后，同机复查上述失败对应的测试：`PW_SWIFTSHADER=1 npx playwright test album.spec.ts:19 growth.spec.ts:13 industry.spec.ts:6 layout.spec.ts:137`，7 passed / 3 failed（13.7m）。相册同样被事件对话框拦截，两个窄屏引导重叠同样失败；种树与产业在这次原版复查通过，其失败是否为时序波动尚未确认，不把完整检查说成全绿。原版日志 `/home/ubuntu/occlusion-base-e2e.log`。
