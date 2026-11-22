# 07 · 浏览器半

适用：你要在界面里加东西 —— 窗口、磁贴、表格、图表面板/动作、自选列、一级页面、详情页区块。

先读 [`../10-client.md`](../10-client.md)。

---

## 1 · 挂载与生命周期（先看这一节，它挡住整类 bug）

- [ ] **P0** 静态 `inject` **只有** `['slots']`。其它服务一律 `ctx.inject([...], cb)` + 形状再证。
  （把别的服务写进静态 inject，会让整个 Web UI 起不来。）
- [ ] **P0** 每个注册都在 `ctx.effect` 里，disposer 真的撤销。
- [ ] **P0** 二次挂载用 `entrySeated()` 去重，且**失败开放**（探测失误只该重复注册，
  绝不该不注册）。
- [ ] **P0** 不 value-import 核心（`dsh-invest` / `dsh-invest/client`）或 Vela 的注册面。
  类型从 `dsh-invest/client/service` **type-only** 取。
- [ ] **P1** 服务缺席时**少一个功能**，不抛、不空白整页。

## 2 · 注册项

- [ ] **P0** 贡献 id 一律 `<plugin>:<local>`（`:` 会被核心转成 DOM id 的 `--`）。
- [ ] **P0** 数据视图用 `registerDataView`（核心负责三态/重试/缓存），不要自己再写一套
  `loading/ready/unavailable`。
- [ ] **P0** `title` 写成 **thunk** 才会跟随语言。
- [ ] **P1** `requires: [...]` 是 `features` 之外的第二道闸，但别拿它代替 `features`。
- [ ] **P1** 同类窗口只该有一个时用 `singleton`。
- [ ] **P1** `instrumentAware: false` 给日历/任务栏这类不跟标的的窗口。
- [ ] **P0** 要给**执行会话**加 tab 用 `registerExecutorSessionTab`（[`../10-client.md`](../10-client.md) §11）：
  id 是 `<plugin>:<local>`、`label` 是最终文案、`order` 默认 100、`component` 只读
  `{ view, selectedAccountIds, stats? }`。注册在 `ctx.effect` 里；重复先查
  `executorSessionTabs()`，不要用 `entrySeated`（那是 slots 的账）。
- [ ] **P0** 执行会话页签**不轮询、不提交、不写 session**；换语言时先撤后注并用同一个
  `component` 引用（正文状态不丢）。
- [ ] **P0** 要「在投资面板里打开一整页」就用 `ctx.invest.pages`（[`../10-client.md`](../10-client.md) §10）：
  `register` 在 `ctx.effect` 里，`open` 的 kind 必须先注册；页面自己画 `PageHeader`，
  Esc / 焦点 / 滚动交给栈。**不要**自己造全屏覆盖层。
- [ ] **P0** 不要从左栏全局面板压栈：栈只画在右栏 tab 席位，压进去就是「点了没反应」。
- [ ] **P1** 要往宿主插件页加「标签 / 分区」用 `plugins.detail.badge` / `plugins.detail.section`
  （**list** 席位）：按 `subject.kind` 自己认领（bundle / row / item），不认领就返回 `null`；
  去重用 `entrySeated(ctx, name, id)`。先例：`client/plugin-detail.tsx`。
- [ ] **P0** 老宿主没有 `pages`（或 `register` 不是函数）时**降级**到窗口/浮层，不抛。
- [ ] **P0** 注册 dataset 时带 `plugin: <包名>`（venue 的 manifest 同理）：`/provider-status`
  按它归属，插件页那一行才数得出「N 个数据面」。不带不是报错，是那一行说「未注册」。
- [ ] **P0** provider 包必须在 `packages/dsh-invest/src/client/provider-catalog.ts` 登记
  （[`../10-client.md`](../10-client.md) §12）：没登记就没有分组行 / coverage / 文档链接；
  有 `provideProviderConfig` 的包还要 `configurable: true`，否则插件页里没有字段区。
- [ ] **P1** 新增 provider 会撞那张表的计数断言（总数 / `CONFIGURABLE_PROVIDERS` / 组内数 /
  总览 `Sources: N`），一起改，并且只跑 `tests/client/plugin-page.spec.tsx`。

## 3 · 运行时行为

- [ ] **P0** `props.visible === false` 时暂停轮询、动画、定时器。
- [ ] **P0** 卸载/关闭时释放所有订阅（`ChartApi`/`WatchlistApi`/定时器）。
- [ ] **P1** 陈旧数据要说 `stale/asOf`，不要永远转圈。
- [ ] **P1** 每个状态都有**可断言的文本**（转圈与空白在测试里长得一样）。
- [ ] **P1** 失败自带重试按钮，重试点跟着失败点走（不要指望用户刷新页面）。

## 4 · 图表贡献

- [ ] **P0** `icon` 不可点击（要按钮用 `action`）。
- [ ] **P1** `panel`/`attachment` 的 `mount` 返回清理函数。
- [ ] **P1** `layer` 不取数（没有 api）。
- [ ] **P1** `rank` 是纯函数。
- [ ] **P1** `keybinding` 的 `keys` 没人查重 —— 自己避开核心的键位。
- [ ] **P1** `state` 的 payload 自带版本号。

## 5 · 样式（与核心同一套）

- [ ] **P0** 每个顶层选择器以 `.dsh-invest-*` 开头（扁平命名空间）。
- [ ] **P0** 只用宿主**声明过**的主题令牌，且带 fallback。
- [ ] **P0** 响应式用**容器查询**，不用视口 media query。
- [ ] **P1** 全屏覆盖层 portal 到 `document.body`（`container-type` 会成为 fixed 的包含块）。
- [ ] **P1** 不声明默认快捷键（`defaults: {}`）。

## 6 · 验证

- [ ] **P0** `pnpm --filter <pkg> run check:all`（含 build/typecheck/verify-pack/test）。
- [ ] **P0** 有界面的改动必须有一条 e2e 故事，并**自己打开截图看过**
  （见 skill `writing-e2e-ui-checks`）。
- [ ] **P1** 窄屏（390px）下测一次：不用缩，要重排
  （见 skill `adapt-to-mobile-ui`）。

## 7 · 症状速查

| 症状 | 先查 |
|---|---|
| 整个 Web UI 起不来 | 静态 inject 里加了 `slots` 以外的服务 |
| 面板画了两遍 | 缺 `entrySeated` |
| HMR 后「已经注册过了」 | 注册没在 `ctx.effect` 里 |
| 换标的后面板不更新 | 没读 `props.activeInstrumentId`，或该用 `DataView` |
| 窗口最小化还在打请求 | `visible === false` 没停轮询 |
| 图表图标点了没反应 | `icon` 不可点击 |
| 换语言标题不跟着变 | `title` 写成了字符串而不是 thunk |
| 插件页里没有这一行 / 没有字段 | 没登记 `provider-catalog.ts`，或有配置后端但没置 `configurable: true` |
| 点「详情」没反应 | 从左栏全局面板压栈（栈只画在右栏 tab），或 `open` 的 kind 没注册 |
| 整页没有返回键 / Esc 不退出 | 页面没画 `PageHeader`，或自己截了 Esc |
