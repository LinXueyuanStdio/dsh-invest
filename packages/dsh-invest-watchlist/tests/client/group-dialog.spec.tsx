/**
 * 新建分组弹窗:宿主 Modal、名称校验与创建动作。
 */
import { describe, expect, it, vi } from 'vitest';
import { GroupDialog } from '../../src/client/components/group-dialog.tsx';
import { DICT_EN, interpolate, type Translate } from '../../src/client/i18n.ts';
import { flush, mount } from './helpers/kit.ts';

const t: Translate = (key, vars) => interpolate(DICT_EN[key as keyof typeof DICT_EN] ?? String(key), vars);

describe('新建分组弹窗', () => {
  it('挂在宿主 Modal 上,名称为空时不能创建', async () => {
    const view = mount(<GroupDialog t={t} onClose={() => {}} onCreate={() => {}} />);
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-label')).toBe(DICT_EN['group.new']);
    expect(dialog?.textContent).toContain(DICT_EN['group.namePlaceholder']);
    expect((document.querySelector('[data-testid="group-dialog-create"]') as HTMLButtonElement).disabled)
      .toBe(true);
    view.unmount();
  });

  it('回车创建时提交去掉首尾空白的名称', async () => {
    const created: string[] = [];
    const view = mount(<GroupDialog t={t} onClose={() => {}} onCreate={(name) => created.push(name)} />);
    const input = document.querySelector('[data-testid="group-dialog-input"]') as HTMLInputElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, '  核心持仓  ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect((document.querySelector('[data-testid="group-dialog-create"]') as HTMLButtonElement).disabled)
      .toBe(false);
    await flush(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(created).toEqual(['核心持仓']);
    view.unmount();
  });

  it('取消与宿主关闭都走 onClose', async () => {
    const closed = vi.fn();
    const view = mount(<GroupDialog t={t} onClose={closed} onCreate={() => {}} />);
    await flush(() => {
      [...document.querySelectorAll('button')]
        .find((one) => one.textContent === DICT_EN['group.cancel'])?.click();
    });
    expect(closed).toHaveBeenCalledTimes(1);
    await flush(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(closed).toHaveBeenCalledTimes(2);
    view.unmount();
  });
});
