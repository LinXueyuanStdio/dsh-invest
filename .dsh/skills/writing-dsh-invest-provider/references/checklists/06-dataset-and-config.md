# 06 · dataset / 配置 / 凭据

适用：榜单、资金流、任意 JSON 数据面；要用户填 API Key；要出配置卡片。

先读 [`../07-dataset.md`](../07-dataset.md) 与 [`../08-config-credentials.md`](../08-config-credentials.md)。

---

## 1 · dataset

- [ ] **P0** `id` 匹配 `<plugin>:<local>`（两段都小写）；同 id 不重复注册。
- [ ] **P0** `read(ctx)` 返回**一份完整载荷**（JSON 可序列化）；`asOf` 由核心盖，不用自己塞。
- [ ] **P0** 被限流给 `rate-limited`，不是 `upstream-error`。
- [ ] **P0** 与 venue **分开注册**（独立的 `ctx.effect`），一块坏了另一块还在。
- [ ] **P1** 载荷 ≤ 512 KB（`maxBytes` 可调）；参数规范化后 ≤ 2 KB、嵌套 ≤ 8 层。
- [ ] **P1** 轮询地板 5000 ms（`control: true` 才是 0）。
- [ ] **P1** 实现了 `subscribe` 就用 `ctx.minIntervalMs`（已取过地板），并响应 `ctx.signal`。
- [ ] **P1** 页面只走 `data.subscribe`（没有 `read`）；`features.includes('datasets')` 探测。
- [ ] **P1** 帧上的 `stale` 要说真话：旧数据不许显示成新数据。

**回归**：一条「同 id 二次注册抛错」；一条「超限载荷失败而不是截断」；
一条「429 → `rate-limited`」。

## 2 · 配置

### 2.1 DSH 插件配置（`src/config.ts`）

- [ ] **P0** 每个字段 `.volatile().loose()`（在线改不重挂、过期值降级为默认）。
- [ ] **P0** 读 volatile 字段要 `get()`（直接读会得到 `{}`，`loose()` 又把它降级成默认）。
- [ ] **P1** 密钥用 `Schema.string().role('secret')`。

### 2.2 providerConfig（投资设置页的卡片）

- [ ] **P0** `kind` 只有 `text/secret/boolean/number/select` 五种。
- [ ] **P0** secret 字段不进 `values`（投影会自动移除，不用你自己脱敏，也别指望界面能看到值）。
- [ ] **P0** `read()`/`write()` 是**你自己的**存储；别去读别人。
- [ ] **P1** 注册包在 try/catch 里：没有配置注册表的宿主上 `provideProviderConfig` **会抛**。
- [ ] **P1** `writable: false` 是合法的（只读卡片）。

**回归**：一条「write 之后 read 回来是新值」；一条「secret 不出现在投影的 values 里」。

## 3 · 凭据

- [ ] **P0** 选对路：只要按工作区注入 → `requiresApiKey` + `q.credentials`；
  自己管账户/连接 → `credentialStore`；只读写官方引用 → `ctx.invest.credentials`。
- [ ] **P0** 知道 `q.credentials` **只到 `history.fetch`**；catalog 与湖驱动拿不到（写进 README）。
- [ ] **P0** 四级优先级写成**一个** `resolveKey(q)` 纯函数，不要散在三个切面里。
- [ ] **P0** 值不进 manifest / 日志 / 错误消息 / 界面 / 测试夹具。
- [ ] **P1** 错误消息里回显上游报错体之前先抹掉可能包含的 Key。
- [ ] **P1** 测试夹具用 `test-key-not-real`。

**回归**：一条「q.credentials 优先于配置」；一条「全都没有时给出可读失败说明」；
一条「日志里不出现 Key」（拿注入了 `warn` 端口的假 logger 收一遍）。

## 4 · 症状速查

| 症状 | 先查 |
|---|---|
| 榜单卡片不刷新 | `/health` 的 `datasets`；`minIntervalMs` 被抬到 5000 |
| `provideDataset` 抛 | id 形状 / 同 id 已注册 |
| 页面没数据但 HTTP 能读 | 页面只走 WS 订阅；`features.includes('datasets')` |
| 配置卡片不出来 | 没注册表时 `provideProviderConfig` 抛错（要 try/catch） |
| 填了 Key 还是 401 | 四级优先级；catalog/湖驱动拿不到 `q.credentials` |
| 保存后值没了 | 空字符串 = 保留原值；清空要用 `remove` |
