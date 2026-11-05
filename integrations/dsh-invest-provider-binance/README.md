# dsh-invest-provider-binance

DSH 应用插件:把 **Binance** 接入 [`dsh-invest`](../../packages/dsh-invest) 的微内核。

它是 [D-18 / 微内核拆分](../../docs/architecture/17-data-source-plugins.md) 的第一个落地:
核心只保留契约与空注册表,交易所实现全部在这里。

## 注册的四个面

| 服务 | 内容 |
| --- | --- |
| `investSources` | `binance`(现货)、`binancefutures`(USDⓈ-M 永续)、`binance-testnet` 的公开 K 线 venue + WebSocket 推送描述 |
| `investExecutors` | `binance` / `binancefutures` 交易执行器(按工作区拿代理出站面) |
| `investExchanges` | `binance` 交易所适配器:API Key → 账户卡 / 数据源卡 |
| `investLakeVenues` | `binance:usdm` 行情湖驱动(历史 K 线采集) |

本包**只有 host 半**:图表数据经宿主 `/data/:venue/*`，浏览器不再直连交易所
（浏览器直连的 `BinanceProvider` 已退役，见 02 §数据源插件）。

缺了这个包,界面上的表现是:图表里没有 `BINANCE.HOST`,交易账户页没有 Binance
连接卡,行情湖里没有这一格 —— 核心本身不会因此报错。

## 安装

```bash
pnpm add dsh-invest-provider-binance
```

宿主 loader 读 `dsh.bundle.patch`,把 `cordis.patch.yml` 里的
`dsh-invest-provider-binance` 插进 profile:

```yaml
- id: dsh-invest-provider-binance
  name: dsh-invest-provider-binance
```

## 边界

- **零运行期依赖**:产物只有 `lib/index.js`,不 import 核心(只 `import type`)。
- **不持有凭据**:API Key/Secret 由宿主凭据面持有,执行器按账户引用解析。
- **没有自己的界面**:不注册浏览器席位;左侧栏/图表/账户界面由核心按 `/sources`、
  `/exchanges` 的投影渲染。本包不注册图表 provider —— 图表侧一律走宿主路由。

## 开发

```bash
pnpm --filter dsh-invest-provider-binance test        # vitest，import src/**
pnpm --filter dsh-invest-provider-binance build       # lib/index.js
pnpm --filter dsh-invest-provider-binance check:all   # build → typecheck → verify:pack → test
```

测试不需要先构建:用例 import `src/**`。`verify:pack` 用 `pnpm pack --dry-run`
检查 tarball —— 用户装到的是那个包,`files` 写错时构建全绿也照样「什么都没发生」。

## License

MIT
