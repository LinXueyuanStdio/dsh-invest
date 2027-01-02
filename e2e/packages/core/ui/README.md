# core/ui —— 投资核心的插件页与通用搜索面板

前两条故事在宿主的「插件」页里打开投资核心插件的详情页，不碰行情数据；
`03-symbol-search-panel` 要真的搜标的看着走势画出来，需要公网（新浪 A 股目录与分时），
不需要凭据。

| 文件 | 用户轨迹 | 钉住什么 |
|---|---|---|
| `01-invest-plugin-settings.spec.ts` | Plugins → 「投资 / Invest」详情页 → 看「通用 / 回放 / 代理」三个分组 → 通用里的更新通道切到 `next` 再切回 `latest` | 分组标题、控件、代理输入框都在；通道名就是 dist-tag（`latest` / `next`） |
| `02-external-links.spec.ts` | Plugins → 「投资」详情页 → 外部链接切「应用内打开」→ 刷新仍是应用内打开 → 左栏「投资」→ 设置 → 关于 → 点 GitHub → 返回 | 用 `chooseSettingSaved` 等宿主保存成功再刷新，重试时先检查残留偏好；应用内浏览器压进页面栈且地址是 github.com；返回回到底下那页 |
| `03-symbol-search-panel.spec.ts` | 首页「发现」→ 头部搜索 → 输 `600000` → 等目录里出现 A 股 | 结果行有价格（不再是占位符）；有足够点数时至少一行 spark 拿到 SVG data URI（数据走 `/watchlist/quotes` → `bar-quotes`，与自选走势列同一条链） |

刚开盘时分时可能只有一个点。没有 SVG 时检查每行 `data-spark-points`，最多不足两点才记录 `upstream-restriction`。有两点以上却没画出来仍应失败。留存 `symbol-search-row.png` 与 `symbol-search-page.png`。

```bash
DSH_E2E_PATH=e2e/packages/core/ui pnpm run e2e:run
DSH_E2E_PATH=e2e/packages/core/ui/01-invest-plugin-settings.spec.ts pnpm run e2e:run
DSH_E2E_PATH=e2e/packages/core/ui/03-symbol-search-panel.spec.ts pnpm run e2e:run
```
