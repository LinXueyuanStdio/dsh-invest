# dsh-invest 基础设施缺口分析（对照 dsh-context）

> **第二版（重写，2026-10 复核）。** 第一版写于 M0 之前：那时核心还在仓库根的 `src/`
> （1.0k 行 / 0 个测试），它列的 17 条缺口里大多数当时确实存在。M0–M2 之后这份文档的职责变了 ——
> 它不再是一份待办清单，而是**沿「对照 dsh-context」这一条轴的逐条结清账**：
> 每条旧缺口现在落在哪、还开着的是哪几条、以及每条的决定归属在哪个文件。
>
> **权威顺序**：`docs/architecture/**` 与 [`COMPATIBILITY.md`](../COMPATIBILITY.md) 是真源，
> 本文只做那条对照轴的台账，冲突时以它们为准。
>
> ⚠️ **旧编号（A1–A5 / B1–B5 / C1–C6）刻意保留，不要重排。** 它们**被别的文档引用着**：
> [`03-core-plugin.md`](./architecture/03-core-plugin.md) 把「出站值必须过 wire schema」标成
> 「本文的 **C2** 缺口」，[`08-engineering.md §1.1`](./architecture/08-engineering.md) 说它
> 「沿用仓库既有的 **C2** 分析」，而 `08 §1.6` 引用了「COMPATIBILITY.md 的 **C1**」。
> 改编号等于一次静默的链接失效。

**图例**：✅ 已结清 · 🟡 部分 · ⬜ 仍开着 · ⚪ 刻意不做（有写下来的决定）

---

## 0 · 两个项目的现状

计数口径写在表下 —— 第一版的数字就是被口径坑掉的。

| 维度 | dsh-invest | dsh-context |
|---|---|---|
| 版本与落点 | 0.1.0 预览版；monorepo，核心在 `packages/dsh-invest` | 0.70.0（HEAD `854ce14`，2026-10-14）；单包 |
| src | 49 文件 / **6,606 行** | 131 文件 / **23,658 行**（`.ts` 84 文件 13,431 行 + `.tsx` 47 文件 10,227 行） |
| tests | 21 个 spec（+4 个支撑文件）/ 5,643 行 / **390 用例** | 163 文件 / **41,271 行**，其中 **147 个 spec** |
| `@deepseek-ai/*` peer | **两个 `dsh-*` peer 已于本轮复核期间落地**：`dsh-client-ui-primitives` + `dsh-client-ui-dockkit`，均 `>=0.2.0-rc.2`、`optional`；另有 `schemastery`（不在两族内）⇒ **预检会读我们**（见 C1） | `dsh-session`、`dsh-client-ui-primitives`，均 `>=0.1.7-rc.2` ⇒ **被预检审查** |
| `dsh.client.inject` | 2 个包 | 6 个包 |
| 宿主服务依赖方式 | **确有真实 value-import**：`schemastery`（配置 schema）与 `@deepseek-ai/dsh-client-ui-primitives`（关闭图标，`window-layer.tsx:45`）；其余服务面仍走结构化重述 + 使用点形状再证 | 直接 peer 依赖宿主包 |
| 子插件 | 0（契约 M5 才冻结） | 0（单包） |
| 兼容矩阵测试 | ⚪ 无（刻意，见 §4） | ✅ 有（`tests/baselines.ts` + `tests/compat/`，针脚用真 `git show`/`git grep`） |

**口径**：两侧同法 —— `find <dir> -type f | xargs cat | wc -l`，只数 `.ts`/`.tsx`、排除 `node_modules` 与产物；
spec 数只数 `*.spec.*`；用例数取 `vitest run` 的 `Tests N passed`（若用 `it(` / `test(` 计数会多算 4 个
正则的 `.test(` 方法调用）。

> **第一版那一行数字是双重错的。** 它写「dsh-context v0.70.0（src 13.4k / tests 22.5k）」：
> `13,431` 是**只数 `.ts`** 的结果（漏掉 10.2k 行 `.tsx`），而且按 tag 逐个扫过之后，
> `13,359` 对应的是 **v0.46.1** 的 src、`22,488` 对应的是 **v0.49.3** 的 tests ——
> **两个数来自两个不同的、都早于 v0.50 的发行版**，没有任何一个版本同时是这两个数。
> 见 §5.1。

---

## 1 · 逐条结清（旧编号 → 现状）

### A 类 · 第一版判定的「真缺口」

| # | 第一版的判定 | 现状 | 一句话证据 |
|---|---|---|---|
| A1 | 国际化完全缺失，且 `stages.ts` 兼作文案与 HTTP 契约有结构性难 | ✅ | 双语字典 + 编译期奇偶性 + 元数据齐；协议已裁定为「双语响应」 |
| A2 | 设置面板完全缺失 | ✅ | schema / 字段名真源 / 客户端 store / 设置卡片 / 一致性用例都在 |
| A3 | 二次挂载守卫缺失（真 bug） | ✅ | `entrySeated` 三处调用 |
| A4 | 前端错误边界缺失；数据态约定缺失 | 🟡 | 边界已落地；**行情侧三态仍无实现**（契约而已） |
| A5 | 容器查询缺失，且 A1 会立刻暴露它 | ✅ | 2 条 `@container`、0 条 `@media` |

**A1 · i18n。** 编译期奇偶性：[`i18nZh.ts:49`](../packages/dsh-invest/src/client/i18nZh.ts)
`satisfies Record<string, string>` → `:52` 导出 `DictKey`；[`i18nEn.ts:53`](../packages/dsh-invest/src/client/i18nEn.ts)
`satisfies Record<DictKey, string>`。**当前 29 个 key**，少翻一条是编译错误。
运行期拼 key 的口子照 dsh-context 留着（`i18n.ts:19` 的 `Translate` 的 key 刻意是 `string`）。
服务晚到由 [`locale-source.ts`](../packages/dsh-invest/src/client/locale-source.ts) 兜；
两条回退链对**整份字典**逐条比对（`tests/client/i18n.spec.ts`）。
元数据齐（`icon` / `locale/en.json` / `dsh.client.inject` 三件都在）。
`verify-plugin.mjs` 会断言其中的 `icon`（含 ≤256 KiB 的体积门）与 `locale/en.json` 存在且 `meta` 非空；
但**它不检查 `dsh.client.inject`**（那个字段没有任何机器断言）。
**第一版要求「必须一起决定」的那条协议已经裁定了**：`GET /dsh-invest/stages` 返回**双语**
`{zh, en}` + `locales` + `defaultLocale`，**不提供 `?locale=`**，
决定与三条理由写在 [`COMPATIBILITY.md §3`](../COMPATIBILITY.md)。第一版给的两条出路它**都没走**——
领域文案既不进字典、路由也不做语言协商，而是让数据自带两种语言。这比第一版的两个选项都好，
因为它让加语言成为**纯增量**改动（把 `title: '发现'` 改成按语言变化的值则会改字段类型）。

