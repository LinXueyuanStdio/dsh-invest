# Jev 决策模型 API：接入渠道、价格与 new-api 支持现状

**Status:** needs-triage
**Date:** 2026-12-01
**核对对象:** `api.typesafe.ai` + `docs.typesafe.ai` 线上文档；`QuantumNous/new-api` @ `04dfcbb`（2026-11-28，main）；`QuantumNous/new-api-plugins` @ main（TypeSafe 插件 v1.2.0）
**目的:** 回答「便宜的 Jev 接口在哪」「new-api 支不支持 Jev」，区分官方与蹭名的第三方站。
**关系:** 结论按 [17 §2 三道闸](../../architecture/17-data-source-plugins.md) 的风险口径评，但本文只做调研、不落 provider。

---

## 0 · 一句话

官方直连 `$42 / 十亿输入 token`（= **$0.042/百万**），输出免费，是本次核实到的**最低价**；OpenRouter、Venice 按同价转售，其余第三方站加价 **1.5～14 倍**。
new-api **核心不支持** Jev：`/v1/systemone` 只能由官方 TypeSafe 任务插件声明后挂上来，插件硬编码只认 4 个官方模型名；[issue #7727](https://github.com/QuantumNous/new-api/issues/7727) 仍 **open**（2026-10-10，无实质修复）。

---

## 1 · 官方渠道

### 1.1 模型、端点与定价（官方文档写明）

| 项 | 值 | 来源 |
|---|---|---|
| 端点 | `POST https://api.typesafe.ai/v1/systemone` | [API 参考](https://docs.typesafe.ai/api/system-one) |
| 模型名 | `jev-1.14.0`、`jev-1.13.0`；别名 `jev-latest` → `jev-1.14.0`、`jev-preview` → `jev-1.14.0` | [Models](https://docs.typesafe.ai/models) |
| 价格 | **$42 / Btok**，即 $0.042 / Mtok，**只收输入 token，输出免费** | [Models](https://docs.typesafe.ai/models)、[官网](https://typesafe.ai/)「$42 Per Billion input tokens」 |
| 上下文 | 单请求 64k / 单问题 32k；加 `TypeSafe-Danger-Zone-Long-Context: true` 升到 262k，单价不变 | [Models](https://docs.typesafe.ai/models) |
| 题型 | Choice / Score / Noul；Box 需 `jev-1.14.0` | [Models](https://docs.typesafe.ai/models) |
| SDK 默认 | `TYPESAFE_BASE_URL` 默认 `https://api.typesafe.ai`，`TYPESAFE_DEFAULT_MODEL` 默认 `jev-latest` | [Python SDK Constants](https://docs.typesafe.ai/sdk/python/api/constants) |

官方只暴露两个端点：`POST /v1/systemone` 与 `GET /v1/models`（[OpenAPI](https://api.typesafe.ai/openapi.json) 的 `paths` 只有这两条）。`typesafe.ai/pricing` 直接 302 到 [docs.typesafe.ai/models](https://docs.typesafe.ai/models)，定价页就是 Models 页。

### 1.2 限流与错误码（官方文档写明）

- 限流**按组织**：同时限 tokens/秒 与 请求/秒，具体数值只在线上的 [console 限流页](https://console.typesafe.ai/rate-limits) 显示，文档不公布 RPM 数字；超限返回 `429`（[Models · Rate limits](https://docs.typesafe.ai/models)）。
- 错误码：`400`（请求规则/`max_tokens_exceeded`）、`401`、`413`、`415`、`422`、`429`、`529 Overloaded`；`429`/`529` 建议指数退避，SDK 默认重试（[Request rules and errors](https://docs.typesafe.ai/api/errors)）。
- 请求硬限制：body ≤ 32 MiB、嵌套 ≤ 64 层、仅有限数字、支持 gzip/zstd 单层压缩（[同上](https://docs.typesafe.ai/api/errors)）。

### 1.3 免费额度

**查不到。** Models 页只写单价，Quick start 只写「去 console 拿 key」（[Quick start](https://docs.typesafe.ai/introduction/quickstart)），文档全文没有 free tier / 赠额 / 试用字样。`console.typesafe.ai` 对匿名请求返回 `403`（Cloudflare），本机无法核实注册是否赠额。第三方站宣传的「20 credits / 10 万 tokens」都是**它们自己的**赠额，与 TypeSafe 无关。

### 1.4 转售是否被允许

**官方明确禁止。** MCA §2.3「License Restrictions」(a)：不得 `sell, lease, loan, distribute, sublicense, disclose, or otherwise offer or make the Services available as a standalone service`（[MCA](https://typesafe.ai/legal/mca)）。把 Jev 包成一个对外售卖的 API 站，正落在这一条上。

### 1.5 同价的正规转售平台

不属于「便宜渠道」，但换支付方式时有用——标价与官方相同（$0.042/M 输入、输出免费），不开发自己的 Jev：

| 平台 | 端点与模型 | 说明 |
|---|---|---|
| [OpenRouter](https://openrouter.ai/docs/guides/community/jev) | `POST /api/alpha/decisions` 或 `POST /api/v1/systemone`，模型 `typesafe/jev-1.14`（别名 `~typesafe/jev-latest`） | 无需 TypeSafe 账号，按 OpenRouter 账户计费；262K 上下文，[模型页](https://openrouter.ai/typesafe/jev-1.14) 标 $0.042/$0 |
| [Venice](https://docs.venice.ai/models/jev) | `POST /api/v1/decisions`，模型 `jev-latest` | $0.042 / Free，匿名化，Beta |

OpenRouter 的 System One 面接受裸 Jev 名（`jev-latest` 映射到 `~typesafe/jev-latest`），所以 new-api 插件把 baseUrl 指到 `https://openrouter.ai/api` 在协议上对得上（未实测）；Venice 只有 `/api/v1/decisions`，插件接不了。OpenRouter 另一个面 `/api/alpha/decisions` 是它自己的 Decisions 协议，同样接不了。

---

## 2 · 第三方渠道

### 2.1 真能调用的站

| 站点 | 端点 | 输入价（USD/1M tok） | 免费额度 | 与官方的关系 |
|---|---|---|---|---|
| [jev-ai.pro](https://jev-ai.pro/pricing) | `https://jev-ai.pro/api/v1/systemone` | $0.283（600M 包 $170）～$0.600（15M 包 $9） | 20 credits | 自称「compatible hosted API」，**独立服务**，要换 baseURL |
| [jevmodel.org](https://jevmodel.org/pricing/) | `https://jevmodel.org/v1/systemone` | $0.15（Studio 年付）～$0.66（Starter $9.90/15M） | 注册送 10 万 input tokens | 标题即「No TypeSafe Account」，**独立服务** |
| [jevtypesafe.org](https://jevtypesafe.org/pricing/) | `https://jevtypesafe.org/api/v1/decide` | $0.175（$500 包）～$0.42（$5 包） | 5 次匿名 + 1 万 tok/月 | 转售：明说「keys that never expose upstream credentials」 |
| [iajev.com](https://iajev.com/pricing) | `https://iajev.com/api/v1/decisions/run` | ≈$0.0625（Scale 包）～$1.16（Growth 包） | 未标 | 页脚声明「not affiliated with, endorsed by, or sponsored by TypeSafe」 |
| [api.new.bi](https://docs.new.bi/9502842m0) | `https://api.new.bi/v1/systemone` | 文档示例 `model_ratio` 0.29405 ≈ $0.588（公开价目表未复核） | — | new-api 网关，模型描述自称「直连官方，价格比官方贵」 |

价格换算依据：`new-api` 的 `model_ratio` 1 = $0.002/1K = $2/M（[model_ratio.go](https://github.com/QuantumNous/new-api/blob/main/setting/ratio_setting/model_ratio.go)、[constants.go](https://github.com/QuantumNous/new-api/blob/main/common/constants.go)）；其余站按自家价目表的「价格 ÷ token 数」直接算。

### 2.2 各站的关键差异

- **SDK 兼容性**：jev-ai.pro 教你把官方 `@typesafe-ai/sdk` 的 `baseURL` 改成 `https://jev-ai.pro/api` 并换 key，请求体保持 `state`+`questions`（[docs](https://jev-ai.pro/docs)）；jevmodel.org 同为 `/v1/systemone` 形状。jevtypesafe.org 的 `/api/v1/decide`、iajev.com 的 `/decisions/run` 是**自有协议**，官方 SDK 用不了。
- **密钥形态**：各站发自己的 key（jev-ai.pro 文档称密钥以 `sk_jev-ai_` 开头），都与 TypeSafe 官方 key 不通用，换站必须连 key 一起换。
- **jevtypesafe.org 是转发而非自建**：「keys that never expose upstream credentials」意味着上游凭据在它手里，你的 key 只是它发的二级凭据（[pricing](https://jevtypesafe.org/pricing/)）。
- **jev-ai.pro 与 jevmodel.org 疑似同一运营方**：价目表逐档重合（$39/75M、$76/200M 完全一致），页面同为「50% off」角标模板。
- **iajev.com 价目表自相矛盾**：Jev 按「每 1,000 输入 token 收 1 credit」计（[API 文档](https://iajev.com/docs/api)），但 Growth $29/2.5 万 credits 与 Boost $57/80 万 credits 的每 credit 单价差 16 倍，要么标错、要么是促销。按 Boost/Scale 推约 $0.06–0.07/M，**不敢当作稳定价**。

### 2.3 只是内容站 / SEO 站（不能调用）

| 站点 | 性质 | 证据 |
|---|---|---|
| [jevwiki.ai](https://jevwiki.ai/) | 给 agent 读的 LLM 百科，158 页 | 首页自述「an LLM wiki about Jev」，只有 `/raw/*.md` |
| [jev.guide](https://jev.guide/) | 内容目录 + **联盟推广** | 页脚「这些产品赞助了本目录」、赞助位 $8/wk、出站走 `/go/axiscam` 这类跳转 |
| [typesafe-jev.com](https://typesafe-jev.com/) | 独立社区指南 | 明示「与 TypeSafe AI 无隶属关系」，引用的 $0.042/M 与官方一致 |
| [newapi.pro](https://newapi.pro/zh/plugins) | **new-api 官方站**，不是 Jev 转售 | 是插件市场与文档页；插件列表里 TypeSafe 标「官方」 |

---

## 3 · new-api 支持现状

### 3.1 核心仓库没有这条路由

`router/relay-router.go` 的 `/v1` 组一共 26 条路由（`chat/completions`、`completions`、`messages`、`responses`、`embeddings`、`rerank`、`images/*`、`audio/*`…），**没有 `systemone`**（[relay-router.go](https://github.com/QuantumNous/new-api/blob/main/router/relay-router.go)）。
`grep -rni systemone` 扫全部 Go 源码，只命中 `pluginkit/routing.go:557` 的注释与三个测试文件（[pluginkit/routing.go](https://github.com/QuantumNous/new-api/blob/main/pluginkit/routing.go)）。`constant/endpoint_type.go` 的端点类型表里也没有 `systemone`。

### 3.2 唯一路径是官方 TypeSafe 任务插件

| 事实 | 证据 |
|---|---|
| 插件 key `typesafe`，**插件码 `10006660`**，最新 `1.2.0`（历史 1.0.0/1.1.0） | [`/api/v1/plugins/typesafe`](https://newapi.pro/api/v1/plugins/typesafe)、[市场页](https://newapi.pro/zh/plugins) |
| 声明两条路由：`POST /typesafe/v1/systemone` 与 `POST /v1/systemone` | 同上；[plugin.js](https://github.com/QuantumNous/new-api-plugins/blob/main/plugins/tasks/typesafe/1.2.0/plugin.js) |
| 安装方式：管理员在插件市场用插件码装 / 上传 `plugin.js`；频道选 **Task Plugin (61)** 绑定插件 | [README](https://github.com/QuantumNous/new-api-plugins/blob/main/plugins/tasks/typesafe/README.md)；`constant/channel.go:61 ChannelTypeTaskPlugin = 61` |
| 上游类型：`upstreams: ["vendor", "new_api"]` —— 官方 TypeSafe，或**另一台 new-api** 级联（那台也必须装同款插件） | 同上 |
| 计费：模型上一个「Input token unit price」字段；请求到时按 65,792 / 262,400（长上下文）预留，回来按上游 `usage.input_tokens` 结算 | [README §Billing](https://github.com/QuantumNous/new-api-plugins/blob/main/plugins/tasks/typesafe/README.md) |
| 模型名**硬编码**：`MODELS = ["jev-1.14.0","jev-1.13.0","jev-latest","jev-preview"]`，且用 `ctx.upstreamModel \|\| ctx.model` 校验，不在表里就抛 `Unsupported TypeSafe model` | [plugin.js:11,134-135](https://github.com/QuantumNous/new-api-plugins/blob/main/plugins/tasks/typesafe/1.2.0/plugin.js) |

`/v1/systemone` 能挂在网关根路径上，靠的是插件路由层：pluginkit 把插件声明的路由挂到宿主顶级路径，只有「宿主已有同方法路由」才跳过（[pluginkit/routing.go](https://github.com/QuantumNous/new-api/blob/main/pluginkit/routing.go)）。这条能力由 [PR #8241](https://github.com/QuantumNous/new-api/pull/8241) 在 2026-11-06 修好——#8117 的回归让市场/上传的插件只能走 `/typesafe/v1/systemone`（rc.47 及更早反而能用根路径）。所以**装插件是硬前提，不装就是 404**。

### 3.3 非官方 Jev 变体：插件不支持

[new-api-plugins#3](https://github.com/QuantumNous/new-api-plugins/issues/3)（**open**，2026-10-10）指名这个问题：`jev-1.13.0 → clef-flash:latest` 的渠道映射必然失败，因为校验的是映射后的上游名。v1.2.0 仍保持原校验，**1.2.0 没有修**。
这就是 #7727 的诉求：让 Ollama 渠道原生中继 `clef / clef-flash / nimble / tev1`，绕开插件的硬编码表。

### 3.4 OpenAI 兼容渠道硬接不了

`/v1/systemone` 不是 OpenAI 形状：没有 `messages`，上下文全在 `state`，`temperature`/`top_p`/`max_tokens`/`stream` 一律 400（[#8506 正文](https://github.com/QuantumNous/new-api/issues/8506)）。new-api 的 relay 只按 `RelayFormat`（OpenAI/Claude/Gemini…）转换，Ollama adaptor 也只转 chat / generate / embeddings（[relay-ollama.go](https://github.com/QuantumNous/new-api/blob/main/relay/channel/ollama/relay-ollama.go)）。要做通用接入只能走「原样透传」的新 relay，而那正是 #8506 想加、**至今没合**的东西。

### 3.5 Issue 状态

| Issue | 状态 | 内容 |
|---|---|---|
| [#7727](https://github.com/QuantumNous/new-api/issues/7727) | **open**（2026-10-10，仅 1 条 review bot 回复） | Ollama 渠道原生中继 `/v1/systemone`，服务 clef/nimble/tev1；同诉求的 [#7728](https://github.com/QuantumNous/new-api/issues/7728) 也 open |
| [#8506](https://github.com/QuantumNous/new-api/issues/8506) | open（2026-11-30 最后更新） | 加通用透传 relay，注册 `/v1/systemone` |
| [#7442](https://github.com/QuantumNous/new-api/issues/7442) / [#7462](https://github.com/QuantumNous/new-api/issues/7462) | open | 原生支持 TypeSafe Jev / OpenRouter 的 decisions 接口 |
| [#7725](https://github.com/QuantumNous/new-api/issues/7725) / [#7726](https://github.com/QuantumNous/new-api/issues/7726) | closed | #7727 的前两次提交，模板不合规被关 |
| [#8241](https://github.com/QuantumNous/new-api/pull/8241) | closed（2026-11-06 合入） | 修的是**插件路由**能否用顶级路径，与原生支持无关 |

---

## 4 · 结论

**想用 Jev，只有三条路：**

1. **官方直连**（推荐）：`https://api.typesafe.ai/v1/systemone`，$0.042/M 输入、输出免费，官方 SDK 开箱可用；不想开 TypeSafe 账号就走 OpenRouter / Venice，同价（§1.5）。[官网](https://typesafe.ai/) · [Models](https://docs.typesafe.ai/models)
2. **第三方转发**：单价 $0.06～$0.66/M，全部贵于官方。最便宜的候选是 iajev.com（≈$0.0625/M，但价目表不自洽）与 jevmodel.org（$0.15/M 年付）；用它们只买到「小额预付 + 换 baseURL + 可能支持加密货币」这点便利。
3. **new-api 网关**：必须先装官方 TypeSafe 插件（插件码 `10006660`，v1.2.0），频道选 Task Plugin (61)；只吃 4 个官方模型名，价格由管理员自己配。级联到另一台 new-api 时那台也要装。

**new-api 的准确回答：不支持 / 需要插件。** 核心无 `/v1/systemone` 路由，靠插件声明才挂上；issue #7727 仍 open，非官方模型名（clef/nimble/tev1）被插件硬编码表挡掉（new-api-plugins#3 也还 open）。

**主要风险：**

- **转售违反官方条款**：MCA §2.3(a) 禁止把服务作为 standalone service 再次售卖，第三方站与自建转售网关都在这一条上。
- **预付费跑路**：第三方全是预付包/订阅，没有一家有官方背书；jevtypesafe.org 还把上游凭据握在自己手里。
- **价格陷阱**：多站用「50% OFF」角标，实际单价仍是官方的 4～14 倍；iajev 的价目表自身矛盾，实际扣费以站内为准。
- **协议漂移**：非官方站各自改端点（`/api/v1/decide`、`/decisions/run`），官方 SDK 的 `baseURL` 覆盖只能救「同形状」的那几家；换站就要改代码。

---

## 5 · 来源

- 官方：[Models（价格/别名/限流）](https://docs.typesafe.ai/models) · [System One API](https://docs.typesafe.ai/api/system-one) · [错误码](https://docs.typesafe.ai/api/errors) · [Quick start](https://docs.typesafe.ai/introduction/quickstart) · [Python SDK 常量](https://docs.typesafe.ai/sdk/python/api/constants) · [OpenAPI](https://api.typesafe.ai/openapi.json) · [官网定价文案](https://typesafe.ai/) · [MCA §2.3](https://typesafe.ai/legal/mca)
- 同价平台：[OpenRouter Jev 文档](https://openrouter.ai/docs/guides/community/jev) · [TypeSafe SDK 指到 OpenRouter](https://openrouter.ai/docs/guides/community/typesafe-sdk) · [价格页](https://openrouter.ai/typesafe/jev-1.14) · [Venice Jev](https://docs.venice.ai/models/jev)
- new-api 核心：[relay-router.go](https://github.com/QuantumNous/new-api/blob/main/router/relay-router.go) · [pluginkit/routing.go](https://github.com/QuantumNous/new-api/blob/main/pluginkit/routing.go) · [ollama relay](https://github.com/QuantumNous/new-api/blob/main/relay/channel/ollama/relay-ollama.go) · [model_ratio.go](https://github.com/QuantumNous/new-api/blob/main/setting/ratio_setting/model_ratio.go)
- new-api issue：[#7727](https://github.com/QuantumNous/new-api/issues/7727) · [#8506](https://github.com/QuantumNous/new-api/issues/8506) · [#8241](https://github.com/QuantumNous/new-api/issues/8241) · [#7442](https://github.com/QuantumNous/new-api/issues/7442)
- 插件：[new-api-plugins / typesafe](https://github.com/QuantumNous/new-api-plugins/tree/main/plugins/tasks/typesafe) · [plugin.js 1.2.0](https://github.com/QuantumNous/new-api-plugins/blob/main/plugins/tasks/typesafe/1.2.0/plugin.js) · [issue #3](https://github.com/QuantumNous/new-api-plugins/issues/3) · [市场 API](https://newapi.pro/api/v1/plugins/typesafe) · [市场页](https://newapi.pro/zh/plugins)
- 第三方（**均为其站点自述，未经实测**）：[jev-ai.pro](https://jev-ai.pro/pricing) · [jevmodel.org](https://jevmodel.org/pricing/) · [jevtypesafe.org](https://jevtypesafe.org/pricing/) · [iajev.com](https://iajev.com/pricing) · [api.new.bi 教程](https://docs.new.bi/9502842m0)
- 内容/SEO 站：[jevwiki.ai](https://jevwiki.ai/) · [jev.guide](https://jev.guide/) · [typesafe-jev.com](https://typesafe-jev.com/)
