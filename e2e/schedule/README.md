# schedule —— 自动化任务的发车板

回答的问题:**从「我的」点开自动化任务,用户能看清下一次什么时候跑、跑没跑成、怎么改规则吗?**
页面是单列时刻表 + 检查器;窄容器里检查器替代列表,而不是接在列表下面。

| 文件 | 用户轨迹 | 钉住什么 | 截图（`testInfo.outputPath`） |
|---|---|---|---|
| `01-create-and-inspect.spec.ts` | 空态点推荐项建一条 → 再手建一条更晚的 → 回列表 → 选中 → 立即执行 → 暂停 → 按「已暂停」筛 | 两条任务都存在;列表按下次触发排序、最近一行 `data-state="next"`;检查器给出钟点与 `20 9 * * 1-5` / `Asia/Shanghai`;执行后运行记录 +1;暂停后徽章变 Paused 且筛选命中 | `schedule-empty.png`、`schedule-board.png`、`schedule-detail.png` |
| `02-dark-and-phone.spec.ts` | 深色主题建一条 → 390px 下看检查器 → 点「全部任务」回列表 → 编辑 | 窄容器里 `schedule-board` 与 `schedule-inspector` 互相替换(不是上下堆叠);返回键只在窄容器出现;无横向溢出 | `schedule-dark-detail.png`、`schedule-phone-detail.png`、`schedule-phone-board.png`、`schedule-phone-form.png` |
| `03-form-validation.spec.ts` | 新建 → 空表单保存 → 切到 RRULE → 取消 | 校验错误留在表单里(`.dsh-invest-schedule-form-error`);RRULE 换成文本域,表达式消失;取消回到空板 | `schedule-form-error.png` |
| `04-timing-kinds.spec.ts` | 新建「每天 09:20」→ 保存 → 编辑;再建「每 5 分钟」 | 结构化输入切换正确;详情显示可读文案;编辑回到原形态而不是 Cron | `schedule-form-daily.png`、`schedule-detail-daily.png` |

## 跑

```bash
DSH_E2E_PATH=e2e/schedule pnpm run e2e        # 第一次/改过 src
DSH_E2E_PATH=e2e/schedule pnpm run e2e:run    # 已构建过
```