**A2 · 设置面板。** schema [`src/config.ts`](../packages/dsh-invest/src/config.ts)；
字段名的运行时真源 [`prefs.ts`](../packages/dsh-invest/src/shared/prefs.ts) 的 `PREF_FIELDS`，
两者一致由 `tests/host/config.spec.ts` **逐项比对**守住（schemastery 要字面量字典，
这条一致性没法靠类型守 —— 第一版担心的「界面能点、点了没反应」因此有了专门用例）。
字段全部 `.volatile()` + `.loose()`，两个修饰符都走 `volatileField` 特征探测；
**`Volatile` 引用必须 `get()` 读**的坑有专门用例钉住。
客户端：[`settings.ts`](../packages/dsh-invest/src/client/settings.ts)（乐观回显、写被拒则回滚）、
[`components/settings-card.tsx`](../packages/dsh-invest/src/client/components/settings-card.tsx)、
延迟 `ctx.inject(['configForms'])`。当前**一个**行为偏好（`panelSwitch`：后台会话要面板时直接切 / 先问；
真源是 `prefs.ts` 的 `PREF_FIELDS`；显示类那三条随阶段页退役），`verify.mjs` 会走**真 config**（含 `Volatile` 引用）解析一遍。
第一版猜的「设置面板是 A1 的用户可见落点」也成立：语言选择行由语言插件自己注册。

**A3 · 二次挂载守卫。** `entrySeated`（[`services.ts:43`](../packages/dsh-invest/src/client/services.ts)）
读 `slots.entries(name)` 的**原始账本**，`options.id` 或 `options.key` 命中即判已挂载。
三个调用点：[`index.ts:95`](../packages/dsh-invest/src/client/index.ts)（`apply` 开头）、
`:145`（`shell.overlay` 注入回调内）、`:212`（`sidebarRightTabs` 注入回调内）。
第一版记的是 2 处。**失败开放**：类型上标为可选，探测不到就退化为放行。

> 与参照实现有一处**刻意的差异**，别当成抄错：dsh-context v0.70.0 的 `entrySeated`
> 只匹配 `options.id`，且**只有一个调用点**（它把竞态改由 `placement.ts` 的逐挂载布尔量处理）。
> 我们两处都匹配、有三个调用点，是因为我们多挂了 `shell.overlay` 那一层。
> 换句话说：**同一条纪律，兑现方式按各自的挂载面数量而定。**

**A4 · 错误边界与数据态。** 边界已落地（[`error-boundary.tsx`](../packages/dsh-invest/src/client/components/error-boundary.tsx)：
class 组件、`getDerivedStateFromError` + `componentDidCatch`、重试是真的重挂子树、
容器带 `role="alert"`；用例 `tests/client/error-boundary.spec.tsx`）。
数据态约定已成文，且第一版提的「五态」被**重塑成更好的一版**：不是五个枚举值，
而是**两种面处理刻意不同** —— 展示面 fail open 到默认值、编辑面未读到就不画值行
（[`AGENTS.md`](../AGENTS.md) 的「数据态约定」；参考实现与用例见其中）。
**仍开着的**是行情/持仓那三态：它们是写下来的契约，不是被验证的代码 ——
[`COMPATIBILITY.md §7.8`](../COMPATIBILITY.md) 自己就这么写着。见 §3 第 9 条。

**A5 · 容器查询。** [`styles.ts`](../packages/dsh-invest/src/client/styles.ts) 有 2 条 `@container`、
**0 条 `@media`**；`tests/client/styles.spec.ts` 盯着这条。
第一版预言的「英文文案进来会立刻暴露截断」没有变成事故，因为它是在 A1 那批里**同时**做的。
⚠️ 但要知道一处**判据的边界**（本次复核新发现，见 §5.2）：构建期的**主题令牌**检查读不到
DSH 安装时会打印一行说明并**跳过** —— 也就是在干净的 CI runner 上它是 no-op。
容器查询与类名覆盖这两条不受影响（它们只看本仓文件）。

### B 类 · 工程基础设施

**B1 · 测试 —— ✅ 已结清，且第一版指出的那个结构限制是被另一层接管的。**
21 个 spec / 389 用例，两个 vitest 项目（host 走 node、client 走 jsdom + 真 React）。
替身模拟了 cordis 的两条语义（**pending inject 在服务到达时重放**、**effect LIFO 清理**）：
`tests/client/helpers/harness.ts` 的 `TestCtx`（注意：`TestClientCtx` 是 **dsh-context** 那个替身的名字，
我们的叫 `TestCtx`）；另有 `TestSlots`（暴露 `entries()`，
A3 的守卫靠它）与 `TestLocale`。

> 第一版对 `verify.mjs` 的批评（「手写调用函数组件而不是真渲染」，旧 `:382`）**已经不成立**：
> 那个脚本现在**不再手动调用组件**，并把这条限制**写成了显式分工** ——
> 它只断言席位 key、banner id、`apply` 的清理、路由与访问门，
> **渲染断言一律归 `tests/client/`**（[`verify.mjs:15`](../packages/dsh-invest/scripts/verify.mjs)、`:369`）。
> 第一版的诊断是对的，药方不对：缺口不是被 `verify.mjs` 补上的，而是被**新增的那一层**接管的。

**B2 · lint / 格式化 / pre-commit —— ⚪ 仍未做，是决定而不是拖欠。**
没有 oxlint / eslint / prettier / husky。CI 明确不跑源码卫生那一族，理由写在
[`ci.yml`](../.github/workflows/ci.yml) 头部（*让它们拦下每一次推送，等于让公开仓库的徽章常年是红的*）。
结论另记于 [`COMPATIBILITY.md §7.6`](../COMPATIBILITY.md)。
⚠️ **第一版的建议（只补一个 husky pre-commit，因为它拦在提交前、不产生红徽章）没有被采纳，
也没有被否决** —— 它现在是**没人认领的一个选择**。这是本文与实现之间唯一一处「建议落空」，
也是最容易消失在缝隙里的一条：各篇的「不做」清单里没有它，待裁决清单里也没有它。
（对照：dsh-context 真有一个 `.husky/pre-commit`，内容是一行 `pnpm run check`。）

**B3 · 开发闭环 —— ✅ 已结清。** `scripts/watch.mjs` / `web.mjs` / `register.mjs` 都在。
`watch` 的立足点是第一版没说到的那条：每次重建后**直接说明该重启 dsh 还是刷新页面**
（host 半是 Node 模块，刷新不会重载它）—— 把这条知识放在**唯一会触发重建的地方**。
`.tmp/` 放 pid，已 gitignore。

**B4 · 类型产物 —— ⬜ 仍开着，而且是本次复核里最尖锐的一处文档自相矛盾。**
- **现状**（[`COMPATIBILITY.md §7.4`](../COMPATIBILITY.md)）：`exports` 无 `types` 条件、
  `files` 无 `.d.ts`、`tsconfig` 是 `noEmit`、没有 `check:consumer-types` ⇒ **今天确实没有类型产物**。
