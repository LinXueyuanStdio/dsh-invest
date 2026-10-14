# dsh-invest — 给改动者的约定

面向在本仓库里改代码的人(和 agent)。**这里只写别的文件没有承载的信息**:
代码能自证的不重复,历史能查的不重复。

## 这是什么

[Dsh(DeepSeek Harness)](https://github.com/deepseek-ai/deepseek-harness) 的**双半插件**:

- **host 半**(`src/index.ts`,导出 `"."`):在共享 `webServer` 上注册 `/dsh-invest/*`
  只读路由;导出 schemastery 的 `Config` schema。
- **浏览器半**(`src/client/index.ts`,导出 `"./client"`):在官方右侧栏注册 `invest` tab。

当前是 **0.1.0 预览版**:界面**不发任何请求**、不写用户数据、不碰凭据、不执行外部命令。
目标是把双半装载链路与配置/语言两条接缝做到可验证,而不是交付投资能力。

## 布局

```
src/index.ts              host 半入口:只读路由 + apply
src/config.ts             host 半的入口配置 schema(volatile 偏好)
src/shared/prefs.ts       偏好的运行时单一真源(字段名/取值集合/默认值)
src/shared/stages.ts      投资全生命周期领域模型(双语,双半共享)
src/shared/locale.ts      语言 id、双语文案类型与解析
src/client/index.ts       浏览器半入口:注册 tab + 接语言与设置
src/client/constants.ts   命名空间常量(打断循环 import)
src/client/types.ts       宿主契约的结构重述(纯类型)
src/client/services.ts    宿主服务面的读取与形状再证 + 二次挂载守卫
src/client/viewkit.ts     视图工具包(t / text / locale)
src/client/settings.ts    偏好 store(同步、乐观回显、回滚)
src/client/locale-source.ts  语言面的可观察持有者(服务会晚到)
src/client/i18nZh.ts      中文界面字典(key 集合真源)
src/client/i18nEn.ts      英文界面字典(奇偶性由类型强制)
src/client/styles.ts      作用域化样式表(容器查询)
src/client/components/    界面组件
locale/*.json             插件展示元数据(插件管理页读它)
scripts/                  构建、产物验证、打包验证、开发脚本
tests/                    vitest:host(node)/ client(jsdom)两个项目
```

## 三条验证链的分工(别把断言放错层)

| 层 | 跑什么 | 回答的问题 |
|---|---|---|
| `npm run test` | vitest + jsdom,import `src/**` | **行为对不对**:钩子、服务到达时序、双语、偏好、错误边界 |
| `npm run verify` | `scripts/verify.mjs`,替身宿主跑 `lib/**` | **产物接对没有**:banner id、席位 key、`apply` 的清理、路由与访问门 |
| `npm run verify:plugin` | `scripts/verify-plugin.mjs`,`npm pack` | **用户装得上吗**:清单自洽、外部依赖已声明、包内容完整 |
| `npm run build` | esbuild + 四条预构建自检 | **会不会静默破相**:游离反引号、重复选择器、不存在的主题令牌、未覆盖类名 |

`verify.mjs` **刻意不装 React 渲染器**(它的替身只提供 `createElement`/`Component`),
所以**不要**在那里断言渲染结果 —— 那些属于 `tests/client/`。

`tests/` 一律 import `src/**`,不 import `lib/**`:测试不需要先构建,覆盖率反映将要发布的源码。

## 服务注入的判据

cordis 的静态 `inject` 只有「必需」一种语义:声明了就**必须等到位**,而等待会挡住
整条客户端启动链(表现是整个 Web UI 起不来)。所以判据是「这个服务是不是**外壳核心**、
在任何部署里都一定在」:

- **静态 `inject`**:只有 `slots`。这样 `ctx.slots` 是合法属性访问。
- **动态 `ctx.inject(deps, cb)`**:`sidebarRightTabs`、`locale`、`configForms`。
  它们在回调里**再证一次形状**(`src/client/services.ts`),证不过就当没有这个能力。

三种写法的取舍:静态 inject 太硬;`ctx.get()` 采样一次太早(服务晚到就永远不接,且不报错);
`ctx.inject([...], cb)` 正好。

**新增能力时先问:没有它界面还能用吗?** 能,就走动态注入 + 降级。

## 二次挂载守卫

client-plugin runner 会为**每一次**注册强制分配新的 shadowing priority,于是席位注册表
自带的「同 id 去重」在**跨两次挂载**时永远不触发 —— 每个席位会被画两遍。
`entrySeated`(`src/client/services.ts`)读**原始账本**(`slots.entries(name)`)来判断,
`options.id` 或 `options.key` 命中都算。它在两处调用:

1. `apply` 开头(挡住同页重复挂载);
2. `sidebarRightTabs` 的注入回调**内部**(挡住「apply 时账本还空、之后别的挂载先注册了」的竞态窗口)。

**失败开放**:探测失误只该导致重复注册,绝不该导致不注册。

## i18n

- 界面装饰词进 `src/client/i18nZh.ts` / `i18nEn.ts`。英文那份声明为
  `satisfies Record<DictKey, string>`,所以少翻一条、多留一条废弃 key 都是**编译错误**。
- **领域文案**(阶段表)不进字典:`src/shared/stages.ts` 的每段文案都是
  `{ zh, en }`,因为那份模型同时是 HTTP 契约(见下)。`LocalizedText` 两种语言都必填。
- 加语言时:两份字典都改 + `src/shared/locale.ts` 的 `SUPPORTED_LOCALES`,并更新
  `tests/client/i18n.spec.ts` 的占位符奇偶性(它按字典自动跑)。
- **不要**把占位符语法改掉:`src/client/i18n.ts` 的 `interpolate` 照抄 harness 的
  `{name}` 语法 —— 没有语言服务时走它,装了语言服务时走 `ctx.locale`,两条路径必须
  对同一份字典给出同一个结果(`tests/client/i18n.spec.ts` 钉住这条)。

## 设置

- 字段名的运行时真源是 `src/shared/prefs.ts` 的 `PREF_FIELDS`。`src/config.ts` 的 schema
  字段**只能逐个写出来**(schemastery 要字面量字典),所以「与 `PREF_FIELDS` 一致」由
  `tests/host/config.spec.ts` 逐项比对来守。
- 客户端只按字段名写、Host 只按字段名校验;两边对不上就是「界面能点、点了没反应」。
- 每个字段都 `.volatile()`(在线改不重挂 entry)+ `.loose()`(过期值降级为默认,而不是
  让 entry 加载失败)。两个修饰符都走 `volatileField` 特征探测,所以同一份产物也能装在
  更老的 schemastery 上。
- ⚠️ **volatile 字段解析出来是 cosmokit 的 `Volatile` 引用,不是字符串**。读它的当前值
  必须 `get()`(见 `src/config.ts` 的 `currentValue`)。直接读会得到 `{}`,`loose()` 又会
  把它当成不认识的值降级成默认 —— 表现为「配置里写了 hide,界面还是 show」。
- 偏好卡片用**原生 `<select>`**:宿主的 `Menu` 原语在
  `@deepseek-ai/dsh-client-ui-primitives` 里,而那是一个 `@deepseek-ai/dsh-*` 包 ——
  一旦依赖它,harness 的插件兼容预检就会开始审查本插件(理由见 COMPATIBILITY.md)。

## 数据态约定

**界面现在不发请求**（见「这是什么」），但偏好已经从 Host 流进来了，所以这套约定
今天就有一条活的路径；接上行情/持仓时按同一套办。

一句话：**每一次读取都必须落到「数据」或「可重试的失败说明」，永远不落进永恒的转圈。**
具体分两种面，处理**刻意不同**：

| 面 | 未读到数据时 | 为什么 |
|---|---|---|
| **展示面**（`InvestPage`） | **fail open 到默认值**，把完整界面画出来 | 它是静态内容 + 一个偏好；为了一个尚未到达的偏好把整页压成空白，会让打开过程看起来像坏了。参考实现与用例：`tests/client/invest-page.spec.tsx` 的「数据态约定」 |
| **编辑面**（`makeSettingsCard`） | **不画值行**，只说「正在读取」 | 把默认值画成「当前设置」是在告诉用户一个尚未读到的答案，而用户会据此判断自己的配置有没有生效。参考实现与用例：`tests/client/apply.spec.tsx` 的 `Host 分段还没到时…` |

其余两条：

- **失败要可重试，且重试点跟着失败点走。** 渲染期异常由 `InvestErrorBoundary` 接住并
  给出重试（`tests/client/error-boundary.spec.tsx`）；一次**读取**失败自带它的重试入口，
  不要指望用户去刷新页面 —— 刷新会丢掉界面上的其它状态。
- **每个状态都要有可断言的文本**，不要只靠视觉（转圈 vs 空白在测试里长得一样）。
  新增状态时先加字典 key，再加用例。

`status: 'loading' | 'ready' | 'unavailable'` 这套取值是从宿主的 `configForms` 快照来的
（`src/client/settings.ts` 的 `sync` 只认这三种，其余归 `loading`）。**加新状态时要同时
决定上表里它属于哪一行** —— 漏掉这一决定的表现就是「界面上什么都不说」。

## 样式

- **每个顶层选择器都必须以一个 `.dsh-invest-*` 类开头**(扁平命名空间)。裸元素选择器或
  与宿主撞名的类会污染整个 DSH。`tests/client/styles.spec.ts` 与构建期的类名覆盖检查都盯着它。
- 主题令牌必须是宿主**声明过**的名字(构建期核对),并且都带 fallback。
- **响应式一律走容器查询**,不用视口 media query:面板宽度跟随侧栏折叠与拖拽,而视口
  宽度在这个过程中一动不动。`@container` 只能作用于**后代**,不能改容器自己。
- 尺寸 containment 的副作用:`container-type` 元素会成为其 `position: fixed` 后代的
  包含块。加全屏覆盖层时必须改为 portal 到 `document.body`。

## 注释

- 只写**代码与文档都表达不了**的东西:为什么这么选、放弃了什么、哪条约束不写下来就会被破坏。
- 不写「这个函数做什么」(签名已经说了)、不写改动历史(git 有)、不写测试已经钉住的事实。
- 中文,与现有文件一致。**注释里不能出现游离反引号**:`src/client/styles.ts` 的 CSS 在
  模板字符串里,一个反引号会让它提前结束。

## 提交前

```bash
npm run check:all   # build → typecheck(src+tests) → 产物语法 → verify → verify:plugin → coverage
```

`check:all` 是 `prepublishOnly` 与 CI 用的同一条链。单独迭代时:

```bash
npx vitest run tests/client/apply.spec.tsx      # 单个测试文件
npx vitest run -t "服务到达时序"                  # 按用例名筛
npm run coverage                                # 覆盖率(棘轮:100% 语句/行)
```

## 开发闭环

```bash
npm run dev:watch      # esbuild 监听两半;会说明「该重启 dsh」还是「刷新页面」
npm run dev:web        # 重启 dsh web(先杀旧实例),打印带 token 的 URL
npm run dev:register   # 把本目录注册到 profile(默认 web,可用 DSH_PROFILE 覆盖)
```

**host 半改动必须重启 dsh**(Node 模块不参与页面刷新);浏览器半刷新页面即可。
`dev:watch` 每次重建后都会把这句话再说一遍 —— 因为这是唯一会触发重建的地方。

`desktop` profile 由 Electron 应用独占管理,命令行改不了:用应用内的「插件」页。

## 临时文件

一次性文件放 `.tmp/`(已 gitignore,`dev:watch` 的 pid 也在那里),用完删掉。
