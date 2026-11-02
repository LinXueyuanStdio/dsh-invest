# 06 · 独立 provider 插件的目标契约（当前未实现）

> **状态：DRAFT / NOT IMPLEMENTED。**
>
> 现在核心没有 `ctx.investProviders`、`ctx.investFeed` 或任何第三方数据源注册
> 服务；`createVenues` 只从 `BUILTIN_PROVIDERS`/`custom` 设置构造。
> 本文定义“如果要做独立 provider 插件，应该长什么样”，用于：
> ① 指导核心先补扩展点；② 让后续 agent 不要照着不存在的 API 写插件。
>
> 今天要交付一个新市场，可以走
> [`02`](./02-host-feed-venue.md) + [`03`](./03-settings-and-client-wiring.md) 的路线 A，
> 或走已经落地的**窄缝**路线 B：`ctx.investSources.register({ …, venue })`。
>
> **2026-10-20 更新**：`integrations/dsh-invest-provider-tencent-finance` 已用这条窄缝落地
> （host-only venue / `/sources` 投影 / `createVenues` 合并 / HostFeed 缓存签名）。
> 本文 §3 的 `kind` / `freshness` / `credentials` / `limits` / `coverage` 字段、
> per-venue 启停与凭据面**仍然没有实现**。
>
> **2026-11-02 更新**：需要 API_KEY 的源已经有了一条可照抄的落地路径 ——
> `integrations/dsh-invest-provider-fmp`。它没有新增清单字段，而是用配置里
> `role('secret')` 的 `apiKey`（逃生口）+ `role('credential-ref')` 的 `apiKeyEnv`
> （默认 `FMP_API_KEY`）声明凭据，值在**每次请求**经 `ctx.credentials.resolve(ref)`
> 解析、缺席时退回启动环境；Key 只进请求头，不进 URL/日志。
> 设计记录见 `docs/superpowers/specs/2026-10-20-dsh-invest-provider-tencent-finance-design.md`。

## 1. 为什么需要独立插件

- **一个源一个包**：凭据、限速、许可、抓取脆弱性都是“每个源”的属性，不是“每个市场”。
- **不能改核心**：第三方数据源不应要求改 `BUILTIN_FACTORIES` 或发核心版本。
- **失败开放**：源插件缺失/加载失败时，核心仍能画已有的源，不能整页 pending。
- **可卸载**：`ctx.effect`/disposer 必须清掉注册、缓存、定时器。

## 2. 包形状

```text
packages/dsh-invest-provider-<slug>/
├─ package.json
├─ cordis.patch.yml          # 可选；声明 host/client 行
├─ src/
│  ├─ index.ts               # host 半：apply(ctx, config)
│  ├─ client.ts              # 客户端贡献（可选：目录/图标/标签）
│  ├─ descriptor.ts          # 纯数据：venue/coverage/limits/credentials
│  └─ venue.ts               # request/parse 纯函数
├─ tests/
└─ README.md
```

`package.json`：

- `name`: `dsh-invest-provider-<slug>`
- `peerDependencies`: `dsh-invest`（**绝不能**放 `dependencies`，否则会装出第二份核心）
- `dsh.client`：只有需要客户端目录/UI 时才声明
- 构建复用核心的 `esbuild-config`（参考现有子插件）

## 3. 目标 host API（待实现）

建议核心新增一个 host 服务，例如：

```ts
// 目标：@deepseek-ai/dsh / dsh-invest 提供的服务
interface InvestProviderService {
  register(descriptor: ProviderPluginDescriptor): () => void;
  list(): readonly ProviderPluginDescriptor[];
}

interface ProviderPluginDescriptor {
  readonly id: string;                    // <slug>，不能与内置冲突
  readonly label: LocalizedText;
  readonly kind: 'public-endpoint' | 'user-http' | 'user-file' | 'broker';
  readonly freshness: 'realtime' | 'delayed' | 'eod' | 'historical-only';
  readonly credentials: 'none' | 'user-provided';
  readonly limits?: { rps?: number; concurrent?: number };
  readonly venues: readonly ProviderVenue[]; // 一个源可服务多个市场
  readonly coverage: readonly CoverageCell[];
}

interface ProviderVenue {
  readonly venue: string;                 // 市场 id，如 kraken
  readonly provider: string;              // Vela provider 名，通常同 venue
  readonly timeframes: readonly string[];
  readonly maxLimit: number;
  readonly notCoveredStatus: readonly number[];
  request(query: VenueQuery): { url: string; init?: VenueInit };
  parse(payload: unknown): FeedBar[];
}
```

