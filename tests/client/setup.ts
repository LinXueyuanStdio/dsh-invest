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
