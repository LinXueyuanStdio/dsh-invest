# 08 · 工程约定与宿主接缝勘误

> 这一篇有两个作用：
> ① **勘误**——harness 源码调研推翻了我前几篇里的六处假设，逐条列出；
> ② **工程约定**——从四个参照项目里各抄什么、不抄什么，以及门禁链的形状。
>
> 凡是与前几篇冲突的，**以本篇为准**。

## 1 · 六处勘误

<a id="u-07"></a>
### 1.1 host 半的 HTTP：应该走 `connection.fetch`，不是裸 `webServer`

我先前（[03 §2.3](./03-core-plugin.md)、沿用仓库既有的 C2 分析）把"走裸 `webServer` + 自建 loopback 门"
写成了可选优化。**实际不是优化，是鉴权归属问题**：

| | 裸 `webServer.register` | `connection.fetch.register` |
|---|---|---|
| 入参 | `IncomingMessage` / `ServerResponse`，**你拥有整个响应生命周期** | 标准 `Request` / `Response` |
| 鉴权 | **没有**。行为者不经过任何围栏 | 自动套 `isTrustedApiRequest`：Host 头（loopback / bind IP / `trustedHosts`）+ 拒 `sec-fetch-site: cross-site` + Origin 同源 |
| 浏览器认证 | 无 | 有（401/403） |
| 路径 | 任意绝对路径（我们现在是 `/dsh-invest/*`） | **`/api` 之下的绝对路径** |

信任门**不在 webserver 里**，在 `packages/client/connection`：
`isTrustedApiRequest`（`api-request-trust.ts:121-151`）。
所以"自己写一个 `isLoopback`"是把一件宿主已经做好的事**重做一遍，而且做得更弱**
（它多了 Host 头校验、`sec-fetch-site` 拒绝、Origin 同源三条）。

**代价**：路径前缀要从 `/dsh-invest/*` 变成 `/api/dsh-invest/*`。
这是一个**对外可见的身份变更**（[02 §1](./02-repo.md) 把它列为不可动的四个身份之一），
所以它必须是一次**写下来的决定**，而不是顺手改掉。这条**仍待裁定**（`U-07`，见本节）。

### 1.2 `dsh.client.inject` 是**信息性**的到达顺序，不是注入

harness 的清单类型注释逐字写着 `inject` 是 "仅信息性，不是 cordis 注入"。
它在浏览器半被当作 **arrive graph 的边**（先到依赖再到自己），
与插件自己的 `export const inject` **完全是两回事**，也不能互相替代。
另有 `dsh.client.external` 表达"额外界里要请求的模块"。

三条硬事实：
- `platform !== 'web'` → **静默跳过**（不报错）；
- 声明了 `dsh.client` 但 `exports` 里没有 `"./client"` → **抛错**；
- 清单字段的运行时校验失败 → **抛错**（不是忽略）。

### 1.3 宿主**没有**通用的"per-plugin 非 Config 偏好面"

我先前在 [03 §6.1](./03-core-plugin.md) 把"布局落盘"给了两个选项（storage domain / localStorage），
并在 [06](./06-plugin-contract.md) 里假定了子插件可以用 `pluginSettings` 落私有设置。
**后者不成立**：`pluginSettings` 是 better-sidebar 自己发明的字段，
harness 里 grep 不到。宿主的偏好面**只有 `Config`（schemastery）+ `configForms`**。

所以：
- **核心的偏好**走 `Config` + `.volatile()`（这是唯一会出现在 Plugins 页的路径）；
- **子插件的私有设置**要么并进它自己的 `Config`（同样 `.volatile()`），
  要么自己开一个 storage domain。**没有第三条路，也没有"核心代管"这回事。**
  → [06 §2.1](./06-plugin-contract.md) 的 `settings` 声明字段据此改写：核心只提供
  "把某个插件私有设置存进核心 domain" 的便利方法，**不是**一个宿主级机制。

### 1.4 storage domain 的准确契约（含三条会把数据弄丢的规则）

我先前写的"`defineDomain({name, version, global})`，后端由 storage-json 承载"方向对，但漏了四条：

| 规则 | 后果 |
|---|---|
| `global.schema` **必须拒绝 `null`**（`null` 是"从未写过"的哨兵） | schema 允许 null ⇒ 哨兵与正常值无法区分 |
| **`version` 一 bump 而不声明 `compatibleVersions` = 数据消失** | `single` 布局要求**严格相等**；`per-record` 只接受 `version ∪ compatibleVersions`，不匹配的**单条文档被丢弃**（不是报错） |
| `per-record` 的 key 必须匹配 `[a-zA-Z0-9_-]+` | 直接用 `session:xxx` 或 `000001.SZ` 会被**拒绝** |
| `KvUnit` 的值必须是 **JSON 可序列化** | **放不了 `Buffer`/`Blob`**。大文件走附件子系统或自己写文件、domain 里只存路径与元数据 |

