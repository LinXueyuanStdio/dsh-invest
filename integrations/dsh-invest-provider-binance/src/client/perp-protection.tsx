import { useRef, useState, type ReactElement } from 'react';
import { decimalText, type OrderFormDraft } from 'dsh-invest-executor-ticket';
import { protectionError, slippageLimit, type Protection, type TriggerSource } from '../shared/protection.ts';

export interface ProtectionDraft {
  tolerance: boolean;
  unit: 'percent' | 'amount';
  value: string;
  exits: boolean;
  takeProfit: string;
  stopLoss: string;
  takeProfitSource: TriggerSource;
  stopLossSource: TriggerSource;
  triggerSource: TriggerSource;
}

export const EMPTY_PROTECTION: ProtectionDraft = {
  tolerance: false, unit: 'percent', value: '', exits: false, takeProfit: '', stopLoss: '',
  takeProfitSource: 'last', stopLossSource: 'last', triggerSource: 'last',
};

const copy = {
  zh: {
    buy: '买入', sell: '卖出', slippage: '滑点容差', exits: '止盈 / 止损', takeProfit: '止盈', stopLoss: '止损', price: '触发价',
    mark: '标记', last: '最新', trigger: '触发类型', choose: '选择触发类型', dismiss: '关闭', unit: '滑点单位',
    lastName: '最新价格', lastHelp: '以合约最新成交价判断是否触发。',
    markName: '标记价格', markHelp: '以合约标记价判断是否触发。标记价可能与实际成交价不同。',
    ioc: '按对手一档计算限价，未成交部分立即取消。',
    attached: '按已成交量挂只减仓市价条件单。两单独立，成交后同步撤另一单。',
    'invalid-slippage': '请检查滑点。百分比从 0.1% 起，金额须符合价格步长。',
    'missing-book': '等待对手方报价',
    'invalid-exits': '请填写止盈价或止损价',
    'invalid-protection-tick': '触发价须符合价格步长',
    'invalid-protection': '请检查止盈、止损价格和方向',
    'live-market': '实盘需启用滑点容差，以 IOC 限价提交。',
    long: '仅可开多', short: '仅可开空',
  },
  en: {
    buy: 'Buy', sell: 'Sell', slippage: 'Slippage tolerance', exits: 'TP / SL', takeProfit: 'Take profit', stopLoss: 'Stop loss', price: 'Trigger',
    mark: 'Mark', last: 'Last', trigger: 'Trigger by', choose: 'Trigger price source', dismiss: 'Dismiss', unit: 'Slippage unit',
    lastName: 'Last price', lastHelp: 'Trigger on the latest traded contract price.',
    markName: 'Mark price', markHelp: 'Trigger on the contract mark price. It can differ from the execution price.',
    ioc: 'IOC limit based on the best opposite quote. Any unfilled quantity expires.',
    attached: 'Separate reduce-only market triggers follow fills. On sync, a fill cancels the other leg.',
    'invalid-slippage': 'Check slippage. Use 0.1% increments or a whole number of price ticks.',
    'missing-book': 'Waiting for the opposite quote',
    'invalid-exits': 'Enter a take-profit or stop-loss price',
    'invalid-protection-tick': 'Use a whole number of price ticks',
    'invalid-protection': 'Check exit prices and direction',
    'live-market': 'Enable slippage tolerance for a live IOC limit order.',
    long: 'Long only', short: 'Short only',
  },
};

function decimal(raw: string) {
  return /^\d+(?:\.\d+)?$/.test(raw.trim()) ? Number(raw) : NaN;
}

/** 预览、风控及提交使用同一个有界价格，审批后不再按新盘口放宽限价。 */
export function protectedDraft(
  draft: OrderFormDraft, options: ProtectionDraft, reference: number | undefined,
  opposite: number | undefined, tick: number | undefined, cap: number | undefined, live: boolean, mark?: number,
): { draft: OrderFormDraft; issue?: keyof typeof copy.zh } {
  if (draft.type !== 'market' && draft.type !== 'limit') {
    return { draft: { ...draft, protection: { triggerSource: options.triggerSource } } };
  }
  const tolerance = draft.type === 'market' && options.tolerance;
  const exits = !draft.reduceOnly && options.exits;
  if (live && draft.type === 'market' && !tolerance) return { draft, issue: 'live-market' };
  if (!tolerance && !exits) return { draft };
  if (exits && !options.takeProfit && !options.stopLoss) return { draft, issue: 'invalid-exits' };
  if (tolerance && !opposite) return { draft, issue: 'missing-book' };
  const slippage = tolerance && opposite ? { unit: options.unit, value: decimal(options.value), reference: opposite } : undefined;
  const price = slippage ? slippageLimit(draft.side, slippage, tick) : reference;
  if (slippage && !price) return { draft, issue: 'invalid-slippage' };
  const protection: Protection = {
    ...(slippage ? { slippage } : {}),
    ...(exits && options.takeProfit ? { takeProfit: { price: decimal(options.takeProfit), source: options.takeProfitSource } } : {}),
    ...(exits && options.stopLoss ? { stopLoss: { price: decimal(options.stopLoss), source: options.stopLossSource } } : {}),
  };
  const error = protectionError(protection, draft.side, price ?? 0, tick, cap, mark);
  if (error) return { draft, issue: error === 'invalid-slippage' || error === 'invalid-protection-tick' ? error : 'invalid-protection' };
  if (!slippage || !price) return { draft: { ...draft, protection } };
  return { draft: { ...draft, protection, type: 'limit', price: decimalText(price), timeInForce: 'IOC', postOnly: false } };
}

