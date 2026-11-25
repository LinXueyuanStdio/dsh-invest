# 09 · 动作（给 agent 与 CLI）

**agent 只看得见一个工具：`invest_action`**（`packages/dsh-invest/src/host/actions/tool.ts:104`）。
所有能力都是**动作注册表**里的一条；`list_actions` 返回元数据，CLI（`dsh-invest`）把同一份
注册表投影成命令。所以你注册一次，agent / CLI / 界面三个入口都有。

> 现状：仓库里**没有 provider 注册过动作**（14+ 个包里零处 `investActions`）。
> 这个面主要是子插件与核心自己用的。你要暴露「可执行的能力」时它才是正解，
> 只是别指望有先例可抄。

## 1 · 一条动作

```ts
import type { InvestAction } from 'dsh-invest';

const refreshCatalog: InvestAction = {
  name: 'acme.refresh_catalog',              // 全局唯一，建议 <域>.<动词>
  side: 'host',                              // host | client
  class: 'headless',                         // headless（默认）| display | render
  title: '重新拉取标的目录',
  args: { type: 'object', properties: { market: { type: 'string' } } },
  idempotency: 'mutable',                    // pure 可任意重试；mutable 成功后推进 revision
  timeoutMs: 30_000,
  async run(args, context) {
    // args 已预校验；context.cwd 是工作区，context.sessionId 是调用方会话
    return { refreshed: true };
  },
};
```

契约：`packages/dsh-invest/src/shared/actions.ts:128-158`（元数据）与 `:151-158`（执行体）。

| 字段 | 规则 |
|---|---|
| `name` | 全局唯一；建议 `<域>.<动词>`（`chart.run_script`） |
| `side` | `host` 或 `client` |
| `class` | `headless`（没有前端也能跑）/ `display`（照常执行并落盘，只是建议在前端看）/ `render`（**必须有页面**，否则 `client-unavailable`）。**缺省值取决于 `side`**：host → `headless`，client → `render`（`shared/actions.ts:256-260`） |
| `args` | 参数 schema；agent 靠它自检，宿主靠它**预校验** |
| `idempotency` | `pure` 可任意重试；`mutable` 成功后推进 revision，撞车即 `stale-revision` |
| `timeoutMs` | 超过就是 **unknown**，不是失败 |
| `autoOpen` / `displayAt` | 只对 `render` / `display` 有意义，且纯属建议 |

**三类动作的判据**（`packages/dsh-invest/README.md`「动作的三类」）：结果只存在于渲染里
（截图）→ `render`；结果落盘、前端只是展示面（设标的、跑脚本）→ `display`；
本来就与界面无关（账户、设置、查状态）→ `headless`。

## 2 · 注册

```ts
ctx.inject(['investActions'], (injected) => {
  const registry = injected.get('investActions') as { register(a: InvestAction): () => void };
  return ctx.effect(() => registry.register(refreshCatalog), 'acme:actions');
});
```

- host 半的服务名是 `investActions`（`packages/dsh-invest/src/host/actions/invest-actions.ts:34-41`）；
  **浏览器半也叫 `investActions`**，但是每个 shell 一份、随 shell 重挂重建
  （`packages/dsh-invest/src/client/shell.ts:573-578`）。
- 动态注入 + 形状再证：老核心没有这个服务时少一个能力，不是整页起不来。
- 注册必须在 `ctx.effect` 里，否则重挂会重复注册。

## 3 · 失败是返回值，不是异常

执行体可以抛（多步操作里逐点判返回值一定会漏一处），代理会翻成
`ActionResult`（`shared/actions.ts:161-171`）：

```ts
{ ok: true, result, revision? }
| { ok: false, code, message, retryable }
```

`code` 是闭集（`shared/actions.ts` 的 `ActionErrorCode`）。**不要自己发明字符串** ——
agent 与 CLI 都按这个集合分支。

## 4 · CLI 与 HTTP

- `dsh-invest <命令>` 连上运行中的宿主（或自起一个），把动作注册表投影成子命令
  （`apps/dsh-invest-cli`）。所以动作名就是命令名，`name` 别起得太丑。
- `GET /dsh-invest/actions` 与 `/actions/:name`（`packages/dsh-invest/src/index.ts:2271-2272`）
  是同一份注册表的只读面。
- 端点记录里有 `apiVersion`（`INVEST_API_VERSION`，`packages/dsh-invest/src/index.ts:302`）—— CLI 拿它做**相等**
  比较，所以接口变了一定要动它。

## 5 · 三条经验

1. **动作不是数据面。** 读 K 线、读详情不要做成动作 —— 那些有专门的切面，且 agent 也能通过
   `detail.*` 这类宿主动作读到。动作是「执行一件事」。
2. **`mutable` 要真 mutable**：会改状态的动作标成 `pure`，重试时会把状态改两次。
3. **`render` 要克制**：它要求用户开着一个页面，后台会话直接失败。能不依赖渲染就不要标。