另外两条能力边界必须知道：
- **没有多表事务。** 同一 domain 只有**一条写链**（`update()` 是链上的原子 RMW）。
  跨表不变量要自己设计成"一个表 + 复合 value"或放进 global。
- 写路径严格是「先等后端持久化 → 再改内存 → 最后发 `domain/changed`」，
  所以"读到的"永远不落后于"写成功的"。

**`defineDomain` 是可以 import 的**（`@deepseek-ai/dsh-storage-domain`）。
dsh-git 之所以内联 spec、不 import，是因为它在 profile 里是软链、
"一条静态 import 解析失败就会让整个 host 插件加载失败"。
**这不是我们的约束**（我们正常装），所以照 harness 的推荐用 `defineDomain`。
但 dsh-git 的一条纪律要抄：**spec 与 schema 必须做 parse 往返自检**（见 §3.2）。

### 1.5 `Config` 的四个坑（`schemastery`，不是 zod）

1. **字段必须有 `.volatile()` 才会出现在设置 UI 里**；没有它，整条 namespace 都不出现。
2. **volatile 字段解析出来是 `Volatile<T>` 引用，不是值**，读当前值必须 `.get()`。
   直接读会拿到 `{}`，而 `.loose()` 会把它当成不认识的值**降级成默认**——
   表现是"配置里写了 hide，界面还是 show"（本仓库 AGENTS.md 已记录同一条）。
3. **volatile 的快照是深冻结的**：函数、class 实例、循环引用都会抛 `TypeError`。
   所以 volatile 字段只能是 plain object / array / 标量。
4. **禁止 volatile 嵌 volatile、禁止 volatile 出现在数组里**（要求固定的对象路径）。

还有一条与安全有关的：**环境变量的值一旦进 `default()`，就会被投影成设置卡片的数据源并广播到浏览器**。
所以"来自 env 的敏感值"**不能有 default**（dsh-git 的 `clientId` 就是这么处理的）。

### 1.6 `peerDependencies` 是唯一的兼容门，且 `caret` 跨不过 minor

预检只看 `peerDependencies` 里 `@deepseek-ai/dsh*` 的 semver range
（`plugin-compatibility.ts:61-88`，`includePrerelease: true`）。
`workspace:*` 视为"跟随当前运行时"，永不冲突。
不通过 → **该行 `disabled = true`，只在 stderr 留一行，插件静默不加载**。