插件：

```ts
export const inject = ['investProviders'];

export function apply(ctx: Ctx, config: Config): void {
  ctx.effect(() => ctx.investProviders.register(descriptor), 'provider-x');
}
```

**核心必须先完成**：

1. `InvestProviderService` 服务与类型；
2. `createVenues(settings)` 合并注册表（内置 + custom + plugins），并处理重复 id；
3. 设置 UI/客户端能列出插件源（label、启停、baseUrl/凭据引用）；
4. 客户端能读 provider 的 ticker 映射/资产类别/目录（或一个 client contribution）；
5. 失败开放：插件注册抛错只少一个源，不阻塞启动；
6. 许可/凭据/限速字段进入 descriptor 并在 UI 说清；
7. 测试：缺失/重复/注册失败/卸载/顺序。

## 4. 客户端贡献（可选）

如果插件要在“添加标的”里提供目录，需要客户端契约：

```ts
interface ProviderClientContribution {
  id: string;
  venue: string;
  assetClass: AssetClass;
  marketType: 'spot' | 'perp' | 'future' | 'option' | 'stock' | 'fx';
  label: LocalizedText;
  /** 异步目录；必须支持查询与分页/限速 */
  search(query: string, signal: AbortSignal): Promise<SymbolCandidate[]>;
  /** ticker/图表 provider 映射 */
  toProviderTicker(base: string): string;
  icon?: string; // 本地资源，不允许 CDN
}
```

约束：

- 目录服务不能在浏览器直接打上游；应经宿主（代理/限速/缓存/凭据）。
- 没有目录的源仍然可以手动输入 `venue:ticker`。
- 资产类别/市场类型必须来自 provider 元数据，不要在 `grouping.ts` 维护第二套。

## 5. 凭据

- descriptor 只声明 `credentials: 'user-provided'`；
- 设置里存**引用名**（`role('credential-ref')`），不存明文；
- 在每次操作解析一次，不缓存值；
- 失败码可读，UI 显示“去配置”，不显示 key；
- 日志/审计不写值；
- 说明“文件权限不能向同一 OS 用户的 agent 隔离机密”。

## 6. 许可与限速

- 公开端点：写清 ToS/来源/限速；默认 `rps`/`concurrent` 保守；
- 需要 key 的源：凭据引用 + 配额错误映射；
- GPL/传染性许可直接拒绝；
- 依赖安装脚本默认不执行；原生模块要进 `pnpm-workspace.yaml` 的 `allowBuilds`；
- SDK 必须允许注入 transport（核心端口），不能自己 import 网络。

## 7. 启用/禁用/卸载

- 设置里禁用 = 从 `createVenues` 消失 + 图表 provider 注销；
- 插件卸载 = disposer 清注册、缓存、定时器、客户端 slot；
- 重复 id = 注册抛错/后到者拒绝，不能静默覆盖内置；
- 插件缺失/加载失败 = 已有源继续工作，状态可诊断。

## 8. 迁移顺序（给核心维护者）

1. 抽 `Venue` 注册表（先内置，行为不变）；
2. 加 `InvestProviderService` + descriptor 类型；
3. `createVenues` 合并插件表；
4. 设置/客户端列出插件；
5. 迁移第一个真实 provider 包；
6. 补失败/卸载/重复/凭据测试；
7. 再让批量 agent 生成新 provider。

在 1–6 完成前，**批量 agent 不得**在插件里 `ctx.get('investProviders')` 或写
`cordis.patch.yml` 假装注册；这会产生“装上了但没数据”的假成功。
