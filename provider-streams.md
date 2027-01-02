---
title: 实时订阅与断线恢复
description: 为行情源实现实时订阅驱动，按连接键复用上游连接，按订阅键正确分发消息。验证首次建连、增量退订、断线恢复和消息积压时的行为。
---

## 目标

让多个页面订阅同一只标的时可以复用上游连接，切换标的时能准确退订。提供商负责上游协议，宿主的 InvestHub 管理连接复用和重连。页面端的 WebSocket 见[数据读取与订阅](/data-flow)。

## 要改哪些文件

在 `src/shared/manifest.ts` 声明 `facets.stream`，在 `src/host/` 实现建连、消息解析和退订。对照 [<img class="package-icon" src="/blume-assets/content/_/ce58bd9bef1d7697.svg" alt="" width="20" height="20" />核心插件](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest)的 [`src/shared/invest/stream.ts`](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/src/shared/invest/stream.ts)，用 [<img class="package-icon" src="/blume-assets/content/_/e5b16a4641e3cdf0.svg" alt="" width="20" height="20" />Binance](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-binance)的 [`tests/stream-driver.spec.ts`](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-binance/tests/stream-driver.spec.ts) 里的模拟连接验证时序。

## 契约

### 决定哪些订阅可以共用连接

下面的能力声明适用于能在一条公共连接上订阅多个现货报价的源。

```ts
import type { StreamFacet } from 'dsh-invest';

const caps: StreamFacet['caps'] = {
  markets: ['spot'],
  channels: ['ticker'],
  unwatch: true,
  push: true,
  connKey: () => 'spot-public',
};
```

`connKey` 用于选择物理连接，`spec.key` 用于标识这条连接上的具体订阅。两个标的可以共用前者，但每帧必须带回对应的后者。若协议要求每个标的独立建连，就把标的纳入 `connKey`。私有通道还要隔离凭据，使用 `credentialRef`，不要把密钥拼入连接名。

例如，把只能订阅一个标的的连接改成支持多标的的公共连接时，可以去掉连接键中的标的部分。只在同一市场、同一鉴权范围内复用。

**Before**

```ts
connKey: (spec) => 'spot-public:' + spec.key,
```

**After**

```ts
connKey: () => 'spot-public',
```

### 实现 connect

1. 在 `connect(init)` 中读取 `init.specs` 的初始订阅，通过 `init.openSocket` 建连，并监听 `init.signal`。该端口可选，依赖它的驱动需要处理缺席情况。
2. 返回 `ConnectionDriver`，用 `ready` 表示连接可用。后续新订阅走 `subscribe(spec)`，按上游格式发送控制消息。
3. 从 `frames` 这个异步迭代器交付数据。只有实际支持增量退订时才声明 `unwatch: true` 并实现 `unsubscribe(spec)`。
4. 在 `close()` 中关闭连接、结束迭代并清理监听器和定时器。重复关闭应当安全。

不同通道只覆盖部分市场时使用 `channelMarkets`。如果数据来自轮询，不要将它声明为真实推送。混合来源用 `channelPush` 区分。

## 失败与重试

握手失败时让建连或 `ready` 失败。运行中断线时结束迭代，让宿主决定是否重连。驱动里再启动一套重连定时器会导致重复订阅。单个通道解析失败时，避免把消息投递给其他订阅。

## 验证

```bash
pnpm --filter dsh-invest-provider-binance exec vitest run tests/stream-driver.spec.ts
```

用例会检查首次建连、控制帧、`spec.key` 映射、连接端口缺失和积压上限。自己的驱动还要验证同时订阅两个标的，退订其中一个后另一个仍能收到正确数据。

**查看界面示例 · 自选中的行情更新时间与状态**

![自选中的行情更新时间与状态](/blume-assets/content/content/_screenshots/11-provider-streams.png)
