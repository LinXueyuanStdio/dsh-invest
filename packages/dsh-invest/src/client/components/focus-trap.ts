/**
 * 模态对话框共用的焦点陷阱。
 *
 * 三个弹层(创建向导、运行启动器、手动下单抽屉)都是 portal 到 body 的全屏模态。
 * 没有陷阱时 Tab 会走到背后的整页上 —— 视觉上遮罩还在,键盘用户却已经在操作看不见
 * 的控件。这里只做两件事:首尾环绕,以及关闭时把焦点还给打开它的控件。
 *
 * **不接管 Escape**:各弹层自己的关闭语义不同(向导和启动器在请求进行中拒绝关闭,
 * 抽屉要先把焦点还给 Header 按钮)。把 Esc 塞进公共 hook 会逼每个调用点再传一堆
 * 开关,反而更容易写错。
 *
 * **不碰 body 滚动锁**:抽屉自己已经按需锁/解锁,两层各改一次会让恢复顺序互相覆盖。
 *
 * @module dsh-invest/client/components/focus-trap
 */

import { useEffect, type RefObject } from 'react';

/**
 * 可聚焦元素的选择器。
 *
 * 只列真实可交互的几类;`[tabindex]` 排除 `-1`,因为那些是程序化聚焦用的容器
 * (弹层根、tabpanel),不该占用 Tab 位。
 */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 把焦点送进容器;没有可聚焦控件时退到容器本身。 */
function focusFirst(container: HTMLElement): void {
  const first = container.querySelector<HTMLElement>(FOCUSABLE);
  if (first === null) container.focus();
  else first.focus();
}

/**
 * 在 `active` 为真时把 Tab 圈在 `ref` 内部,并在停用时归还焦点。
 *
 * @param ref - 弹层根节点(必须是能包含焦点的 DOM 元素)。
 * @param active - 是否启用;抽屉用 `open` 驱动,向导/启动器常传默认 `true`。
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active = true): void {
  useEffect(() => {
    if (!active) return undefined;
    const container = ref.current;
    if (container === null) return undefined;
    /*
     * 记下打开者。`body` 不算:它没有可见的焦点位置,归还给它等于把焦点丢掉。
     * 关闭时若调用方已经自己把焦点移到别处(页面显式把焦点还给 Header 按钮),
     * 这里就不再抢回来 —— 两层争夺只会让焦点随机落点。
     */
    const previous = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : undefined;
    if (!container.contains(document.activeElement)) focusFirst(container);

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab') return;
      const focusables = [...container.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const current = document.activeElement;
      if (event.shiftKey) {
        if (current === first || !container.contains(current)) {
          event.preventDefault();
          last.focus();
        }
        return;
      }
      if (current === last || !container.contains(current)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const current = document.activeElement;
      const ownerMovedFocus = current !== null && current !== document.body && !container.contains(current);
      if (previous !== undefined && previous.isConnected && !ownerMovedFocus) previous.focus();
    };
  }, [active, ref]);
}
