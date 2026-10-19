# 03 · 设置与图表接线：让新市场“能被选中、能切图”

> 数据层只让 `/dsh-invest/data/:venue/bars` 能返回 K 线；这一页让用户能在设置里
> 看到它、在图表里用 `.HOST` 选中它。
>
> 入口：`shared/settings.ts`、`client/chart/vela-controller.ts`、
> `client/components/chart-page.tsx`。

## 1. 设置模型：三组 provider 不要混

文件：`packages/dsh-invest/src/shared/settings.ts`

| 组 | 类型 | 含义 | 新市场通常要不要加 |
|---|---|---|---|
| `builtins` | `BuiltinProviderSettings[]` | 宿主内置数据源（Binance/Coinbase/Hyperliquid），走 `.HOST` | **要**（如果是路线 A） |
| `custom` | `CustomProviderSettings[]` | 用户自己填 URL 模板的通用 HTTP 源 | 不要（除非市场是用户自定义） |
| `direct` | `DirectProviderSettings[]` | 浏览器直连 Vela 内置 provider，标的不带 `.HOST` | 不要，除非 Vela 自带该 provider |

新增内置市场：

```ts
export const BUILTIN_PROVIDERS = [
  // ...
  { id: 'kraken', label: 'Kraken', baseUrl: 'https://api.kraken.com' },
];
```

`id` 是唯一事实源，同时用于：

- 设置里的 provider id；
- `/dsh-invest/data/:venue/bars` 的 `:venue`；
- 文档标的 `KRAKEN.HOST:BTCUSD` 的前半段；
- 自选 `kraken:BTCUSD` 的 venue 段；
- Vela provider `kraken.host` 的前半段。

不要给新市场起一个包含 `.`/`:`/大写的 id；`CUSTOM_ID` 规则（小写开头、
`[a-z0-9_-]{0,23}`）是自定义源的约束，内置 id 也建议遵守。

### 默认值与归一化

`DEFAULT_SETTINGS.builtins` 由 `BUILTIN_PROVIDERS.map(...)` 生成，默认全部启用。
`normalizeSettings(raw)` 会：

- 按预设顺序重建 builtins；
- 缺失/坏字段退回预设；
- 保留用户改过的 `baseUrl`/`label`/`enabled`/`proxy`；
- 丢弃重复 id。

新增市场后必须补 `tests/shared/settings.spec.ts` 的默认数量/顺序/归一化断言。
**不要**为了新市场改 `activeProvider` 的默认值（否则所有现有用户的默认源被切走）。

## 2. 图表接线：三个 `.HOST` 注册点

文件：`packages/dsh-invest/src/client/chart/vela-controller.ts`

### 2.1 `hostProviders`

```ts
export const hostProviders: Record<HostVenue, HostProvider> = {
  binance: hostProviderFor('binance'),
  coinbase: hostProviderFor('coinbase'),
  hyperliquid: hostProviderFor('hyperliquid'),
  kraken: hostProviderFor('kraken'), // 新增
};
```

`HostVenue` 是内置 venue 的联合类型（同文件/类型定义）。新增市场要加入：

- `HostVenue` 类型；
- `hostProviders` 映射；
- 如果有默认 ticker 映射/`lastAsOf` 需求，检查相关函数。

### 2.2 `createVelaProviders`

```ts
const providers = {
  binance: () => new BinanceProvider(),
  // ...
  'binance.host': () => hostProviders.binance,
  // ...
  'kraken.host': () => hostProviders.kraken,
};
```

注册名规则：

- **小写** venue + `.host`；Vela 的 provider 段大小写不敏感，但内部保持一致。
- 浏览器直连（如果 Vela 自带）用不带 `.HOST` 的名字；不要与宿主注册冲突。
- `providerIdsOf(settings)` 会把启用的 builtins/custom 传给
  `createVelaProviders`，动态补 `.host`；内置三个已经存在时不会覆盖唯一实例。
  新内置源请显式加入表，而不是只依赖动态循环（避免重复实例/类型遗漏）。

