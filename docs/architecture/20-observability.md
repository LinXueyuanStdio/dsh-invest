# 20 · 日志与遥测

> 目标不是「多打几行日志」,而是**页面与宿主出问题时,不用抓包也能回答「刚才怎么了」**。
> 本节只记别处没有承载的决定:复用了宿主的哪一面、数据落在哪、哪些东西永远不记。

## 1 · 三层,各管一件事

| 层 | 是什么 | 谁消费 |
|---|---|---|
| **logger** | 宿主 cordis 内建的 `ctx.logger`;本插件只做形状探测 + console 后备 | 人、agent 读文件 |
| **遥测事件** | 结构化、低基数的运行事实(`action.run` / `feed.request` / `client.ws.*`) | 机器读、`/telemetry` |
| **读取面** | `GET /dsh-invest/telemetry` + `$DSH_HOME/invest/logs/*.jsonl` | 用户、CLI、agent |

**不是**交易事实的载体。`session.log` / `events.jsonl` / `session.sqlite` 仍是领域记录的权威,
观测层不替换它们,也不从它们派生。

## 2 · 复用参照实现(版本 `0.2.2-rc.3`)

| 复用点 | 证据 | 用在哪 |
|---|---|---|
| `ctx.logger` 是 cordis 内建服务,支持 `ctx.logger(name)` | `references/deepseek-harness/vendor/cordis/src/logger.ts:191-263`;命名入口在 `:243-254` | `src/shared/log.ts` 的形状探测 |
| exporter 随调用方 fiber 清理 | 同文件 `:235-241`:`exporter(exporter)` 内部走 `this.ctx.effect(...)` | `src/host/observability/index.ts` 的 `attach()` |
| 格式化语义 `%s/%d/%i/%f/%o/%O/%%` | 同文件 `:94-126`(`Logger.format`) | `formatArgs()` 与文件记录 |
| 启动期 exporter 的级别门写法 | `references/deepseek-harness/packages/boot/app-boot/src/index.ts:1226-1233`(`levels: { default: 2 }`) | `attach()` 用 `levels.default` 过滤 |
| 控制台 exporter 的标签/级别语义 | `references/deepseek-harness/vendor/logger-console/src/shared.ts:28-96` | 只沿用语义,不引入该包 |
| OTLP 事件通道由调用方拥有、批量上报、卸载时 shutdown | `references/deepseek-harness/packages/telemetry/otel/src/event-log.ts:40-93`;工厂在 `.../src/index.ts:8-27` | `telemetry='otlp'` 时直接调 `ctx.otel.createEventReporter` |
| `otel` 行由 base bundle 挂载 | `references/deepseek-harness/packages/bundle/base/cordis.patch.yml:203-204`(`- id: otel`) | 作为**可选**服务探测,缺席则只落本地 |

**不抄**:不 vendor OTel SDK,不把 `@deepseek-ai/dsh-otel` 声明成 peer。后者是
`dsh-*` 族,旧宿主上缺失会触发兼容预检的**整份 bundle 静默跳过** —— 代价远大于
一条可选上报路径。

## 3 · 数据流

```
host:
  ctx.logger(name) ──► cordis Logger ──► 宿主 console exporter(宿主所有)
                                  └──► observability.attach() 的 exporter
                                         ├─ 只收 name 前缀 dsh-invest*
                                         ├─ logLevel 级别门
                                         ├─ 脱敏 / 截断 / 格式化
                                         ├─ 内存环(500 条)
                                         └─ host-<pid>.jsonl(8 MiB + .1)
  telemetry.event() ──► 内存环 + telemetry-<pid>.jsonl + 可选 OTLP

client:
  ctx.logger(name) ──► 宿主 console exporter
                  └──► diagnostics 的 bridge exporter(warn/error)
                         └─ 每 250ms 至多 10 条 POST /dsh-invest/client-log
                              └─ <workspace>/.dsh/invest/client.log + host 内存环
```

## 4 · 文件与保留

| 文件 | 写者 | 上限 | 备注 |
|---|---|---|---|
| `$DSH_HOME/invest/logs/host-<pid>.jsonl` | host exporter | 8 MiB,轮转 `.1` | 进程级;一行一条 JSON |
| `$DSH_HOME/invest/logs/telemetry-<pid>.jsonl` | `telemetry.event` | 8 MiB,轮转 `.1` | 与日志同一目录,便于一起打包 |
| `<workspace>/.dsh/invest/client.log` | `/client-log` 路由 | 5 MiB,轮转 `.1` | 按会话解析工作区;旧 `{at,event,...}` 行仍可读 |

