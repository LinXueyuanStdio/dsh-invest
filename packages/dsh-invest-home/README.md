# dsh-invest-home

**首页**：DSH 投资 tab 里的第一个一级页面（`home`）。

第一行是**登录头像 / 搜索 / 消息**；第二行是一条可被下游插件注入的 **tablist**；
下面是当前 tab 的详情。左右滑动切换 tab，上下滚动时 tablist 粘滞在顶部，头部按
滚动距离做视差与淡出。

首页自己**不认任何具体内容**：关注 / 发现 / 推荐 / 热榜都由 provider 注册进来
（例如 [`dsh-invest-provider-viben`](../../integrations/dsh-invest-provider-viben)）。

## 运行

```bash
pnpm install
pnpm --filter dsh-invest-home run check:all   # build + typecheck + verify + verify:plugin + test
pnpm dev:register                             # 把核心与子插件注册进 profile（见根 README）
pnpm dev:web                                  # 重启 dsh web
```

## 对外两样

### 1. tablist 席位 `dsh-invest-home.tabs`

一个 `list` 席位。下游插件在**自己的** `ctx.effect` 里注册条目：

```ts
ctx.effect(() => ctx.slots.inject('dsh-invest-home.tabs', () => ctx.slots.register({
  name: 'dsh-invest-home.tabs',
  id: 'following',        // 稳定 id：切页、诊断、去重都用它
  order: 10,              // 升序；平手保持注册顺序
  label: () => t('tab.following'),  // thunk 才会跟随语言
}, FollowingPanel)), 'viben: following tab');
```

面板组件收到
[`InvestHomeTabProps`](src/client/tab.ts)：`locale` / `active` / `sessionId` /
`workspace` / `search`。**没有** `t` —— 文案属于 provider 自己的字典，首页只传环境。

首页是**自己**画 tablist 的（原生 `role="tablist"` + pointer 手势），所以下游拿到
的是「往席位里注册」，而不是「让宿主画一个按钮」。

> 宿主的席位核心要求**先声明后注册**。首页把一个空条目挂到 `shell.overlay`、把
> `dsh-invest-home.tabs` 写进它的 `children` 表来完成声明；页面渲染仍然由首页接管。
> 这样既不新增宿主席位，也不需要核心为首页改任何东西。

### 2. 登录协议服务 `ctx.investHome`

首页提供 `ctx.investHome`，下游插件用 `registerAccount(protocol)` 注入
「登录态 + 认证面板（登录与注册）+ 退出」。头像点开的是**宿主的 `Modal`**（portal 到
`body`、遮罩、只关最上层的 Esc、焦点归还都由宿主负责），插件只提供面板内容：

```ts
ctx.inject(['investHome'], (injected) => {
  const home = injected.get('investHome') as InvestHomeRegistry;
  return home.registerAccount({
    id: 'viben',
    label: () => t('account.label'),
    getSnapshot: () => ({ status: 'anonymous' }),   // 引用要稳定
    subscribe: (listener) => store.subscribe(listener),
    AuthPanel: VibenAuthPanel,                      // 登录 + 注册都由它渲染
    signOut: () => api.logout(),
    refresh: () => store.reload(),
  });
});
```

状态四种：`loading` / `anonymous` / `authenticated` / `unavailable`。首页为**每一种**
都写了可断言的文案（不存在转圈到底）；`unavailable` 时若协议给了 `refresh`，面板里
会出现重试。

## 交互

- **切页**：点标签、方向键（`←` / `→` / `Home` / `End`）、左右滑动，三种入口同一个
  状态。手势在 `touch-action: pan-y` 下只接管横向，纵向留给根节点滚动 —— 翻页器**不是**
  第二个滚动容器。
- **粘滞 + 视差**：`tablist` 是 `position: sticky; top: 0`；头部内容按 `0.35×`、光晕按
  `0.18×` 跟随滚动，并在 64px 内淡出。滚动处理器只写 CSS 变量与 `data-scrolled`，
  不触发 React 重渲染。
- **默认落点**：提供方用 `ctx.investHome.setDefaultTab('discover')` 提名初始 tab；首页
  不认识 tab 名，没有提名时退回注册顺序第一项。Viben 的「发现」就是这样成为首屏的。
- **搜索**：**原地替换导航行**（不插进文档流），输入即把词传给当前 tab；`Cancel` 或
  `Esc` 退出，切 tab 保留搜索词。
- **消息**：宿主 `Modal` 的空态，不再把 tab 条推下去。
- **未登录的关注流**：卡片里直接给「登录」按钮（`onSignIn`），点了打开账号弹窗。
- **窄屏**：容器查询只改间距；触屏下输入框 16px、触控目标 ≥40px，hover 只在
  `(hover: hover)` 下生效。

## 边界

- 不取数、不写文件、不碰凭据；登录与内容都在 provider 里。
- 不注册右侧栏 tab，不占宿主的任何渲染席位（除了那个画 `null` 的声明条目）。
- 不声明快捷键：本仓库的插件一律不预占键位。

## 数据态

见根 [`AGENTS.md`](../../AGENTS.md)。首页只对**自己没有数据**的两种情况负责：

| 情况 | 界面 |
|---|---|
| 一个 tab 都没有 | 「还没有内容来源」+ 下一步（装一个带首页 tab 的插件） |
| 没有登录协议 | 头像仍可点，弹窗说「还没有插件提供登录方式」+ 下一步 |

tab 内容自己的加载/失败由 tab 回答（那是 provider 的数据）。
