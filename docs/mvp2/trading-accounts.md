# 交易账户：设置里的账户管理

账户不再在交易页创建/编辑。交易页只做 策略、Run 与下单（组合是只读视图，见 [18](../architecture/18-domain-relations.md)）；账户的创建、连接测试、
密钥、限额与移除都在 **设置 → 交易账户**。

## 用户故事

| 故事 | 行为轨迹 | 结果 |
|---|---|---|
| **看账户** | 图表页右上角设置 → 交易账户 | 看到 Paper / Binance 提供商卡片、连接状态、账户行；没有账户时卡片显示未连接 |
| **建 paper** | 只填名称 → id 自动从名称生成 → 创建 | 账户立即出现；交易页的账户下拉可用 |
| **建 testnet/live** | 点 Binance 卡「连接」→ 选 testnet/live → 填 API Key / Secret → 创建 | 必填字段未填时 Connect 禁用；当前出口 IP 自动探测并可复制；账户入库；密钥不入账户文件 |
| **改账户** | 点账户行「编辑账户」→ 弹窗内改名称/模式/执行器/限额 → 留空密钥 → 保存 | 配置更新；弹窗关闭；id 不变；留空的密钥保持原值 |
| **换密钥** | 打开「编辑账户」→ 只填新的 API Key/Secret → 保存 | 下一次下单/探测/对账使用新密钥；出口 IP 仍在弹窗内可复制 |
| **测连接** | 点「测试连接」 | `connected` 才显示成功；`unauthorized/unreachable` 显示具体状态 |
| **移除** | 点「移除账户」→ 再点「确认移除」 | 两步确认；有运行中的 Run 或持仓时拒绝；读不到持仓（如密钥坏了）仍允许移除，但审计记 `unverified`；成功时同时删除该账户密钥 |

## 提供商字段

执行器在 host 侧声明 `credentialFields`：

```ts
credentialFields: [
  { key: 'apiKey', label: 'API Key', required: true },
  { key: 'apiSecret', label: 'API Secret', secret: true, required: true },
]
```

UI 只按这份声明渲染（必填项带 `*`，为空时 Connect 禁用）：

- `secret: true` → `<input type="password">`
- 其它 → 文本
- 未声明 → 不显示密钥区（paper 就是这种）

所以不同市场/提供商可以有不同的字段名（API Key、Secret Key、Passphrase……），
不需要在 UI 里写死 Binance。

`GET /dsh-invest/trading/executors` 返回这些字段（不返回值）；账户读接口从不返回密钥。

## 自动 ID 与 IP 白名单

- 账户 id 从名称自动生成：小写字母、数字、连字符；重名加 `-2`、`-3`；中文等无法转写时回落到执行器名。
- 编辑名称不会改变已有 id，id 在弹窗副标题里可见。
- 打开 Binance 连接/编辑弹窗时自动探测宿主出口 IP，并显示 `Copy IP`；用户把它填进 Binance API Key 的 IP 白名单。

## 密钥怎么存

- 账户配置：`.dsh-invest/accounts.json`
- 密钥：`.dsh-invest/credentials.json`，写入后 `chmod 0600`
- 账户文件、journal、审计、`/trading/state` 都**不含**密钥；凭据更新只审计字段名（`apiKey` 等）
- 移除账户需两步确认；保存失败时编辑弹窗保持打开
- 编辑时密钥输入框始终为空，留空 = 不修改
- 环境变量仍是 fallback：`BINANCE_API_KEY` / `BINANCE_API_SECRET`，或账户里填前缀

威胁模型：这是**本地文件**，不是系统钥匙串。能读工作区文件的人就能读它；UI 上明确提示。
真正需要系统级保护的部署应替换 `SecretStore` 的实现，而不是把密钥塞回账户 JSON。

## 为什么放在设置里

- 账户是长期配置，不是每笔交易的操作；
- 密钥输入不该出现在交易页（旁观者/截图/误触）；
- 设置对话框已有读取失败、保存失败、取消/重试的完整状态机；
- 交易页只保留账户**选择**，职责更清楚。
