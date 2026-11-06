# dsh-invest-workbench

**开箱装**:一次装好投资内核与全部内置数据源。

```
dsh-invest                 内核(路由 / 数据服务面 / 窗口管理器 / 图表 / 工作台)
├─ dsh-invest-provider-tencent-finance   A 股与指数 K 线
├─ dsh-invest-provider-eastmoney         场内 ETF(目录 + 前复权 K 线)
├─ dsh-invest-provider-sse               上交所 ETF(目录 + 日线)
├─ dsh-invest-provider-szse              深交所 ETF(目录 + 日线)
├─ dsh-invest-provider-fmp               美股 EOD(需 FMP_API_KEY)
├─ dsh-invest-provider-binance           加密现货/永续 + 执行器 + 行情湖
├─ dsh-invest-provider-ccxt              CCXT 全交易所
├─ dsh-invest-provider-coindesk          CoinDesk 通用加密资讯
├─ dsh-invest-provider-theblock          The Block 加密资讯
├─ dsh-invest-provider-coingecko         CoinGecko 币种资料
└─ dsh-invest-provider-longbridge        长桥(行情 + 交易执行器)
```

装它**等价于**把这九个包逐个装上 —— 不是另写一套实现,也不是把它们编译进一个文件。
每个源仍然是它自己那个包:可以单独安装、单独卸载、单独发版。

## 安装

插件页搜 `dsh-invest-workbench`,或:

```bash
dsh plugin --profile web add dsh-invest-workbench
```

本地开发时把 `install_bundle` 的 `target` 指向**本目录**(`apps/dsh-invest-workbench`),
不是仓库根。

## 为什么这里没有 `src/`

DSH 的 bundle 形态允许一个包**只由清单和 patch 组成**:

- `dsh.bundle.patch` 指向 `cordis.patch.yml`,里面每条 `insert` 行的 `name` 是**另一个包名**;
- 那些包写在 `dependencies` 里 —— 装 bundle 时一并装上;
- profile 解析会把**被选中 bundle 的依赖闭包**交给 Loader(不是只看 `node_modules` 顶层),
  所以这些行名在 pnpm 的 isolated linker 下也解析得到;
- 插件页把这份 patch 的每一行显示成该 bundle 的组件。

参照实现见 `references/deepseek-harness` 的 `packages/bundle/web-app`(依赖上百个包,零行胶水)
与 `packages/experimental/plugin-market-bundle`(依赖两个包)。**这就是"一个插件包含多个组件"
在 DSH 里的形状**,不需要打包成一个 JS 文件 —— 真那么做反而会丢两样东西:
每个组件自己的 `dsh.client` 半,以及"单独卸载一个源"的能力。

## 改这个包时的三条约束

1. **这里不放任何 provider 实现。** 实现永远在 `integrations/dsh-invest-provider-*`。
   这个包一旦出现 `src/`,组件就不再能单独发布,而"加一个源 = 加一个包"那条约定也就作废了。
2. **增删一行必须同步 `dependencies`,反之亦然。** 两处不一致的现象是静默的:
   少一行 = 装了但没有这个市场;少一条依赖 = 行名解析不到,该行不挂载,同样不报错。
   `scripts/verify.mjs` 拿两边的集合做双向比对,并把「磁盘上有、这里没有」的 provider 判成失败。
3. **发布顺序:先组件,后 workbench。** `workspace:^` 在 `pnpm publish` 时会被改写成
   `^0.1.0` 这样的真实范围;如果 registry 上还没有对应版本的 provider,用户装 workbench
   会直接装不上。顺序不用记 —— 根目录的 `pnpm run release:order` 从安装边算出来,
   workbench 必然排在九个组件之后(它同时跑在 `check:all` 里)。当前九个组件里只有
   `dsh-invest` 已发布。

## 和"已经单独装了核心"的关系

不会双重挂载。Loader 的 entry tree 按 `id` 建表,**同 id 后写赢**;两层写的是同一个包名,
所以谁赢都一样。已经装过 `dsh-invest` 或某个 provider 的用户再装 workbench 是无害的。

## 验证

```bash
pnpm --filter dsh-invest-workbench run verify     # 清单 / 行 ↔ 依赖 / 打包内容 / 展示元数据
```

这个包没有 `tests/`,也没有 E2E:它没有行为可测,能错的只有清单。真正的端到端验收是
装进一个 profile 后看合成结果 —— 九行都在、且没有重复:

```bash
dsh --profile web --dump-config | grep -E '^\s*- id: dsh-invest'
```

## License

MIT。
