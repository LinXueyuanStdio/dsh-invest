# me —— 「我的」收口页与二级页

回答的问题：**从「我的」点开一个条目，二级页的页头是不是同一套？** 四个内置
二级页（关于、数据、诊断、自动化任务）都走核心 `PageHeader`：图标返回键、
同一个标题类、同一套 sticky 与底色；深色主题下页头不再白底浅字。

| 文件 | 用户轨迹 | 钉住什么 | 截图（`testInfo.outputPath`） |
|---|---|---|---|
| `01-page-header.spec.ts` | 打开投资 → 一级导航「我的」→ 依次点四个条目 | 每页都有 `.dsh-invest-page-header`、`.dsh-invest-page-back` 里的 SVG 图标、标题与列表行同名；schedule 没有自己的 `.dsh-invest-schedule-header`；header 计算位置是 sticky；关于页的 `about-runtime` 七行运行详情都到齐 | `me-list.png`、`me-about.png`、`me-about-runtime.png`、`me-data.png`、`me-diagnostics.png`、`me-schedule.png` |
| 同上 | 用路由替身让 `update-check` 返回 `dsh-invest-workbench` | 关于页 hero 优先显示 workbench 名称与已装版本 | `me-workbench-hero.png` |
| 同上 | 深色主题下再走一遍 | 页头底色 = 页面栈底色，且不是白色；标题色不等于底色；运行详情在深色下可读 | `me-dark-about.png`、`me-dark-schedule.png`、`me-dark-about-runtime.png` |
| 同上 | 390px 窄屏打开自动化任务 | 页头不横向溢出；返回键与「新建」都在视口内 | `me-phone-schedule.png` |
| `02-token-plan.spec.ts` | 桌面与 390px 各走一遍：未登录进 Token Plan → 注册段字段 → 密码登录 → 余额/模型数 → 打开宿主模型选择器 | 条目先显示「登录后可用模型」，登录后显示余额与 3 个模型；宿主选择器里出现 `dsh-invest Token Plan` 组与 `deepseek-v4-pro`；390px 下条目状态 `nowrap + ellipsis` 且单行、详情页无横向溢出、登录弹窗在视口内、输入框 16px | `token-plan-desktop.png`、`token-plan-models.png`、`token-plan-mobile-list.png`、`token-plan-mobile-list-signed-in.png`、`token-plan-mobile-dialog.png`、`token-plan-mobile-detail.png` |

## 跑

```bash
DSH_E2E_PATH=e2e/packages/me pnpm run e2e        # 第一次/改过 src
DSH_E2E_PATH=e2e/packages/me pnpm run e2e:run    # 已构建过
```
