# 08 · 配置与凭据

两个不同的问题，别混：

- **配置**（base URL、开不开分钟线、默认市场）→ `providerConfig` 或插件的 `Config` schema。
- **密钥**（API Key、token、私钥）→ 凭据面。**值永远不进配置、日志、界面。**

## 1 · 两条配置路线

| 路线 | 长什么样 | 用在哪 | 先例 |
|---|---|---|---|
| **DSH 插件配置**（`src/config.ts` + schemastery） | `export const Config = Schema.object({ apiKey: Schema.string().role('secret') })`，只出现在宿主插件的配置里 | 值必须在**注册期**就定下来（周期表、端点能力），或部署方级开关 | viben（以及 fmp 的 `intraday`） |
| **providerConfig**（`ctx.invest.provideProviderConfig`） | 一个后端对象，声明字段 + `read()`/`write()`，出现在投资设置页与插件页的行页 | 要显示「已配置 / 掩码」、要按请求解析、要写进官方凭据域；一个包一张或多张卡片 | binance / ccxt / longbridge / fmp / coingecko |

判断：**值只影响注册期**（改完要重载插件才生效）→ 用 `Config`；**要在界面上看到状态、要即时生效**
→ 用 `providerConfig`。两者可以并存：fmp 的 `apiKey` 走 providerConfig，`intraday` 留在 Config。

## 2 · providerConfig

```ts
ctx.effect(() => ctx.invest.provideProviderConfig({
  id: 'acme:main',
  label: { zh: 'Acme', en: 'Acme' },
  plugin: 'dsh-invest-provider-acme',
  fields: [
    { key: 'apiKey',  label: { zh: 'API Key', en: 'API Key' }, kind: 'secret', env: 'ACME_API_KEY' },
    { key: 'baseUrl', label: { zh: '地址', en: 'Base URL' },  kind: 'text', default: 'https://api.example.com' },
    { key: 'intraday', label: { zh: '分钟线', en: 'Intraday' }, kind: 'boolean', default: false },
  ],
  async read() { /* 返回完整值；secret 字段在这里可以是真的 */ },
  async write(values) { /* 写回；返回写后的完整值 */ },
}), 'acme:config');
```

- `kind` 只有五种：`text` / `secret` / `boolean` / `number` / `select`（`shared/provider-config.ts:14`）。
- `env` 是**启动环境里的引用名**，界面据此提示「没保存也能从环境读到」。
- 投影给界面时 `kind: 'secret'` 的字段会从 `values` 里**移除**，只在 `secrets` 里留
  `{ configured, source, masked }`（`host/invest/provider-config-routes.ts:98-113`）。
  **所以你不需要自己做脱敏**，但也别指望界面能看到值。
- `writable: false` 是合法的（只读卡片，比如「只展示环境状态」）。
- 想要自定义面板而不是通用表单：浏览器半 `ctx.invest.providerConfigPanels.register({ id, component })`
  （`shared/provider-config.ts:96-108`）。它拿到的 props 与通用表单是**同一份视图**。

⚠️ **三处坑**：

1. `provideProviderConfig` 在「宿主没装配配置注册表」时**抛错**（其余 seam 成员是降级告警）。
   注册要 try/catch（`packages/dsh-invest/src/host/invest/runtime.ts:733-739`）。
2. `ctx.invest.providerConfigs()` 返回的是**别人的实时后端**（带 `read`/`write`），
   不是脱敏投影。不要用它去读别人的密钥。
3. **同一字段还有 Config 明文逃生口时，`write` 要拒绝并说明原因**，否则用户存下一把永远不生效的
   Key。读也不要只读凭据域：`auth` 的三级来源里有启动环境，漏了它界面就会对「只导出了环境变量」
   的部署谎报「未配置」。fmp / coingecko 的 `host/provider-config.ts` 是这套写法的先例。

## 3 · 密钥的三条路

| 你的场景 | 用什么 |
|---|---|
| 只要**按工作区**把 key 塞进 `history.fetch` | `manifest.requiresApiKey = true`，然后读 `q.credentials['ACME_API_KEY']` |
| 要自己管账户/连接的密钥（执行器、多账户） | `ctx.invest.credentialStore({ scope, fields })` |
| 要直接读写官方凭据域的引用（`xxx_API_KEY`） | `ctx.invest.credentials.resolve/describe/set/unset` |

