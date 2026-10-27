# MVP 验收:四个场景与证据

设计原文是 [`docs/mvp/index.html`](./index.html)。M0–M3 的七份计划在
[`docs/superpowers/plans/`](../superpowers/plans/) 下;场景 4 没有单独计划,由
[`.superpowers/sdd/scenario-4-backtest/`](../../.superpowers/sdd/scenario-4-backtest/)
的裁决派生。这份文件只回答一个问题:**设计里的四个场景,现在各自靠什么证明?**

> 证据分三层,和仓库的验证链一致:
> `tests/**` 证明**行为**;`scripts/verify*.mjs` 证明**产物接对**;
> `pnpm pack` + 清单检查证明**用户装得上**。
> 下面的“自动化”一栏默认指第一层;产品级的构建/打包证据在最后。

## 场景 1:打开就能画(§13)

**要求**:空白/无网络时先出框架与坐标轴,状态行说“加载中”,失败可重试;文档损坏用默认值;
记住上次的标的;宿主数据源显示「宿主缓存 · asOf」。

| 断言 | 证据 |
|---|---|
| 文档/数据还没回来时,框架、状态行、画布容器已在 DOM | `tests/client/scenarios/first-paint.spec.tsx`「文档还没回来时只有框架…」;`tests/client/chart/page.spec.tsx` 同名前两条 |
| 控制器必须等文档读完才造 | 同上 |
| 文档 read 失败 → 默认文档 + 「文档损坏,已用默认值」,不是错误页 | `tests/client/chart/page.spec.tsx`「读失败 → 用默认文档…」 |
| `source=default/backup` 的徽标 | `tests/client/chart/page.spec.tsx`「source=default…」「source=backup…」;`first-paint.spec.tsx`「文档来源…」 |
| 数据源 0 根 bar → `unavailable` + 重试;点重试真的重载 | `tests/client/chart/page.spec.tsx`「数据源不可用 → 出现重试…」;`tests/client/chart/mount.spec.tsx`「retry 用 `{data: []}` 强制重载…」 |
| 控制器初始化失败 → 有文本的不可用状态,重试按钮不画成死按钮 | `first-paint.spec.tsx`「控制器初始化失败…」「mount 抛错…」;`tests/client/chart/page.spec.tsx`「init 失败…没有重试」 |
| 窄屏(≤420px)告警不被 CSS 隐藏 | `first-paint.spec.tsx`「窄屏也会换行显示告警…」;`tests/client/styles.spec.ts` |
| 主题跟随 `document.body[data-ds-dark-theme]`;持久化的旧主题外观配置不会盖掉宿主主题 | `tests/client/chart/mount.spec.tsx` 主题用例与「外观配置持久化」;根因证据见 `tests/client/chart/config-theme.spec.ts` |
| 公共数据源 → 「直连」;`.HOST:` → 「宿主缓存」+ asOf | `tests/client/chart/page.spec.tsx` 四条例 |
| 用户在 Vela 工具栏换市场会被持久化(stale 时重试一次,其余失败告警);重试的合成事件不会覆盖真文档 | `first-paint.spec.tsx`「market:changed → 提交…」「页面自己重试补发的同市场事件不写文档…」 |
| 文档读失败时**不启动画线同步**,不会用默认文档覆盖磁盘上的画线 | `first-paint.spec.tsx`「第一次读失败 → 拖动画线不产生任何提交…」 |
| `/chart` GET/POST 有 10s 超时;挂住的读取降级而不是永久转圈 | `tests/client/shell.spec.tsx`「每次读/写都带超时信号…」;`first-paint.spec.tsx`「文档 GET 挂住 → 超时后按读失败降级…」 |

**诚实边界**:真实浏览器里的 Vela 重载(`retry`)需要 WebGL/Canvas/ResizeObserver,
jsdom 只能钉住控制器发出的 `setMarket({data: []})` 契约;真实网络下的三家交易所也没有
端到端测试(上游解析器用真实响应形状的 stub 钉住)。这两条是手工验收项,不是自动化项。

## 场景 2:对 agent 说“加一条 EMA”(§14)

**要求**:agent 只看到一个 `invest_action`;`chart.apply_script` 只写 `chart.json`,
不改宿主源码;成功后图上多一条指标;编译失败什么都不改;过期 revision 不覆盖。

