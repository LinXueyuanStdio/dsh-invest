import type { ReactElement } from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { Search, X } from 'lucide-react';
import { instrumentRefKey } from '../../shared/invest/identity.ts';
import type { OrderInstrumentRef } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';

interface SymbolAllowlistEditorProps {
  readonly t: Translate;
  readonly value: readonly OrderInstrumentRef[];
  readonly outsideScope: readonly OrderInstrumentRef[];
  readonly onChange: (next: readonly OrderInstrumentRef[]) => void;
  readonly labelOf: (instrument: OrderInstrumentRef) => string;
  readonly onPick: () => void;
  readonly disabled: boolean;
  readonly hasSources: boolean;
  readonly available: boolean;
}

export function SymbolAllowlistEditor({
  t, value, outsideScope, labelOf, onChange, onPick, disabled, hasSources, available,
}: SymbolAllowlistEditorProps): ReactElement {
  const hint = !hasSources ? t('trading.allowlist.chooseSource')
    : !available ? t('trading.session.symbolSearch.unavailable')
      : value.length === 0 ? t('trading.allowlist.empty') : undefined;
  return (
    <div className="dsh-invest-allowlist" data-testid="wizard-allowlist">
      <div className="dsh-invest-allowlist-add">
        <Button variant="ghost" size="sm" data-testid="wizard-allowlist-pick"
          disabled={disabled || !hasSources || !available} onClick={onPick}>
          <Search size={12} aria-hidden="true" />
          {t('trading.session.chooseSymbols')}
        </Button>
        {hint === undefined ? null : <span className="dsh-invest-allowlist-empty">{hint}</span>}
      </div>
      {value.length === 0 ? null : (
        <ul className="dsh-invest-session-chips" data-testid="wizard-allowlist-items">
          {value.map((entry) => (
            <li className="dsh-invest-session-chip" key={instrumentRefKey(entry)} data-invalid={outsideScope.includes(entry)}>
              <span>{labelOf(entry)}</span>
              <button
                type="button"
                disabled={disabled}
                aria-label={t('trading.allowlist.remove', { label: labelOf(entry) })}
                onClick={() => { onChange(value.filter((one) => one !== entry)); }}
              >
                <X size={10} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
