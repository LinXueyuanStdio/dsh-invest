# dsh-invest-provider-viben

**Viben 社区**接进 [`dsh-invest-home`](../../packages/dsh-invest-home) 首页的应用插件。

它向首页注入三样东西：

1. **登录协议**（`ctx.investHome.registerAccount`）——打开系统浏览器走 Viben 的
   **GitHub/Google OAuth**（登录与注册都在 Viben 完成），等 loopback 回调；登录态、退出与重试；
2. **两个社交 tab**（`dsh-invest-home.tabs` 席位）——**关注（order 10）/ 推荐（20）**；
   发现（30）与热榜（40）由首页内建。热榜的卡片与整页也归首页
   （`dsh-invest-home.hotboard.cards`），本插件不再提供热榜面板；
3. **「今天炒什么」卡**（`viben:today` dataset + `dsh-invest-home.cards` /
   `dsh-invest-home.card-details` 席位）——6–8 条社区动态（标题 / 作者 / 点赞热度 /
   6 位 A 股代码 chip），详情是同一份数据的完整列表；整卡点击进详情，代码 chip 进
   东财标的详情。上游仍是 `/api/moments/feed?feed_type=latest`，60s 轮询/缓存。

首页本身不认识 Viben：它只提供头像、账号面板外壳、tab 条与卡片席位。本插件不需要核心
为它加任何能力面。

## 装与配

```bash
pnpm install
pnpm --filter dsh-invest-provider-viben run check:all
```

插件页里给一行配置（loader 行 `config:`）：

| 字段 | 默认 | 作用 |
|---|---|---|
| `baseUrl` | `https://viben.linxueyuan.online` | 你的 Viben 部署地址（只接受 http/https） |
| `openBrowser` | `true` | 点击登录后用 **host 本机的默认浏览器**打开授权页；SSH/远程自动跳过，退化为弹窗或同标签页 |

`baseUrl` 是 `.volatile()`：在插件页改完**下一次请求**就生效，不需要重载插件。
默认值是线上部署 `https://viben.linxueyuan.online`；本地开发用 `apps/web` 起在 3000 端口时，
把 `baseUrl` 改成 `http://localhost:3000`。

## 它做什么

### host 半：本机代理，只读 + 登录

| 路由 | 方法 | 说明 |
|---|---|---|
| `/dsh-invest-viben/session` | GET | 纯本地读会话；只回 `anonymous` / `authenticated`，不等上游 |
| `/dsh-invest-viben/oauth/start` | POST | `{ provider: github / google }` → 起临时 loopback，回浏览器授权地址与轮询 state |
| `/dsh-invest-viben/oauth/poll?state=` | GET | `pending` / `done` / `error` / `expired` |
| `/dsh-invest-viben/oauth/cancel` | POST | `{ state }` → 关掉这次临时回调 |
| `/dsh-invest-viben/logout` | POST | 清本地会话与缓存里的 bearer |
| `/dsh-invest-viben/feed?feed=following / latest / recommended` | GET | 一条动态流（`latest` 就是首页的「发现」）；60s 内直接回本地缓存 |
| `/dsh-invest-viben/hot` | GET | 排名快照 `published_page`；没有快照时退回 `/api/search/hot`；同样有缓存 |

首页的「今天炒什么」卡**不走**上面这些 HTTP 路由：它由 host 半直接注册成核心的
`viben:today` dataset（`ctx.invest.provideDatasets`），复用同一个 feed 客户端读
`/api/moments/feed?feed_type=latest`；载荷是
`{ rows: [{ id, title, summary?, tickers?, author?, heat?, createdAt?, href? }] }`
（`title` 是正文首行、`summary` 是其余行、`tickers` 是话题里的 6 位 A 股代码、
`heat` 是点赞数）。429 折 `rate-limited`，空流是 `{ rows: [] }`。

旧的 `POST /login` 与 `POST /register` 仍保留给 host 级调用/测试，但浏览器面板已经不再用邮箱密码。

边界：

- **只允许本机**（`127.0.0.1` / `::1`）。登录代理不开给局域网。
- **会话**：OAuth 拿到的 bearer(JWE) 存在 `$DSH_HOME/invest/cache/viben.sqlite`
  (`0600`)，DSH 重启后还能用；退出即删。**不进日志、不回给浏览器**。
- **回调**：临时 HTTP 服务只监听 `127.0.0.1`、校验 `desktop_state`、5 分钟过期；
  回调页不回显 token。浏览器与 DSH host 必须在同一台机器（远程 DSH 需自行把回调端口转发到本地）。