- **目标**（[`02-repo.md §5.1`](./architecture/02-repo.md)、[`08-engineering.md`](./architecture/08-engineering.md)）：
  **client 半必须出类型，而且是不对称的** —— 类型进 `lib/types/**`、`exports` 指过去、
  再加一条 `check:consumer-types`（用「只消费类型的浏览器工程」typecheck 构建后的 `lib/types`，
  `skipLibCheck: false`）。理由很硬：子插件要写 `import type {} from 'dsh-invest/client/service'`
  来触发 `declare module` 的类型合并，拿不到类型它就只能在 `(ctx as any).invest` 里瞎摸。
- **两处不是矛盾，是「今天」与「目标」**；但目标那两件东西**都还不存在**。
  它真正承重的一刻是第一个子插件落地（M5）。**建议把它的定性从「已接受的限制」改成
  「M5 的第一个阻塞项」** —— 因为 [D-07](./architecture/02-repo.md#d-07) 的「子插件只 `import type`」这条纪律，
  在没有类型产物时是**无法被验证的**。

**B5 · 文档 —— ✅ 已结清。** `AGENTS.md` / `COMPATIBILITY.md` / `CONTRIBUTING.md` / `README.md`、
包内 `README.md` + `README.en.md`、`docs/architecture/` **13 篇 + 索引**。
`docs/` 已不再是 gitignore 对象（[`.gitignore`](../.gitignore) 的注释说明了为什么：
M0 起架构文档是**交付物**而非本地笔记）。

> ⚠️ 但本次复核时工作区里 `docs/` 整体仍是**未跟踪**状态（`git status` 显示 `?? docs/`）——
> 这 3k 行文档还没进版本控制。这是仓库状态问题，不是 dsh-context 缺口，但值得先处理掉。

### C 类 · 路线差异

**C1 · 兼容门禁 —— 🟡 第一版要的那条「写下来的决定」早已交付，而它在本轮复核期间被翻转了。**

**C1 · 兼容门禁 —— 🟡 第一版要的那条「写下来的决定」早已交付，而它在本次复核期间被翻转、并且已经落地。**

第一版要的「写下来」做到了：[`COMPATIBILITY.md §1`](../COMPATIBILITY.md) 的标题就是
「宿主兼容声明：本插件**没有**准入门禁」—— 预检只审 `@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*`
两族，当时的 peer（`schemastery` + `react`/`react-dom`）**一个都不匹配**，所以无事可判；
`engines.dsh` 刻意不声明，因为那是个没有读者的字段。第一版对机制的描述仍然成立。

> ⚠️ **2026-10：这条决定被推翻了，请以 [U-11](../COMPATIBILITY.md#u-11) 为准。**
> 它新增了一段取证更新并给出 **✅ 已定（方案 2）**：只声明**两个** peer ——
> `@deepseek-ai/dsh-client-ui-primitives` + `@deepseek-ai/dsh-client-ui-dockkit`，
> 范围 **`>=0.2.0-rc.2`（无上界）**、两条都 `optional: true`，两个包同时进本包自己的
> `devDependencies`（pnpm isolated linker，只为类型）。取证把旧理由的三处都推翻了：
> 预检**只**读 peer 的 semver 范围（不扫 import、不查包存在性）、体积代价是零
> （两个包本来就在 GUI 的 `PLATFORM_MODULES` 里），而**真风险不是「被审查」** ——
> 我们是 **bundle**，peer 不满足的后果是 `skippedBundles`：**patch 层永不加载 ⇒ tab / 路由 /
> 设置卡片全没，而且宿主原文说这种跳过 "nothing is printed"**。

**而且它已经落地了**（就在本文复核期间）：`package.json` 现在真的有那两个 peer
（`>=0.2.0-rc.2`，`peerDependenciesMeta.optional` 两条都在）、`devDependencies` 里钉住
`0.2.0-rc.2`，jsdom 侧的最小替身也已就位（`tests/client/helpers/primitives-stub.tsx`，
`verify.mjs` 里也有对应替身）。所以 §0 那一行现在是**「预检会读我们」**，不再是「无事可判」。

对本文的含义：本插件**开始被预检审查**，而且处境比 dsh-context 更硬 —— 它至少有运行时探针 +
降级单元 + 升级弹窗，但那些都是 **peer 满足之后才跑得起来的代码**；我们是 bundle，
`skippedBundles` 时**连跑的机会都没有**，所以"探不到原语就给提示"在结构上做不到。

> ⚠️ **两处措辞滞后于代码，都还没改**（见 §5.2）：
> ① [`COMPATIBILITY.md §1`](../COMPATIBILITY.md) 的**标题**仍是「本插件**没有**准入门禁」，
> 而 §1 的表格**仍只列旧的两行**（正文已加「2026-10 修正」段，并说明下面描述的是"曾经的"状态）；
> ② §1 里那句「本插件不 value-import 任何 `@deepseek-ai/dsh-*` 包」**现在是错的** ——
> [`window-layer.tsx:45`](../packages/dsh-invest/src/client/invest/window-layer.tsx)
> 真实 value-import 了 `@deepseek-ai/dsh-client-ui-primitives` 的关闭图标
> （源码注释自己就说这是「**真实 value import**，不是类型边」，并称它是 peer 声明的诚实来源）。
> 也就是说：**代码比文档先走了一步**，而这恰好是 [U-11](../COMPATIBILITY.md#u-11) 那条决定要的形态。

> **另一处措辞要纠正**：[`08-engineering.md §1.6`](./architecture/08-engineering.md) 写
> 「今天我们一个 `@deepseek-ai/*` 依赖都没有」—— **这句是错的**：
> `peerDependencies` 里有 `@deepseek-ai/schemastery`（现在还有两个 `dsh-*`）。
> 正确、也更有说服力的说法是 COMPATIBILITY §1 那个**两族**版本：
> 预检只看 `@deepseek-ai/dsh` 与 `dsh-*`，而 `schemastery` / `react` 都不在这两族里。

**C2 · 出站 schema 校验与缓存语义 —— ⬜ 本文唯一还被别的文档引用的缺口。**
[`COMPATIBILITY.md §6`](../COMPATIBILITY.md) 直说：出站值**没有 schema 校验**（因为它是静态常量表），
接真实用户数据（持仓/成交）之前必须补，并**同时**决定缓存语义（当前一律 `no-store`）。
引用它的正是 [`03-core-plugin.md §2.3`](./architecture/03-core-plugin.md)（「本文的 C2 缺口」），
以及 [`08-engineering.md`](./architecture/08-engineering.md)（「沿用仓库既有的 C2 分析」）。
**所以 C2 这个编号是承重的，不能动。**

这条现在劈成两半，别混：
1. **出站校验**：仍是缺口（C2 本体，无人待裁，属 M1）；
2. **承载与鉴权**：`03 §2.3` 写的「沿用现有 loopback 门、不引入 token 体系」
   **已被 [`08 §1.1`](./architecture/08-engineering.md) 推翻**（该走 `connection.fetch` 白拿宿主的
   信任围栏：Host 头 + `sec-fetch-site` + Origin 同源），且 08 声明「与前几篇冲突时以本篇为准」。
   这一半升级成了待裁决项 **[U-07](./architecture/08-engineering.md#u-07)**（见 §3 第 4 条）。

**C3 · 状态管理 —— 🟡 第一版的「全缺」已不成立。** 现在至少有：偏好 store（乐观 + 回滚）；
client 侧插件宿主服务（三个注册表 + 每作用域窗口状态；**快照只在变更时换新**，
因为 `useSyncExternalStore` 靠引用相等判变化；**无操作不提交**，否则一次点击引发全工作台重渲染）；
host 侧服务层（选源 + as-of 缓存 + 单飞 + 回声校验）。
**仍缺的**是接入真实数据后的竞态面，以及**一类跨重挂载存活的容器**：
窗口管理器要求「每次激活一份 store」，而设置是模态 —— 事件总线/模态 store 这一层没有对应物。

**C4 · 样式体系 —— 🟡 只剩第一版自己更正过的那条。**
我们保持字符串 CSS + `.dsh-invest-*` 扁平命名空间 + 构建期检查，**不迁 Tailwind**。
第一版末尾那条自我更正（dsh-context 的 `:has()` 共处技巧针对**会话中列**，
而本插件注册的是右侧栏 tab —— 那里没有输入框也没有宽度手柄）**依然成立**，不需要移植。
实质缺口（容器查询）已关（A5）。
（顺带修正第一版一个计数：dsh-context 的 `styles/` 是 **18 个 CSS 文件** =
`tailwind.css` + `base.css` + **16** 个 per-component sheet，不是 18 个 per-component sheet。）

**C5 · 更新提示 / 升级门 —— ⚪ 刻意不做，但从「基建缺口」变成了「产品决定」。**
[`COMPATIBILITY.md §7.2`](../COMPATIBILITY.md)：预览版的版本噪音大于收益。
第一版说「有了 A2 的设置面板后，落点才存在」—— **A2 已落地，落点现在有了，只是仍然选择不做。**
（对照：dsh-context 这一套是齐的 —— `latestVersion.ts`（npm→npmmirror，1h TTL）、`updatePill`、
`upgradeGate`。）

**C6 · 发布流水线 —— ✅ 符合设计，且第一版说的那个「缺」基本不成立。**
[`release.yml`](../.github/workflows/release.yml) 是 `workflow_dispatch`
（注释里写明「需要自动发布时把 `on:` 换成 `push: tags` 即可」），`contents: write` + `id-token: write`，
`pnpm publish --provenance`。第一版说这个理由**优于** dsh-context 的 tag 触发，仍然成立。
它说「只缺一个 release notes 模板」—— 模板与渲染脚本现在都有了：
[`.github/release-notes/TEMPLATE.md`](../.github/release-notes/TEMPLATE.md) 供人写五节正文，
`scripts/release/notes.mjs` 追加安装命令、包清单与 compare 链接；workflow 在打包前校验，
建 Release 时用渲染结果。自动 notes 在本仓库不可用：提交直接进 main、不靠 PR，
`--generate-notes` 只会生成一行 Full Changelog（2026-12-04 的 `v0.5.0` 就是这样）。

---

## 2 · 第一版之后长出来的东西（它当时无法评估的部分）

第一版只认识「双半 + 一个阶段表 + 一条路由」。现在核心包有一套数据基础架构与一个窗口管理器。
这些**在 dsh-context 里没有对应物**（它是会话上下文插件，不做数据、不做窗口），
所以这一节不是「缺口」，而是**对照轴之外的既有资产** —— 但其中两处与参照物仍有可比性。

| 资产 | 位置 | 一句话 |
|---|---|---|
| 契约层 | `src/shared/market/**` | 标识模型 / 时间轴（含知识时间）/ 读取结果 / 覆盖判定 / wire 类型；纯函数、零宿主依赖 |
| 通用注册表 | [`registry.ts`](../packages/dsh-invest/src/shared/registry.ts) | 同 id 抛错 / disposer 身份检查 / 通知逐 listener 隔离 |
| 存储 | `src/host/storage/**` | 四张表、`per-record` domain、记录键单射编码、加载期往返自检、门面三态 |
| 数据源 | `src/host/providers/**` | provider 契约（**IO 由核心递进来**）、严格 CSV、`user-file`、注册表 |
| 服务层 | [`market-data.ts`](../packages/dsh-invest/src/host/service/market-data.ts) | 选源 → as-of 缓存 → 单飞 → 回声校验 |
| 窗口管理器 | `src/client/invest/**` + [`frame-batch.ts`](../packages/dsh-invest/src/client/frame-batch.ts) | 三个注册表、作用域窗口状态、几何数学、每帧批处理、窗口层组件 |

**与 dsh-context 的对照仍然有意义的两处：**

1. **IO 由核心递进来**（[`providers/types.ts:30`](../packages/dsh-invest/src/host/providers/types.ts)
   的 `ProviderPorts`）把「子插件不许绕过服务面自己取数」从文档搬进了类型：provider 拿不到 `fetch`，
   所以**绕不过去**。dsh-context 没有这一层（它不取数）。**但它的实现是空的，见 §3 第 2 条。**
2. **存储 domain 的形状是结构化重述的**（`src/host/storage/shape.ts`），
   不 `import { defineDomain }`：① 静态 import 失败会让**整个 host 插件加载不了**；
   ② 声明 `@deepseek-ai/dsh-storage-domain` 会让预检**开始审查**本插件，而那道门跨过去就回不来。
   这是 C1「没有门禁」的直接后果，与它接受的风险（探测点只有 `open()` 后第一次读写）
   一起记在 [`COMPATIBILITY.md §7.9`](../COMPATIBILITY.md)。

**但要如实说清「资产」的真实状态** —— 本次复核最重要的一条更正：

> **数据基础架构是「库已写好、还没有接线」。**
> [`src/index.ts`](../packages/dsh-invest/src/index.ts) 只 import `config`、`host/storage`、
> `shared/locale`、`shared/stages` —— **既没有 import `host/providers/**`，也没有 import `host/service/**`**。
> `createMarketDataService` 的唯一调用者是 `tests/host/service.spec.ts`。
> 也就是说：**即使明天给 IO 端口一个实现，也还没有任何人会去问它要数据。**
> 存储那一半不同：它**已经**接进 `apply`（`ctx.inject(['storageDomain'])`），
> 但**零生产调用者**、且从没在真实宿主上跑过（目前全部证据来自假替身）。
>
> 所以 `AGENTS.md` 那句「缺的是把它接上网络与磁盘的两段」对**磁盘**那一半是**不准确**的：
> 存储→磁盘的桥**在**（缺的是调用者）；真正没有的是**本地文件读端口**与**网络出站端口**，
> 那是两条不同的路。见 §5.2。

---

## 3 · 今天真正开着的缺口

按「是否挡住下一个里程碑」排。每条都标出**决定归属** —— 是没人做，还是卡在一个待裁决的决定上。

### 3.0 台账（✅ 本轮已修；留档以免重犯）

复核开始时，那份决策台账（现已并入各篇）**不能**被当作决定真源 —— 它的编号本身是坏的。
下面每一条都已在本轮修掉，**记录下来是因为它们全是"看起来正常"的错**：

| 当时的缺陷 | 现在 |
|---|---|
| **`D-12` 定义了两次**（生命周期三段 / 几何纪律），于是仓库里每一句「见 [D-12](./architecture/11-layering.md#d-12)」都是歧义的 | 几何那条改成 **`D-12b`**（按 `D-11b` 的后缀纪律，不重排），并在依据列注明补号原因 |
| **`01-scope.md:221` 引用了一个不存在的 `D-14`**，把 `U-01` 说成「已裁定」而台账里它还是待裁决 | `U-01` 标成 ✅ 已裁定并指向 `D-04`；`01-scope` 改引 `U-01`。**`D-14` 现在是真号**（见下一行），不再是幽灵 |
| **三处把 U 号写成了 D 号**：`08:30`（应为 [U-07](./architecture/08-engineering.md#u-07)）、`08:107`（应为 [U-11](../COMPATIBILITY.md#u-11)）、`08:153`（应为 [U-04](./architecture/08-engineering.md#u-04)） | 三处都改对 |
| **另有三处把「B+C 数据源」记成 `D-04`**（`D-04` 是"核心 = 包"，数据源是 `D-02`）：`02-repo.md:116`、`12-user-data.md:26`、`:55` | 三处都改成 `D-02` |
| **八个开放问题没有并进 09**，只散在各篇的「待你裁决」段里 | 并入原台账 §2.1 为 **`U-16`–`U-20`**（联动位默认值 / `home` 建议还是强制 / `paper`·`live` 归属 / 策略载体 / 订单意图+`unknown` 表）；`12` 的 tab 列表与 dashboard 状态那两条由 **`U-06`** 分流 —— 它在本轮**已被裁定**：**布局 + tab 列表进浏览器 `localStorage`，dashboard 等用户数据进 host storage domain**（布局这一半没有实现，现状见 [13](./architecture/13-layout-state.md)）（注意这个结论**推翻了 U-06 自己的推荐**，原台账已按裁定改写，`D-13` 也补了范围限定）。原台账另加了编号纪律段：`D-xx` 只给已定、`U-xx` 只给待裁决、插入加后缀不重排 |
| **`07:123` 自相矛盾**：说 `open()`/读写/三态「未做」，紧接着的 `:124-127` 把它们标成 ✅，而 `src/index.ts` 确实回报 `storage` | 改成一句指向下一格的正常说法 |
| **`COMPATIBILITY §1` 的标题与表格滞后于它自己的正文**（正文写了「2026-10 修正」，标题仍是「没有准入门禁」） | 标题改为**「有准入门禁(2026-10 起)」**，表格补上两个 `dsh-*` peer 与「被预检审查」列，并把 `skippedBundles` 那段提为小节重点 |

**现在的状态**：读 09 得出的「已定/未定」结论可以直接用；本文下面每一条也都复核过代码。
唯一要记住的是**时效**（见文末「本文的时效边界」）—— 本轮的改动与仓库里并发的改动是同一批文件。

### 3.1 缺口表

| # | 缺口 | 性质 | 决定归属 |
|---|---|---|---|
| 1 | **数据路径没有接进插件**（providers/service 不被 `apply` import） | 库已写好、无接线 | 无待裁 |
| 2 | **provider IO 端口的实现**（网络出站 + 本地文件读的围栏） | 契约已定义、实现为空 | 无待裁（**不是** [U-07](./architecture/08-engineering.md#u-07)） |
| 3 | **出站 wire schema 校验 + 缓存语义**（C2） | 接真实用户数据前**必须**补 | 无待裁；M1 |
| 4 | **首个真实数据源 `public-endpoint`** | 未做 | [`U-02`](./architecture/01-scope.md#u-02)（覆盖哪个市场） |
| 5 | **HTTP 面的承载与鉴权** | 待裁决 | [`U-07`](./architecture/08-engineering.md#u-07)（代价：前缀变 `/api/dsh-invest/*`，碰 [D-08](./architecture/02-repo.md#d-08) 身份） |
| 6 | **「子插件永不 value-import 核心」的构建期纯度门不存在** | 决定 [D-07](./architecture/02-repo.md#d-07) 依赖它，机制缺席 | 无待裁；第一个子插件落地时立刻承重 |
| 7 | **类型产物 + `check:consumer-types`**（B4） | 目标已定、实现缺席 | 等第一个子插件（M5） |
| 8 | **时序存储的物理格式与双时间范围** | 纯待裁决 | [`U-03`](./architecture/01-scope.md#u-03) / [`U-10`](./architecture/05-data.md#u-10) |
| 9 | **行情/持仓的数据态三态**（loading / 空 / 陈旧） | 契约已写、代码为空 | 与 #1/#3 同一批 |
| 10 | **窗口层挂在 root 席位**（`04` 已裁定那是错的位置） | **已知错误的现行实现** | 无待裁（`07` M2 的 ⬜ 项） |
| 11 | **缓存键没有工作区维度**（`05` 要求缓存绝不跨工作区命中） | 潜在设计缺口 | 无待裁（`05` 已要求，实现未跟上） |
| 12 | **子插件族 / 类型契约面** | 未开始 | [`U-05`](./architecture/02-repo.md#u-05) |
| 13 | **门禁已开，但两个 peer 里有一个还没被用到**：`ui-primitives` 有真实 value import（关闭图标），而 `ui-dockkit` **在 `src`/`tests`/`scripts` 里一次都没被 import** | 决定与实现一致（[U-11](../COMPATIBILITY.md#u-11) 明确要两个），但**收益目前只有一个图标** | 决定已下（[`U-11`](../COMPATIBILITY.md#u-11) ✅ 已定）；要收窄范围得先改决定 |
| 14 | **布局落盘与会话作用域窗口层**：窗口与页面栈只在内存，布局落盘未做（[04 §5](./architecture/04-window-manager.md) + [13](./architecture/13-layout-state.md)） | 代码未动 | 无待裁；`07` M2 的 ⬜ 项 |

### 3.2 几条要多说两句的

**第 1 · 数据路径没有接进插件。** `src/index.ts` 的 import 列表里没有 `host/providers/**`
也没有 `host/service/**`；`createProviderRegistry` 只被 `market-data.ts` 调用，
`createMarketDataService` 只被测试调用。**这条比「缺 IO 端口」更靠前**：
先把库接进 `apply`，才谈得上给它一个端口。

**第 2 · IO 端口。** `ProviderPorts` 定义了 `readTextFile` / `getJson` / `now` / `warn` 四个能力
（`src/host/providers/types.ts`）—— 名称即权限：provider 拿不到 `fetch`，所以绕不过服务面。
**那六条义务的权威清单不在类型注释里，在 [`07 §3`](./architecture/07-trust-and-roadmap.md)**：
超时 / 并发上限 / 响应体大小上限 / 重定向次数限制 / 只允许 `http(s)` / 明确的 UA
（"UA" 在整个 `src/` 里搜不到 —— 它只是文档义务）；路径围栏三层（词法包含 → 是文件 → `realpath`）
与**必须带分隔符比较**那条教训同样写在 07。类型注释只列了其中几项（超时、并发上限、响应体上限）。
但 `src/` 里**没有任何实现**：唯一满足它的是测试里的假 ports（`tests/host/providers.spec.ts`），
`readTextFile` 只有一个消费者（`user-file.ts`），**`getJson` 连一个消费者都没有**。
所以那些义务今天**是文档而不是代码**。
⚠️ **它不受任何决定阻塞** —— 没有任何 `U-xx` 提到它（`AGENTS.md` 与 `README.md` 把它和 HTTP 面
一起归给 [U-07](./architecture/08-engineering.md#u-07)，那是不准确的：[U-07](./architecture/08-engineering.md#u-07) 只讲**入站** HTTP 面的定位与承载）。

**第 6 · 纯度门。** [D-07](./architecture/02-repo.md#d-07) 写的是「子插件永不 value-import 核心（只 `import type`）；
**构建期纯度门守第一条**」。但 `scripts/build.mjs` 的预构建自检里**没有任何跨包 value-import 检查**，
`tests/` 与 CI 里也没有。第一版没有这一条（当时没有子插件，问题不存在），
但**决定已经写下、机制没有** —— 这种「决定先于机制」的缺口正是这份文档该抓的。
（顺带：`AGENTS.md` 的验证链表说 `build` 跑「**四条**预构建自检」，实际是 **5 条**
（第 5 条是 JSX 标识符检查）；而 [`08 §3.1`](./architecture/08-engineering.md) 列的「五条」里
那条纯度门**并不存在**。）

**第 10 · 窗口层的位置。** [`04 §0.6`](./architecture/04-window-manager.md) 已用证据说明：
外壳挂在会话作用域的席位（`sidebar.right.pane.tab`）上，因为工作区要从 `sessionId` 推出来，
而 **root 席位（含 `shell.overlay`）拿不到 `sessionId`**；窗口层今天仍在 `shell.overlay`，
只画 `global` 浮窗（`src/client/index.ts` 的 `dsh-invest.windows` 席位），
[`07` M2](./architecture/07-trust-and-roadmap.md) 把它记成一个还没做的 ⬜ 项。
这属于承载面尚未落地，不是缺一个可有可无的功能。

**第 11 · 缓存键缺工作区维度。** [`05-data.md:259`](./architecture/05-data.md) 把这条标成
「★ 缓存绝不能跨工作区命中。**这条比①更硬，而且错了不会报错**」。
但 `src/host` 与 `src/shared` 里**没有任何 `workspaceId` / `sessionId`**，
缓存键是 `venue | … | range` 的形状。**今天不会出错（没人用），接线的第一天就会静默出错** ——
这正是那种「不写下来就会被破坏」的约束，写下来了、但还没进代码。

**第 13 · [U-11](../COMPATIBILITY.md#u-11) 落地后还剩什么。** [U-11](../COMPATIBILITY.md#u-11) 已裁定声明两个宿主 UI peer（见 C1），
而这条决定**自己**列出了要一起做的三件事。复核结束时的状态是**前两件已做、第三件结构上做不到**：

1. **测试替身 —— 已做**：jsdom 侧的最小替身已就位
   （`tests/client/helpers/primitives-stub.tsx`，`verify.mjs` 里也有对应替身），
   两个包同时进了 `devDependencies`（钉 `0.2.0-rc.2`）—— 这也是 pnpm isolated linker 下
   「只为类型而装」的前提。
2. **`COMPATIBILITY.md §1` 的措辞 —— ✅ 本轮已改完**：标题改成「**有**准入门禁(2026-10 起)」、
   表格补上两个 `dsh-*` peer 与"被预检审查"列、`skippedBundles` 那段提为小节重点；
   §2 的 `dsh.client.inject` 措辞也改成"信息性字段，基线模块不列"。
   顺带纠正了「不 value-import 任何 `@deepseek-ai/dsh-*` 包」那句错话
   （`window-layer.tsx:45` 真实 value-import 了 primitives —— 而那正是 peer 的**诚实来源**）。
3. **降级路径 —— 结构上不可能**：peer 不满足 = `skippedBundles` = 我们的代码一次都不跑，
   所以「探不到原语就给升级提示」做不到。能做的只有选对下界、在 README/COMPATIBILITY 里
   写明「低于该版本的宿主上本插件静默不加载」、并巡检宿主发布。

**但遗留一条**（本轮**没有**改，因为它要先改决定）：两个 peer 里 `ui-dockkit`
**至今在 `src`/`tests`/`scripts` 里一次都没被 import**，而 `window-layer.tsx` 自己的注释
就写着「只声明 peer 而不使用，预检就会开始读我们却换不到任何东西」。
[U-11](../COMPATIBILITY.md#u-11) 的 ✅已定 明确要两个，所以实现是**照决定办事**；但按那条标准衡量，
**今天开这道门换回来的只有一个关闭图标**。要收窄就回去改 [U-11](../COMPATIBILITY.md#u-11)（见 §3 第 13 条）。

**这一格是本文复核期间唯一「边查边变」的地方**（复核前半程 `package.json` 还是零 `dsh-*` 状态，
复核中途决定落地、`COMPATIBILITY §1` 先加修正段而后补表格），
所以它也是「读 09 与 COMPATIBILITY 必须回源核对」最好的例子：
**决定、代码、文档三者之间隔着一次真实的迁移，而迁移是逐文件的、不是原子的。**

---

## 4 · 明确不照搬 dsh-context 的

第一版把这一族记成「路线差异（知情即可）」。现在它们**大部分已经被写成了决定**，
落点集中在 [`COMPATIBILITY.md §7`](../COMPATIBILITY.md) 的「已接受的限制（刻意的，不是待办）」：

| 不照搬 | 理由 | 记录在哪 |
|---|---|---|
| 跳到设置的 DOM 驱动（`settingsJump.ts`） | 靠驱动宿主 DOM、按本地化文案找入口，本仓库无法在 CI 里验证那条路径；发一个无法验证的脆弱驱动比不发更糟 | §7.1 |
| 更新提示 / 升级门 | 预览版的版本噪音大于收益（落点已存在，见 C5） | §7.2 |
| 兼容矩阵测试（`tests/baselines.ts` + `tests/compat/`） | 要拉真实 dsh tag 并装依赖；成本由「支持多个宿主代际」证明，而我们没有宿主依赖（C1），矩阵能覆盖的极少。**加门禁时必须一起加** | §7.3 |
| `sessionProjections` / 投影单元范式 | 投资数据**不是会话日志** —— 这一半仍然成立，即使承载方式（C2 的另一半）已被 08 改判 | §7.5 |
| Tailwind v4 + 一组 per-component sheet | 我们的字符串 CSS + 构建期检查是**净收益** | 本文 C4 |
| 让 client 半不出类型 | **理由相反**：dsh-context 的 client 半没有外部消费者；我们的**必须**被 `import type` | [`02-repo §5.1`](./architecture/02-repo.md) |
| pre-commit 钩子 | **没人认领**（见 B2）—— 既不照搬，也没否决 | ⬜ |

**我们领先的地方**（第一版就点出、现在仍然成立，而且变多了）：构建期静态自检（第一版记 4 条，
实际 **5 条** + 产物自检）、`verify.mjs` / `verify-plugin.mjs` 两条**产物**链、
容器查询、语句/行 100% 的棘轮、严格 CSV 解析器、`ProviderPorts` 的类型级权限、
注册表的逐 listener 隔离、记录键的单射编码与加载期往返自检。
dsh-context 那边对应的资产是它的**兼容矩阵**与**运行时版本门**（peer 范围 + 探针 + 降级 + 弹窗）——
那是我们**刻意**不要的（C1），但要知道它是拿「少一层审查」换来的。

---

## 5 · 勘误

### 5.1 第一版中现已不成立的断言

路径那一族（`../src/**` → `packages/dsh-invest/src/**`）是全局性的，单独说一次：
核心包在 M0 搬进了 `packages/dsh-invest/`，**仓库根已经没有 `src/`**，第一版所有源码链接都失效。

| 第一版说 | 实际 |
|---|---|
| 被评估的是仓库根 `src/`：1.0k 行 / **0 个测试** | `packages/dsh-invest/src`：49 文件 / 6,606 行 / 21 spec / 390 用例 |
| dsh-context「src 13.4k / tests 22.5k」 | **23,658 / 41,271**。13,359 是 **v0.46.1** 的 src、22,488 是 **v0.49.3** 的 tests（严格 `wc -l`；把两个无尾换行文件的残行也算上才是 22,490）—— 两个数来自两个不同的旧版，且都不是 v0.70.0 |
| 全部 UI 文案硬编码中文（4 个文件、约 70 处） | 双语 + 编译期奇偶性；29 个字典 key + 双语 `stages.ts` |
| `stages.ts` 兼作文案与 HTTP 契约，「必须在 A1 里一起决定」 | 已裁定：路由返回双语 `{zh,en}`，**不提供 `?locale=`**（`COMPATIBILITY §3`）。第一版给的两条出路**都没走** |
| `package.json` 没有 `icon`；没有 `locale/en.json`；`dsh.client.inject` 是 `[]` | 三件都补上了。前两件有 `verify-plugin.mjs` 断言（`icon` 还有 ≤256 KiB 体积门），**`dsh.client.inject` 没有任何机器断言** |
| 零配置面；客户端不碰 `configForms` | **一个** volatile 行为偏好（`panelSwitch`）+ 设置卡片 + schema/字段名一致性用例 |
| 二次挂载守卫「没有任何守卫」 | `entrySeated` **三处**调用（`index.ts:95/145/212`） |
| 没有错误边界；没有数据态约定 | 边界已落地（含真重试）；数据态约定已成文，且**五态被重塑为「两种面」** |
| `styles.ts` 里**没有一条** container query | 2 条 `@container`、0 条 `@media` |
| 0 个 spec；`verify.mjs` 手写调用函数组件（`:382`）伪造渲染 | 21 spec / 389 用例（含真 jsdom 渲染）；`verify.mjs` 不再手动调用组件，并把「渲染断言不在这里」写成显式分工 |
| 没有 watch / web / register 三个脚本 | 三个都在，且 `watch` 会说明该重启还是刷新 |
| 无 `AGENTS.md`、无 `docs/compatibility.md` | 都在（`COMPATIBILITY.md` / `CONTRIBUTING.md`）；`docs/architecture/` 13 篇 + 索引 |
| `peerDependencies` 只有 react/react-dom，**没有任何** `@deepseek-ai/*` 范围 | 多了 `@deepseek-ai/schemastery`（不在 `dsh-*` 两族 ⇒ 仍然通过预检）。**但 C1 的结论在 2026-10 被翻转了**：[U-11](../COMPATIBILITY.md#u-11) 已定要声明两个 `dsh-*` peer（见 C1） |
| C5：「有了 A2 的设置面板后，更新提示的落点才存在」 | A2 已落地 ⇒ **落点存在了**；仍刻意不做，所以这条从「基建缺口」变成「产品决定」 |
| C6：「只缺一个 release notes 模板」 | 第一版复核成「自动 notes 基本可用」不成立：v0.5.0 只有一行 Full Changelog。模板与 `scripts/release/notes.mjs` 已落地 |
| 旧文说 dsh-context 的 `slots.register` 带 `locale: NS`「见 `services.ts:26-27`」 | 那两行只是**接口字段声明**；真正的实参在 8 个注册点（9 个注册里 1 个刻意不带） |
| 旧文说 dsh-context 有「18 个 per-component sheet」 | 是 **18 个 CSS 文件**（`tailwind.css` + `base.css` + **16** 个 per-component sheet） |
| 旧文把 `entrySeated` 的机理注释记在 `services.ts` | 机理注释在 `index.ts:55-61`，且它**只匹配 `options.id`**、只有**一个**调用点 |
| 建议补一个 husky pre-commit | **既未采纳也未否决**（见 B2）；这是一个没人认领的选择 |

### 5.2 复核时顺带发现的漂移（✅ 本轮已全部修掉，留档以免重犯）

它们与第一版无关 —— 是仓库自己长出来的"同类病"：**同一件事在两个文件里各写一遍，然后漂了。**
每一条都已改；把修复方式记下来，因为它们全是"看起来正常"的错。

| 当时漂的 | 现在 |
|---|---|
| `README.md` 状态表：`6,575 行 / 388 用例` | ✅ 实测 **6,606 / 390** |
| 参照项目数：`README.md` 与 `AGENTS.md` 说「四个」，`docs/architecture/README.md` 说「七个」 | ✅ 三处统一为 **8 个**（`references/` 下真实数量） |
| `README.md` 说架构文档「11 篇 + 索引」 | ✅ **13 篇 + 索引**（复核期间又落了 `13-layout-state.md`） |
| `README.md` 把「HTTP 面（只读路由 + 出站 schema）」整体记成 ❌ **未做**（卡在 [U-07](./architecture/08-engineering.md#u-07)） | ✅ 改成 🟡：**只读路由已挂**（`/dsh-invest/health`、`/stages`），未做的是**出站 schema**与**承载方式**（后者才是 [U-07](./architecture/08-engineering.md#u-07)） |
| 「接上网络与**磁盘**的两段」把两件事混成一件 | ✅ 改成：**接进插件**（`apply` 不 import providers/service）与**给 provider 一个 IO 端口**；并点明存储那一半**已经接进 `apply`**，缺的只是出站 schema 与承载 |
| IO 端口与 HTTP 面**都**归给 `U-07` | ✅ 改成：**只有 HTTP 面的承载**卡在 [U-07](./architecture/08-engineering.md#u-07)；IO 端口不受任何决定阻塞 |
| `AGENTS.md` 说二次挂载守卫「在两处调用」、`build` 跑「四条预构建自检」 | ✅ 改成**三处**（并列出 `shell.overlay` 那处）与**五条**（补上 JSX 标识符检查） |
| 原决策台账的 `D-12` 重复、三处 U→D 写错、三处 `D-02`→`D-04` 写错 | ✅ 全部修掉，详见 §3.0 |
| `07:123` 与紧邻的 `:124-127` 自相矛盾 | ✅ 改成一句指向下一格的正常说法 |
| **阶段数是三还是四，全仓不统一**（`11-layering` 定三段，而 `package.json` 描述、`locale/*.json`、包内 README 仍写四段含复盘） | ✅ **按 [D-14](./architecture/11-layering.md#d-14) 真删掉 `review`**：证号进 09、`stages.ts` 去掉第四段、`/dsh-invest/stages` 回三段、UI 渲染三段、6 处断言与 `build.mjs` 的 marker 同步改完（`check:all` 绿） |
| `packages/dsh-invest/README*.md` 里的 `./AGENTS.md`、`./CONTRIBUTING.md`、`./COMPATIBILITY.md` 链接是坏的（那三个文件在仓库根） | ✅ 改成 `../../…`。注意 `verify-plugin.mjs` 刻意允许它们指向仓库根，所以原来坏的是**发布出去的包**里的链接 |
| `08-engineering.md §1.6`「今天我们一个 `@deepseek-ai/*` 依赖都没有」 | ✅ 更正为「没有 **`dsh-*` 族**的 peer」（一直有 `schemastery`），并标注该结论已被 [U-11](../COMPATIBILITY.md#u-11) 推翻 |
| `COMPATIBILITY.md §1` 的标题与表格滞后于它自己的正文 | ✅ 标题改「**有**准入门禁(2026-10 起)」、表格补两个 `dsh-*` peer 与「被预检审查」列；§2 的 `dsh.client.inject` 措辞改成"信息性字段，基线模块不列" |
| `docs/architecture/README.md` 的文档地图只列 01–12，不提本文与三份仓库级文档 | ✅ 地图里加了**本文**一行（并注明"它是台账，不是真源"），另加一张「仓库级文档」小表列出 `AGENTS.md` / `COMPATIBILITY.md` / `CONTRIBUTING.md` |

**机制层**

- **主题令牌检查在 CI 上是 no-op**：`build.mjs` 读不到 DSH 安装时会打印一行说明并**跳过**
  （`ci.yml` 的注释也承认这点）。也就是说「构建期核对宿主声明过的令牌」这条领先能力，
  **只在装了 DSH 的开发机上真正生效**。类名覆盖与容器查询两条不受影响。
- **`dsh.client.inject` 与用法不完全一致**：客户端注入了 `sidebarRightTabs`，
  而提供它的是 `@deepseek-ai/dsh-client-ui-sidebar-right`，清单里只有 locale 与 ui-settings。
  按 `AGENTS.md` 新写的语义，该字段只影响 factory 预取 / prune 保留 / HMR 摘要，缺失是**静默**的。
  ⚠️ 但这项**已经被决定了**：[U-11](../COMPATIBILITY.md#u-11)「✅ 已定（方案 2）」末句写着
  「**不改** `dsh.client.inject`（基线模块隐式可用，加进去是噪音）」。
  所以真正的残余问题不是清单，而是 [`COMPATIBILITY.md §2`](../COMPATIBILITY.md) 的**措辞**
  —— 它说该字段声明「本插件会用到这两个包」，在新决定下这句话需要改成「基线模块不列」的表述。
- **存储门面从没在真实宿主上跑过**：`selfCheckDomain` 抓的是「类型加了字段、校验器忘了加」，
  而宿主接口漂移的探测点只有 `open()` 之后第一次读写 —— 这条风险是
  [`COMPATIBILITY.md §7.9`](../COMPATIBILITY.md) **已知且接受**的。一次真机探针就能把
  「记下来的风险」变成「证据」。

---

## 6 · 怎么重新核对这份文档

```bash
# 本仓规模(数字会漂,这是它的来源)
pnpm run test              # 21 spec / 390 用例

# 对照轴那一侧(引用的是哪个修订)
cd references/dsh-context && git log -1 --format='%h %ad %s' --date=short

# 本文引用最多的几条事实
grep -n "import " packages/dsh-invest/src/index.ts        # §3 第 1 条:数据路径没接线
grep -rn "ProviderPorts" packages/dsh-invest/src packages/dsh-invest/tests   # §3 第 2 条
grep -n "container:" packages/dsh-invest/src/client/styles.ts                # A5
grep -rnE "D-12b?|D-14|U-1[6-9]|U-20" docs/architecture/   # 台账已并入各篇，编号作为锚点保留
grep -rn "ui-dockkit" packages/dsh-invest/src packages/dsh-invest/tests      # §3 第 13 条(预期:无命中)
```

其余每条断言都给了 `file:line`。**改代码时请顺手核对本文的对应行** ——
这份文档的全部价值就在那些引用上；引用一旦失效，它就会退化成第一版那样一份「看起来还在」的清单。

### 本文的时效边界（写在最后，因为它比上面任何一条都更容易被忘记）

本文是**一份带时间戳的快照**，复核区间见 §0 与 C1 里那些「本轮复核期间」的注记。

- **§3.0 与 §5.2 是「已修」，不是待办** —— 它们记的是本轮修掉的东西；别把表格里的
  「当时…」当成现状。
- **涉及 [U-11](../COMPATIBILITY.md#u-11) / peer / 阶段数**这三处的结论最易漂：[U-11](../COMPATIBILITY.md#u-11) 在本轮中途落地，
  `review` 阶段在本轮被删。**以文件当前内容为准**，不要以本文为准。
- 本文引用的行号在文件被编辑后会漂，`file:line` 是**线索**而不是承诺。
- 若要判断某条缺口是否还在，**先跑上面那几条命令**再读本文。
