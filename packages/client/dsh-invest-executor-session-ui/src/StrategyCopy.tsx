import { useEffect, useState } from 'react';
import type { Translate } from './i18n.ts';

interface CopyProps { label: string; value: string; t: Translate }

export function CopyButton({ label, value, t }: CopyProps) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2200);
    return () => clearTimeout(timer);
  }, [notice]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(t('executor.header.copied'));
    } catch {
      setNotice(t('executor.strategy.failed'));
    }
  }
  return (
    <button type="button" onClick={() => void copy()} aria-label={t('executor.strategy.copy') + ' ' + label}>
      <span aria-live="polite">{notice || t('executor.strategy.copy')}</span>
    </button>
  );
}

export function CopyValue({ label, value, t, compact }: CopyProps & { compact?: boolean }) {
  return (
    <div data-strategy-value="">
      <span>{label}</span><code title={value}>{compact && value.length > 22 ? value.slice(0, 12) + '…' + value.slice(-6) : value}</code>
      <CopyButton value={value} label={label} t={t} />
    </div>
  );
}
