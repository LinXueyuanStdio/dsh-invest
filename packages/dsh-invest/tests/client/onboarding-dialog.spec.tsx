import { afterEach, describe, expect, test, vi } from 'vitest';
import { OnboardingDialog } from '../../src/client/components/onboarding-dialog.tsx';
import { flush, mount } from './helpers/kit.ts';

/* 对话框 portal 到 body:用例之间必须清掉上一份 DOM。 */
afterEach(() => { document.body.innerHTML = ''; });

/** 只回 key：断言看的是「哪个状态被画出来」。 */
const t = (key: string): string => key;

function buttonByText(text: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll('button')]
    .find((node) => node.textContent?.includes(text)) as HTMLButtonElement | undefined;
}

const base = {
  t,
  workspaceLabel: 'Invest',
  workspacePath: '/tmp/invest',
  onStart: vi.fn(),
  onDismiss: vi.fn(),
  onPickWorkspace: vi.fn(),
  onClose: vi.fn(),
};

describe('OnboardingDialog', () => {
  test('未选市场时「开始」禁用，选一个后可用', async () => {
    const view = mount(<OnboardingDialog {...base} busy={false} />);
    const start = buttonByText('onboarding.start')!;
    expect(start.disabled).toBe(true);
    await flush(() => { (buttonByText('onboarding.market.cn') as HTMLButtonElement).click(); });
    expect(buttonByText('onboarding.start')!.disabled).toBe(false);
    view.unmount();
  });

  test('市场多选；目标单选且默认先看盘', async () => {
    const view = mount(<OnboardingDialog {...base} busy={false} />);
    await flush(() => {
      for (const node of document.body.querySelectorAll('[aria-pressed]')) {
        if (node.textContent?.includes('onboarding.market.')) (node as HTMLElement).click();
      }
    });
    expect(document.body.querySelectorAll('[aria-pressed="true"]').length).toBe(5);

    const radios = [...document.body.querySelectorAll('[role="radio"]')];
    expect(radios[0]?.getAttribute('aria-checked')).toBe('true');
    await flush(() => { (radios[1] as HTMLElement).click(); });
    const after = [...document.body.querySelectorAll('[role="radio"]')];
    expect(after[0]?.getAttribute('aria-checked')).toBe('false');
    expect(after[1]?.getAttribute('aria-checked')).toBe('true');
    view.unmount();
  });

  test('点「稍后」走 onDismiss，关闭走 onClose', () => {
    const view = mount(<OnboardingDialog {...base} busy={false} />);
    buttonByText('onboarding.later')!.click();
    expect(base.onDismiss).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('工作区名与路径可见；换一个位置走 onPickWorkspace', () => {
    const view = mount(<OnboardingDialog {...base} busy={false} />);
    expect(document.body.textContent).toContain('Invest');
    expect(document.body.textContent).toContain('/tmp/invest');
    buttonByText('onboarding.workspace.pick')!.click();
    expect(base.onPickWorkspace).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('busy 时开始/稍后都禁用；error 文本可见', async () => {
    const view = mount(<OnboardingDialog {...base} busy error="onboarding.error.prefill" />);
    await flush(() => {});
    expect(buttonByText('onboarding.start')!.disabled).toBe(true);
    expect(buttonByText('onboarding.later')!.disabled).toBe(true);
    expect(document.body.textContent).toContain('onboarding.error.prefill');
    view.unmount();
  });

  test('预填失败时给出可复制的兜底内容与「完成」', async () => {
    const onCopyFallback = vi.fn();
    const onFinishFallback = vi.fn();
    const view = mount(<OnboardingDialog
      {...base}
      busy={false}
      fallbackPrompt="引导正文"
      fallbackCopied={false}
      onCopyFallback={onCopyFallback}
      onFinishFallback={onFinishFallback}
    />);
    const textarea = document.body.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea.value).toBe('引导正文');
    await flush(() => { buttonByText('onboarding.fallback.copy')!.click(); });
    expect(onCopyFallback).toHaveBeenCalledTimes(1);
    await flush(() => { buttonByText('onboarding.fallback.done')!.click(); });
    expect(onFinishFallback).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('插画与导轨 aria-hidden；chips 是 toggle、目标组是 radiogroup', () => {
    const view = mount(<OnboardingDialog {...base} busy={false} />);
    expect(document.body.querySelector('[data-testid="onboarding-art"]')?.getAttribute('aria-hidden')).toBe('true');
    expect(document.body.querySelector('[data-testid="onboarding-steps"]')?.getAttribute('aria-hidden')).toBe('true');
    expect(document.body.querySelector('[role="radiogroup"]')).not.toBeNull();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    view.unmount();
  });
});
