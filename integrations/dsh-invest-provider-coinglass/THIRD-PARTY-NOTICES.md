# 第三方声明 / Third-Party Notices

本包**不包含**任何第三方代码：

| 角色 | 有没有第三方代码进包 | 说明 |
|---|---|---|
| `lib/index.js` | **没有** | 自包含 ESM；只用标准库的 `URL` / `URLSearchParams` 拼查询串 |
| `dsh-invest` | **没有** | 只有 `import type`，构建期被擦除；运行期由宿主提供 |
| 构建期 | 不适用 | `esbuild` / `typescript` / `vitest` 都是 `devDependencies`，不进包 |

## 数据来源

数据来自 CoinGlass 的官方 API v4：`https://open-api-v4.coinglass.com`，文档在
<https://docs.coinglass.com>。

CoinGlass 聚合自多家加密交易所；聚合字段与 CoinGlass 自算的指标（清算聚合、按币
的未平仓合约、加权资金费率、ETF 流量）按 CoinGlass 的口径发布。使用或展示这些数据
必须带署名 **“Data Source: CoinGlass”**（或 “Powered by CoinGlass”）。

CoinGlass API Terms of Use（<https://www.coinglass.com/api-terms>）的主要约束：

- 数据只能作为你自己应用内的**辅助组件**，不能成为核心价值或主要服务；
- 未经书面同意不得再分发、出售、代理转发或批量建库；
- 不得向第三方共享 API Key；
- 展示或使用时必须署名并尽量附上官网链接。

本包不代管或共享 API Key：每个用户填入自己的 Key，由本机直连 CoinGlass。个人档套餐
只允许个人使用；商业用途需按 CoinGlass 的 Enterprise 条款取得授权。使用前请阅读上述
条款。本包与 CoinGlass 没有隶属或合作关系，也不代表其认可本项目。

## 与核心的许可边界

核心 `dsh-invest` 是 MIT。本包也是 MIT；`dsh-invest` 只作为 `peerDependencies` 引用，
不随本包分发。