| 断言 | 证据 |
|---|---|
| 工具面只有 `invest_action`;注册表是 6 个动作(5 个 `chart.*` + `backtest.run`),`list_actions` 是工具级伪动作 | `tests/host/actions/tool.spec.ts`;5 个 `chart.*` 由 `tests/client/chart/actions.spec.ts:148-156` 钉住,`backtest.run` 由 `tests/host/backtest/backtest.spec.ts` 钉住 |
| 客户端不可用 → `client-unavailable`;socket 在但页面没 ready → 先导航再等 10×1s → `ui-not-ready` | `tests/host/actions/routing.spec.ts`;`tests/host/channel/server.spec.ts` |
| 成功:文档只提交一次、`studies` +1、revision +1、随后 `addStudy` | `first-paint.spec.tsx`「成功:提交一次…」;`tests/client/chart/actions.spec.ts`;**全栈**:`tests/client/scenarios/apply-ema.spec.ts`(工具→broker→真 WS→内存桥→壳→真动作→真 HTTP→真临时 `chart.json`;只假 Vela 端口、内存传输与 Pine 引擎输出) |
| 编译失败:文档一个字节不动 | `first-paint.spec.tsx`「失败(引擎抛错):文档一个字节不动」 |
| `addStudy` 失败仍是 success,但 `displayed:false` + warning(端口/引擎契约;真 Vela 的 `addIndicator` 不抛,见诚实边界) | `tests/client/chart/actions.spec.ts` |
| 过期 revision / 引擎被顶掉 → `stale-revision`/`superseded`,不提交 | `tests/client/chart/actions.spec.ts`;`tests/host/actions/routing.spec.ts` |
| 刷新后指标从 `chart.json` 恢复 | `first-paint.spec.tsx`「卸载再挂载:重新读文档,画线与指标都铺回去」 |
| `chart.json` 原子写、CAS、`.bak` 非破坏性回退、非 UTF-8 备份逐字节保真 | `tests/host/document/*.spec.ts` |

**诚实边界**:Pine 引擎的**真实**编译/执行由 `dsh-invest-pine` 的 61 条测试与
`tests/client/chart/actions.spec.ts` 的假引擎两端钉住;设计 §14.5 的三条断言在
动作/文档层有覆盖,但真实浏览器里的“画布上真的多了一条线”是手工项。
`displayed:false` 只是动作/端口契约(假控制器按需抛错才成立):Vela 的
`addIndicator` 是 fail-soft、从不抛错,所以这条分支**没有**在真实 Vela 上验证过。

## 场景 3:自己画一条线,agent 能读到(§15)

**要求**:在 Vela 画布上画线;1 秒内停手后写进 `chart.json`;刷新/重启后还在;agent 能读坐标。

| 断言 | 证据 |
|---|---|
| 画线事件 → 1s 防抖 → 整块提交;200 次拖动只提交一次 | `tests/client/chart/drawings.spec.ts`;`first-paint.spec.tsx`「200 次拖动只提交一次…」 |
| 坐标往返(Vela ↔ 文档)不丢 `id/type/points/style/label` | `tests/client/chart/drawings.spec.ts`;`tests/client/chart/mount.spec.tsx` |
| 卸载/切页前先 `flush()` 再 `stop()`,最多 1 秒的编辑不丢 | `first-paint.spec.tsx`「卸载时先 flush 再 stop/destroy…」;`[提交永不结算时,1 秒后仍然 stop + destroy]` |
| 提交失败只上报,不炸页面,也不把画线回滚掉 | `first-paint.spec.tsx`「提交失败只上报…」 |
| 首读失败(降级启动)时画线不提交,避免整块替换掉已有画线 | `first-paint.spec.tsx`「第一次读失败 → 拖动画线不产生任何提交…」 |
| 刷新后画线铺回图上 | `first-paint.spec.tsx`「卸载再挂载…」 |
| `chart.get_state` 返回当前**文档**(含坐标/画线)+ revision + source/sourceKind;控制器的 `getState` 另有 symbol/timeframe/bars/drawings | `tests/client/chart/actions.spec.ts` |
| `chart.screenshot` 把当前图导出成 PNG 文件并只回路径(不把 base64/图片块发给模型) | `tests/client/chart/actions.spec.ts`;`tests/client/chart/mount.spec.tsx`;`tests/host/actions/tool.spec.ts` |

**诚实边界**:Vela 的真实鼠标手势(拖锚点/删线)没有在 jsdom 里模拟;测试从
`ChartController` 端口注入画线事件。真实交互是手工项。

## 场景 4:关掉浏览器也能回测(§16)

**要求**:浏览器全程关闭;`backtest run` 只读工作区 `backtest/<name>/{spec.json,data/*}`;
跑完写 `backtest/<name>/result.json` 并把报告追加进 `chart.json.reports[]`;
同一份输入两次逐字节相同;缺列/坏日期/找不到引擎/编译失败有明确失败码。

