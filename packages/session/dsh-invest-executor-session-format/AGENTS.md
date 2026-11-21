# AGENTS.md — dsh-invest-executor-session-format

executor session 的唯一 schema 真源：header、事件目录、payload guard 都在这里，clock / executor / session / persistence / projection / api 只消费它。这个包只做纯校验，没有运行期状态。格式不变量见 [README](./README.md)；这一节只写改代码时会踩的坑。

## 边界

- 只允许 ES2022 内置对象和 `src/` 内的相对 import。不要加 `dependencies` / `peerDependencies`，也不要 import host、React、Node 内置、`@deepseek-ai/dsh-util-time` 或任何 executor runtime。`packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts` 会校验 14 个包的 manifest 与各包 tsconfig 形状，并单独校验 clock 的依赖边，但**不校验本包依赖为空** —— 这条只能靠 review 守。
- 公共出口只从 `src/index.ts` 增加，`exports` 只留 `"."`。下游按包名 import；任何 `src/*` deep import 都算破坏边界。
- 文件 IO、锁、撕裂尾部恢复、投影 fold、cron/rrule 求值都不属于这里（分别属于 `session-persistence-jsonl`、`session-projection`、`executor-clock`）。判据是「这条事实是不是所有 reader 都必须同意」：是，放这里；只是某个 reader 的额外要求，放那个包。

## 不变量

- **两份手写清单必须同步**：每个载荷既有 TS interface / type，又有 guard 里的允许键集合（`CALL_KEYS`、`ORDER_KEYS`、`FILL_KEYS`、`APPROVAL_KEYS` 或 `only(...)` 的数组）。测试只覆盖其中一部分字段，所以「类型里有、guard 拒绝」不会被现有用例抓到。改字段时同时改三处：interface、键集合、`tests/*.spec.ts` 的样例。
- **guard 只断言，parser 才构造**。`assert*` 一律不返回、不 freeze、不补字段；返回冻结副本是 `parseExecutorSessionHeader`、`parseExecutorEvent`、`parseClockSchedule` / `parseSessionClock` 的职责。不要顺手给 guard 加返回值，那会改公共出口。
- **错误 message 的格式是断言契约**：必须以 `code` 开头（`new SessionFormatError(code, detail)`）；payload guard 的 detail 再以载荷标签或字段名开头（`market` / `venue` / `risk` / `error` / `title` / `position` / `account` / `session` / `link` / `turn` / `step` / `clock`，`payloads.ts` 里也有 `target` / `status` / `fill` 这类字段名）。测试是按 `toThrow('invalid-header')`、`toThrow('clock')`、`toThrow('target')` 这样的子串钉的。detail 里绝不能出现被校验的值（`secret-field` 只报键路径）。
- **16 / 53 是 spec 常量，不是实现细节**。`tests/envelope.spec.ts` 断言组集合恰好是那 16 个、`EXECUTOR_EVENT_TYPES` 恰好 53 条且含四条 `clock/*`；加一条事件类型就是 spec 变更，必须同时改 spec 与这些断言，不能只改 `EXECUTOR_EVENT_TYPES`。
- **严格键集合是刻意的**：`exact` / `only` / `onlyKeys` 对未知键一律拒绝，不做前向兼容。放宽任何一处等于放行拼写错误的字段，而错误的字段名会静默丢失语义。
- **`ignorable` 的两条反向规则不能合并**：一等事件禁止 `ignorable`，`plugin:` 记录必须有 `ignorable: true`。合并成「可选的 ignorable」会同时放过两种非法信封。
- **header 的 secret 扫描先于未知键检查**，并且是递归的。调整顺序会让 `secret-field` 被 `invalid-header` 掩盖，测试（`tests/header.spec.ts` 的 secret 用例）会先红。
- **`assertExecutorEventData` 的沉默不代表合法**：它刻意只路由 25 个 type，这张表在 plan 里逐行列过。新增「有专属形状」的 type 时才加路由；不要把 `session/*`、`link/*`、`turn/*`、`step/*` 顺手塞进去 —— 那会把表格变成另一份契约，而 JSONL reader 仍只校验信封与 `seq`，两边口径不一致。

## 改动判据

- 改 header 形状、事件名、必填 payload 键：属于本包，但同一改动必须过一遍下游 —— `dsh-invest-executor`、`dsh-invest-executor-clock`、`dsh-invest-executor-session`、`-session-persistence`、`-session-persistence-jsonl`、`-session-projection`、`-session-title`、`-api`、核心 `dsh-invest`。先 grep 消费点再动手。
- 改 cron / rrule 的求值语义：去 `packages/core/dsh-invest-executor-clock`；本包只存字符串，`parseClockSchedule` 只校验形状。
- 改持久化、generation、flush、锁：去 `packages/session/dsh-invest-executor-session-persistence-jsonl`。
- 改 fold、订单/持仓/权益口径：去 `packages/session/dsh-invest-executor-session-projection`。
- 想加「type 与 payload 语义一致」的校验（`order/ack` 的 status、`tickSeq` 是否存在、`nextAt` 是否等于 schedule 的下一次）：属于 projection / lint，不要塞进 guard。格式层的职责是「结构合法」，不是「语义自洽」。

## 验证

```bash
pnpm --filter dsh-invest-executor-session-format exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-session-format exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-session-format exec vitest run
```

- 基线是 7 个 spec / 41 条用例全绿。三条命令都必须在仓库根跑；不要在根目录 `npx vitest`（pnpm isolated linker，根看不到本包的 vitest）。
- `tsconfig.tests.json` 的 `include` 被仓库测试 `packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts` 要求包含 `tests/**/*.ts` 与 `vitest.config.ts`。不要靠扩 `include` 去补 src 检查：`tests` 与 `src` 本来就由上面两条 tsc 命令分别负责，且 `src/index.ts` 被 `tests/public-surface.spec.ts` import，src 全量已在测试项目里。
- `assertSessionEvent` / `assertLinkEvent` / `assertStepEvent` 目前既没有直接用例，也不在 dispatch 里。改这三个必须补用例，否则它们会静默漂移。
- 断言行为而不是日志文本：用 `toThrow(<code 或载荷标签>)` 与返回值 / 冻结状态，不要去 spy `console`（本包不写 console）。

## 相关文档

- spec：`docs/invest/index.html` §08（8.1 header 与事件信封、8.2 事件目录、8.3 投影）
- plan：[`2026-11-21-invest-executor-01-session-format.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-01-session-format.md)
- 相邻包：`../dsh-invest-executor-session`（会话句柄与状态机）、`../dsh-invest-executor-session-persistence-jsonl`（JSONL 后端：header/append/flush/generation/撕裂尾部恢复）、`../dsh-invest-executor-session-projection`（语义 fold）、`../../core/dsh-invest-executor-clock`（schedule 求值）