都是**可删的诊断**:不参与恢复,不进 storage domain,不需要迁移。
`apply` 在 `VITEST === 'true'` 时不落盘,避免测试写真实 `~/.dsh`。

## 5 · 配置开关

`Config` 里三个**非 volatile** 字段。宿主的 Config-form 只渲染 volatile 字段,
所以它们不出现在 Plugins 表单里,只能从 `cordis.yml` 配置:

| 字段 | 取值 | 默认 | 含义 |
|---|---|---|---|
| `logLevel` | `off` / `error` / `warn` / `info` / `debug` | `info` | 落盘与内存环的级别门;`off` 不注册 exporter。浏览器**显式** `reportToHost` 不受它影响 |
| `telemetry` | `off` / `local` / `otlp` | `local` | `otlp` = 本地 + 可选 OTLP;没有 `ctx.otel` 时自动降级为本地 |
| `otlpEndpoint` | http(s) URL | `''` | `otlp` 模式必填;URL 里不许带凭据 |

OTLP 额外请求头走环境变量 `DSH_INVEST_OTLP_HEADERS`(JSON 对象),**不进 profile
明文文件**,也永不写日志。

### 5.1 用户开关:加入体验改善计划

`PREF_FIELDS` 里的 `experienceImprovement`(默认 `true`)是**用户**的同意开关,
在插件详情页的偏好卡片里。它和上面三个部署方字段是两条独立的闸:

- 关掉后 `telemetry.event` 直接返回:事件不进内存环、不写 `telemetry-*.jsonl`、
  不通知订阅者、不送 OTLP;浏览器诊断升成 `client.*` 事件的那一步也跳过。
- **本机日志照写**:`host-<pid>.jsonl`、`<workspace>/.dsh/invest/client.log` 与
  内存环里的日志记录都不受影响 —— 用户或 agent 仍能自己排查。
- `dsh-invest-telemetry` 也必须停:核心把开关暴露成 `ctx.investTelemetry.enabled()`,
  它在开 span 前现读它。只停事件流挡不住 provider 自己的 span。

健康检查在 `/health.observability.collecting` 回答这个开关的当前值;`false` 时
`eventFile` 报 `null`。改动是 volatile 的,下一次事件就按新值走。

## 6 · `ctx.investTelemetry`(子插件消费面)

```ts
interface InvestTelemetryFace {
  logger(namespace?: string): InvestLogger      // 名字加 dsh-invest/ 前缀
  event(name: string, fields?: TelemetryFields, level?: LogLevel): void
  subscribe(listener: (event: TelemetryEventRecord) => void): () => void
  enabled(): boolean                            // 用户是否加入体验改善计划
  snapshot(limit?: number): TelemetrySnapshot
  flush(): Promise<void>
}
```

- 窄面:没有 attach/dispose、没有文件路径写操作;生命周期归核心 `apply`。
- 子插件用 `ctx.inject(['investTelemetry'], …)` 消费;核心缺席时只少一条能力。
- **子插件不 value-import 核心的 logger 实现**:日志直接用环境里的 `ctx.logger`,
  事件才消费这个服务。这是「子插件只 import type」铁律的延续。

## 6.5 · 云上报归独立插件,核心只落本地

`subscribe` 存在的唯一理由是「事件流的去向由消费方决定」:核心不背端点、不背凭据、
不背 OTel SDK 依赖,所以换一个云服务不需要动核心。

| 信号 | 谁产生 | 谁送到云 |
|---|---|---|
| `user.action`(白名单写操作:建图/改名/删图/切图、存自选、存设置、跑回测/策略、Executor Session 启停/暂停/恢复/急停) | 核心(`host/observability/actions.ts`) | `dsh-invest-telemetry` 把事件流映射成 span |
| `action.run` / `feed.request` | 核心 | 同上;`feed.request` 只送失败 |
| `client.*` | 浏览器桥接 → 核心 | 同上,只送 `client.ws.*` / `client.chart.*` / `client.ui.*` / `client.error` |
| `client.ui.*`(导航切换 / 首页 tab 切换 / 标的详情打开、详情内 tab、前后翻标的 / 图表换标的、指标新增（名称+原生或脚本）/ 自选逐只增删、点选、换组 / 设置打开与逐字段变更 / 子插件 `ctx.invest.report`) | 浏览器 → 核心 | 同上;只报点击，不报滚动/悬停 |
| `client.error`(error 级日志升成的事件) | 核心 | 同上,消息只进 span 的 `exception` 事件 |
| `/dsh-invest-viben/*`、出站 fetch | `dsh-invest-provider-viben`(经 `ctx.investTrace`) | `dsh-invest-telemetry` |

