# 第三方声明 / Third-Party Notices

本包通过运行期依赖 `dsh-invest-shared` 读取工作簿。SheetJS 的许可声明随该共享包发布。

| 角色 | 有没有第三方代码进包 | 说明 |
|---|---|---|
| `lib/index.js` | **没有** | 工作簿解析外置；`dsh-invest` 只有 `import type`，构建期被擦除 |
| 构建期 | 不适用 | `esbuild` 是 `devDependencies`，只在构建时跑 |

## 数据来源

数据来自深圳证券交易所的公开端点：

- `www.szse.cn/api/report/ShowReport/data`（`CATALOGID=1945`，ETF 列表）
- `www.szse.cn/api/report/ShowReport`（`CATALOGID=scsj_fund_jjgm`，ETF 历史份额）
- `www.szse.cn/api/market/ssjjhq/getHistoryData`（`cycleType=32`，日线）

本包与深圳证券交易所没有隶属或合作关系，也不代表深交所认可本项目。

这些端点属于**借用的公开接口**：

- 没有 SLA，不保证可用性、实时性或响应形状的稳定性；
- 使用前请自行确认服务条款与当地法律；不要把本包用于商业再分发或高频抓取；
- 上游返回 `429` 时核心会折成 `rate-limited`，本包不自带限速器。

## 与核心的许可边界

核心 `dsh-invest` 是 MIT。本包也是 MIT。`dsh-invest` 只作为 `peerDependencies`
被引用，不随本包分发。
