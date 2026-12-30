# 前端数据 · 从首屏到退订

先拿注入的 [InvestWorkbenchServiceLike](../../../../packages/dsh-invest/src/client/invest/types.ts)。检查 `features` 和具体方法。`datasets`、`scenes`、`quoteFields`、`history` 等标记说明核心支持相应契约，不保证本次已装好端口。能力晚到时允许重新接线，缺失时说明影响范围，保留页面其余功能。

## 选入口

| 要展示的内容 | 使用 | 注意 |
|---|---|---|
| 排行、指标、行业成分、新闻、详情、分时快照 | [invest.data.scene](../../../../packages/dsh-invest/src/client/data-api.ts) | 参数交给宿主。已经聚合过的详情同样走 scene |
| 可见行的现价、涨跌等 | [invest.quotes.subscribeRows](../../../../packages/dsh-invest/src/client/quotes-api.ts) | 批量订阅，按行键合并，字段跟随可见列 |
| spark / trends 已有线序列的恢复和覆盖写 | [invest.history](../../../../packages/dsh-invest/src/client/history/api.ts) | 本地历史库，不发起网络读取，不提供通用 K 线查询 |
| 打开标的详情与内嵌行情图 | `invest.openInstrument(target, template?, name?)`，按需要用 `instrumentDetail` | 复用已有页面、历史与实时链，检查打开结果 |
| 图表扩展内的历史 K 线和实时 bar | [ChartApi / EngineApi 的 market](../../../../packages/dsh-invest/src/shared/chart-contributions/types.ts) | 只在收到相应上下文时用 `api.market.bars(query)` 和 `api.market.subscribe(query, onBar)` |
| 经 `renderSlot` 注入的报价或行情小组件 | [标准 props 的可选 hooks](../../../../packages/dsh-invest/src/client/use-data-need.ts) | `usePrice / useQuoteBatch / useDataNeed / useDataJournal` 由核心注入。普通 nav props 不保证提供 |
| 组合、预警、自选文档 | `invest.portfolios`、`invest.alerts`、`invest.watchlistDocument` | 按各自契约订阅，别将文档、成交事件当作报价 |

**复用核心 mux**。页面只持有自己那份退订函数。`scene.subscribe` → [DatasetStore](../../../../packages/dsh-invest/src/client/dataset-store.ts) → [mux 端口](../../../../packages/dsh-invest/src/client/mux/port.ts) → 宿主。调试时看 `/dsh-invest/mux` 的 `sub`，业务场景的 `kind` 是 `dataset`，`key.dataset` 为 scene id，`key.scene === true`。这些字段由核心生成，应用不拼 wire、不创建第二条连接、不接管重连。

业务组件不调用 `data.subscribe/peek/refresh`、`subscribeDataset` 或 `GET /datasets/:id`，不能用 `data.scene ?? data`、备用源数组或定时 fetch 绕过场景。仅首页布局、榜单目录原有入口直订控制数据。看[静态门禁](../../../../packages/dsh-invest/tests/build/application-dataset-ids.spec.ts)。首页默认容器依据 `card.resolved` 订阅，卡片渲染传入的 `data` 视图，避免卡片内再订。

## 快照场景的生命周期

可对照[世界的订阅 hook](../../../../apps/dsh-invest-app-world/src/client/use-dataset.ts)和[产业链的载荷校验](../../../../apps/dsh-invest-app-industry-chain/src/client/data.ts)。下面是调用顺序，具体状态由页面 hook 管理。

