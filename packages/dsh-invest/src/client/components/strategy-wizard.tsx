/**
 * 创建策略向导:五个步骤把「策略从哪来」问清楚,再落成 Portfolio + strategy.md。
 *
 * 两个决定值得写在这里:
 *
 * 1. **先读一次 state 只为 baseRevision。** 组件的入参是账户与数据源(它们来自页面
 *    已经读到的那份 state),但 create 需要 portfolios 的 revision;props 里没有它,
 *    也不该为了它把整个 state 塞进来。host 的 revision 是单写者账本,读一次比沿用
 *    一个可能过期的数字诚实。
 * 2. **文档写入失败必须回滚,且回滚失败要明说。** `createPortfolio` 已经落盘(还会
 *    建一份默认 strategy.md),只把错误画出来会让用户以为什么都没发生。没有删除
 *    接口或删除失败时,提示里必须保留「这个 Portfolio 还在」,不能声称已回滚。
 *
 * @module dsh-invest/client/components/strategy-wizard
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { slugOf, type TradingAccount } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import type { TradingApi } from '../trading-api.ts';
import { messageOf } from '../trading-errors.ts';
import { useFocusTrap } from './focus-trap.ts';

/** 一个内置模板:正文不含 H1(创建时用策略名做标题)。 */
export interface StrategyTemplate {
  readonly id: 'breakout' | 'mean-reversion' | 'basis';
  readonly titleKey: string;
  readonly hintKey: string;
  readonly markdown: string;
}

/**
 * 三个客户端模板。
 *
 * 它们是**起点**而不是可执行策略:没有回测、没有收益承诺,只把入场/出场/仓位写成
 * 一份人可读的 strategy.md,后续由用户或 Agent 编辑。
 */
export const STRATEGY_TEMPLATES: readonly StrategyTemplate[] = [
  {
    id: 'breakout',
    titleKey: 'trading.wizard.template.breakout',
    hintKey: 'trading.wizard.template.breakoutHint',
    markdown: '## Thesis\n\nEnter when price closes above the prior range high.\n\n## Entry\n\n- timeframe: 1h\n- lookback: 20 bars\n- trigger: close > prior 20-bar high\n\n## Exit\n\n- stop: back below the breakout level\n- target: 2R\n\n## Position\n\n- risk per trade: 1% of equity\n- one position at a time\n',
  },
  {
    id: 'mean-reversion',
    titleKey: 'trading.wizard.template.meanReversion',
    hintKey: 'trading.wizard.template.meanReversionHint',
    markdown: '## Thesis\n\nFade stretched moves away from the mean and exit as price reverts.\n\n## Entry\n\n- timeframe: 1h\n- z-score of close vs the 20-bar mean <= -2\n\n## Exit\n\n- z-score >= 0\n- stop at 2 ATR\n\n## Position\n\n- risk per trade: 0.5% of equity\n',
  },
  {
    id: 'basis',
    titleKey: 'trading.wizard.template.basis',
    hintKey: 'trading.wizard.template.basisHint',
    markdown: '## Thesis\n\nTrade the spread between spot and perpetual futures when funding and basis diverge.\n\n## Entry\n\n- trigger: annualized basis > 12% for 3 consecutive hours\n\n## Exit\n\n- basis below 6%\n- funding flips sign\n\n## Position\n\n- max notional: 25% of equity\n',
  },
];

/** 入参。 */
export interface StrategyWizardProps {
  readonly t: Translate;
  readonly api: TradingApi;
  /** 可加入策略的账户;缺省时空态明说,不阻塞创建。 */
  readonly accounts: readonly TradingAccount[];
  /** 可用的数据源 id;缺省时空态明说,仍允许创建只有账户的策略。 */
  readonly sources: readonly string[];
  readonly onClose: () => void;
  /** 成功创建后调用,参数是新 Portfolio 的 id(等于 slug)。 */
  readonly onCreated: (strategyId: string) => void;
}

/** 五步的字典 key。 */
const STEP_KEYS = [
  'trading.wizard.step.source',
  'trading.wizard.step.content',
  'trading.wizard.step.identity',
  'trading.wizard.step.bindings',
  'trading.wizard.step.risk',
] as const;

/** host 的 portfolio.slug 规则(shared/schema.ts);向导先按它挡一次。 */
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{2,48}$/;

/** 名称 → slug;空结果返回 ''(不抛错,界面要画「还不能继续」而不是崩)。 */
function slugFor(name: string): string {
  try {
    return slugOf(name);
  } catch {
    return '';
  }
}