指标新增(`ui.indicator.add`)用的是图表文档持久化已有的 `indicator:added` 回调,不另挂
Vela 的 UI;**恢复文档期间只更新基线、不报新增**,否则每次打开图表都会把已保存的指标
当成用户刚加的。设置变更(`ui.settings.change`)只报字段路径、不报值——代理地址、交易所
连接这类值一旦进遥测就收不回来。

**为什么不是每个端点都埋**:`user.action` 的白名单**只覆盖有产品含义的写操作**。
GET 跟着轮询/刷新发生,图表文档的自动保存跟着每一次编辑发生,下单在
`session.log` / `events.jsonl` 里已有权威记录 —— 这三类埋进去只会让日志量涨一个量级,
信息量却不增。新增端点不会自动获得埋点,想埋就改白名单。

`dsh-invest-telemetry` 侧还有第二道闸:白名单事件每分钟最多 **120** 条,超出丢弃并在下个窗口
告警一次。它是兜底,不是采样 —— 防的是「动作被写进循环」和「上游故障导致失败事件刷屏」。

两个陷阱,写在实现里了:

- **端点里就是凭据**(ARMS 的 `adapt_...`),所以 ARMS 端点只走运行期环境变量或私有
  `build:bake`;公开构建只烘焙无凭据的 `telemetry.dsh-invest.com` relay,不读 `.env`。
  `prepack` 会拒绝把含本机端点的产物打包。端点永不进日志、不进 `Config`;
- **span 属性绕过 `redactValue`**:出站只用 `url.path`,不记 `url.full`/query。

链路上下文走 **W3C `traceparent`**:浏览器半只给发往 `/dsh-invest*` 的同源请求加头
(`src/client/trace-context.ts`,不引 OTel、不碰宿主请求);`ctx.investTrace` 的请求包装
从入站头取父上下文,出站 `fetch` 再把当前 span 的 `traceparent` 写回去。核心路由没有
tracer,但 `user.action` 事件会带上入站 `traceparent`,provider 拿它当 span 的父上下文——
所以核心的关键写操作也接在同一条链上。

上报目的地按**地域/后端**建模(`arms-cn` / `overseas` / `otlp`),核心不读这些名字;
海外待定就是「选了后端但没有端点」——只告警、不上报。加一个云是加一个 `endpoints` 条目,
换协议才需要改 `createExporter`。

参考实现:provider 侧遵循本节 §2 的「调用方拥有通道、批量上报、卸载 shutdown」形状,
实现是独立包 [`dsh-invest-telemetry`](../../packages/dsh-invest-telemetry);它订阅核心事件流,并给 provider 提供 `ctx.investTrace`(包入站路由与出站 fetch)。

## 7 · 隐私与失败

- 键名 `authorization|api[-_]?key|secret|token|password|passphrase|cookie` → `[redacted]`;
  `Bearer/Basic xxx` 与 URL query 里的秘密同样抹掉。
- **永不记录**请求体、响应体、凭据值、`x-dsh-invest-token`。
- 遥测属性只接受标量,且只放低基数事实(`action/venue/ok/code/ms/bytes`);
  **不放**标的代码、账户 id、金额。
  **唯一例外**是 `client.ui.instrument.*`:标的代码(`venue:ticker`)就是「用户浏览了哪些
  标的」的答案本身,只进这一类 UI 事件,不进 `action.run` / `feed.request` 的通用属性。
- 文件不可写 → 只计数 `writeErrors`,内存环继续;OTLP 失败只计数,不打印 endpoint/headers。
- logger 服务缺席/形状不符 → console 后备;`/health.observability.capture` 说 `unavailable`。
- `writeClientLog` 是唯一的例外:它是 HTTP 请求的落盘动作,**失败会抛**(路由折成 500)
  —— 一个说谎的诊断口比没有更糟。

## 8 · 与交易事实的边界

观测层记的是**运行诊断**:动作跑了多久、行情请求打到哪、WS 何时断。
交易事实仍只写 `transaction.csv` / `events.jsonl` / `session.sqlite`。
把成交写进日志文件既不原子,也没有业务消费者 —— 那是两条不同的责任。
