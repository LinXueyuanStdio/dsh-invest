# 交易账户：按交易所 Key 派生

账户不再按「现货 / 合约」手工创建。**一把 API Key 是一项连接**：探针发现它能做什么，
再据此自动生成账户卡与数据源卡。交易页只做 策略、Run 与下单（组合是只读视图，见
[18](../architecture/18-domain-relations.md)）。

## 用户故事

| 故事 | 行为轨迹 | 结果 |
|---|---|---|
| **看账户** | 图表页右上角设置 → 交易所 | 看到已连接的 Key；没有时是一句「还没有连接」与添加表单 |
| **添加 Key** | 填 Binance API Key / Secret → 选 live/testnet →「探针并连接」 | 探针现货行情、合约行情、现货账户、合约账户四项能力；只有可用的能力生成卡片 |
| **看能力** | 连接卡的「四项能力」 | 每项显示可用/不可用/只读；失败项带交易所原话（提现权限不是能力，不显示） |
| **改 Key / 改代理** | 移除整个连接后重新添加 | 账户卡与数据源卡是派生视图，**不能**单独改；这是它与 Key 能力保持一致的前提 |
| **重新探针** | 连接卡「重新探测」 | 更新能力与账户状态；已生成的卡不因一次端点失败而消失 |
| **移除连接** | 两步确认 | 连同派生账户、数据源、密钥一起删除；有运行中的 Run 或持仓时拒绝 |
| **建 paper** | 设置 → 交易账户 → Paper 卡「连接」 | 只填名称与起始现金；不需要密钥 |
| **测连接** | 账户卡「测试连接」 | `connected`/`read-only` 都算连上；`unauthorized/unreachable` 才失败。**没有「降级」**：Key 还能提现与交易无关 |

## 探针与卡片

```
API Key
  ├─ spot-data       → 数据源卡 binance_spot_<connection>  (baseUrl data-api)
  ├─ futures-data    → 数据源卡 binance_perp_<connection>  (baseUrl fapi)
  ├─ spot-account    → 账户卡  <connection>-spot           (executorId binance)
  └─ futures-account → 账户卡  <connection>-perp           (executorId binancefutures)
```

- 行情端点是公开的；账户端点是签名私有的。只看行情的 Key **允许连接**：数据能力
  可用就保存连接，只生成数据源卡、不生成账户卡，状态显示「仅行情」。
- 只有现货权限的 Key 只得到现货账户卡；合约账户无权不会拖垮现货卡。
- 四项能力全不可用时才判定探针失败，不落任何配置。
- 数据源 id 不能带连字符：Vela 的 provider 段只认 `[A-Za-z0-9_.]`。
- 上面的四项是**内置 Binance 适配器**的能力，不是核心写死的枚举。
- 账户卡的 `connectionId` 就是「受管」标记：界面隐藏编辑/删除，只保留测试连接。
- 新加 Key 只会新增数据源卡，不会改变任何图表的取数端点（没有全局「当前源」）。

## 插件交易所：`ctx.investExchanges`

核心只内置 Binance；其他交易所由应用层插件注册适配器。注册表提供 `register` /
`get` / `list` / `descriptors` / `venueFor`，类型从 `dsh-invest` 的 host 半导出
（`ExchangeAdapter` / `InvestExchanges` / `ExchangeProbeInput` 等）。

```ts
ctx.inject(['investExchanges'], (injected) => {
  const registry = injected.get('investExchanges') as InvestExchanges;
  const dispose = registry.register({
    id: 'okx',
    label: 'OKX',
    modes: ['live'],
    executorIds: ['okx'],                 // 交易账户页据此隐藏手工连接
    credentialFields: [
      { key: 'apiKey', label: 'API Key', required: true },
      { key: 'apiSecret', label: 'Secret', secret: true, required: true },
      { key: 'passphrase', label: 'Passphrase', secret: true },
    ],
    capabilities: [
      { id: 'spot-data', label: 'Spot data', kind: 'data', market: 'spot' },
      { id: 'spot-account', label: 'Spot account', kind: 'account', market: 'spot' },
    ],
    async probe(input) { /* 用 input.fetch 发请求，把结论折进 capability */ },
    cards(input) { /* 能力 → { accounts, sources } */ },
    venue(source) { /* 派生数据源 → HostFeed 的 Venue */ },
  });
  return () => dispose();
});
```

约束：

- `id` 只含 `[a-z0-9_-]`；`executorIds` 不能为空；能力 id/市场在注册时校验。
- `probe` 不要把网络错误抛出去——折进 `{ available:false, state:'unreachable', message }`，
  设置页才能逐项显示。服务层会对 `unreachable` 自动重试一次。
- `cards` 必须是纯函数；它拿到的是合并过目录字段的能力结果。
- `venue` 返回的 `id` 必须是 `source.id`（每条派生源是独立 venue）。
- 适配器被卸载后旧连接仍保留（能力/卡片已落盘）；「重新探测」会报
  `exchange-unavailable`，而不是悄悄删除用户配置。

## 代理

- 全局代理作用于**所有 Host 出站**：行情、交易所探针、下单、出口 IP 探测、更新检查。
- 每个交易所连接可以覆盖为「跟随全局 / 不使用 / 专用代理」；账户请求按
  `account.connectionId` 找到连接的代理。
- 设置 → 代理页的「测试代理」会真的走一遍 `CONNECT → TLS → HTTP`，并显示延迟；
  它测的是**请求体里的草稿**，不会先落盘再测。
- 只支持 `http://` 代理。填了 `socks5://` 会回退直连并告警，而不是静默改道。

## 密钥怎么存

- 设置：`.dsh/invest/settings.json`（连接元数据、能力、派生卡）
- 账户配置：`.dsh/invest/accounts.json`
- 密钥：由执行器/适配器自己写入 DSH 官方凭据域（默认 `~/.dsh/.credentials.yaml`，`0600`）；核心不保存密钥
  - 账户密钥按账户 id 存；
  - 交易所连接密钥按 `exchange:<connectionId>` 存，用于重新探针。
- 账户文件、数据源卡、journal、审计、`/trading/state` 都**不含**密钥；凭据更新只
  审计字段名。
- 环境变量仍是 fallback：`BINANCE_API_KEY` / `BINANCE_API_SECRET`。

威胁模型：这是**本地文件**，不是系统钥匙串。能读工作区文件的人就能读它；UI 明确
提示。真正需要系统级保护的部署应替换 `SecretStore` 的实现。

## 为什么放在设置里

- 账户是长期配置，不是每笔交易的操作；
- 密钥输入不该出现在交易页（旁观者/截图/误触）；
- 设置对话框已有读取失败、保存失败、取消/重试的完整状态机；
- 交易页只保留账户**选择**，职责更清楚。
