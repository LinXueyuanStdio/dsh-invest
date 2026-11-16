# dsh-invest-provider-viben

**Viben 社区**接进 [`dsh-invest-home`](../../packages/dsh-invest-home) 首页的应用插件。

它向首页注入两样东西：

1. **登录协议**（`ctx.investHome.registerAccount`）——邮箱密码登录、**注册**、登录态、退出与重试；
2. **四个 tab**（`dsh-invest-home.tabs` 席位）——**关注 / 发现 / 推荐 / 热榜**。

首页本身不认识 Viben：它只提供头像、账号面板外壳与 tab 条。本插件不需要核心为它加
任何能力面。

## 装与配

```bash
pnpm install
pnpm --filter dsh-invest-provider-viben run check:all
```

插件页里给一行配置（loader 行 `config:`）：

| 字段 | 默认 | 作用 |
|---|---|---|
| `baseUrl` | `https://viben.linxueyuan.online` | 你的 Viben 部署地址（只接受 http/https） |

`baseUrl` 是 `.volatile()`：在插件页改完**下一次请求**就生效，不需要重载插件。
默认值是线上部署 `https://viben.linxueyuan.online`；本地开发用 `apps/web` 起在 3000 端口时，
把 `baseUrl` 改成 `http://localhost:3000`。

## 它做什么

### host 半：本机代理，只读 + 登录

| 路由 | 方法 | 说明 |
|---|---|---|
| `/dsh-invest-viben/session` | GET | 用内存里的会话问上游「我是谁」；失效时回到 `anonymous` |
| `/dsh-invest-viben/login` | POST | `{ email, password }` → 上游 `/api/auth/login`，收下 session cookie |
| `/dsh-invest-viben/register` | POST | `{ email, username, displayName?, password }` → 上游 `/api/auth/register`，注册即登录 |
| `/dsh-invest-viben/logout` | POST | 清本地会话，并尽力通知上游 |
| `/dsh-invest-viben/feed?feed=following\|latest\|recommended` | GET | 一条动态流（`latest` 就是首页的「发现」） |
| `/dsh-invest-viben/hot` | GET | 排名快照 `published_page`；没有快照时退回 `/api/search/hot` |

边界：

- **只允许本机**（`127.0.0.1` / `::1`）。登录代理不开给局域网。
- **会话只在内存里**：进程退出即失效，不写文件、不进日志。密码只出现在一次登录请求体里。
- **响应里没有 cookie**：浏览器半永远看不到会话。
- **失败只回机器码**（`login-required` / `invalid-credentials` / `network` …），
  文案由浏览器半按当前语言翻 —— host 不知道界面语言。

### 浏览器半：注入首页

- 登录协议：`createVibenAccount` 先读一次 `/session`，之后只由登录 / 注册 / 退出 / 重试改变。
- 认证面板：登录 / 注册两档，字段级校验、密码强度提示、显示/隐藏密码；注册成功上游直接给会话。
- 站点地址来自 `/session` 的 `siteUrl`，注册页用它拼服务条款与隐私政策链接。
- 四个 tab 的面板都在**第一次可见时**才取数（首页把非当前 tab 也挂载着，靠
  `active` 停下定时器与请求）；切回来不重取，除非点重试。
- 搜索词由首页传入，在已加载的条目上过滤（`body` / 作者 / 话题）。
- 关注流未登录时给「登录」按钮（经首页的 `onSignIn` 打开账号弹窗），不再把用户指回头像。
- 首页默认落在「发现」：注册账号协议时用 `ctx.investHome.setDefaultTab('discover')` 提名。
- 加载态是同尺寸骨架卡；认证弹窗的主按钮在滚动区里吸底（320×568 也看得见）。
- 热榜的两种来源在界面上分得清：榜单快照，或「当前显示的是热门搜索」。

## 数据态

| 情况 | 界面 |
|---|---|
| 正在取数 | 「正在读取…」 |
| 读到但没有条目 | 空态 + 下一步 |
| 关注流未登录 | 「登录后查看关注」+ 点左上角头像 |
| 网络/上游失败 | 错误 + **重试**（重试点在错误旁边） |

与根 [`AGENTS.md`](../../AGENTS.md) 的「数据态约定」一致：每次读取都落到数据或可重试的失败说明。

## 依赖

- 运行期只有 `lucide-react`（图标）。
- `dsh-invest` / `dsh-invest-home` 都是 `workspace:` 的 **peer + dev** 依赖，且只
  `import type`：本包不会在产物里带第二份首页。

## 窄屏 / 触屏

- 容器查询只在卡片内边距与时间行上分档；正文 `overflow-wrap: anywhere`，长串不撑破面板。
- `(pointer: coarse)`：头像 40×40、按钮/链接 40px、输入框 16px（避免 iOS 聚焦放大整页）。
- hover 只在 `(hover: hover)` 下生效。