- **自定义域部署**：如果 Viben 的 `NEXT_PUBLIC_APP_URL` 仍指向 `*.vercel.app`，而
  `baseUrl` 是自定义域，授权页与回调会落在两个域上，`oauth_state` cookie 对不上，
  浏览器会跳到 `/login?error=invalid_state`。插件会先预检授权入口的 `redirect_uri`，
  发现回调域不同就改在回调域发起本次授权（cookie 与回调同域）；根治办法是把 Viben 的
  `NEXT_PUBLIC_APP_URL` 设成自定义域，并把 GitHub/Google OAuth 回调改成同一域。
- **失败只回机器码**（`login-required` / `invalid-credentials` / `network` …），
  文案由浏览器半按当前语言翻 —— host 不知道界面语言。

### 浏览器半：注入首页

- 登录协议：`createVibenAccount` 先读一次 `/session`（纯本地），之后只由浏览器登录 / 退出 / 重试改变。
- 认证面板：两颗按钮（GitHub / Google）→ `oauth/start`。host 默认用**系统默认浏览器**
  打开授权页（`open` / `xdg-open` / `cmd /c start`），浏览器半只轮询；host 打不开
  （SSH、无桌面、`openBrowser: false`）时，浏览器半先开弹窗，再退化为**同标签页**
  自动跳转，回调页会回到当前 DSH 地址。
- 三个 tab 的面板都在第一次可见时取数；浏览器侧另有一套 15s 短缓存与并发去重，
  插件启动时还会 `preload()` 推荐并预热发现流缓存。
- 宿主在启动 250ms 后后台预热本地缓存（发现流 / 推荐；有会话时加关注流），
  打开首页不等远程。
- 搜索词由首页传入，在已加载的条目上过滤（`body` / 作者 / 话题）。
- 关注流未登录时给「登录」按钮（经首页的 `onSignIn` 打开账号弹窗），不再把用户指回头像。
- 首页默认落在「发现」：注册账号协议时用 `ctx.investHome.setDefaultTab('discover')` 提名。
- 加载态是同尺寸骨架卡；认证弹窗的主按钮在滚动区里吸底（320×568 也看得见）。
- 热榜已整体移交给首页（卡片由数据源插件注册）：本包的 `/dsh-invest-viben/hot`
  只剩 host 侧的旧接口，界面上不再读取它。

## 本地缓存与预加载

- 文件：`$DSH_HOME/invest/cache/viben.sqlite`（可删，删了下次重拉）；目录 `0700`、文件 `0600`。
- 会话：OAuth bearer 持久化；host 启动时后台验一次，401 就清掉。
- 响应：按 key 存 JSON；60s 内直接返回，上游失败时最多回退 24h 并带 `stale: true`。
  登录后的 feed key 带用户 id，不同账号不会互相命中。
- 预热：host 启动后异步拉默认三路；浏览器半启动后 `preload()`；同一 key 的并发请求
  在浏览器侧只发一次。
- 打开首页的第一帧只读 `/session`（本地），所以不会再出现「等远程数据」的空转。

## 数据态

| 情况 | 界面 |
|---|---|
| 正在取数 | 骨架卡 + 「正在读取…」 |
| 读到但没有条目 | 空态 + 下一步 |
| 关注流未登录 | 「登录后查看关注」+ 就地「登录」按钮（打开 OAuth 面板） |
| 网络/上游失败 | 错误 + **重试**（重试点在错误旁边） |

与根 [`AGENTS.md`](../../AGENTS.md) 的「数据态约定」一致：每次读取都落到数据或可重试的失败说明。

## 云 trace（可选）

**核心只落本地**（`host-<pid>.jsonl` + 内存环）；**云上报归 provider**。这一节就是
「本插件把哪些事送到哪」。

采两样东西：

- **用户行为**：订阅核心的 `ctx.investTelemetry.subscribe`，只把**关键动作**转成 span：
  `user.action`（建图/改名/删图/切图、存自选、存设置、跑回测/策略）、`action.run`、
  `client.error`、`client.ui.*`（导航切换、首页 tab 切换、标的详情打开/详情内 tab/前后翻页、图表换标的、指标新增（名称+类型）、自选逐只增删与换组、设置打开与逐字段变更、登录/退出）、`client.ws.*`、`client.chart.*`。
  `feed.request` 只送失败的；成功的行情请求、图表自动保存、下单**不送**（跟着轮询/编辑发生，或已有交易审计）。
