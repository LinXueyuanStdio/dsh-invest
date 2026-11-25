# Futu OpenD 行情 provider 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增 `dsh-invest-provider-futu`，通过本机 FutuOpenD 给港股 / A 股 / 美股提供分钟线。
这是唯一会**改动核心契约**的 provider：`EgressPort` 要长出 `openSocket`。

**Architecture:** FutuOpenD 没有 HTTP 行情面，但有 **WebSocket 33333**（44 字节头 + protobuf），
Node 22 起有全局 `WebSocket`。所以先在核心把出站从 `fetchJson` 扩成
`{ fetchJson, openWebSocket? }`（localhost-only），再在 provider 里拼帧并手写最小 protobuf
编解码。协议事实与裁定见 `integrations/dsh-invest-provider-futu/docs/protocol.md`
与 [17 §U-38](../../architecture/17-data-source-plugins.md)。

**Tech Stack:** TypeScript、vitest、Node `net`、手写 protobuf（varint + length-delimited）。

**Spec:** [2026-11-26-intraday-provider-coverage-design.md](../specs/2026-11-26-intraday-provider-coverage-design.md)

## Global Constraints

- provider 包**不许**有运行期 `dependencies`：不引 `futu-api`、不引 `protobufjs`。
- 端口只允许 `127.0.0.1` / `::1`，默认端口 11111；连接超时 5s，读超时 10s；累计字节上限 8 MiB。
- caps：`timeframes: ['1m','5m','15m','30m','60m','1d']`、`pageSize: 1000`（Futu 单次最多 1000 根）、
  `adjust: ['none']`。
- 需要 OpenD 在本机运行且账户有对应市场权限；E2E **只能是 manual**。
- 单测用本地 mock TCP server（`node:net`），不连真 OpenD。
- 测试只跑本包：`pnpm --filter dsh-invest-provider-futu exec vitest run tests/<file>.spec.ts`；
  核心改动只跑核心的相关用例，不跑全量。

## Review Focus

- 帧长度按**大端 u32**，少一个字节就会把下一次响应读歪；半个包要缓存到下一次读。
- OpenD 的响应是按 `serialNo` 与请求配对的，不能假设「读一次就是我要的那条」。
- 端口闸若放开了非 localhost，这个 provider 就成了任意内网探测工具。
- 港股/A 股/美股的 `market` 字段不同（HK/AU/US），写错会拿到另一只票的 K 线。

---

### Task 1: 决策与协议事实落盘（先做，不做完不许动核心）

**Files:**
- Modify: `docs/architecture/17-data-source-plugins.md`（新增 `U-xx`：socket 出站端口）
- Create: `integrations/dsh-invest-provider-futu/docs/protocol.md`

**Interfaces:**
- Produces: 一份**已核实**的协议事实：帧格式、`RequestHistoryKLine` / `HistoryKLineResponse` /
  `ResponseHeader` 的字段号、`Period` 与 `KLType` 的取值、错误码（如「无权限」「订阅不足」）。

- [ ] **Step 1: 取 .proto 事实（只读，不进依赖）**

```bash
cd .tmp && npm pack futu-api@10 >/dev/null 2>&1 && tar -xzf futu-api-*.tgz
grep -rn "message RequestHistoryKLine\|message HistoryKLineResponse\|message ResponseHeader" package/ -A40 | head -200
```

把字段号、默认值、`KLType` 枚举逐条抄进 `docs/protocol.md`，并写明来源版本（`futu-api@10.x`）。

- [ ] **Step 2: 写 `U-xx`**

在 `17-data-source-plugins.md` 的待裁项里写清：为什么 `EgressPort` 需要 `openSocket`、
允许的目标（localhost）、字节/超时上限、以及「没有该方法的部署里 Futu 端点不存在」的降级。

- [ ] **Step 3: 结论门**

`docs/protocol.md` 必须能回答：一条请求从 `serialNo` 到响应如何配对、`max_count` 上限、
`start/end` 的时区语义。答不上来就停在这里，不要进 Task 2。

- [ ] **Step 4: Commit**

```bash
git add docs/architecture/17-data-source-plugins.md integrations/dsh-invest-provider-futu/docs/protocol.md
git commit -m "docs(provider-futu): socket 端口裁定与协议事实"
```

---

