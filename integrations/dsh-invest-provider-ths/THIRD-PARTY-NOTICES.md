# 第三方声明 / Third-Party Notices

本包**不包含**任何第三方代码：

| 角色 | 有没有第三方代码进包 | 说明 |
|---|---|---|
| `lib/index.js` | **没有** | 自包含 ESM；使用 Node.js 标准库及内置 Web API |
| `dsh-invest` | **没有** | 只有 `import type`，构建期被擦除；运行期由宿主提供 |
| 构建期 | 不适用 | `esbuild` / `typescript` / `vitest` 都是 `devDependencies`，不进包 |

## 数据来源

[同花顺 Financial-API](https://github.com/Hithink-Tech-Org/Financial-API) 提供官方接口文档。
本包通过宿主请求 `https://fuyao.aicubes.cn/api/`，使用用户配置的 API Key。
调用权限、额度和数据使用范围由上游账号与服务条款决定。本包不分发官方客户端或凭据。

原有免 Key 数据来自同花顺的 `dq.10jqka.com.cn`、`data.hexin.cn`、
`data.10jqka.com.cn` 和 `zx.10jqka.com.cn`。这些端点的结构与可用性可能改变。
题材与点评由上游提供。交易日休市表复用本仓库 BaoStock 接入的节假日快照。

本包与同花顺没有隶属或合作关系。软件许可证不授予行情、新闻或其他上游数据的再分发权。

## 与核心的许可边界

核心 `dsh-invest` 是 MIT。本包也是 MIT。`dsh-invest` 只作为 `peerDependencies`
被引用，不随本包分发。
