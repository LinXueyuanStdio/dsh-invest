# 首页日历

`01-agenda.spec.ts` 在隔离的 DSH 页面上运行，仅替换命中的日历场景帧。浏览器缓存、标签导航和详情页栈使用实际实现。

重开前用 `readSceneSnapshot(page, 'calendar:macro', { from: today })` 核实目标记录已写入。同一浏览器上下文中打开新页面，导航前重新注册 `routeDataset`。旧值提示只在「财经 / Macro」对应的状态区检查，其他分类的提示不能代替它。

| 用户操作 | 检查 | 截图 |
|---|---|---|
| 打开日历，等宏观事件写入 IndexedDB，销毁页面后重开 | 暂缓新帧时显示旧事件和提示。放行后显示新事件，提示消失，持久记录同步更新 | `calendar-replay.png`、`calendar-recovered.png` |
| 前后翻周、月历选日、组合筛选、打开标的 | 日期、条数与详情栈正确，深色窄栏不横向溢出 | `calendar-light.png`、`calendar-dark.png`、`calendar-month.png` |
| 从发现卡片进入日历并返回 | 分类与解禁日期范围匹配，退栈回到发现 | `lockup-90-days.png` |

已构建后在仓库根目录运行 `DSH_E2E_PATH=e2e/packages/calendar pnpm run e2e:run`。