### 3.1 `q.credentials`

首个参数优先级最高的一条路：manifest 声明 `requiresApiKey: true` 后，宿主按**工作区**把凭据
解出来塞进 `HistoryQuery.credentials`（`shared/invest/manifest.ts:156-161`；
`host/feed/index.ts:1446-1456`）。字段名由**你**决定 —— 宿主只做「查一次」。

⚠️ **只有 `history.fetch` 收得到它**。`catalog` 与湖驱动（`listInstruments`/`fetchBars`）的
契约没有凭据参数，它们只能走 §3.2 / §3.3 或启动环境。这个限制要**写进 README**，
fmp 是这么处理的（`integrations/dsh-invest-provider-fmp/README.md` 的 API Key 段）。

### 3.2 `credentialStore`

```ts
const store = ctx.invest.credentialStore({
  scope: 'dsh-invest-provider-acme',
  fields: [{ key: 'apiKey', env: 'ACME_API_KEY' }, { key: 'secret' }],
});
```

默认实现（`createSeamCredentialStore`，`host/trading/credentials.ts:305-357`）：

1. 按 `<scope>/<目标>` 存一条 `grant` 记录，payload 是 `{ fields }`；
2. 记录里没有的字段用 `env` 引用解析（官方凭据域的 ref → 启动环境）；
3. **写空字符串 = 保留原值**（界面留空就是「不改」）；字段全删时整条记录删掉。

`ProviderCredentials`（同文件 `:52-67`）：`read` / `write` / `remove` / `describe?`。
`read` 不缓存 —— 用户改 Key 后**下一次操作就生效**，不需要重启。

⚠️ 老核心上没有 `credentialStore`，用 `typeof ctx.invest.credentialStore === 'function'` 探测
再往工厂里传（`integrations/dsh-invest-provider-binance/src/index.ts:256-262`）。

### 3.3 `credentials` 接缝

`CredentialSeam`（`host/trading/credentials.ts:95-110`）：`resolve(ref)` / `describe(ref)` /
`set` / `unset` / `readRecord` / `modifyRecord` / `deleteRecord` / `records`。

- `resolve` 是**唯一**能拿到值的口；`describe` **永不返回值**。
- 没有可写服务时 `set` **抛错**，不会假装成功（`host/trading/credentials.ts:208-214`）。
- 官方凭据域的解析顺序（`docs/architecture/17-data-source-plugins.md` §5.2 引上游 README）：
  **启动环境 > 存储文件 > 项目 `.env` > 主目录 `.env`**，其中启动环境那份**只读**。

**别把这条缝当安全边界。** 上游 README 的原话是「同用户的 agent 工具进程能读」，
所以对外只能说「集中存放 + 不进配置/界面/浏览器」，不能说「加密」或「隔离 agent」。

## 4 · secret 的五条禁令

1. 不进 **manifest**（`credential` 只写字段描述，不写值）。
2. 不进 **日志/遥测**（`shared/log.ts` 会抹 `token/apiKey/authorization/secret/password/cookie`
   与 `Bearer xxx`、URL query，但你自己也别主动打）。
3. 不进 **错误消息**（上游的报错体里可能回显 Key —— 折成状态码再抛）。
4. 不进 **界面**（投影已移除 secret 字段；自定义面板也别把值画出来）。
5. 不进 **测试夹具**（夹具里用 `test-key-not-real`，别用真 Key；e2e 用环境变量 + opt-in）。

## 5 · 一个真实的四级解析顺序（照抄这个结构）

fmp 的做法值得抄：一把 Key 有四条来源，**越具体越优先**，每一条都能单独生效：

| 优先级 | 来源 | 取法 |
|---|---|---|
| 1 | 工作区凭据 | `q.credentials['FMP_API_KEY']`（或 `apiKey`） |
| 2 | 插件配置的明文 `apiKey`（`role('secret')`） | `Config` / `providerConfig` |
| 3 | 插件配置的 `apiKeyEnv`（默认 `FMP_API_KEY`） | `ctx.invest.credentials.resolve(ref)` |
| 4 | 启动环境 | `process.env`（**只在上面都读不到时兜底**） |

写成一个 `resolveKey(q)` 纯函数，facets 都调它 —— 不要在三个地方各写一遍。
