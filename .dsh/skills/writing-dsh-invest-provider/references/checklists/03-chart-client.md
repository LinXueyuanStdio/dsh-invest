# 03 · 图表 / 客户端检查清单

适用：源装了但图表里看不到、选择器里搜不到、标的切换失败、图表“只有 1 根 K 线”、
时间轴/时段不对，或你要加图表 UI（面板/动作/图标/画法/指标）。

先读 [`../protocol.md`](../protocol.md) §4–§6 与 §8。

---

## 1 · 数据源为什么能出现在图表里

- [ ] **P0** 源已注册进 `ctx.invest`，`/dsh-invest/sources` 里有 `venue` 投影。
- [ ] **P0** `venue.id` 是**小写字母/数字**（Vela provider 段不支持 `-`/`_`/`.`）。
- [ ] **P0** `assetClass` 非 crypto（或 `dynamicScreen: true`）才会进选择器的“股票/ETF”可浏览
  列表；否则只能用 `VENUE:TICKER` 手写。
- [ ] **P0** `history.caps.timeframes` 至少有一档；`/sources` 的 `venue.timeframes` 是 Vela
  写法，客户端直接交给 Vela。
- [ ] **P0** `maxLimit` = `pageSize`；太小会让一屏要翻很多页，太大而上游给不了会让分页/截断。
- [ ] **P1** `clock` 让 session/开市状态正确；没有 clock 的源按 24x7 画。
- [ ] **P1** `displayName`/`icon`/`marketType` 有就填；缺图标只是没图标，不影响取数。

## 2 · 标的写法

- [ ] **P0** 应用写出去的是 `VENUE:TICKER`（裸写法）；旧文档的 `VENUE.HOST:TICKER` 只在
  读取时归一，不要为它创建第二个 provider key。
- [ ] **P0** `ticker` 与目录、`accepts`、bars 请求是同一套；大小写按上游语法，路由不替你
  uppercase。
- [ ] **P0** `ticker` 出现在 URL 时做编码；`/`、`+`、`&`、空格会截断。
- [ ] **P1** 手写 `VENUE:TICKER` 即使没有目录也能用；目录失败不挡 bars。
- [ ] **P1** 标的选择器的 `data-ticker` 用裸 ticker（不是 `sh600519` 之类的前缀，除非你的
  bars 也认这个前缀）。

## 3 · 图表取数路径

- [ ] **P0** 常规时段走 `/router/history?instrument=VENUE:TICKER&timeframe=1d&from&to&limit`；
  未映射周期/扩展时段走 `/data/:venue/bars?ticker=&timeframe=D&from&to&limit`。两条都要能取。
- [ ] **P0** 你的 `history.fetch` 收到的是**契约周期**（`1d`/`60m`），不是 Vela（`D`/`60`）；
  `/data` 的 wire 是 Vela，但 `project.ts` 已经翻译。
- [ ] **P0** 第一页通常是 `limit=1000`（文档的 `bars`），HostFeed 夹到 `pageSize`；你的 facet
  必须能按 `to` 继续往回翻（见 `01-data-source.md` §0.2）。
- [ ] **P0** 空页是正常终止；不要在空页上返回错误（见 `01-data-source.md` §0.1）。
- [ ] **P0** 轮询 `limit=2` 返回**最近** 2 根（含形成中的那根）；不要把最旧的 2 根给它。
- [ ] **P1** `from/to` 是 epoch ms；不要把它当日期字符串或秒。
- [ ] **P1** 不要依赖“图表会替你 clip”：fresh upstream bars 不会按窗口裁，超出窗口的 bar 会
  被原样送出。

## 4 · 时间轴 / 时段

- [ ] **P0** 日线 `00:00 UTC`；分钟是交易所本地 bar 开盘转 epoch ms（含 DST）。
- [ ] **P0** `clock.timezone/sessions/holidays` 正确；A 股午休两段；美股 09:30–16:00。
- [ ] **P1** 只有真的支持盘前/盘后才声明 `clock.extended`；`session` 参数要真的过滤或一致地忽略。
- [ ] **P1** 非交易时段/周末：`limit=2` 轮询可以返回 `[]`（这一拍不更新），不要报错。
- [ ] **P1** 日线的开市判断用“整天”，不要拿 00:00 UTC 去和 09:30–16:00 的盘中 session 比。

## 5 · 图表贡献（只有加 UI 时）

`ctx.invest.chart` 有 14 个注册方法，全部返回 disposer：

| 方法 | 用途 | 关键约束 |
|---|---|---|
| `panel` | 侧栏面板 | `id` 带命名空间；`mount(container, api)` 返回清理函数；可设 width/min/max |
| `action` | 顶栏/右键动作 | `run(api)`；`when` 可选 |
| `icon` | 工具栏图标 | 返回 DOM/SVG；可点击 |
| `rank` | 标的排序 | 纯排序，不打网络 |
| `state` | 插件状态落进 workspace `extensions` | 序列化；版本化 |
| `chartType` | 价格样式 | 与 Vela 的 chart type 对齐 |
| `nativeIndicator` | 原生指标 | 自带输入/输出；不要重复注册内置指标 |
| `layer` | 纯绘制层 | 无 api；不要改数据 |
| `layout` | 布局预设 | 与工作区布局兼容 |
| `legendAction` / `legendCallout` | 图例动作/气泡 | 返回纯数据；核心包一层 api |
| `defaultEngine` | 某种语言的默认脚本引擎 | 与 `ctx.investIndicatorEngines` 配合 |
| `attachment` | 挂进工作区的附件 | `mount(api)` 返回清理 |
| `keybinding` | 快捷键 | `keys` 唯一；`when` 可选 |

- [ ] **P0** 所有贡献都包在 `ctx.effect` 里；disposer 要真的撤销。
- [ ] **P0** 不 value-import 核心；不拿 Vela 实例；不 import Vela 的注册面。
- [ ] **P0** 贡献 `id` 带命名空间；同 id 重复注册会抛。
- [ ] **P0** 面板/附件的 `mount` 返回清理函数；关闭/隐藏时停掉定时器、订阅、动画。
- [ ] **P1** 不要为“让 provider 能画图”而注册 `ctx.invest.charts` 的浏览器直连 provider；
  宿主路由已经覆盖。只有确实需要直连（如浏览器专属数据）才用 `charts.register`。
- [ ] **P1** 数据态：`loading | ready | unavailable`；失败带 `retry()`；陈旧带 `stale/asOf`。
- [ ] **P1** 移动端/容器查询：面板宽度跟随侧栏，不要用视口 media query（见 `writing-e2e-ui-checks`）。

## 6 · 常见症状分诊

| 症状 | 先查 |
|---|---|
| 源不在 `/sources` | manifest 没注册 / `apply` 没跑 / 注册抛错（看日志） |
| `/sources` 有，选择器搜不到 | `catalog` 没声明 / `assetClass` 缺失被当 crypto / `capabilities.enumerate=false` |
| 搜到，点中后图空白 | `/router/history` 或 `/data/:venue/bars` 非 200；看网络面板 |
| 200 但只有 1 根 | 空页被 502 / 每页返回最新 N / 日线时间戳全相同（见 `01-data-source.md`） |
| 图能画但价格不对 | 列序、单位、复权口径（见 `01-data-source.md` §3） |
| 时间轴差 8 小时/一天 | 日线本地零点、分钟没按交易所时区（见 §0.3） |
| 切标的失败 | ticker 写法不一致、id 带 `_`、`.HOST` 旧写法没归一 |
| 图表面板/图标不出现 | 贡献 id 撞了 / 没包 `ctx.effect` / `visible=false` 时没停 |