对本项目的两个直接后果：
- ~~**今天我们一个 `@deepseek-ai/*` 依赖都没有**，所以预检**无事可判**，插件在任何版本都放行。
  这是有意的一致选择（[`COMPATIBILITY.md`](../../COMPATIBILITY.md) 的 C1），**继续保持**。~~
  ⚠️ **这句有两处错，2026-10 更正**：① 我们**一直**有 `@deepseek-ai/schemastery`
  （它不匹配 `dsh` / `dsh-*` 两族，所以确实不被审查 —— 准确说法是"**没有 `dsh-*` 族的 peer**"，
  不是"没有 `@deepseek-ai/*` 依赖"）；② "继续保持"已经**不成立**：[U-11](../../COMPATIBILITY.md#u-11) 已定声明两个 `dsh-*` peer
  并已落进 `package.json`，预检**现在会读我们**。见 [COMPATIBILITY §1](../../COMPATIBILITY.md)。
- 一旦我们为了让子插件用宿主的 UI 原语（`SegmentedControl`、`RiskConfirmation`…）
  而把 `@deepseek-ai/dsh-client-ui-primitives` 写进 peer，我们就**开始被预检审查**，
  并且必须接受它的 semver 语义。**这是一次性的门，跨过去就回不来。**
  → `U-11` 的最终结论见 [COMPATIBILITY §1](../../COMPATIBILITY.md#u-11)。

  > ⚠️ **2026-10：这道门已经跨过去了。** [U-11](../../COMPATIBILITY.md#u-11) 取证后**已定（方案 2）**：声明
  > `@deepseek-ai/dsh-client-ui-primitives` + `@deepseek-ai/dsh-client-ui-dockkit`
  > 两个 peer（`>=0.2.0-rc.2`、`optional`），并且已落进 `package.json`。
  > 取证推翻了本节这一段的旧前提 —— **真风险不是"被审查"，是 peer 不满足时
  > `skippedBundles` 让 patch 层永不加载（代码一次都不跑，且宿主不打印任何东西）**。
  > 结论以 [U-11](../../COMPATIBILITY.md#u-11) 与 [COMPATIBILITY §1](../../COMPATIBILITY.md) 为准。

## 2 · 四个参照项目：抄什么，不抄什么

| 项目 | 抄 | 不抄 |
|---|---|---|
| **deepseek-harness** | `packages/<域>/<包>` 布局；`exports` 的 `types` 条件 + `./src/*` + `./package.json` 三件；`cordis.patch.yml` 的 insert/patch 语义；**构建期纯度门**（跨插件取值导入 = 构建错误）；`shell.overlay` 作为帧级加法席位；`connection.fetch` 的鉴权围栏；`defineDomain` 全套；`home-paths` 的 `resolveDshHome`/`dshCachePath`；凭据服务 | 它的 `workspace:*` peer 约定（我们不是 workspace 内包）；Typert `@Remote` 路线（它会把我们拖进 `@deepseek-ai/*` peer，见 §1.6） |
| **DSH-better-sidebar** | 注册表 + 描述符层的**形状**（`register*` + disposer + `version`/`features`）；`ref + 每帧批处理 + 松手提交`；单实例浮窗框架（拖动/三向缩放/`clampOrigin`/仅按钮+Esc 关闭）；per-session 持久化的坑（每 scope 一个 debounce timer、逃生口 URL 参数、白名单重建式 sanitize） | 它的分栏树（只有一棵、被列宽锁死、无 x/y/w/h）；把宿主列当拖放属地；`tab.meta` 当持久化容器（无大小限制/无版本/无 schema）；`pluginSettings`（harness 没有这个东西） |
| **dsh-context** | 重型插件骨架（host/client/shared + contract 子目录）；**pending inject 的测试替身**（重放 + effect LIFO）；`DictKey` 编译期奇偶；兼容矩阵的四件套（BASELINE 常量 + 自述 + baselines 表 + `git grep` needle，含**否定性**断言）；"每个 UI 面一个 effect" | 它"client 半不出类型"的结论（我们的 client **必须**出类型，见 [02 §5.1](./02-repo.md)） |
| **dsh-git** | `selfCheck()` schema 往返自检；`storageStatus()` 三态 + `/health` 出站 + 客户端主动告知 + build 戳比对；`assertPersisted`（用户偏好写入必须核对真的落盘）；信封与错误码体系（**保留"比 internal 更具体"的那一档**）；loopback + 三层路径围栏（词法 → `isFile` → `realpath`）+ **分隔符比较**；客户端**单一收窄点** + 形状表 | `tables: {}` 单文档布局（实测 96 KB、写入放大 64%）；git 子进程那套边界（我们不执行外部命令）；它的"无 unit test"工程形态（我们已有 vitest + jsdom） |

## 3 · 门禁链

<a id="u-04"></a>
### 3.1 逐包跑，根目录一条命令

```
pnpm run check:all                       # 根；顺序不能换
├─ lint            oxlint type-aware（丢失的 promise / any / 未使用变量）；存量记
│                  scripts/lint-baseline.json，新增才失败
├─ duplication     jscpd（60 tokens / 6 行）；重复行总数对 scripts/duplication-baseline.json
├─ build:all       按固定清单逐包构建（pine → 核心 → 各 provider/子插件 → workbench → cli）
├─ 逐包 check:all  核心/ pine / 每个 provider / home / watchlist / asset / market /
│                  executor-context / workbench / cli 各自跑一遍
│   └─ 单包链路：build（build.mjs + build-types.mjs）→ typecheck → check
│                → verify → verify:plugin → test
├─ check:skill     技能文档里的路径引用仍然存在
├─ check:ui-primitives  ui-primitives 的 typecheck + test
├─ release:order   按 npm 安装时会解析的依赖段算发布顺序
└─ release:test    node --test 钉住 release:order 的判据
```

核心的 `check:all` 里没有单独的 `check:consumer-types` 步骤；类型产物由
`build-types.mjs` 生成，`verify:plugin` 校验 `exports` 与产物是否对得上。

`lint` / `duplication` 在这条链、本地与单独的 `.github/workflows/lint.yml` 上跑；
`ci.yml` 刻意不跑源码卫生那一族（见该 workflow 顶部注释），主 CI 的判据仍是
「构建得出来、装得上、加载得起来、行为对不对」。lint 基线只减不增（修复后跑
`pnpm run lint:update-baseline` 收紧）；duplication 基线是**上限**：涨了失败，降了只提示，
想收紧时跑 `pnpm run duplication:update-baseline`。

**没有覆盖率门**：`coverage` 脚本、vitest 的 `thresholds`、`@vitest/coverage-v8` 与 CI 的那一步
整条移除 —— 阈值一旦从「新代码必须有用例」变成「每一行都必须被执行」，剩下的只有为达标
写的测试，而代价是每次提交多跑一条最贵的命令。行为测试仍跑 `pnpm run test`。

**五条静态自检**（`build.mjs`，2026-11-27 核对）：

1. CSS 模板里有游离反引号 → esbuild 会报出指不到病根的语法错；
2. 重复选择器 → 后写的静默覆盖前者；
3. TSX 里用了不存在的 JSX 标识符（漏 import 的组件）；
4. 用了宿主**不存在**的主题令牌 → 整条声明被丢掉，界面悄悄退化；
5. TSX 里 `className` 用到、样式表里没有规则的类名 → "结构在、样式缺"。

跨包 value-import 今天**不是**构建期硬门；它靠代码评审、`verify.mjs` 的跨包产物断言
（平台种子模块必须 external）与各包自己的依赖声明来守。铁律本身不变。

### 3.2 三条"静默失败"的守卫（每一条都对应一类真事故）

| 守卫 | 防的是什么 | 出处 |
|---|---|---|
| **`selfCheck()` schema 往返** | TS 接口加了字段、zod schema 忘了加 → **写盘成功、下次 open 被 strip 丢数据**。做法：用全字段填充的探针 parse 往返，检查字段被 strip；**嵌套层单独再查一遍** | dsh-git `src/index.ts:448-503` |
| **`assertPersisted`** | `persist()` 故意不抛错 ⇒ 磁盘满时路由照样回 `{ok:true}`，而 health 同时说不可持久化 → **两条通道自相矛盾** | dsh-git `routes.ts:1713-1735` |
| **验收断言写在事件日志上** | 注册"成功一半"会留下**孤儿 id**：活着的 id 集合看起来完全正常，只有刷新能救 | better-sidebar `AGENTS.md` |

## 4 · 测试布局

- **按目录分项目**：`tests/host`、`tests/shared`、`tests/build`、`tests/scripts` 走 node；
  `tests/client` 走 jsdom（`vitest.config.ts` 的两个 `projects`）。**不是**按文件名后缀分流。
- **共享契约抽成 `tests/contract.ts`**：同一个一致性套件跑所有 provider 实现
  （照 harness 的 storage backend conformance suite 思路）。
- **替身必须模拟 cordis 的两条语义**（否则测试给的是假的安心）：
  1. pending inject **在服务到达时重放**；
  2. **effect LIFO 清理**。
  写法照 dsh-context 的 `tests/client/helpers/harness.ts`（`TestClientCtx`）。
- **核心多一条**：替身要能模拟"**子插件在我之后到达**"和"**服务消失再出现**"，
  因为这两条路径是 `ctx.inject` 回调**会被重放多次**的直接后果——
  回调体必须幂等，这条要有测试钉住。

## 5 · 反模式清单（都是别人的真实事故，不要重演）

| 反模式 | 事故形态 |
|---|---|
| 客户端包里 import 另一个插件的取值 | 构建期硬失败（纯度门）；绕过就是两份插件同时跑 |
| `ctx.get()` 采样一次服务 | 服务晚到 ⇒ **永远不接，且不报错** |
| 把可选服务写进静态 `inject`（或 `dsh.client.inject`） | 整行**永远 pending**，整个 Web UI 起不来 |
| `slots.register` 写成实例箭头函数 | effect 挂到服务自己的根 context，**per-plugin 清理静默失效** |
| 把 `Volatile` 当字符串读 | 读到 `{}`，被 `.loose()` 降级成默认 ⇒ "设置点了没反应" |
| 在 `container-type` 元素里 `position: fixed` | 包含块被改写；全屏层要 portal 到 `body` |
| 把每帧几何放进 React state | 每帧重渲染所有挂载内容（better-sidebar #315，三处返工） |
| 拖拽不写 abort 路径 | `pointercancel`/`lostpointercapture` ⇒ dragging 永久卡住 |
| 两个地方各存一份权威状态 | 两套持久化互相打架 |
| 一个 listener 抛错拖垮整棵树 | `notify()` 不隔离 ⇒ 第三方插件读错字段把整个侧栏换成错误条 |
| 依赖槽声明回调来拿服务 | 声明在前、服务在后 ⇒ **静默零注册**；必须 `ctx.inject([service], cb)` |
| 用 `--dsw-alias-brand-primary` 当强调色 | 它在本平台被绑到近黑/近白前景色 |
