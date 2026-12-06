# schedule —— 自动化任务的发车板、详情页与价格预警

回答的问题:**从「我的」点开自动化任务或价格预警,用户能看清下一次什么时候跑、跑没跑成、命中没有吗?**
任务列表是发车板;点一行压栈进详情页(含执行历史),新建/编辑是另一页。价格预警是独立列表/详情/编辑器,命中靠 mux 推送或轮询进入。

| 文件 | 用户轨迹 | 钉住什么 | 截图（`testInfo.outputPath`） |
|---|---|---|---|
| `01-create-and-inspect.spec.ts` | 空态点推荐项进编辑器 → 保存回列表 → 再手建一条更晚的 → 点行进详情 → 立即执行 → 暂停 → 回列表按「已暂停」筛 | 两条任务都在;列表按下次触发排序、全页只有一个 `data-state="next"`;详情页给钟点、倒计时与 `20 9 * * 1-5`;执行后历史多一条(逐次记录 + 状态带);暂停后徽章变 Paused | `schedule-empty.png`、`schedule-board.png`、`schedule-detail.png` |
| `02-dark-and-phone.spec.ts` | 深色建任务 → 进详情跑一次 → 面板全屏 → 390px → 从详情进编辑器 | 详情页有执行历史;全屏时内容有宽度上限;390px 下详情/编辑都是独立整页,不横向溢出 | `schedule-dark-detail.png`、`schedule-wide.png`、`schedule-phone-detail.png`、`schedule-phone-board.png`、`schedule-phone-form.png` |
| `03-form-validation.spec.ts` | 新建 → 空表单保存 → 切到 RRULE → 取消 | 校验错误留在表单里(`.dsh-invest-schedule-form-error`);RRULE 换成文本域;取消回列表 | `schedule-form-error.png` |
| `04-timing-kinds.spec.ts` | 每天 09:20 建一条 → 详情显示 Daily 09:20 → 编辑仍回到「每天」→ 再建一条「间隔 5 分钟」 | 结构化规则保存后 `rule` 回填而不是折成 Cron;详情用可读文案;间隔只要分钟数 | `schedule-form-daily.png`、`schedule-detail-daily.png` |
| `05-price-alert.spec.ts` | 空态 → 新建 `BTCUSDT` 上破 100 → 假行情 101 穿线 → 列表/详情出现命中与 toast → 暂停 | 5 秒内出现「最近触发 101」证明走 mux 推送而不是 10 秒轮询;全局 toast 弹出;暂停后详情显示 Paused | `price-alert-empty.png`、`price-alert-picker.png`、`price-alert-list.png`、`price-alert-toast.png`、`price-alert-detail.png` |

## 跑

```bash
DSH_E2E_PATH=e2e/packages/schedule pnpm run e2e        # 第一次/改过 src
DSH_E2E_PATH=e2e/packages/schedule pnpm run e2e:run    # 已构建过
```

页面栈切换时宿主会短暂同时挂新旧两棵页面树;套件里的 surface 都取 `.last()`,截图前等
页面退场(约 450ms)。
