/**
 * jsdom 与 React 的测试环境准备。
 *
 * 由 `vitest.config.ts` 的 client 项目通过 `setupFiles` 引入。
 */

/*
 * React 需要一个显式的 act 环境标志。没有它,每次 `act()` 都会打印
 * 「The current testing environment is not configured to support act(...)」,
 * 而且更新不会被同步刷新 —— 断言会随机地看到上一帧。
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom 没有实现 scrollIntoView;界面里一旦用到它就会抛 "not a function"。
if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView !== 'function') {
  Element.prototype.scrollIntoView = function scrollIntoView(): void {
    /* jsdom 没有布局,滚动是空操作 */
  };
}

/**
 * 静默 WebSocket。
 *
 * 页面级 `apply` 现在会立即建连接。测试环境里没有宿主,所以默认实现必须**什么都不做**
 * (不触发 open/close):否则每个 apply 用例都会拨一条真连接,断线还会留下重连定时器。
 * 需要通道行为的用例自己注入 `WebSocketImpl`(见 tests/client/channel.spec.ts)。
 */
class SilentWebSocket {
  constructor(readonly url: string) {
    /* 只记录端点;不拨号 */
  }

  addEventListener(_type: string, _listener: (event: unknown) => void): void {
    /* 静默:不派发任何事件 */
  }

  send(_data: string): void {
    /* 静默 */
  }

  close(): void {
    /* 静默 */
  }
}

(globalThis as { WebSocket?: unknown }).WebSocket = SilentWebSocket;