/** 逗号分隔的标签;空白与空段丢掉。 */
function tagsOf(value: string): readonly string[] {
  return value.split(',').map((tag) => tag.trim()).filter((tag) => tag !== '');
}

/**
 * 从 create 的响应里取 revision;形状不对时按「创建前 + 1」算。
 *
 * 集合存储的 create 一定 +1,所以兜底不是猜;但能读到真值时优先用真值,否则一次
 * 并发写入就会让回滚撞 stale-revision。
 */
function revisionOf(value: unknown, baseRevision: number): number {
  if (typeof value === 'object' && value !== null) {
    const revision = (value as { revision?: unknown }).revision;
    if (typeof revision === 'number') return revision;
  }
  return baseRevision + 1;
}

/** 在列表里切换一项。 */
function toggle(list: readonly string[], id: string): readonly string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

/**
 * 创建策略向导。
 * @param props - 见 {@link StrategyWizardProps}。
 * @returns 对话框。
 */
export function StrategyWizard({ t, api, accounts, sources, onClose, onCreated }: StrategyWizardProps): ReactElement {
  const [step, setStep] = useState(1);
  const [choice, setChoice] = useState<'template' | 'prompt' | undefined>(undefined);
  const [templateId, setTemplateId] = useState<string | undefined>(undefined);
  const [prompt, setPrompt] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [sourceIds, setSourceIds] = useState<readonly string[]>([]);
  const [accountIds, setAccountIds] = useState<readonly string[]>([]);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(overlayRef);

  const slug = slugFor(name);
  const path = slug === '' ? '' : `strategies/${slug}/strategy.md`;
  const template = STRATEGY_TEMPLATES.find((item) => item.id === templateId);
  const slugInvalid = name.trim() !== '' && !SLUG_PATTERN.test(slug);
  const canNext = step === 1
    ? choice !== undefined
    : step === 2
      ? (choice === 'template' ? template !== undefined : prompt.trim() !== '')
      : step === 3
        ? !slugInvalid && slug !== ''
        : true;
  const canCreate = !busy && ack && slug !== '' && !slugInvalid;

  /*
   * 每一步都重新聚焦第一个控件:上一步的按钮在换步之后已经不在文档里,焦点会掉到
   * body —— 键盘用户会以为整个弹窗失去了焦点。
   */
  useEffect(() => {
    bodyRef.current?.querySelector<HTMLElement>('button, input, textarea, select')?.focus();
  }, [step]);

  /*
   * 创建中不允许 Esc/遮罩关闭:请求已经发出,关掉弹窗既看不到回滚结果,也会让
   * 成功回调落在一个已卸载的组件上。
   */
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); };
  }, [busy, onClose]);

  async function create(): Promise<void> {
    if (!canCreate) return;
    const write = api.writeStrategyDocument;
    /*
     * 先确认能写再创建。反过来的顺序会先落一个 Portfolio,再因为没有 writer 而
     * 回滚 —— 明明可以在一开始就说清楚。
     */
    if (write === undefined) {
      setError(t('trading.wizard.noWriter'));
      return;
    }
    setBusy(true);
    setError(undefined);
    let baseRevision = 0;
    try {
      const current = await api.readState();
      baseRevision = current.portfolios.revision;
      /*
       * 名字同时是 id 与 slug。host 的 duplicate id 是一条 500 级错误,而且创建
       * 已经发生之后才发现没有意义 —— 这里用刚读到的账本先挡住,错误句直接说
       * 「这个名字已被占用」。
       */
      if (current.portfolios.items.some((portfolio) => portfolio.id === slug || portfolio.slug === slug)) {
        setBusy(false);
        setError(t('trading.error.slugTaken'));
        return;
      }
    } catch (caught) {
      setBusy(false);
      setError(messageOf(caught, t));
      return;
    }

    let created = false;
    let revision = baseRevision + 1;
    try {
      const result = await api.createPortfolio({
        id: slug,
        name: name.trim(),
        slug,
        ...(description.trim() === '' ? {} : { description: description.trim() }),
        ...(tagsOf(tags).length === 0 ? {} : { tags: tagsOf(tags) }),
        sourceIds,
        accountIds,
        baseRevision,
      });
      created = true;
      revision = revisionOf(result, baseRevision);
      const body = choice === 'template' ? template?.markdown ?? '' : prompt.trim();
      await write(slug, `# ${name.trim()}\n\n${body}\n`);
      setBusy(false);
      onCreated(slug);
      return;
    } catch (caught) {
      const message = messageOf(caught, t);
      if (!created) {
        setError(message);
        setBusy(false);
        return;
      }
      const remove = api.deletePortfolio;
      if (remove === undefined) {
        setError(t('trading.wizard.rollbackUnavailable', { message }));
        setBusy(false);
        return;
      }
      try {
        await remove(slug, revision);
        setError(t('trading.wizard.rolledBack', { message }));
      } catch (rollback) {
        setError(t('trading.wizard.rollbackFailed', { message, rollback: messageOf(rollback, t) }));
      }
      setBusy(false);
      return;
    }
  }

  return createPortal(
    <div
      ref={overlayRef}
      className="dsh-invest-wizard-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('trading.wizard.title')}
      data-testid="strategy-wizard"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}
    >
      <section className="dsh-invest-wizard-card" data-step={step}>
        <header className="dsh-invest-wizard-head">
          <div>
            <h2>{t('trading.wizard.title')}</h2>
            <p>{t('trading.wizard.intro')}</p>
          </div>
          <button type="button" data-testid="wizard-close" aria-label={t('trading.wizard.close')} disabled={busy} onClick={onClose}>
            <X size={12} aria-hidden="true" />
          </button>
        </header>

        <ol className="dsh-invest-wizard-steps">
          {STEP_KEYS.map((key, index) => (
            <li key={key} className="dsh-invest-wizard-step" aria-current={step === index + 1 ? 'step' : undefined} data-active={step === index + 1 ? 'true' : 'false'}>
              <span aria-hidden="true">{index + 1}</span>
              {t(key)}
            </li>
          ))}
        </ol>

        <div className="dsh-invest-wizard-body" ref={bodyRef}>
          {step === 1 ? (
            <section>
              <h3 data-testid="wizard-step-title">{t('trading.wizard.source.title')}</h3>
              <p className="dsh-invest-wizard-lead">{t('trading.wizard.source.lead')}</p>
              <div className="dsh-invest-wizard-choice-row">
                <button type="button" className="dsh-invest-wizard-choice" data-testid="wizard-choice-template" aria-pressed={choice === 'template'} onClick={() => { setChoice('template'); }}>
                  <strong>{t('trading.wizard.source.template')}</strong>
                  <small>{t('trading.wizard.source.templateHint')}</small>
                </button>
                <button type="button" className="dsh-invest-wizard-choice" data-testid="wizard-choice-prompt" aria-pressed={choice === 'prompt'} onClick={() => { setChoice('prompt'); }}>
                  <strong>{t('trading.wizard.source.prompt')}</strong>
                  <small>{t('trading.wizard.source.promptHint')}</small>
                </button>
              </div>
            </section>
          ) : null}

          {step === 2 && choice === 'template' ? (
            <section>
              <h3 data-testid="wizard-step-title">{t('trading.wizard.template.title')}</h3>
              <p className="dsh-invest-wizard-lead">{t('trading.wizard.template.lead')}</p>
              <div className="dsh-invest-wizard-templates">
                {STRATEGY_TEMPLATES.map((item) => (
                  <button key={item.id} type="button" className="dsh-invest-wizard-template" data-testid={`wizard-template-${item.id}`} aria-pressed={templateId === item.id} onClick={() => { setTemplateId(item.id); }}>
                    <strong>{t(item.titleKey)}</strong>
                    <small>{t(item.hintKey)}</small>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {step === 2 && choice === 'prompt' ? (
            <section>
              <h3 data-testid="wizard-step-title">{t('trading.wizard.prompt.title')}</h3>
              <p className="dsh-invest-wizard-lead">{t('trading.wizard.prompt.lead')}</p>
              <label className="dsh-invest-wizard-field">
                {t('trading.wizard.prompt.label')}
                <textarea data-testid="wizard-prompt" rows={7} placeholder={t('trading.wizard.prompt.placeholder')} value={prompt} onChange={(event) => { setPrompt(event.target.value); }} />
              </label>
            </section>
          ) : null}

          {step === 3 ? (
            <section>
              <h3 data-testid="wizard-step-title">{t('trading.wizard.identity.title')}</h3>
              <p className="dsh-invest-wizard-lead">{t('trading.wizard.identity.lead')}</p>
              <label className="dsh-invest-wizard-field">
                {t('trading.wizard.name')}
                <input data-testid="wizard-name" autoComplete="off" value={name} onChange={(event) => { setName(event.target.value); }} />
              </label>
              <label className="dsh-invest-wizard-field">
                {t('trading.wizard.description')}
                <input data-testid="wizard-description" autoComplete="off" value={description} onChange={(event) => { setDescription(event.target.value); }} />
              </label>
              <label className="dsh-invest-wizard-field">
                {t('trading.wizard.tags')}
                <input data-testid="wizard-tags" autoComplete="off" placeholder={t('trading.wizard.tagsHint')} value={tags} onChange={(event) => { setTags(event.target.value); }} />
              </label>
              <p className="dsh-invest-wizard-path" data-testid="wizard-path">
                {path === '' ? t('trading.wizard.pathEmpty') : path}
              </p>
              {slugInvalid ? <p className="dsh-invest-trade-error" role="status">{t('trading.wizard.slugInvalid', { slug })}</p> : null}
            </section>
          ) : null}

          {step === 4 ? (
            <section>
              <h3 data-testid="wizard-step-title">{t('trading.wizard.bindings.title')}</h3>
              <p className="dsh-invest-wizard-lead">{t('trading.wizard.bindings.lead')}</p>
              <h4>{t('trading.wizard.sources')}</h4>
              {sources.length === 0 ? (
                <p className="dsh-invest-wizard-empty">{t('trading.wizard.noSources')}</p>
              ) : (
                <div className="dsh-invest-wizard-checks">
                  {sources.map((id) => (
                    <label key={id} className="dsh-invest-wizard-check">
                      <input type="checkbox" data-testid={`wizard-source-${id}`} checked={sourceIds.includes(id)} onChange={() => { setSourceIds((current) => toggle(current, id)); }} />
                      <span>{id}</span>
                    </label>
                  ))}
                </div>
              )}
              <h4>{t('trading.wizard.accounts')}</h4>
              {accounts.length === 0 ? (
                <p className="dsh-invest-wizard-empty">{t('trading.wizard.noAccounts')}</p>
              ) : (
                <div className="dsh-invest-wizard-checks">
                  {accounts.map((account) => (
                    <label key={account.id} className="dsh-invest-wizard-check">
                      <input type="checkbox" data-testid={`wizard-account-${account.id}`} checked={accountIds.includes(account.id)} onChange={() => { setAccountIds((current) => toggle(current, account.id)); }} />
                      <span>{account.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {step === 5 ? (
            <section>
              <h3 data-testid="wizard-step-title">{t('trading.wizard.risk.title')}</h3>
              <dl className="dsh-invest-wizard-summary">
                <div><dt>{t('trading.wizard.name')}</dt><dd>{name.trim()}</dd></div>
                <div><dt>{t('trading.wizard.path')}</dt><dd>{path}</dd></div>
                <div><dt>{t('trading.wizard.sources')}</dt><dd>{sourceIds.length === 0 ? '—' : sourceIds.join(', ')}</dd></div>
                <div><dt>{t('trading.wizard.accounts')}</dt><dd>{accountIds.length === 0 ? '—' : accountIds.join(', ')}</dd></div>
              </dl>
              <ul className="dsh-invest-wizard-risk">
                <li>{t('trading.wizard.risk.agent')}</li>
                <li>{t('trading.wizard.risk.capital')}</li>
                <li>{t('trading.wizard.risk.live')}</li>
                <li>{t('trading.wizard.risk.liability')}</li>
              </ul>
              <label className="dsh-invest-wizard-check">
                <input type="checkbox" data-testid="wizard-risk-ack" checked={ack} onChange={(event) => { setAck(event.target.checked); }} />
                <span>{t('trading.wizard.risk.ack')}</span>
              </label>
            </section>
          ) : null}

          {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
        </div>

        <footer className="dsh-invest-wizard-actions">
          <button type="button" data-testid="wizard-cancel" disabled={busy} onClick={onClose}>{t('trading.wizard.cancel')}</button>
          {step > 1 ? <button type="button" data-testid="wizard-back" disabled={busy} onClick={() => { setStep(step - 1); }}>{t('trading.wizard.back')}</button> : null}
          {step < 5 ? (
            <button type="button" data-testid="wizard-next" disabled={!canNext || busy} onClick={() => { setStep(step + 1); }}>{t('trading.wizard.next')}</button>
          ) : (
            <button type="button" data-testid="wizard-create" disabled={!canCreate} onClick={() => { void create(); }}>{t(busy ? 'trading.wizard.creating' : 'trading.wizard.create')}</button>
          )}
        </footer>
      </section>
    </div>,
    document.body,
  );
}
