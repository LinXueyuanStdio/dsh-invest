# 通知面去掉 Vela：对齐宿主 Toast

Status: proposed
日期：2026-12-02
范围：`packages/dsh-invest` 浏览器半的通知面（`src/client/notifications.ts`、
`src/client/components/toast-host.tsx`、`src/client/styles.ts` 的通知段、两份字典与相关用例）；
以及核心移除 Vela 依赖的阶段安排。

## 1. 结论

1. 通知底座改成插件自有的 store + React 宿主，仍挂在 `shell.overlay` 的
   `dsh-invest.toasts` 席位。`showToast` / `dismissToast` / `showDetailToast`
   的签名与全部调用点不变。
2. 观感按宿主 Toast 的表面规格实现：深色面 `--dsw-alias-toast-bg`、文字
   `--dsw-alias-toast-label`、14px/22px、`--dsw-radius-lg`、`--dsw-shadow-lv3`、
   160ms 入场。语义只体现在图标颜色，不再用涨跌配色铺底。
3. 位置改到顶部居中（`top: 40px`），向下堆叠，最多 3 条；同 id 原地更新；
   默认 4 秒、error 6 秒；每条都有关闭按钮。
4. `notifications.ts` 不再 import 任何 `@luxalgo/*`。核心剩余的 Vela 入口全部在
   图表与执行器图表路径，按拆包方案迁出（§8）。
5. `warning` 从 `ToastKind` 移除（当前没有调用方）。
6. 2026-11-27 的设计把通知放在右下角以避开底栏；本设计改用宿主 Toast 的位置，
   那条位置结论失效。

## 2. 目标与非目标

目标：

- 通知面不再把 Vela 带进核心的非图表路径，为「核心产物不含 Vela」铺路。
- 明暗两套主题、单条与三条堆叠、长描述与窄宽下，通知的观感与宿主自己的 Toast 一致。
- 保留现有行为：切走 tab 后仍显示、同类失败原地更新、详情失败合并为一条、
  失败可读 6 秒、可手动关闭。
- 区域名与关闭按钮跟随插件语言。

非目标：

- 不做通知中心、未读计数、历史记录。
- 不改 `chart-page.tsx` 与 `use-change-toast.ts` 的调用方式和文案。
- 不动图表内的 Vela 胶囊通知（回放提示继续走 `ctx.toast`）。
- 不提供 action 按钮：当前没有调用方。

## 3. 约束与现状

**宿主没有通知服务。** `shell.overlay` 是通用浮层席位，各功能自建 store 与 entry
（`packages/client/ui-layout/src/client/index.ts:97`、
`packages/client/ui-open-in-app/src/client/index.ts:73`）。宿主提供的 `Toast`
是单条横幅：顶部居中、3 秒 + 1 秒淡出、portal 到 body、无堆叠、无关闭、无描述
（`packages/client/ui-primitives/src/client/Toast.tsx:46`、
`Toast.module.css:6`）。桌面端的 Electron 通知只服务强制更新
（`apps/desktop/src/update-attention.ts:43`），preload 的产品 API 里没有通知方法
（`apps/desktop/src/preload-app.ts:17`）。

**当前唯一的非图表 Vela 消费者是通知面。** `src/client/notifications.ts` 顶层
import `@luxalgo/vela`、`@luxalgo/vela/ui`、`@luxalgo/vela-ui/toast`；除此之外的
`@luxalgo/*` import 都在图表、详情图表与执行器图表模块里。

**表面规格取自宿主。** 令牌由 `ui-theme` 声明，明暗两套都有：
`--dsw-alias-toast-bg`、`--dsw-alias-toast-label`、`--dsw-radius-lg`（16px）、
`--dsw-shadow-lv3`，状态色 `--dsw-alias-state-success-primary` /
`--dsw-alias-state-error-primary`。

**现有行为由调用点钉住。** 图表失败按 area 用 `chart.<area>` 作 id、详情失败统一用
`detail`、实时断线/恢复共用 `chart.live`、默认 4000ms、失败 6000ms。用到的
kind 只有 info / success / error。

**版本。** 本机运行的宿主是 0.2.2-rc.5（`app.asar/dsh/package.json`）；上述源码位置
与 0.2.3-alpha.3 的 `references/deepseek-harness` 一致。

## 4. 通知模型