| 断言 | 证据 |
|---|---|
| 只注入 `tools`、没有 webServer/client 也能跑完并写文件 | `tests/host/backtest/backtest.spec.ts`「apply 里只注入 tools…」 |
| 同一份输入跑两次,`result.json` **逐字节**相同 | 同文件「同一份输入跑两次…」(字符串全等 + 固定字段) |
| 时区无关:无时区时间拒收、日历日校验(2020-02-30 等) | 同文件「time 可以是…」「坏日期…」;跨 `TZ=UTC/Asia-Shanghai/New_York` 都绿 |
| 缺列/坏数字/空文件 → `bad-args` + 消息点名 `malformed-source` + 文件/行 | 同文件 CSV/JSONL 各条 |
| 没装 pine → `engine-missing`;编译失败 → `script-error`(带行号) | 同文件;`tests/host/actions/routing.spec.ts` 的 coded-error 保留 |
| 报告追加:读 revision → 提交;持续 stale → success + `reportAppended:false` + warning | 同文件 CAS 三条 |
| 结果不含时间戳/随机 id、固定键序、6 位小数、原子写 | 同文件 + `src/host/backtest/index.ts` 的不变量注释 |

**诚实边界**:真实 Pine 引擎的回测只由假引擎走通;`§16.1` 的 WS `evt(revision)` 没有发
(浏览器关着的场景不需要,打开中的页面要重读才能看到新报告)。5000 根分块喂引擎没做
(批量引擎契约没有滚动状态交接,当前规模不是风险)。这些是已知债务,不是隐藏行为。

## 产品级证据(构建 / 打包 / CI)

```bash
pnpm run check:all          # 根:先建 pine → 核心全链路 → pine 全链路
pnpm --filter dsh-invest-pine run check:all
pnpm pack --filter dsh-invest && tar -tzf dsh-invest-*.tgz
pnpm pack --filter dsh-invest-pine && tar -tzf dsh-invest-pine-*.tgz
```

当前结果(HEAD `123e0c5`):

- 核心:1098 条测试,语句/行 100%,`lib/index.js` + `lib/client.js`(Vela 及其 MIT 依赖打包),
  tarball 12 项、无 `.map`、含 LICENSE/README/THIRD-PARTY-NOTICES(含 `@zag-js/*`)。
- pine:63 条测试(53 个字面 it + 参数化展开),语句/行 100%,`lib/index.js` + `lib/client.js`(pinets + Vela
  plugin 打包),tarball 7 项、无 `.map`、含 AGPL LICENSE/README/NOTICES/patch(含 acorn/astring)。
- 跨包:`verify.mjs` 断言核心 `require("react")`、核心不依赖 pine/pinets、
  pine 产物不含核心客户端的标记(`dsh-invest-chart-canvas`、`chart.status.loading`、
  `sidebar.right.pane.tab`、`dsh-invest.windows`、`dsh-invest-root` 与两个 core specifier),两个包的
  `files` 都在磁盘上;pine 的 `verify:pack` 也检查打包内容。
- CI:`.github/workflows/ci.yml` 在干净 runner 上按同一顺序跑;GitHub 上没有执行过
  (本地链等价),这是本轮唯一没有 CI 运行日志的证据。

## 本轮实机验收记录(2026-10-17,Desktop)

- 数据源:`HYPERLIQUID.HOST:BTC` / `1h` 正常加载(K 线、成交量、价格轴、宿主 asOf)。
- `chart.screenshot` 实测成功:PNG 写入 `.dsh-invest/screenshots/chart-1792250638938.png`,
  133,063 字节,工具只回 `{path, bytes}`(此前 image block 会让 DeepSeek transport 断开)。
- `chart.apply_script` 实测成功:EMA 20 写入 `chart.json` 的 `studies`,revision 5,
  `last=81596.83`;刷新恢复由动作层测试与文档读取覆盖。
- `backtest.run` 实测成功:`backtest/smoke` 两次运行 `result.json` 的 SHA-256 都是
  `c0d0dbd1…f7730c`,逐字节相同;报告追加进 `chart.json.reports`。
- 界面:移除 `dsh-invest-pine` 的顶层 Vela import、改为 `prepare` 时惰性加载后,
  双工具条/大水印消失,EMA 正常叠加。
- `chart.set_symbol` 实机切到 `HYPERLIQUID.HOST:ETH` 再切回 BTC,两条 EMA 均重算。
- **场景 3 实机**:用户在图上画了一条趋势线,1 秒防抖后 `chart.json` 到 revision 13,
  `drawings[0] = {id:"dw-1", type:"trendline", points:[{time:1791647708108.1, price:83643.20},
  {time:1792223318918.9, price:82043.08}]}`;`chart.get_state` 原样读到。

## 已知的、明确不做的

- 真实交易所网络的端到端(三个 venue 的解析器用真实响应形状的 stub)。
- 真实浏览器里的 Vela 手势/重试(jsdom 无 WebGL;端口契约已钉住)。
- 回测的 5000 根分块、WS 报告广播、报告 id 去重(重跑会追加同 id 报告)。
- `stale-revision` 的具体 revision 只出现在 message 里(失败结果没有结构化 revision 字段)。
- 跨进程 CAS 是最后写入者获胜(单宿主进程内是严格的)。
