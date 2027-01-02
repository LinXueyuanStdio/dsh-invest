# domestic —— 国内用户身份

回答的问题：**一个语言 zh-CN、时区 Asia/Shanghai 的用户，第一眼看到的中文界面、
红涨绿跌与 A 股行情是对的吗？**

身份定义在 [`../../support/personas.ts`](../../support/personas.ts) 的 `DOMESTIC`；
装包来源是另一条身份（见 [`../../install/mirror/`](../../install/mirror/)）。这条套件只装本仓库的包目录，
不需要镜像。

## 故事

| 文件 | 用户轨迹 | 钉住什么 | 截图 |
|---|---|---|---|
| `01-domestic-user.spec.ts` | 打开投资 → 检查七个一级导航的中文名称 → 行情 A 股 → 自选加 `tencent:600519` → 点开详情 | 一级导航 `aria-label` 都是中文；根元素配色是 `cn`（`--dsh-invest-up` 为红）；A 股「大盘」分区在；600519 有真实报价；右侧详情画出价格 | `domestic-market.png`、`domestic-watchlist.png` |

## 跑

```bash
DSH_E2E_PATH=e2e/journey/domestic pnpm run e2e:run  # 已构建，国内身份由 test.use 设置
```

在 GitHub Actions 中手动运行 E2E 时填写 `suites=journey-domestic`。