1. **固定请求身份**。以 scene id 和规范化后的 JSON 对象为准。缺省、`null` 和 `{}` 等价，键序不影响身份，数组顺序有意义。筛选、标的、市场、年份、语言等只有实际改变结果时才进 params。避免随机数、当前时间和组件 id。`frame.source` 是本帧实际 dataset，换源不换订阅。业务参数自己的 `source`（如 World Bank 数据库编号）仍按契约传。
2. **先画同一请求的种子**。渲染时可同步 `data.scene.peek(id, params)`。即便命中也要订阅。换标的当次渲染就隔离旧值，不能等 effect 清空。为本地状态带上请求身份、数据服务实例和必要的工作区上下文。校验版本、字段和标的，异常或不匹配当未命中。
3. **立刻订阅**。在 effect 内调用 `const off = data.scene.subscribe(id, params, onData, onError, onStatus)`。先准备回调和关闭标记，状态回调可同步触发。相同身份共享句柄，新增 listener 不保证补发前一帧。首屏未命中时并行等待 `data.ready?.()` 完成再 peek 一次，失败不阻断实时数据。只给仍活跃、未收到新帧的原请求补值。异步解码和历史回填同样检查代次。
4. **处理状态**。`onData` 从 `frame.data` 取业务值，保留 `asOf / source / version / stale / degraded`。`asOf` 是帧时间，观测日取业务字段。`stale` 表示旧值，`degraded` 表示降级供数，两者分开。合法空集清掉旧列表，零值照常展示。`live` 只表示连接状态，不能清除旧值标记。`retrying / down` 或错误时只可保留同身份的最后有效值并标旧，无值就给有文本的等待、未配置或失败态。不要隐藏所有数据错误。
5. **让重试生效**。核心首帧等待默认 12 秒，超时可发 `pendingFirstFrame` 提示，订阅仍在。慢源要能接住迟到成功，不能无限转圈。局部重试先保证活跃订阅，再 `data.scene.refresh(id, params)`。只变 React key 可能命中退订宽限期，单独 refresh 没有活跃句柄也无效。服务缺席时 `subscribe` 可能同步报错并返回空清理函数，`ready` 只代表缓存恢复结束。端口重新到位或订阅已被拒绝时，先停旧监听并重新执行订阅 effect，单独刷新无法建立句柄。推送和 journal 按其同步协议恢复。
6. **停止消费**。参数、工作区、数据端口变动或页面停用时，先标记关闭，再撤销监听、计时器、观察器和预热。测试 A → B → A 时旧 A 的迟到回调也不能写入新 A。相同参数重渲染不要反复挂卸。

### 例子 · 给快照组件接线

沿用后端示例的 `overview:counts`。在 effect 内调用，返回 `watch.stop` 用于清理。`watch.refresh` 只适用于已有活跃订阅。组件负责同身份的初始 seed、校验 `frame.data`、旧值提示和状态切换。`ready` 补值不能清掉先前的错误提示。

```ts
import type { DatasetEvent, InvestDataApi } from 'dsh-invest/client/service';

function watchCounts(
  data: InvestDataApi,
  params: { market: string },
  receive: (frame: DatasetEvent, cached: boolean) => void,
  fail: (code: string) => void,
) {
  const id = 'overview:counts';
  let closed = false;
  let received = false;
  const restore = () => {
    if (closed || received) return true;
    const frame = data.scene.peek(id, params);
    if (frame) receive(frame, true);
    return frame !== undefined;
  };
  const off = data.scene.subscribe(id, params, frame => {
    if (closed) return;
    received = true;
    receive(frame, false);
  }, error => {
    if (!closed) fail(error.code);
  }, status => {
    if (!closed && status === 'down') fail(status);
  });
  // 补上渲染与 effect 之间可能错过的帧。共享句柄不会重新发首帧。
  if (!restore()) void data.ready?.().then(restore).catch(() => {});
  return {
    refresh() { if (!closed) data.scene.refresh(id, params); },
    stop() { if (!closed) { closed = true; off(); } },
  };
}
```

## 缓存与预热

- 内存 last 默认保留 30 秒，末个消费者退出后默认宽限 1 秒。核心把合格快照异步写入 [IndexedDB](../../../../packages/dsh-invest/src/client/dataset-cache-persistence.ts) 的 `dsh-invest:datasets`。`peek` 优先内存，再取已加载镜像。持久快照恢复时带 `stale` 和原 `asOf`。当前单条上限 2 MiB，最长 7 天，超限、淘汰或禁用 IDB 时新帧仍应独立工作。这些是实现默认值，不拿它们定业务刷新率。
- 浏览器键是 `via + id + canonicalParams`，不自动隔离工作区和账户。不要把凭据、私密查询和不可持久化的用户数据送进共享快照。跨工作区不可安全复用的值应改用有隔离保证的专用服务。新帧到来前，盘上可能仍是旧结构。事件流不能靠最后一条重建。
- 不为行情再开 localStorage、IndexedDB 或永久 Map。页面偏好可按应用命名空间单独保存，校验读回值，写失败不影响操作。参考[世界的偏好](../../../../apps/dsh-invest-app-world/src/client/prefs.ts)。
- 有首屏耗时证据再[预热](../../../../apps/dsh-invest-app-world/src/client/prewarm.ts)。只选少量公开、马上会看的数据，复用正式参数构造函数。延迟启动，文档隐藏或已有新鲜帧时跳过。首帧、错误、超时、离开都停，处理 `subscribe` 返回 off 前同步回调的情况。不要预取所有年份、所有标的或私有档案。