### Task 2: 核心 `EgressPort.openWebSocket`

**Files:**
- Modify: `packages/dsh-invest/src/shared/invest/manifest.ts`（`EgressPort` 加可选 `openSocket`）
- Create: `packages/dsh-invest/src/host/feed/egress.ts`（`createEgressPort({ fetchJson, socket? })`）
- Modify: `packages/dsh-invest/src/host/invest/project.ts:296,311,326`、`packages/dsh-invest/src/host/feed/index.ts:937,1128`
  （五处内联 `{ fetchJson }` 改成同一个 `port` 对象）
- Test: `packages/dsh-invest/tests/host/feed/egress.spec.ts`（新建）

**Interfaces:**
- Produces:
  ```ts
  export interface SocketTarget { readonly host: string; readonly port: number }
  export interface SocketLike {
    write(bytes: Uint8Array): void;
    read(): Promise<Uint8Array>;      // 一次完整帧的正文，或 reject
    close(): void;
  }
  // manifest.ts 里 EgressPort 新增：
  openSocket?(target: SocketTarget): Promise<SocketLike>;
  ```

- [ ] **Step 1: 写失败测试**

```ts
const port = createEgressPort({ fetchJson });
expect(port.openSocket).toBeUndefined();                       // 本部署没开 socket
const withSocket = createEgressPort({ fetchJson, socket: fakeSocket });
await expect(withSocket.openSocket!({ host: '10.0.0.5', port: 11111 })).rejects.toThrow(/localhost/);
await expect(withSocket.openSocket!({ host: '127.0.0.1', port: 80 })).rejects.toThrow(/禁止/);
await expect(withSocket.openSocket!({ host: '127.0.0.1', port: 11111 })).resolves.toBeDefined();
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/egress.spec.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

`createEgressPort` 返回**同一个对象**（带 `fetchJson`；给了 `socket` 才有 `openSocket`）。
`openSocket` 的策略：host 只允许 `127.0.0.1` / `::1` / `localhost`；端口只允许 `1024–65535`；
连接/读超时与字节上限由 `socket` 实现负责（核心只做策略）。五处调用点改成传同一个 port 对象。

- [ ] **Step 4: 跑测试确认通过 + 核心相关用例**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/egress.spec.ts tests/host/feed/venue-manifest.spec.ts`
Expected: PASS（第二个文件只跑它自己的用例，别跑全量）。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src packages/dsh-invest/tests/host/feed/egress.spec.ts
git commit -m "feat(core): EgressPort 增加 localhost socket 出站"
```

---

### Task 3: provider 传输层与最小 protobuf

**Files:**
- Create: `integrations/dsh-invest-provider-futu/src/host/proto.ts`、`src/host/frame.ts`、`src/host/client.ts`
- Test: `tests/proto.spec.ts`、`tests/frame.spec.ts`、`tests/client.spec.ts`

**Interfaces:**
- Produces: `encodeVarint/decodeVarint`、`writeTag/writeBytes/writeInt32`、`readMessage(bytes)`；
  `frameOf(body: Uint8Array): Uint8Array`（`u32 BE` 长度 + body）；
  `createFutuClient({ openSocket }): { requestHistoryKLine(input): Promise<KLineRow[]>; close(): void }`。
- 只实现协议事实里出现的 3 个消息与 1 个枚举；其它消息遇到就抛 `unsupported`。

- [ ] **Step 1: 写失败的帧测试**

```ts
const framed = frameOf(new Uint8Array([1, 2, 3]));
expect([...framed]).toEqual([0, 0, 0, 3, 1, 2, 3]);
const split = splitFrames(new Uint8Array([0, 0, 0, 3, 1, 2, 3, 0, 0]));
expect(split.frames).toHaveLength(1);
expect(split.rest).toHaveLength(2);        // 半个帧留到下一次
```

- [ ] **Step 2: 写失败的编解码测试**

用 `docs/protocol.md` 里的字段号手写一条 `HistoryKLineResponse`（`retType`、`retMsg`、`s2c`、
`klList`），断言 `decodeHistoryKLine` 得到 `{ retType, retMsg, rows: [{ time, open, close, high, low, volume, turnover }] }`。

- [ ] **Step 3: 跑测试确认失败 → 实现**

`client`：一个连接、串行请求（一次只有一个 in-flight）、`serialNo` 自增、按 `ResponseHeader.serialNo`
匹配；超时 reject 并 `close()`；`retType !== 0` 按错误码抛（无权限 → `not-covered`）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-futu exec vitest run tests/frame.spec.ts tests/proto.spec.ts tests/client.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-futu/src integrations/dsh-invest-provider-futu/tests
git commit -m "feat(provider-futu): 帧协议与最小 protobuf"
```

