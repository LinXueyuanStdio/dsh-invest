# core/ui —— 投资核心插件的详情页

这两条故事都在宿主的「插件」页里打开投资核心插件的详情页，不碰行情数据，所以不需要
公网与凭据。

| 文件 | 用户轨迹 | 钉住什么 |
|---|---|---|
| `15-invest-plugin-settings.spec.ts` | Plugins → 「投资 / Invest」详情页 → 看「通用 / 回放 / 代理」三个分组 → 通用里的更新通道切到 `next` 再切回 `latest` | 分组标题、控件、代理输入框都在；通道名就是 dist-tag（`latest` / `next`） |
| `16-external-links.spec.ts` | Plugins → 「投资」详情页 → 外部链接切「应用内打开」→ 刷新仍是应用内打开 → 左栏「投资」→ 设置 → 关于 → 点 GitHub → 返回 | 偏好落盘；应用内浏览器压进页面栈且地址是 github.com；返回回到底下那页 |

```bash
DSH_E2E_PATH=e2e/packages/core/ui pnpm run e2e:run
DSH_E2E_PATH=e2e/packages/core/ui/15-invest-plugin-settings.spec.ts pnpm run e2e:run
```