## 报价、历史和实时行情

**批量报价**。参考[可见窗口](../../../../packages/dsh-invest-watchlist/src/client/quotes-window.ts)和[合并逻辑](../../../../packages/dsh-invest-watchlist/src/client/store.ts)。按 `{venue, market?, ticker}` 去重，保留市场段，列需要的字段去重排序。窗口为空就停，滚动或换列只在有效需求变动时换订。`invest.quotes?.subscribeRows({ rows, fields, refreshSec }, { onQuotes, onStatus, onError })` 返回 `undefined` 表示端口缺席，与已订阅但无数据分开处理。按报价 `key` 合并，保留未更新的慢字段。别每行起一个定时器。

默认处理完整帧。启用 `delta: true` 前确认 `tableDelta` 并实现 `onQuotesDelta`。每条新订阅先收全帧，以 0 初始化序号。仅在 `base === lastSeq` 时按 key 应用 `upsert` 并推进 `seq`，空增量也推进。基线不符停订重取全帧，旧订阅回调失效。另到的慢字段不能重置序号。

**分时线**。参照[行情页 history.ts](../../../../packages/dsh-invest-market/src/client/history.ts)和[装配](../../../../packages/dsh-invest-market/src/client/index.tsx)。来自 scene 或报价的完整窗口转成 `{time, value, average?, volume?}[]`，时间单位与交易日约定一致。使用 `{venue, market?, ticker, timeframe, session?}` 调 `history.writeLine(query, points)`，它覆盖整窗，空数组不清库。先合并增量再节流写，不能拿单点覆盖。`venue` 归一小写，`ticker` 保留大小写，空 session 与 `regular` 同键，见[历史键](../../../../packages/dsh-invest/src/client/history/types.ts)。

大量重复 points 可在确认历史能力后，由场景所有者统一注册 `data.setSnapshotTransform?.(sceneId, strip)`，只精简持久副本，保留恢复键和元数据，不改内存帧。卸载传 `undefined` 清除自己的转换。`history.readLine(query)` 仅补同一交易窗缺失的点。缺历史、读取失败、历史过期仍等新帧，旧历史不能覆盖刚到的实时线。

注意跨日。行情页示例将 `HH:MM` 转为距零点的毫秒数，`readLine` 只给点列，无法单凭它推断交易日。需要跨日校验时保留快照交易日，并使用包含真实日期的点时间或按交易窗隔离的历史身份。用交易所时区和交易时段核对，两边无法确认同窗就跳过。区分“快照主动精简”和“上游明确返回空窗”，后者不能补上昨日走势。

**K 线**。核心通过[历史适配器](../../../../packages/dsh-invest/src/client/history/provider.ts)处理可缓存周期、已收盘数据和覆盖范围。应用不访问 `barsHistory()`，不虚构 `invest.history.getBars` 或 `invest.market`。有 slot hook 时可用 [Need](../../../../packages/dsh-invest/src/client/mux/needs.ts) 的 `{kind:'bars', venue, symbol, timeframe, session?, limit?}` 等已有形状。用独立子组件承接已确认存在的 hook，停用传 `active: false`。图表扩展要核对[实际适配器](../../../../packages/dsh-invest/src/client/chart/contributions/market.ts)传给 provider 的标的。当前 `bars / subscribe` 直接传 `ticker`，多市场场景须验证同名标的不会串线，不能仅凭类型中有 `market?` 就假定已转发。让历史和推送共用同一标的、周期和时段，按时间更新未收盘柱、去重合并历史，切换时停旧订阅并丢弃迟到结果。普通页面无这些上下文时优先打开核心图表或复用合适的场景。
