/**
 * 模态对话框共用的焦点陷阱。
 *
 * 这里用一个小夹具把边界一次走完:首尾环绕、没有可聚焦控件、未激活、
 * 焦点已在容器外、以及卸载后的归还。真实弹层里的接线由 manual-order-drawer
 * 的用例钉住。
 * @module tests/client/focus-trap
 */

import { useRef, type ReactElement } from 'react';
import { describe, expect, test } from 'vitest';
import { useFocusTrap } from '../../src/client/components/focus-trap.ts';
import { mount } from './helpers/kit.ts';

interface TrapProps {
  readonly active?: boolean;
  readonly focusable?: boolean;
  /** 故意把 hook 绑在一个没有挂到 DOM 的 ref 上。 */
  readonly detached?: boolean;
}

/** 一个最小模态壳:两个按钮,或一个都没有。 */
function Trap({ active = true, focusable = true, detached = false }: TrapProps): ReactElement {
  const attached = useRef<HTMLDivElement | null>(null);
  const missing = useRef<HTMLDivElement | null>(null);
  useFocusTrap(detached ? missing : attached, active);
  return (
    <div ref={attached} data-testid="trap" tabIndex={-1}>
      {focusable ? (
        <>
          <button type="button" data-testid="first">first</button>
          <button type="button" data-testid="last">last</button>
        </>
      ) : null}
    </div>
  );
}

/** 在 document 上派发一个可取消的按键事件。 */
function press(init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  document.dispatchEvent(event);
  return event;
}

/** 一个打开弹层之前被聚焦的控件。 */
function trigger(): HTMLButtonElement {
  const button = document.createElement('button');
  button.textContent = 'open';
  document.body.appendChild(button);
  button.focus();
  return button;
}

describe('useFocusTrap', () => {
  test('Tab 在首尾之间环绕,卸载后把焦点还给打开者', () => {
    const opener = trigger();
    const view = mount(<Trap />);
    const first = view.query('[data-testid="first"]') as HTMLButtonElement;
    const last = view.query('[data-testid="last"]') as HTMLButtonElement;
    // 激活时焦点被送进弹层,而不是留在背后的页面上。
    expect(document.activeElement).toBe(first);

    last.focus();
    const forward = press({ key: 'Tab' });
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    const backward = press({ key: 'Tab', shiftKey: true });
    expect(backward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    // 中间位置不拦截:浏览器自己的 Tab 顺序仍然有效。
    first.focus();
    expect(press({ key: 'Tab' }).defaultPrevented).toBe(false);
    last.focus();
    expect(press({ key: 'Tab', shiftKey: true }).defaultPrevented).toBe(false);

    // 其他键不归陷阱管。
    expect(press({ key: 'Escape' }).defaultPrevented).toBe(false);

    view.unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  test('焦点已经在容器外时,下一次 Tab 先把它拉回来', () => {
    const opener = trigger();
    const view = mount(<Trap />);
    const first = view.query('[data-testid="first"]') as HTMLButtonElement;
    const last = view.query('[data-testid="last"]') as HTMLButtonElement;

    opener.focus();
    const forward = press({ key: 'Tab' });
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    opener.focus();
    const backward = press({ key: 'Tab', shiftKey: true });
    expect(backward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    view.unmount();
    opener.remove();
  });

  test('没有可聚焦控件时把焦点留在容器本身', () => {
    const view = mount(<Trap focusable={false} />);
    const trap = view.query('[data-testid="trap"]') as HTMLDivElement;
    const event = press({ key: 'Tab' });
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(trap);
    view.unmount();
  });

  test('未激活时不接管键盘,也不抢焦点', () => {
    const opener = trigger();
    const view = mount(<Trap active={false} />);
    expect(document.activeElement).toBe(opener);
    expect(press({ key: 'Tab' }).defaultPrevented).toBe(false);
    view.unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  test('ref 还没挂上时安静跳过(不抛错,也不接管键盘)', () => {
    const view = mount(<Trap detached />);
    expect(press({ key: 'Tab' }).defaultPrevented).toBe(false);
    view.unmount();
  });
});