---

### Task 4: history 切面与 manifest

**Files:**
- Create: `src/host/symbol.ts`、`src/host/venue.ts`、`src/shared/descriptor.ts`、`src/shared/manifest.ts`
- Test: `tests/symbol.spec.ts`、`tests/venue.spec.ts`、`tests/manifest.spec.ts`

**Interfaces:**
- Produces: `futuSymbolOf(raw): { code: string; market: 'HK' | 'US' | 'SH' | 'SZ' } | undefined`
  （`700.HK` / `AAPL.US` / `600519.SH` / `000001.SZ`，与长桥同一套写法）；
  `futuHistoryFacet(options: { client }): HistoryFacet`；
  `futuManifests(options): readonly VenueManifest[]`（`requiresApiKey: false`，凭据是「本机 OpenD」而不是 Key）。
- 周期映射到 `KLType`：`1m/5m/15m/30m/60m/1d` 各一档（取值来自 `docs/protocol.md`）。
- `pageSize: 1000`：请求里 `max_count = 1000`，`start/end` 用 `q.from`/`q.to`（市场本地时间）。

- [ ] **Step 1: 写失败的 venue 测试**

```ts
const page = await facet.fetch({ series: { venue: 'futu.hk', family: 'stock', symbol: '700.HK', timeframe: '5m' }, from, to, limit: 2 }, port);
expect(page.bars).toHaveLength(2);
expect(page.bars[1]!.eventTime).toBeGreaterThan(page.bars[0]!.eventTime);
expect(facet.classifyError(new Error('OpenD 未运行'))).toBe('not-covered');
```

- [ ] **Step 2: 跑测试确认失败 → 实现**

`port.openSocket` 不存在 → 抛「本部署未开 socket 出站」（`not-covered`）；
连接被拒 → 同一类错误（文案指向 OpenD 未运行）；
`retType` 非 0 且是无权限 → `not-covered`；超时 → `upstream-error`。
返回的 `time` 是市场本地 `YYYYMMDD HH:mm` → 与东财同法的时区折算（HK/CN/US）。

- [ ] **Step 3: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-futu exec vitest run tests/symbol.spec.ts tests/venue.spec.ts tests/manifest.spec.ts`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-futu/src integrations/dsh-invest-provider-futu/tests
git commit -m "feat(provider-futu): history 与 manifest"
```

---

### Task 5: 入口、一致性、文档与 manual e2e

**Files:**
- Create: `src/index.ts`、`src/config.ts`；Modify: `tests/conformance.spec.ts`
- Modify: `README.md`、`CHANGELOG.md`
- Create: `e2e/providers/20-futu.spec.ts`

- [ ] **Step 1: 配置**

`host`（默认 `127.0.0.1`）、`port`（默认 `11111`）、`markets`（默认 `hk,us,cn`）。
配置项都不是 secret。

- [ ] **Step 2: 入口 + conformance**

`apply` 里 `provideVenues`；`describeVenue` 覆盖每个 venue。

- [ ] **Step 3: README 必须写**

「需要本机运行 FutuOpenD 并登录；行情权限取决于账户与地区；本 provider 不含交易；
本部署若未开 socket 出站，这个源不会出现」。

- [ ] **Step 4: e2e（manual）**

`FUTU_E2E=1` 且本机 OpenD 在跑时执行：`FUTU.HK:700.HK` 切 `5m`，断言 `bars.length > 1`；
否则 `test.skip('需要本机 FutuOpenD')`。CI 里永远 skip。

- [ ] **Step 5: 整链**

Run: `pnpm --filter dsh-invest-provider-futu run check:all`
Expected: PASS。

```bash
git add integrations/dsh-invest-provider-futu e2e/providers/20-futu.spec.ts scripts/e2e.mjs
git commit -m "feat(provider-futu): 入口、文档与 manual e2e"
```
