<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/packages/dsh-invest-pine/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-pine</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-pine"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-pine?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest-pine/LICENSE"><img alt="AGPL-3.0-only license" src="https://img.shields.io/badge/license-AGPL--3.0--only-2f6f4f.svg"></a>
</p>

本包是 **AGPL-3.0-only**,与 MIT 许可的核心 `dsh-invest` **分开分发**。装它等于把 Pine 引擎带进你的 profile;不装它,核心照常工作,只是清单里没有 `pine`。

插件在核心的 `investScriptEngines` 服务上注册 Pine 语言。核心和插件共享类型，核心不打包 PineTS。

| 入口 | 执行方式 |
|---|---|
| host | PineTS 负责声明、编译、计算和策略账本。宿主为每个执行会话提供行情与参数 |
| client | 直接实现 Vela 的 `ScriptingEngine`。优先使用 Worker，环境不支持时使用主线程。编辑器从已上图的句柄读取结果 |

## 安装

```bash
pnpm add dsh-invest-pine
```

然后把下面的 patch 插进 profile(包内 `cordis.patch.yml` 就是它,`dsh.bundle.patch` 已声明):

```yaml
- insert:
    - id: dsh-invest-pine
      name: dsh-invest-pine
```

`pinets` 是 **运行期依赖**:profile 安装本包时一并装上,host 半在运行时从 profile 解析它。
DSH 的 profile 不自动安装 peer,所以它不能写成 peer dependency。
浏览器半把 `pinets` 打进 `lib/client.js` —— DSH 的浏览器模块表解析不到它(见
`THIRD-PARTY-NOTICES.md`)。

## 运行脚本

提交带 `indicator()` 或 `strategy()` 声明的完整源码。宿主复用 PineTS 的编译结果，每个会话独立持有历史、变量和策略账本。脚本引用的外部库需要能解析的源代码，当前部署没有自动下载入口。

```ts
const prepared = await engine.prepare(source, { inputs, props });
const session = await engine.execute({ prepared, market, bars, mode: 'live' });
try {
  await session.notifyBars([bar]);
  const result = session.snapshot({ fields: ['plots', 'alerts'], last: 2 });
} finally {
  session.stop();
}
```

- `market` 提供标的、周期、最小价格变动、时区和交易时段。K 线时间为 epoch 毫秒。回测目录的 `spec.series` 可指定 `venue`、`ticker`、`market`、`timeframe` 和 `session`。
- `chart.run_script` 默认返回输出摘要和警告。用 `names` 选择输出，用 `last` 指定尾部长度，用 `include` 请求 `variables`、`drawings`、`alerts`、`broker` 或 `strategy`。布尔值保留原值，缺失点表示为 `null`。
- `market.pine` 必须显式绑定输出。例如 `{"kind":"shape","name":"Buy","event":"buy"}` 或 `{"kind":"plot","name":"signal","interpretation":"position"}`。命名告警绑定 `alertcondition` 的标题，无名绑定订阅整个告警流。策略可绑定入场、离场或仓位变化。缺少有效绑定时须重新绑定。
- 盯盘从最近 300 根 K 线预热，之后按收盘推进。脚本换版或重启会重新预热。PineTS 0.13 的二级行情增量计算可能错位，实际请求二级行情的会话按累计历史回放。缺少二级行情会阻止回测和信号。
- `request.footprint()` 从 provider 的有方向逐笔成交按价位累加买卖量，POC、价值区和不平衡由 PineTS 计算。实时缓存有长度限制，不能保证提供历史成交。图表对缺失区间显示 `na`，宿主在所需区间缺少逐笔时报告 `data-unavailable`，不会用盘口或 OHLCV 推算。

## 开发

```bash
pnpm --filter dsh-invest-pine test       # vitest,import src/**
pnpm --filter dsh-invest-pine build      # lib/index.js + lib/client.js
pnpm --filter dsh-invest-pine check:all  # build → typecheck → test
```

## 许可证

- 本包:AGPL-3.0-only,全文见 [`LICENSE`](./LICENSE)。
- 核心 `dsh-invest`:MIT,与本包**分开分发**;本包只 `import type` 它的类型,不在值层面依赖它。
- 打包的第三方(`pinets`、`@luxalgo/vela-pinets`、`@luxalgo/vela/plugin`):见
  [`THIRD-PARTY-NOTICES.md`](./THIRD-PARTY-NOTICES.md)。
