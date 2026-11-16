# 20 · 日志与遥测

> 目标不是「多打几行日志」,而是**页面与宿主出问题时,不用抓包也能回答「刚才怎么了」**。
> 本节只记别处没有承载的决定:复用了宿主的哪一面、数据落在哪、哪些东西永远不记。

## 1 · 三层,各管一件事

| 层 | 是什么 | 谁消费 |
|---|---|---|
| **logger** | 宿主 cordis 内建的 `ctx.logger`;本插件只做形状探测 + console 后备 | 人、agent 读文件 |
| **遥测事件** | 结构化、低基数的运行事实(`action.run` / `feed.request` / `client.ws.*`) | 机器读、`/telemetry` |
| **读取面** | `GET /dsh-invest/telemetry` + `$DSH_HOME/invest/logs/*.jsonl` | 用户、CLI、agent |

**不是**交易审计。`run.log` / `events.jsonl` / `audit.jsonl` 仍是领域记录的权威,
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
                              └─ <workspace>/.dsh-invest/client.log + host 内存环
```

## 4 · 文件与保留

| 文件 | 写者 | 上限 | 备注 |
|---|---|---|---|
| `$DSH_HOME/invest/logs/host-<pid>.jsonl` | host exporter | 8 MiB,轮转 `.1` | 进程级;一行一条 JSON |
| `$DSH_HOME/invest/logs/telemetry-<pid>.jsonl` | `telemetry.event` | 8 MiB,轮转 `.1` | 与日志同一目录,便于一起打包 |
| `<workspace>/.dsh-invest/client.log` | `/client-log` 路由 | 5 MiB,轮转 `.1` | 按会话解析工作区;旧 `{at,event,...}` 行仍可读 |

都是**可删的诊断**:不参与恢复,不进 storage domain,不需要迁移。
`apply` 在 `VITEST === 'true'` 时不落盘,避免测试写真实 `~/.dsh`。

## 5 · 配置(部署方,不是用户偏好)

`Config` 里三个**非 volatile** 字段。宿主的 Config-form 只渲染 volatile 字段,
所以它们不出现在 Plugins 表单里,只能从 `cordis.yml` 配置:

| 字段 | 取值 | 默认 | 含义 |
|---|---|---|---|
| `logLevel` | `off` / `error` / `warn` / `info` / `debug` | `info` | 落盘与内存环的级别门;`off` 不注册 exporter。浏览器**显式** `reportToHost` 不受它影响 |
| `telemetry` | `off` / `local` / `otlp` | `local` | `otlp` = 本地 + 可选 OTLP;没有 `ctx.otel` 时自动降级为本地 |
| `otlpEndpoint` | http(s) URL | `''` | `otlp` 模式必填;URL 里不许带凭据 |

OTLP 额外请求头走环境变量 `DSH_INVEST_OTLP_HEADERS`(JSON 对象),**不进 profile
明文文件**,也永不写日志。

## 6 · `ctx.investTelemetry`(子插件消费面)

```ts
interface InvestTelemetryFace {
  logger(namespace?: string): InvestLogger      // 名字加 dsh-invest/ 前缀
  event(name: string, fields?: TelemetryFields, level?: LogLevel): void
  snapshot(limit?: number): TelemetrySnapshot
  flush(): Promise<void>
}
```

- 窄面:没有 attach/dispose、没有文件路径写操作;生命周期归核心 `apply`。
- 子插件用 `ctx.inject(['investTelemetry'], …)` 消费;核心缺席时只少一条能力。
- **子插件不 value-import 核心的 logger 实现**:日志直接用环境里的 `ctx.logger`,
  事件才消费这个服务。这是「子插件只 import type」铁律的延续。

## 7 · 隐私与失败

- 键名 `authorization|api[-_]?key|secret|token|password|passphrase|cookie` → `[redacted]`;
  `Bearer/Basic xxx` 与 URL query 里的秘密同样抹掉。
- **永不记录**请求体、响应体、凭据值、`x-dsh-invest-token`。
- 遥测属性只接受标量,且只放低基数事实(`action/venue/ok/code/ms/bytes`);
  **不放**标的代码、账户 id、金额。
- 文件不可写 → 只计数 `writeErrors`,内存环继续;OTLP 失败只计数,不打印 endpoint/headers。
- logger 服务缺席/形状不符 → console 后备;`/health.observability.capture` 说 `unavailable`。
- `writeClientLog` 是唯一的例外:它是 HTTP 请求的落盘动作,**失败会抛**(路由折成 500)
  —— 一个说谎的诊断口比没有更糟。

## 8 · 与交易审计的边界

观测层记的是**运行诊断**:动作跑了多久、行情请求打到哪、WS 何时断。
交易事实仍只写 `transaction.csv` / `events.jsonl` / `audit.jsonl`。
把成交写进日志文件既不原子,也没有业务消费者 —— 那是两条不同的责任。
