# Hotfix B — Run 事实刷新 / 账户读取失败 / 详情列降级 / 编辑器 i18n 与 a11y

Base: `6eeafe7`(main,不使用 worktree/分支)
Commit message: `fix: refresh run facts and close detail/editor gaps`
Scope: 只提交本报告的改动;工作树里既有的 `.gitignore`、`AGENTS.md`、`docs/watchlist/*` 未触碰。

## Finding 3 — 成交后 Run 页的 KPI / 持仓仍是旧的

### 病因

`run-workspace.tsx` 里 summary/positions 那条 effect 的依赖是
`[client, run?.accountId, run?.kind, runId]`。`submitManualOrder`、`perform`(审批、
熔断、触发器…)都会 `load()` + `setFactsNonce`,于是 Run 事实/journal 刷新了,但
**同一对账户读取的 effect 从来不会重跑** —— 成交后 Equity/Cash/PnL/Today 与持仓表
停在成交前,抽屉里的 Available 也是旧值。

### 修法

- 把 `factsNonce` 加进那条 effect 的依赖。信号仍是「一次被 host 接受的动作」:
  `perform` 与 `submitManualOrder` 在 `await load()` 之后自增,所以成交/审批/熔断/
  触发器都只触发**一次**重读,而不是每帧重读。
- 重试信号单独一个 `factsAttempt`:失败说明上的「重试」只重读这一对请求,不惊动
  report/journal。

### 测试

- `tests/client/run-workspace.spec.tsx`「re-reads account facts after an accepted
  order and shows the new position」:第一次读回 1 个 BTC 持仓、$1,000 现金;下单
  被接受后第二次读回 BTC+ETH、$900。断言 `accountPositions` / `accountSummary`
  **各被调用 2 次**、新持仓行出现、KPI 的 Cash 变 `$900.00`、抽屉 Available 同步
  变 `$900.00`;随后再等两帧,调用次数仍是 2(N+1 循环的判据)。

## Finding 4 — 持仓/权益读取失败被画成「没有数据」

### 病因

那条 effect 的 `catch` 把 `positions` 置 `[]`、`summary` 置 `undefined`,界面于是
画出「No positions for this account.」与 `$0.00` 一类的空态 —— 把「读不到」说成了
「没有」。用户没有任何重试入口。

### 修法

- 新增 `factsError` state。失败时保留「读不到」而不是空数组语义:表格整块换成
  `.dsh-invest-run-files-error`(复用文件卡那套样式)里的
  `trading.account.factsError` + 重试按钮(`data-testid="run-facts-retry"`)。
- 失败时 KPI 的权益/现金/盈亏退回 `—`(不拿成交前的旧数字冒充),持仓卡的计数也
  画 `—` 而不是 `0`;空态文案只在**成功读到 0 条**时出现。
- 回测 Run 仍然整段跳过这对请求(不读、不报错);缺失账户行为不变(照旧按
  `run.accountId` 读,抽屉不挂载)。
- 字典两侧新增 `trading.account.factsError`(`{message}` 占位符);重试文案复用
  已有的 `trading.files.retry`。

### 测试

- 「shows a retryable error instead of an empty book when account facts fail」:
  第一次 `accountPositions` reject → 出现错误文案、**没有**空态文案、权益是 `—`
  不是 `$0.00`、计数是 `—`;点重试 → 第二次读成功,持仓行与计数恢复,错误消失。
- 「treats a failed summary read the same and never reads facts for backtests」:
  `accountSummary` 抛字符串 → 仍走 `messageOf`、原文保留;回测 Run 下
  `accountPositions` **一次都没调用**,也没有错误块。

## Finding 5 — 详情 Runs 表在 ~640px 被裁

### 病因

详情页的 Runs 表有 11 列,却和列表共用 `.dsh-invest-strategy-table`:
`min-width: 640px`,而降级规则只写在列表的列上(`last`/`sources`/`accounts`/`risk`)。
详情表一列都不降级,wrap 一开屏就横向滚动,PnL 贴在裁切边上。而 640px 正是侧栏的
真实宽度。

### 修法(容器查询,不用 @media)

- `@container dsh-invest-trade (max-width: 720px)`:**详情专属**先丢
  `started` / `duration` / `session`(启动时间已由身份条回答,时长/会话是追查用的),
  PnL、订单数、成交数留到下一档。
- `@container dsh-invest-trade (max-width: 560px)`:再丢 `pnl` / `orders` / `trades`。
- `run` / `status` / `type` / `accounts` / `risk` 五列导航**任何宽度都不藏**。
- 列表的降级规则加上 `.dsh-invest-strategy-list` 作用域:此前 560 档的
  `accounts`/`risk` 规则会顺手命中详情表,把「keep account/risk」破坏掉。
- 详情表 `min-width: 0`:640px 下限是列表的诉求;详情卡片更窄,照搬只会制造滚动。
  列宽仍由 `nowrap` 内容决定,窄档丢列后自然收得下。

> 优先级的取舍:第一档丢的是「之后才会看」的时间列,第二档才丢结果列。设计若希望
> 更早保 PnL、把 `risk` 也提前丢掉,改的是 560 档的列表,不涉及本改动。

### 测试

- `tests/client/styles.spec.ts` 新增契约:
  「详情页 Runs 表按自己的列优先级降级,五列导航始终保留」——逐列断言两档各自藏
  哪些、五列导航在两档里都不出现、列表 560 档已带 `.dsh-invest-strategy-list`
  作用域、详情表 `min-width: 0` 且列表 `min-width: 640px` 仍在。
