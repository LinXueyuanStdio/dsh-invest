# 03 · 客户端外壳（页面 / WS / 路由 / ready）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: 用 `superpowers:subagent-driven-development` 逐 Task 执行。

**Goal:** 页面一加载就连上宿主；`invest` tab 按路径挂页面；页面挂载完才回报 `ready`；两个页面同时开时后连者接管。

**Architecture:** 连接建在**页面级** `apply`（不是 tab 组件里），否则「tab 没开」就等于「没有客户端」。路径到组件的映射是一张注册表；`ready` 之前到达的动作不排队。

**Tech Stack:** TypeScript、cordis client（`ctx.inject` / `ctx.sidebarRight` / `ctx.slots`）、React 18、vitest + jsdom。

**Spec:** [`docs/mvp/index.html`](../../mvp/index.html) §11（页面、路径与 ready）、§12.1、§18.5。

## Global Constraints

- 路径第一版只有 `chart`；`backtest` / `backtest/<id>` / `paper` / `live` 只出现在类型与文档里，不实现。
- `ready` 帧内容：`{ ch:'evt', topic:'ready', path, actions: InvestActionInfo[] }`。
- `ready` 之前到达的 `req` **不排队**，立即回 `ui-not-ready`。
- 单执行体：新连接带单调递增的 `epoch`，旧连接的 `epoch` 落后即转只读并收到 `superseded`。

## Review Focus

- 页面开着但 tab 没开时，`navigate` 能触发 `openTab('invest')` 并最终 ready。
- 页面根本没开时，宿主拿到的是「无客户端」，而不是超时。
- 两个标签页：后开的接管，先开的写请求被拒（`superseded`），不是两个都写。
- 路径不存在时回 `unknown-path` 并附当前 `paths`。
- 页面刷新后能重新 ready，并且 revision 从宿主重新读。

---

### Task 1: WS 客户端

**Files:**
- Create: `src/client/channel/client.ts`
- Test: `tests/client/channel.spec.ts`

**Interfaces:**
- Produces: `createClientChannel({ url, onRequest, onNavigate })` → `{ connect(); ready(path, actions); send(frame); dispose() }`；`onRequest(id, action, args)` 由调用方执行后 `send({ch:'res',...})`。

- [ ] **Step 1: 写失败测试**（jsdom + fake WebSocket）：连上后发送 `{ch:'evt',topic:'ready'}`；收到 `req` 调 `onRequest`；断线后 0.5 s 重连且重发 ready。
- [ ] **Step 2: 运行确认失败** — `pnpm --filter dsh-invest exec vitest run tests/client/channel.spec.ts`
- [ ] **Step 3: 实现**：指数退避 0.5→30 s，抖动 20%；关闭时清定时器。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(client): ws channel with reconnect"`

---

### Task 2: 路径路由表

**Files:**
- Create: `src/client/router.ts`
- Test: `tests/client/router.spec.ts`

**Interfaces:**
- Produces: `createRouter()` → `{ register(path, component): () => void; resolve(path): Component | undefined; paths(): string[] }`。

- [ ] **Step 1: 写失败测试**：注册 `chart` 后 `resolve('chart')` 命中；`resolve('backtest/1')` 未注册返回 `undefined`；`paths()` 有序且去重。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**：`Map`，注册返回 disposer。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(client): path router"`

---

### Task 3: 页面级 apply 与 ready

**Files:**
- Modify: `src/client/index.ts`
- Create: `src/client/shell.ts`
- Test: `tests/client/shell.spec.tsx`

**Interfaces:**
- Consumes: Task 1 `createClientChannel`、Task 2 `createRouter`。
- Produces: `mountShell(ctx)`：建连接 → 注册初始路径 `chart` → 等第一个页面挂载后 `ready('chart', manifest)`；`navigate(path)` 时若未挂载则先 `openTab('invest')`。
  同时产出 **`documentsClient`**（HTTP 客户端，供 04 使用）：`{ read(): Promise<ChartDocument>; commit(patch: Partial<ChartDocument>, baseRevision: number): Promise<CommitResult> }`。

- [ ] **Step 1: 写失败测试**：`apply` 后连接建立；未挂页面时收到 `req` 回 `ui-not-ready`；挂载后收到 `req` 转给页面处理。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**：`openTab` 用 `ctx.sidebarRight.openTab('invest')`（`packages/client/ui-sidebar-right/src/client/service.ts:216,332`）；`apply` 里不做任何 React 渲染。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(client): page-level shell with ready handshake"`

---

### Task 4: 接管与只读

**Files:**
- Modify: `src/client/shell.ts`, `src/host/channel/server.ts`
- Test: `tests/client/supersede.spec.ts`

**Interfaces:**
- Produces: 服务端按 `epoch` 保留最新连接；旧连接收到 `{ch:'evt',topic:'superseded'}` 后停止发写请求，只保留读。

- [ ] **Step 1: 写失败测试**：两个连接先后 ready，只有后者收到 `req`；前者收到 `superseded`；前者再发 `commit` 被宿主拒。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**：`epoch` 随 `ready` 上报；服务端 `Map<workspace, {socket, epoch}>` 只留最新。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat: single executor supersede"`

## 完成定义

- `pnpm --filter dsh-invest exec vitest run tests/client` 全绿。
- 手工：开两个标签页，在旧页操作，界面提示只读且新页接管。