### 2.3 `tickerForProvider`（关键）

文件：`client/components/chart-page.tsx`

不同交易所的 ticker 写法不同：

| provider | 默认 ticker 规则 | 例子 |
|---|---|---|
| binance | `<BASE>USDT` | BTCUSDT |
| coinbase | `<BASE>-USD` | BTC-USD |
| hyperliquid | `<BASE>` | BTC |
| kraken | 需要显式映射表 | BTC→XBTUSD（示例，务必核实） |

`tickerForProvider(base, providerId, current)` 决定“用户在图表里搜索/切换时，把
基础币种映射成什么”。新增市场如果 ticker 规则不同，**必须改这里**，并补测试：
`tests/client/chart/mount.spec.tsx` 或 `chart-page` 相关。

不要从自选 `venue:ticker` 直接猜图表 ticker；反过来也不要。

### 2.4 文档默认值 / 恢复

`shared/document.ts` 的 `DEFAULT_CHART_DOCUMENT` 目前是 `BINANCE.HOST:BTCUSDT`。
新增市场**不要改默认文档**；让用户从设置里选。若产品要求默认新市场，需要单独
迁移/设置项，不能悄悄改默认值。

## 3. 设置界面

文件：`client/components/preferences-dialog.tsx`

内置 provider 行由 `draft.builtins` 渲染；新增 `BUILTIN_PROVIDERS` 后通常自动出现：

- 开关（enabled）
- 名称/标签
- baseUrl（必须 http/https）
- 该源自己的代理（global/none/custom）
- “设为当前”按钮（写 `activeProvider`）

新增市场不需要改 UI 组件，但要验证：

- 设置行没有溢出/错位（长 label/baseUrl）；
- 保存后 `activeProvider` 正确；
- 禁用后图表 provider 列表不含 `.host`；
- 代理选择按 provider 生效（`providerProxyOf`）。

如果新市场需要额外字段（如 API key、市场代码、合约类型），先走
[`06-provider-plugin-contract.md`](./06-provider-plugin-contract.md) 的凭据/配置设计，
不要在 preferences 里直接加明文密码输入框。

## 4. 图表打开/切换链路

1. `chart-page` 读设置 → `providerIdsOf` → `controller.ensureProviders`。
2. `createVelaProviders` 注册 `venue.host`。
3. 文档里的 `VENUE.HOST:TICKER` → Vela 解析 provider/ticker。
4. HostProvider 调 `/dsh-invest/data/:venue/bars`。
5. 状态行显示 `asOf`/stale；数据源文案读设置 `activeProvider`。

新增市场要验证第 2、3 步的映射；如果 provider 名包含 `-`（如
`binance-testnet`），`.HOST` 注册名、文档标的、路由 venue 必须完全一致。

## 5. 测试与验收

| 测试 | 断言 |
|---|---|
| `tests/shared/settings.spec.ts` | 新预设默认启用；normalize 保留/覆盖；exact builtins 列表 |
| `tests/client/chart/mount.spec.tsx` | `createVelaProviders` 含 `kraken.host`；`tickerForProvider` 映射；`.HOST` 解析 |
| `tests/client/chart/page.spec.tsx` | 设置加载后 provider 注册；activeProvider 显示；切图保存 |
| `tests/client/apply.spec.tsx` | 设置卡片/默认值无回归 |
| e2e | 设置 → 新源 → 图表加载真实 K 线（见 07） |

## 6. 检查清单

- [ ] `BUILTIN_PROVIDERS` 增加一项，id 与 venue/provider 一致
- [ ] `DEFAULT_SETTINGS` 自动包含；未改默认 activeProvider
- [ ] `HostVenue`/`hostProviders`/`createVelaProviders` 补齐
- [ ] `tickerForProvider` 有映射；测试覆盖
- [ ] `.HOST` 文档标的、路由 venue、自选 venue 三处一致
- [ ] 设置页可开关/改 baseUrl/代理/设为当前
- [ ] 禁用后图表不注册该 `.host`，路由也不返回该 venue
- [ ] 相关单测/e2e 绿