```ts
export type ToastKind = 'info' | 'success' | 'error';

export interface ToastRequest {
  readonly title: string;
  readonly kind?: ToastKind;
  readonly description?: string;
  readonly duration?: number;
  readonly id?: string;
}

interface ToastItem {
  readonly id: string;
  readonly kind: ToastKind;
  readonly title: string;
  readonly description?: string;
  readonly duration: number;
}
```

- 模块级单例 store：`getSnapshot()`、`subscribe(listener)`、`push(request)`、
  `dismiss(id)`、`clear()`。快照是只读数组，变更时换新引用。
- `showToast` 写入 store；`dismissToast(id)` 按 id 移除；`showDetailToast`
  固定 id `detail`，时长 4000 / 6000。
- 未给 `id` 的请求由自增序号生成 `toast-<n>`。
- 同 id 更新内容与 kind，保持位置，重置计时。
- 可见上限 3 条；第 4 条挤掉最早的一条。
- 每条一个 `setTimeout`；`Infinity` 不设计时；关闭、替换、清空时清除。
- 宿主未挂载时通知照常进入 store，按自身时长过期；挂载后只显示仍有效的条目。
- 宿主卸载时 `clear()`，避免 HMR 或重挂后旧通知回来。

## 5. 外观

| 项 | 值 |
|---|---|
| 位置 | `position: fixed; top: 40px; left: 50%; transform: translateX(-50%)` |
| 层叠 | `z-index: 1100`（与宿主 Toast 同值；详情浮层 30 在其下） |
| 排列 | 纵向；`gap: 8px`；`align-items: center` |
| 卡片宽度 | `width: max-content; max-width: min(640px, calc(100vw - 48px))` |
| 内边距 | `12px 12px 12px 16px` |
| 圆角 | `var(--dsw-radius-lg, 16px)` |
| 背景 / 文字 | `var(--dsw-alias-toast-bg, rgb(53, 54, 56))` / `var(--dsw-alias-toast-label, #fff)` |
| 阴影 | `var(--dsw-shadow-lv3, 0 0 1px rgb(0 0 0 / 20%), 0 0 4px rgb(0 0 0 / 2%), 0 12px 32px rgb(0 0 0 / 8%))` |
| 字号 | 标题 14px/22px，字重 500；描述 13px/20px，`opacity: .72`，与标题间距 2px |
| 图标 | 18px；success 用 `--dsw-alias-state-success-primary`，error 用 `--dsw-alias-state-error-primary`，info 用 label 色 |
| 关闭按钮 | 32×32（`pointer: coarse` 下 40×40），图标 20px，`opacity: .72`，hover/focus 为 1 |
| 入场 | 160ms ease-out：`translateY(-6px)` + opacity 0 → 1 |
| 减少动态 | `prefers-reduced-motion: reduce` 只保留 opacity 过渡 |
| 退场 | 到点直接移除，不做宿主那条 1 秒淡出 |

整张卡片 `pointer-events: none`，与宿主横幅一致：文字不可选、不挡下面的操作；
只有关闭按钮接管指针。外层 `dsh-invest-toast-host` 与 region 也是
`pointer-events: none`。

明暗主题共用同一组令牌，宿主已为两套主题分别声明取值。通知面不再读文档主题、
不再监听主题属性变化、不再调用 `applyTheme`。

## 6. 交互与可访问性

- 外壳：`role="region"` + `aria-label={t('toast.region')}`；没有通知时不渲染外壳。
- 每条：info / success 用 `role="status"`，error 用 `role="alert"`。
- 关闭按钮：`type="button"`，`aria-label={t('toast.close')}`，只移除本条。
- 出现与消失都不移动焦点；关闭按钮在 Tab 序列里。
- 语言切换：宿主订阅 locale 后重新渲染，区域名与关闭按钮立即跟随；
  已在屏上的标题保持发出时的语言。
- 时长：默认 4000ms；error 6000ms；调用方可传 `Infinity` 常驻。

## 7. 结构与改动

- `src/client/notifications.ts`：类型、store、三个通知函数、供宿主使用的
  `subscribe` / `getSnapshot` / `clear`。删除 Vela、主题读取、配色订阅与观察器。
- `src/client/components/toast-host.tsx`：`useSyncExternalStore` 读取 store；
  props 保持 `{ t, subscribeLocale? }`；卸载时 `clear()`。
