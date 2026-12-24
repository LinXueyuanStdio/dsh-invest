import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { Translate } from '../i18n.ts';

export interface AiPrompt {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
}

export interface AiPromptsProps {
  readonly t: Translate;
  readonly prompts: readonly AiPrompt[];
  readonly askAi?: (prompt: string) => boolean;
}

type Feedback = 'idle' | 'started' | 'copied' | 'failed';

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 权限被拒时走 textarea */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

/**
 * 把当前选择变成可追问的提示词。优先调用宿主的新对话入口；没有入口时复制到剪贴板。
 */
export function AiPrompts({ t, prompts, askAi }: AiPromptsProps) {
  const [feedback, setFeedback] = useState<Feedback>('idle');
  const run = async (prompt: string): Promise<void> => {
    if (askAi?.(prompt) === true) {
      setFeedback('started');
      return;
    }
    setFeedback(await copyText(prompt) ? 'copied' : 'failed');
  };
  const message = feedback === 'started'
    ? t('country.aiStarted')
    : feedback === 'copied'
      ? t('country.aiCopied')
      : feedback === 'failed'
        ? t('country.aiFailed')
        : '';
  return (
    <section className="dsh-invest-world-ai" data-testid="world-ai" aria-label={t('country.aiTitle')}>
      <div className="dsh-invest-world-ai-head">
        <Sparkles size={15} aria-hidden="true" />
        <h3 className="dsh-invest-world-ai-title">{t('country.aiTitle')}</h3>
      </div>
      <p className="dsh-invest-world-ai-hint">{t('country.aiHint')}</p>
      <div className="dsh-invest-world-ai-actions">
        {prompts.map((prompt) => (
          <button
            key={prompt.id}
            type="button"
            className="dsh-invest-world-ai-button"
            data-testid={`world-ai-${prompt.id}`}
            title={prompt.prompt}
            onClick={() => { void run(prompt.prompt); }}
          >
            <Sparkles size={12} aria-hidden="true" />{prompt.label}
          </button>
        ))}
      </div>
      {message === '' ? null : <p className="dsh-invest-world-ai-feedback" role="status">{message}</p>}
    </section>
  );
}