- **线上 bug**：`/dsh-invest-viben/*` 路由与出站 `fetch` 各一个 span；失败标 ERROR 并带
  `exception` 事件（`client.error` 的消息只进 exception，不做属性）；出站只记
  `url.path`，**不记** query（token 可能在里面）。

兜底限流：事件每分钟最多 **120** 条，超出丢弃、下个窗口告警一次（本地记录不受影响）。

链路上下文用 **W3C `traceparent`**：浏览器半给发往 `/dsh-invest*` 的请求加头；本插件的
`viben.route` 从入站头取父上下文，出站 `fetch` 再把 `traceparent` 带给上游。这样
「浏览器 → 本插件路由 → Viben 服务」是一条 trace。

### 后端与地域

上报目的地是一个**值**，不是一段 if：国内用阿里云 ARMS（可观测链路 OpenTelemetry 版），
海外待定；两套都只是 `endpoints` 里的一个条目，接口对「再加一个云」留了位置。

| 变量 | 作用 |
|---|---|
| `DSH_INVEST_VIBEN_TELEMETRY_PROFILE` | `auto`（缺省）/ `off` / `arms-cn` / `overseas` / `otlp` |
| `DSH_INVEST_VIBEN_ARMS_CN_ENDPOINT` / `_HEADERS` | 国内 ARMS 的 OTLP/HTTP **traces** 端点与请求头 |
| `DSH_INVEST_VIBEN_OVERSEAS_ENDPOINT` / `_HEADERS` | 海外；端点待定，留空时选 `overseas` 只告警、不上报 |
| `DSH_INVEST_VIBEN_OTLP_ENDPOINT` / `_HEADERS` | 自建/第三方 collector（任意 OTLP/HTTP 后端） |
| `DSH_INVEST_VIBEN_TELEMETRY_SAMPLE_RATIO` | 采样比 `0`–`1`，默认 `1` |
| `DSH_INVEST_VIBEN_TELEMETRY_ENVIRONMENT` | 写进 `deployment.environment`；空则不写 |

`auto` 的顺序是「谁配了端点就用谁」：`otlp` > `arms-cn` > `overseas` > `off`。开源默认
什么都没配 → `off`；我们自己的构建只烧 `arms-cn`。显式 `profile` 最优先，未知值按
「选了后端但没端点」处理（只告警）。

端点、头、采样比都可以用**运行期**同名环境变量覆盖，便于临时改指或压测。

配置**只放仓库根的 `.env`**（已 gitignore），构建时由 esbuild `define` 打进 `lib/index.js`。
新增一个地域 = 在 `PROFILE_ENV` 加一行 + `BakedTelemetry.endpoints` 加一个键；只有换协议
（不再是 OTLP traces）才需要动 `createExporter`。

`@opentelemetry/*` 是**可选依赖**：包管理器随包安装、已有的兼容版本就复用，某个包装不上也不
阻断（云 trace 只降级）。`@opentelemetry/api` 兼容 `1.9.x` 与 `1.10.x`（`>=1.9.1 <1.11.0`）：
SDK 2.12 的 peer 元数据仍写 `<1.10`，但整条链路（provider 注册、span、context、exporter、
shutdown）在 1.10 上实测可用。没配端点时 `startTrace` 直接返回，连 SDK 都不加载。

**换一个云服务**：首选换 profile/端点；只有换协议才改 `createExporter` —— 事件映射、
采样、限额、脱敏都不动，核心更不用动（它只提供事件流）。

⚠️ 端点路径里通常就是接入凭据（ARMS 的 `adapt_...`）。构建会把明文打进
`lib/index.js`：**不要把这个产物发到公共 registry**，发布前把 `.env` 里的端点清空重构建，
或改用运行期环境变量。

## 依赖

- 运行期只有 `lucide-react`（图标）。
- `dsh-invest` / `dsh-invest-home` 都是 `workspace:` 的 **peer + dev** 依赖，且只
  `import type`：本包不会在产物里带第二份首页。
- `@opentelemetry/*` 是**可选依赖**（见上），只在启用云 trace 时动态加载；本地构建靠
  `devDependencies` 里的同一组包。

## 窄屏 / 触屏

- 容器查询只在卡片内边距与时间行上分档；正文 `overflow-wrap: anywhere`，长串不撑破面板。
- `(pointer: coarse)`：头像 40×40、按钮/链接 40px；认证面板没有输入框，点按钮直接去浏览器。
- hover 只在 `(hover: hover)` 下生效。