- `src/client/styles.ts`：替换现有通知段（`.dsh-invest-toast-host` 与
  `[data-slot='toast-list']`），新类名为
  `.dsh-invest-toast-region`、`.dsh-invest-toast`、`.dsh-invest-toast-icon`、
  `.dsh-invest-toast-body`、`.dsh-invest-toast-title`、
  `.dsh-invest-toast-description`、`.dsh-invest-toast-close`。
- `src/client/i18nZh.ts` / `i18nEn.ts`：`vela.toast.region` → `toast.region`，
  `vela.toast.close` → `toast.close`。
- 席位与守卫不变：`dsh-invest.toasts`、`entrySeated`、`shell.overlay`。

## 8. 核心移除 Vela 的阶段

- **阶段 0（本设计）**：通知面去 Vela。核心产物仍会包含 Vela，因为图表页还在核心里；
  这一阶段不加「核心产物不含 Vela」的门禁。
- **阶段 1**：图表页与标的详情页拆包，执行器订单图 / 权益曲线经 `chartRuntime`
  移入图表包。见
  [图表页与标的详情页拆包](2026-12-02-chart-detail-package-split-design.md)。
- **阶段 2**：核心 `package.json` 删除 `@luxalgo/vela`、`@luxalgo/vela-ui`；
  产物层加门禁：`lib/client.js` 不含 `@luxalgo/vela`，源码
  `grep -r "@luxalgo" packages/dsh-invest/src` 为空；`cordis.patch.yml` 与
  workbench 的依赖行同步。

## 9. 处理步骤

1. 重写 `notifications.ts` 的 store 与三个入口，删掉 Vela 相关 import 与重上色逻辑。
2. 重写 `toast-host.tsx`：订阅 store、渲染 region、locale 变化时重渲染、卸载清理。
3. 替换 `styles.ts` 的通知段，补上 `prefers-reduced-motion` 与触摸设备按钮尺寸。
4. 改两份字典的 key，删除 `notifications.ts` 里的 `TOASTER_TEXT` 适配表。
5. 更新 `docs/architecture/04-window-manager.md` 两处 z 说明（`--vela-z-popover`
   → `z-index: 1100`）。
6. 用例：
   - 重写 `tests/client/notifications.spec.ts`：标题/描述、同 id 更新、detail 合并、
     3 条上限、关闭、自动过期、role、区域名、切页存活。
   - `tests/client/use-change-toast.spec.tsx` 与 `tests/client/chart/page.spec.tsx`
     的通知查询从 `[data-slot='toast-item']` 改为按 role 查询。
   - 删除「换涨跌配色后重新上色」用例：该行为不存在了。
7. 定向验证：`pnpm --filter dsh-invest run typecheck`；上面三到四个测试文件；
   `pnpm --filter dsh-invest run build`（样式结构、类名覆盖、主题令牌门禁）。
8. commit。

## 10. 验收

- 明暗主题、1 条与 3 条、长描述、窄宽下人工看过：深色面、圆角、阴影、字号与
  宿主 Toast 一致，长文本在 640px 处换行；固定定位不占布局，出现与消失都不推挤页面。
- 行为：切走 tab 后通知仍在；同 id 原地更新；detail 失败只留一条；第 4 条挤掉
  最早一条；关闭按钮只移除本条；4000 / 6000ms 到点消失；`Infinity` 常驻。
- 语言：zh/en 切换后区域名与关闭按钮立即更新。
- 依赖：`notifications.ts` 没有 `@luxalgo` import；阶段 2 完成后核心产物不含 Vela。
- 定向测试与构建通过；按仓库约定不跑全量。

## 11. 风险

- **位置**：顶部居中会压住会话头，宿主自己的 Toast 也这样；这是为统一观感接受的代价。
- **对比度**：深色卡片叠在深色页面上依赖阴影与圆角分离，需要在两套主题下实测。
- **层叠**：z-index 1100 在 `shell.overlay`（z 20）的上下文内，仍高于详情浮层 30。
- **计时**：jsdom 下用假计时器与 React 批处理，用例需统一 `vi.useFakeTimers()` 与
  `flush`。
- **重挂**：宿主卸载清空列表；若未来席位会在插件存活时重新声明，需要重新评估。
- **拆包节奏**：阶段 0 之后包体积不会立刻下降，Vela 要等阶段 1 才离开核心。