export function ProtectionEditor({ value, change, english, currency, market, conditional, close, issue, only, cap, buyLimit, sellLimit }: {
  value: ProtectionDraft;
  change: (patch: Partial<ProtectionDraft>) => void;
  english: boolean;
  currency: string;
  market: boolean;
  conditional: boolean;
  close: boolean;
  issue?: keyof typeof copy.zh;
  only?: 'long' | 'short';
  cap?: number;
  buyLimit?: string;
  sellLimit?: string;
}): ReactElement | null {
  const t = copy[english ? 'en' : 'zh'];
  const sheet = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<'triggerSource' | 'stopLossSource' | 'takeProfitSource'>('triggerSource');
  const picker = (key: typeof target, name: string) => (
    <button type="button" data-ticket-source={key} aria-haspopup="dialog" aria-label={name + ' · ' + t[value[key]]}
      onClick={() => { setTarget(key); sheet.current?.showModal(); }}>
      {t[value[key]]}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
  );
  if (!market && !conditional && close) return null;
  return (
    <div className="dsh-invest-binance-perp-protect">
      {conditional ? <div><span>{t.trigger}</span>{picker('triggerSource', t.trigger)}</div> : null}
      {market ? (
        <>
          <label><input type="checkbox" data-ticket-slippage-toggle checked={value.tolerance}
            onChange={event => change({ tolerance: event.target.checked })} />{t.slippage}</label>
          {value.tolerance ? (
            <>
              <div className="dsh-invest-binance-perp-protect-price">
                <input inputMode="decimal" aria-label={t.slippage} data-ticket-slippage value={value.value}
                  placeholder={value.unit === 'percent' && cap ? '0.1 – ' + Number((cap * 100).toFixed(4)) : '0.0'}
                  onChange={event => change({ value: event.target.value })} />
                <select data-ticket-slippage-unit value={value.unit} aria-label={t.unit}
                  onChange={event => change({ unit: event.target.value === 'amount' ? 'amount' : 'percent', value: '' })}>
                  <option value="percent">%</option><option value="amount">{currency}</option>
                </select>
              </div>
              <small>{t.ioc}</small>
              {buyLimit || sellLimit ? <small data-ticket-slippage-bounds>
                {buyLimit ? <span>{t.buy} ≤ {buyLimit}</span> : null}
                {sellLimit ? <span>{t.sell} ≥ {sellLimit}</span> : null}
              </small> : null}
            </>
          ) : null}
        </>
      ) : null}
      {!conditional && !close ? (
        <>
          <label><input type="checkbox" data-ticket-tpsl-toggle checked={value.exits}
            onChange={event => change({ exits: event.target.checked })} />{t.exits}</label>
          {value.exits ? (
            <>
              {(['takeProfit', 'stopLoss'] as const).map(key => (
                <section key={key}>
                  <div><span>{t[key]}</span>{picker(key === 'takeProfit' ? 'takeProfitSource' : 'stopLossSource', t[key])}</div>
                  <div className="dsh-invest-binance-perp-protect-price">
                    <input inputMode="decimal" data-ticket-exit={key} value={value[key]} placeholder={t.price}
                      aria-label={t[key]} onChange={event => change({ [key]: event.target.value })} />
                    <span>{currency}</span>
                  </div>
                </section>
              ))}
              <small>{t.attached}</small>
            </>
          ) : null}
        </>
      ) : null}
      {issue ? <small role="status">{t[issue]}</small> : only ? <small>{t[only]}</small> : null}
      <dialog className="dsh-invest-binance-perp-sheet" ref={sheet} aria-label={t.choose}
        onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.close(); } }}
        onClick={event => { if (event.currentTarget === event.target) event.currentTarget.close(); }}>
        <div>
          <header><strong>{t.choose}</strong><button type="button" aria-label={t.dismiss} onClick={() => sheet.current?.close()}>×</button></header>
          {(['mark', 'last'] as const).map(source => (
            <button key={source} type="button" data-ticket-source-choice={source} aria-pressed={value[target] === source}
              onClick={() => { change({ [target]: source }); sheet.current?.close(); }}>
              <b>{source === 'mark' ? t.markName : t.lastName}</b>
              <span>{source === 'mark' ? t.markHelp : t.lastHelp}</span>
            </button>
          ))}
        </div>
      </dialog>
    </div>
  );
}