- `e2e/trading/06-workspace-shell.spec.ts`(US-6)在真实浏览器里把面板撑到 640 与
  560:
  - 断言 `display: none` 的集合与两档规则一致;五列导航不是 `none`。
  - 表卡 `scrollWidth <= clientWidth + 1`(横向溢出被 wrap 吸收),页面根也
    `scrollWidth <= clientWidth + 1`(不画到卡外)。
  - 640 档额外断言 PnL 单元格可见、且整块落在表卡包围盒内(左右各留 1px 容差)。
  - 截图:`us6-detail-640-runs.png`、`us6-detail-560-runs.png`。

## Finding 6 — 策略编辑器渲染原始 i18n key、缺 a11y

### 病因

`strategy-editor.tsx` 引用 `trading.strategy.editTitle` / `closeEditor` / `cancel` /
`save`,四条在**两份字典里都不存在**,界面直接画 key。同时它没有焦点陷阱、Esc/
遮罩关闭,错误也没有走 `messageOf`。

### 修法

- 两份字典新增四条(`编辑 strategy.md` / `关闭编辑器` / `取消` / `保存`,英文对应)。
- `useFocusTrap(overlayRef)`:Tab 圈在弹层里,关闭时焦点归还打开者。
- Esc 与遮罩点击都能关;保存请求在飞时拒绝关闭(与创建向导同一语义)。
- 读/写错误统一走 `messageOf`,稳定 code(`stale-revision` 等)翻成文案,未知错误
  保留原文。portal 到 `document.body` 不变。

### 测试

- `tests/client/strategy-editor.spec.tsx` 改用**真 DICT_EN**:
  - 标题/取消/保存/textarea 与关闭按钮的 aria-label 都是翻译后的文案,正文不匹配
    `/trading\.[a-z]/`。
  - 打开后焦点落在弹层内(关闭按钮);`Enter` 不关,Esc 关一次。
  - 遮罩按下关闭、卡片内按下不关。
  - 保存 promise 未决时 Esc 与遮罩都拒绝关闭;resolve 后关闭一次。
  - `code=stale-revision` 的读取失败显示译文,不泄漏原始 code。
  - 原有加载/编辑/保存/无 writer/字符串错误用例保留(真字典下仍断言原文)。
- `tests/client/i18n.spec.ts` 的真字典渲染用例扩展:详情页打开编辑器断言标题与
  Save 文案、`document.body` 无原始 key、Esc 后 portal 真的摘掉;Run 页打开下单
  抽屉同样断言(portal 正文也必须在真字典下没有 key)。

## 验证

```
pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json          # ok
pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.tests.json    # ok
pnpm --filter dsh-invest run build                                   # 类名 377 / 令牌 120 双检通过
pnpm --filter dsh-invest run check:all                               # 全链路通过
pnpm --filter dsh-invest exec vitest run --coverage                  # 121 files / 2313 tests passed
                                                                     # statements 100 / lines 100 / branches 95.31
DSH_E2E_PATH=e2e/trading/06-workspace-shell.spec.ts \
  DSH_E2E_GREP='US-6' node scripts/e2e.mjs                           # 1 passed (13.4s)
DSH_E2E_PATH=e2e/trading/07-backtest.spec.ts \
  DSH_E2E_GREP='US-7' node scripts/e2e.mjs                           # 1 passed (8.5s)
```

定向用例(全部通过):

```
pnpm --filter dsh-invest exec vitest run tests/client/run-workspace.spec.tsx \
  tests/client/strategy-editor.spec.tsx tests/client/i18n.spec.ts \
  tests/client/styles.spec.ts                                        # 87
```

覆盖率高亮:`run-workspace.tsx` statements/lines 100、branches 97.46;
`strategy-editor.tsx` statements/lines/branches 100。

## 证据(截图,`artifacts/e2e/` 已 gitignore)

- `artifacts/e2e/results-1792492101546/trading-06-workspace-shell-US-6-策略工作区壳-列表、详情、Run-与面包屑菜单可用/us6-detail-640-runs.png`
- `artifacts/e2e/results-1792492101546/trading-06-workspace-shell-US-6-策略工作区壳-列表、详情、Run-与面包屑菜单可用/us6-detail-560-runs.png`

640 档:RUN/STATUS/TYPE/ACCOUNT/RISK/PNL/ORDERS/TRADES,PnL 完整在表卡内;
560 档只剩 RUN/STATUS/TYPE/ACCOUNT/RISK。因为把面板强制撑到目标宽度后要向左平移
(left < 0),截图里视口右缘会切掉应用外壳按钮 —— 那是取证手法,不是卡片溢出
(表卡与页面根的 `scrollWidth` 断言都 ≤ `clientWidth`)。

## Concerns / 未纳入本次范围

1. **一对请求一个错误态**:`Promise.all` 失败时 positions 与 summary 一起进错误态,
   即使其中一个成功了也不展示。拆成两半会多一套状态与重试入口;现在失败说明写的
   是「账户权益与持仓读取失败」,与真实语义一致。
2. **详情列的优先级是本次的判断**:先丢 `started`/`duration`/`session`,再丢
   `pnl`/`orders`/`trades`。若设计希望更早保 PnL、把 `risk` 也提前丢掉,需要产品
   确认后改 560 档。
3. **列表的 560 档现在只作用于 `.dsh-invest-strategy-list`**:这是修复详情表被误伤
   的一部分。列表自身的视觉与浏览器用例不变(US-6 的列表断言仍全绿)。
4. **抽屉 Available 的刷新在页面上立刻生效,但在抽屉里要下一次打开才看得到**:
   提交成功后抽屉会关闭(既有语义),单元测试用静态 `manualOrderOpen` 才看到抽屉内
   数值同步。
5. **E2E 截图不提交**:`artifacts/e2e/` 按仓库既有约定是 gitignore 的本地证据。
