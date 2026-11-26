/**
 * 创建策略向导:五个步骤把「策略从哪来」问清楚,再落成 Strategy + strategy.md。
 *
 * 两个决定值得写在这里:
 *
 * 1. **先读一次 state 只为 baseRevision。** 组件的入参是账户与数据源(它们来自页面
 *    已经读到的那份 state),但 create 需要 strategies 的 revision;props 里没有它,
 *    也不该为了它把整个 state 塞进来。host 的 revision 是单写者账本,读一次比沿用
 *    一个可能过期的数字诚实。
 * 2. **文档写入失败必须回滚,且回滚失败要明说。** `createStrategy` 已经落盘(还会
 *    建一份默认 strategy.md),只把错误画出来会让用户以为什么都没发生。没有删除
 *    接口或删除失败时,提示里必须保留「这个策略还在」,不能声称已回滚。
 * 3. **向导不绑账户。** 账户是执行层的资金边界,不是策略的属性(18 §2.3);
 *    策略级上限只是「最多允许做多大」,它的外包络在创建 Executor Session 时按账户合成。
 *
 * @module dsh-invest/client/components/strategy-wizard
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { X } from 'lucide-react';
import { DEFAULT_RISK_LIMITS, slugOf } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import type { ReconcilePolicyInfo, RiskRuleInfo, TradingApi } from '../trading-api.ts';
import type { StrategyView } from '../trading-workspace.ts';
import { messageOf } from '../trading-errors.ts';
import { formatMoney } from '../trading-format.ts';

/** 入参。 */
export interface StrategyWizardProps {
  readonly t: Translate;
  readonly api: TradingApi;
  /** 可用的数据源 id;缺省时空态明说,仍允许创建不声明数据源的策略。 */
  readonly sources: readonly string[];
  /** 数据源 id → 人能读的名字;缺失时界面退回 id。 */
  readonly sourceLabels?: Readonly<Record<string, string>>;
  /** 可复制的已有策略(模板来源);没有时模板模式给空态。 */
  readonly templates?: readonly StrategyView[];
  /**
   * 打开设置对话框(第 3 步的「添加数据源 / 添加交易账户」)。
   *
   * 向导自己不实现设置面:设置是页面级的一份对话框,由页面复用既有组件挂上。
   * 没有这个回调(精简部署/单测)时按钮不画。
   */
  readonly onOpenSettings?: (tab: 'providers' | 'trading') => void;
  /** 关闭(取消创建)。已填内容由调用前的放弃确认保护。 */
  readonly onClose: () => void;
  /** 成功创建后调用,参数是新 Strategy 的 id(等于 slug)。 */
  readonly onCreated: (strategyId: string) => void;
}

/** 风控策略列表的读取状态。 */
type RulesState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly items: readonly RiskRuleInfo[] }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'error'; readonly message: string };

/** 五步的字典 key。 */
const STEP_KEYS = [
  'trading.wizard.step.source',
  'trading.wizard.step.identity',
  'trading.wizard.step.bindings',
  'trading.wizard.step.risk',
  'trading.wizard.step.confirm',
] as const;

/** host 的 strategy.slug 规则(shared/schema.ts);向导先按它挡一次。 */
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
 * 模板正文开头的一级标题要去掉。
 *
 * 已有策略的 strategy.md 都是「H1 = 策略名」开头的(本向导自己就是这么写的),
 * 复制时新文档又用**新**策略名做标题,不去掉就会得到两个 H1。
 */
function stripLeadingH1(markdown: string): string {
  return markdown.replace(/^\s*#[^\n]*(?:\r?\n)+/, '').trimStart();
}

/**
 * 创建策略向导。
 * @param props - 见 {@link StrategyWizardProps}。
 * @returns 对话框。
 */
export function StrategyWizard({ t, api, sources, sourceLabels, templates, onOpenSettings, onClose, onCreated }: StrategyWizardProps): ReactElement {
  const [step, setStep] = useState(1);
  const [choice, setChoice] = useState<'template' | 'prompt' | undefined>(undefined);
  const [templateId, setTemplateId] = useState<string | undefined>(undefined);
  const [prompt, setPrompt] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [sourceIds, setSourceIds] = useState<readonly string[]>([]);
  const [riskRuleId, setRiskRuleId] = useState('human-approval');
  const [reconcilePolicyId, setReconcilePolicyId] = useState('record');
  const [reconcileTarget, setReconcileTarget] = useState<'current' | 'new'>('current');
  const [maxOrder, setMaxOrder] = useState('1000');
  const [maxDaily, setMaxDaily] = useState('10000');
  const [allowlist, setAllowlist] = useState('');
  const [busy, setBusy] = useState(false);
  /** 有内容时关闭要先问一次「放弃创建?」;确认之后才真的关。 */
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [rules, setRules] = useState<RulesState>({ kind: 'loading' });
  const [policies, setPolicies] = useState<{ kind: 'loading' | 'unsupported' } | { kind: 'error'; message: string } | { kind: 'ready'; items: readonly ReconcilePolicyInfo[] }>({ kind: 'loading' });
  const [rulesAttempt, setRulesAttempt] = useState(0);
  const [ruleDropped, setRuleDropped] = useState<string | undefined>(undefined);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  /*
   * api/t 由页面持有,身份稳定;用 ref 取当前值,effect 只依赖 policyAttempt,
   * 避免父组件每次渲染一个新对象时反复发请求。
   */
  const apiRef = useRef(api);
  apiRef.current = api;
  const tRef = useRef(t);
  tRef.current = t;
  const slug = slugFor(name);
  const path = slug === '' ? '' : `strategies/${slug}/strategy.md`;
  /*
   * 第 ① 步就要让用户看到文件会落在哪(输入 36)。名称在第 ② 步才定,所以这里
   * 按提示词的头几个词先给一条**预览**路径;第 ② 步的路径才是最终值。
   */
  const promptSlug = slugFor(prompt.trim().split(/\s+/).slice(0, 3).join(' ')) || 'untitled-strategy';
  /** 界面只说人能读的名字;数据源 id 只进请求体。 */
  const labelOfSource = (id: string): string => sourceLabels?.[id] ?? id;
  const ruleItems = rules.kind === 'ready' ? rules.items : [];
  const labelOfRule = (id: string): string => {
    if (id === 'full-access') return t('trading.wizard.risk.fullAccess');
    if (id === 'human-approval') return t('trading.wizard.risk.human');
    return rules.kind === 'ready' ? rules.items.find((item) => item.id === id)?.label ?? id : id;
  };
  const labelOfPolicy = (id: string): string => {
    if (id === 'record') return t('trading.wizard.reconcile.record');
    if (id === 'auto-review') return t('trading.wizard.reconcile.autoReview');
    if (id === 'halt') return t('trading.wizard.reconcile.halt');
    return policies.kind === 'ready' ? policies.items.find((item) => item.id === id)?.label ?? id : id;
  };
  const policyItems = policies.kind === 'ready' ? policies.items : [];
  const template = (templates ?? []).find((item) => item.id === templateId);
  const slugInvalid = name.trim() !== '' && !SLUG_PATTERN.test(slug);
  const orderLimit = Number(maxOrder);
  const dailyLimit = Number(maxDaily);
  const limitsOk = Number.isFinite(orderLimit) && orderLimit > 0 && Number.isFinite(dailyLimit) && dailyLimit > 0;
  /*
   * 步骤顺序按规格:① 来源(含模板/提示词内容)② 基础信息 ③ 市场与账户 ④ 风控 ⑤ 确认。
   * 第 ① 步的「下一步」要同时满足「选了来源」和「内容真的填了」。
   */
  const canNext = step === 1
    ? choice !== undefined && (choice === 'template' ? template !== undefined : prompt.trim() !== '')
    : step === 2
      ? !slugInvalid && slug !== ''
      : step === 3
        ? true
        : step === 4
          ? limitsOk
          : true;
  const canCreate = !busy && slug !== '' && !slugInvalid && limitsOk;
  /*
   * footer 左侧的禁用原因:只说**当前这一步**要满足什么,不把五步的规则一次倒出来。
   * 按钮为什么不能点,不该让用户逐项去猜(输入 37)。
   */
  const footerReason = step === 1
    ? choice === undefined
      ? t('trading.wizard.reason.source')
      : choice === 'template'
        ? (template === undefined ? t('trading.wizard.reason.template') : '')
        : (prompt.trim() === '' ? t('trading.wizard.reason.content') : '')
    : step === 2
      ? (slug === '' ? t('trading.wizard.pathEmpty') : slugInvalid ? t('trading.wizard.slugInvalid', { slug }) : '')
      : step === 4 && !limitsOk ? t('trading.wizard.reason.limits') : '';

  /*
   * 每一步都重新聚焦第一个控件:上一步的按钮在换步之后已经不在文档里,焦点会掉到
   * body —— 键盘用户会以为整个弹窗失去了焦点。
   */
  useEffect(() => {
    bodyRef.current?.querySelector<HTMLElement>('button, input, textarea, select')?.focus();
  }, [step]);

  /*
   * 风控策略来自 host 的只读注册表。读不到时保留可重试的失败说明,而不是把
   * 空列表画成「没有策略」——那会让用户以为选择已经生效。
   */
  useEffect(() => {
    let alive = true;
    const list = apiRef.current.listRiskRules;
    if (list === undefined) {
      setRules({ kind: 'unsupported' });
      return () => { alive = false; };
    }
    setRules({ kind: 'loading' });
    void list.call(apiRef.current).then(
      (items) => {
        if (alive) setRules({ kind: 'ready', items });
      },
      (caught: unknown) => {
        if (alive) setRules({ kind: 'error', message: messageOf(caught, tRef.current) });
      },
    );
    // 对账策略与风控规则同一份只读注册表形状;失败只让这一段降级,不挡创建。
    const listPolicies = apiRef.current.listReconcilePolicies;
    if (listPolicies === undefined) {
      setPolicies({ kind: 'unsupported' });
    } else {
      setPolicies({ kind: 'loading' });
      void listPolicies.call(apiRef.current).then(
        (items) => { if (alive) setPolicies({ kind: 'ready', items }); },
        (caught: unknown) => { if (alive) setPolicies({ kind: 'error', message: messageOf(caught, tRef.current) }); },
      );
    }
    return () => { alive = false; };
  }, [rulesAttempt]);

  /** 只要用户动过任何一步就当作有内容:关闭前问一次,避免误点丢掉一整页输入。 */
  const dirty = step > 1 || choice !== undefined || prompt.trim() !== '' || name.trim() !== ''
    || description.trim() !== '' || tags.trim() !== '' || sourceIds.length > 0 || riskRuleId !== 'human-approval'
    || reconcilePolicyId !== 'record';

  /** 关闭请求:有内容先出确认,没有就直接关。 */
  function requestClose(): void {
    if (busy) return;
    if (dirty) { setDiscard(true); return; }
    onClose();
  }

  /**
   * 遮罩与 Esc 的关闭命令(宿主 Modal 统一发过来)。
   *
   * - 创建中不关:请求已经发出,关掉既看不到回滚结果,也会让成功回调落在已卸载的组件上;
   * - 放弃确认优先:第一次只收起它,不会连着把向导也关掉;
   * - 设置对话框盖在上面时,官方层栈只把 Esc 发给最上层,所以这里不必再判 `suspended`。
   */
  function handleModalClose(): void {
    if (busy) return;
    if (discard) { setDiscard(false); return; }
    requestClose();
  }

  /** 选中一个已有策略:把数据源/风控一并带过来(模板复制的合同)。 */
  function pickTemplate(item: StrategyView): void {
    setTemplateId(item.id);
    setSourceIds(item.dataProviderIds.filter((id) => sources.includes(id)));
    const wanted = item.strategy.riskRuleId;
    if (wanted !== undefined) {
      const available = rules.kind === 'ready' ? rules.items.some((rule) => rule.id === wanted) : true;
      if (available) {
        setRiskRuleId(wanted);
        setRuleDropped(undefined);
      } else {
        setRiskRuleId('human-approval');
        setRuleDropped(wanted);
      }
    }
    const wantedPolicy = item.strategy.reconcilePolicyId;
    if (wantedPolicy !== undefined) {
      setReconcilePolicyId(wantedPolicy);
      setReconcileTarget(item.strategy.reconcilePolicyConfig?.target === 'new' ? 'new' : 'current');
    }
    const limits = item.strategy.riskRuleConfig?.limits;
    if (limits !== undefined) {
      setMaxOrder(String(limits.maxOrderNotional));
      setMaxDaily(String(limits.maxDailyNotional));
      setAllowlist((limits.symbolAllowlist ?? []).join(', '));
    }
  }

  /**
   * 切换来源。
   *
   * 模板会把数据源/账户/风控写进同一份状态;换到提示词却留着它们,用户会在第 3、4 步
   * 看到一份自己没选过的配置。切换只发生在第 1 步(数据源/账户还没手工选过),
   * 所以清掉是安全的;提示词正文保留,切回去不用重写。
   */
  function chooseSource(next: 'template' | 'prompt'): void {
    if (choice !== next) {
      setTemplateId(undefined);
      setSourceIds([]);
      setRiskRuleId('human-approval');
      setRuleDropped(undefined);
      setMaxOrder('1000');
      setMaxDaily('10000');
      setAllowlist('');
    }
    setChoice(next);
  }

  /*
   * 设置里删掉/新增账户或数据源之后,向导的 props 会变。已选中的 id 若已经不存在,
   * 必须从选择里剔掉 —— 否则创建时会带着一个幽灵 id 发给 host。
   *
   * 只在**真的变了**的时候 setState:页面每次渲染都会给一个新数组,无条件 set 会
   * 让这条 effect 自己把自己再跑一遍。
   */
  useEffect(() => {
    setSourceIds((current) => {
      const next = current.filter((id) => sources.includes(id));
      return next.length === current.length ? current : next;
    });
  }, [sources]);

  async function create(): Promise<void> {
    if (!canCreate) return;
    const write = api.writeStrategyDocument;
    /*
     * 先确认能写再创建。反过来的顺序会先落一个 Strategy,再因为没有 writer 而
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
      baseRevision = current.strategies.revision;
      /*
       * 名字同时是 id 与 slug。host 的 duplicate id 是一条 500 级错误,而且创建
       * 已经发生之后才发现没有意义 —— 这里用刚读到的账本先挡住,错误句直接说
       * 「这个名字已被占用」。
       */
      if (current.strategies.items.some((strategy) => strategy.id === slug || strategy.slug === slug)) {
        setBusy(false);
        setError(t('trading.error.slugTaken'));
        return;
      }
    } catch (caught) {
      setBusy(false);
      setError(messageOf(caught, t));
      return;
    }

    /*
     * 模板复制要带上正文:在 create 之前读,读失败就不建 Strategy —— 反过来的顺序
     * 只能回滚,而回滚失败又会留下一个没有策略正文的空壳。
     */
    let body = choice === 'template' ? '' : prompt.trim();
    if (choice === 'template') {
      const reader = api.readStrategyDocument;
      if (reader === undefined || template === undefined) {
        setBusy(false);
        setError(t(reader === undefined ? 'trading.files.unavailable' : 'trading.wizard.template.empty'));
        return;
      }
      try {
        // 只去掉模板开头那个属于旧策略名的 H1;正文其余部分原样复制。
        body = stripLeadingH1((await reader.call(api, template.id)).markdown);
      } catch (caught) {
        setBusy(false);
        setError(messageOf(caught, t));
        return;
      }
    }

    /*
     * 第 ④ 步只收三项;其余字段(持仓、频率、回撤……)取默认值。
     * 账户的外包络不在这里合成:策略不绑账户,合成发生在创建 Executor Session 时
     * (规则配置)，用户设的「单笔 1000」不会因为某个账户的默认值
     * 在向导里就被静默改掉。
     */
    const baseLimits = DEFAULT_RISK_LIMITS;

    let created = false;
    let revision = baseRevision + 1;
    try {
      const result = await api.createStrategy({
        id: slug,
        name: name.trim(),
        slug,
        ...(description.trim() === '' ? {} : { description: description.trim() }),
        ...(tagsOf(tags).length === 0 ? {} : { tags: tagsOf(tags) }),
        sourceIds,
        riskRuleId,
        // 第 ④ 步选的解决策略:差异出现时由 host 按它决定叫醒谁 / 要不要暂停。
        reconcilePolicyId,
        ...(reconcilePolicyId === 'auto-review' ? { reconcilePolicyConfig: { target: reconcileTarget } } : {}),
        // 第 ④ 步收集的硬上限属于规则配置;Executor Session 启动时冻结整份配置。
        riskRuleConfig: {
          limits: {
            ...baseLimits,
            maxOrderNotional: orderLimit,
            maxDailyNotional: dailyLimit,
            symbolAllowlist: allowlist.split(',').map((symbol) => symbol.trim()).filter((symbol) => symbol !== ''),
          },
        },
        baseRevision,
      });
      created = true;
      revision = revisionOf(result, baseRevision);
      await write(slug, body === '' ? `# ${name.trim()}\n` : `# ${name.trim()}\n\n${body}\n`);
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
      const remove = api.deleteStrategy;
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

  return (
    <Modal
      open
      headless
      title={t('trading.wizard.title')}
      onClose={handleModalClose}
      className="dsh-invest-wizard-card"
    >
      <div className="dsh-invest-wizard-content" data-step={step} data-testid="strategy-wizard">
        <header className="dsh-invest-wizard-head">
          <div>
            <h2>{t('trading.wizard.title')}</h2>
            <p>{t('trading.wizard.intro')}</p>
          </div>
          <button type="button" data-testid="wizard-close" aria-label={t('trading.wizard.close')} disabled={busy} onClick={requestClose}>
            <X size={12} aria-hidden="true" />
          </button>
        </header>

        <ol className="dsh-invest-wizard-steps">
          {STEP_KEYS.map((key, index) => (
            <li key={key} className="dsh-invest-wizard-step" aria-current={step === index + 1 ? 'step' : undefined} data-active={step === index + 1 ? 'true' : 'false'} data-done={step > index + 1 ? 'true' : 'false'}>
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
                <button type="button" className="dsh-invest-wizard-choice" data-testid="wizard-choice-template" aria-pressed={choice === 'template'} onClick={() => { chooseSource('template'); }}>
                  <strong>{t('trading.wizard.source.template')}</strong>
                  <small>{t('trading.wizard.source.templateHint')}</small>
                </button>
                <button type="button" className="dsh-invest-wizard-choice" data-testid="wizard-choice-prompt" aria-pressed={choice === 'prompt'} onClick={() => { chooseSource('prompt'); }}>
                  <strong>{t('trading.wizard.source.prompt')}</strong>
                  <small>{t('trading.wizard.source.promptHint')}</small>
                </button>
              </div>
              {/* 来源与内容在同一步:选了「模板」就要选哪一个,选了「提示词」就要写出来。 */}
              {choice === 'template' ? (
                (templates ?? []).length === 0 ? <p className="dsh-invest-wizard-empty">{t('trading.wizard.template.empty')}</p> : (
                  <div className="dsh-invest-wizard-templates">
                    {(templates ?? []).map((item) => (
                      <button key={item.id} type="button" className="dsh-invest-wizard-template" data-testid={`wizard-template-${item.id}`} aria-pressed={templateId === item.id} onClick={() => { pickTemplate(item); }}>
                        <strong>{item.name}</strong>
                        <small>{t('trading.wizard.template.copyHint', { slug: item.slug, executorSessions: item.executorSessions.length })}</small>
                      </button>
                    ))}
                  </div>
                )
              ) : null}
              {choice === 'prompt' ? (
                <>
                  <label className="dsh-invest-wizard-field">
                    {t('trading.wizard.prompt.label')}
                    <textarea data-testid="wizard-prompt" rows={7} placeholder={t('trading.wizard.prompt.placeholder')} value={prompt} onChange={(event) => { setPrompt(event.target.value); }} />
                  </label>
                  <p className="dsh-invest-wizard-path" data-testid="wizard-prompt-path">
                    {t('trading.wizard.prompt.path', { path: `strategies/${promptSlug}/strategy.md` })}
                  </p>
                </>
              ) : null}
            </section>
          ) : null}

          {step === 2 ? (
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

          {step === 3 ? (
            <section>
              <h3 data-testid="wizard-step-title">{t('trading.wizard.bindings.title')}</h3>
              <p className="dsh-invest-wizard-lead">{t('trading.wizard.bindings.lead')}</p>
              <div className="dsh-invest-wizard-section-head">
                <h4>{t('trading.wizard.sources')}</h4>
                {onOpenSettings === undefined ? null : (
                  <button type="button" className="dsh-invest-wizard-add" data-testid="wizard-add-source" onClick={() => { onOpenSettings('providers'); }}>
                    {t('trading.wizard.addSource')}
                  </button>
                )}
              </div>
              {sources.length === 0 ? (
                <p className="dsh-invest-wizard-empty">{t('trading.wizard.noSources')}</p>
              ) : (
                <div className="dsh-invest-wizard-checks">
                  {sources.map((id) => (
                    <label key={id} className="dsh-invest-wizard-check">
                      <input type="checkbox" data-testid={`wizard-source-${id}`} checked={sourceIds.includes(id)} onChange={() => { setSourceIds((current) => toggle(current, id)); }} />
                      <span>{labelOfSource(id)}</span>
                    </label>
                  ))}
                </div>
              )}
              <p className="dsh-invest-wizard-lead" data-testid="wizard-bindings-summary">
                {sourceIds.length === 0
                  ? t('trading.wizard.bindings.summaryEmpty')
                  : t('trading.wizard.bindings.sourcesSummary', { sources: sourceIds.map(labelOfSource).join(', ') })}
              </p>
            </section>
          ) : null}

          {step === 4 ? (
            <section>
              <h3 data-testid="wizard-step-title">{t('trading.wizard.risk.heading')}</h3>
              <p className="dsh-invest-wizard-lead">{t('trading.wizard.risk.lead')}</p>
              <h4>{t('trading.wizard.risk.rule')}</h4>
              <p className="dsh-invest-wizard-lead">{t('trading.wizard.risk.ruleLead')}</p>
              {rules.kind === 'loading' ? <p className="dsh-invest-wizard-lead" data-testid="wizard-rules-loading">{t('trading.wizard.risk.rulesLoading')}</p> : null}
              {rules.kind === 'error' ? (
                <>
                  <p className="dsh-invest-trade-error" role="alert" data-testid="wizard-rules-error">{t('trading.wizard.risk.rulesError', { message: rules.message })}</p>
                  <button type="button" data-testid="wizard-rules-retry" onClick={() => { setRulesAttempt((current) => current + 1); }}>{t('trading.wizard.risk.rulesRetry')}</button>
                </>
              ) : null}
              {ruleItems.length === 0 ? (
                <p className="dsh-invest-wizard-lead" data-testid="wizard-rules-empty">{t('trading.wizard.risk.noRules')}</p>
              ) : (
                <div className="dsh-invest-wizard-choice-row" role="radiogroup" aria-label={t('trading.wizard.risk.rule')}>
                  {ruleItems.map((rule) => (
                    <button
                      key={rule.id}
                      type="button"
                      role="radio"
                      className={`dsh-invest-wizard-choice${rule.id === 'full-access' ? ' is-danger' : ''}`}
                      data-testid={`wizard-rule-${rule.id}`}
                      aria-checked={riskRuleId === rule.id}
                      onClick={() => { setRiskRuleId(rule.id); }}
                    >
                      <strong>{labelOfRule(rule.id)}</strong>
                      <small>{rule.id === 'full-access' ? t('trading.wizard.risk.fullAccessHint') : rule.description ?? ''}</small>
                    </button>
                  ))}
                </div>
              )}
              {riskRuleId === 'full-access' ? <p className="dsh-invest-wizard-danger" role="alert">{t('trading.wizard.risk.autonomousWarning')}</p> : null}
              <h4>{t('trading.wizard.reconcile.heading')}</h4>
              <p className="dsh-invest-wizard-lead">{t('trading.wizard.reconcile.lead')}</p>
              {policies.kind === 'loading' ? <p className="dsh-invest-wizard-lead" data-testid="wizard-reconcile-loading">{t('trading.wizard.reconcile.loading')}</p> : null}
              {policies.kind === 'error' ? (
                <p className="dsh-invest-wizard-lead" role="status" data-testid="wizard-reconcile-error">{t('trading.wizard.reconcile.unavailable')}</p>
              ) : null}
              {policyItems.length === 0 ? null : (
                <div className="dsh-invest-wizard-choice-row" role="radiogroup" aria-label={t('trading.wizard.reconcile.heading')}>
                  {policyItems.map((policy) => (
                    <button
                      key={policy.id}
                      type="button"
                      role="radio"
                      className={`dsh-invest-wizard-choice${policy.id === 'halt' ? ' is-danger' : ''}`}
                      data-testid={`wizard-reconcile-${policy.id}`}
                      aria-checked={reconcilePolicyId === policy.id}
                      onClick={() => { setReconcilePolicyId(policy.id); }}
                    >
                      <strong>{labelOfPolicy(policy.id)}</strong>
                      <small>{policy.id === 'record' ? t('trading.wizard.reconcile.recordHint')
                        : policy.id === 'auto-review' ? t('trading.wizard.reconcile.autoReviewHint')
                          : policy.id === 'halt' ? t('trading.wizard.reconcile.haltHint')
                            : policy.description ?? ''}</small>
                    </button>
                  ))}
                </div>
              )}
              {reconcilePolicyId === 'auto-review' ? (
                <label className="dsh-invest-wizard-field">
                  {t('trading.wizard.reconcile.target')}
                  <select data-testid="wizard-reconcile-target" value={reconcileTarget} onChange={(event) => { setReconcileTarget(event.target.value === 'new' ? 'new' : 'current'); }}>
                    <option value="current">{t('trading.wizard.reconcile.targetCurrent')}</option>
                    <option value="new">{t('trading.wizard.reconcile.targetNew')}</option>
                  </select>
                </label>
              ) : null}
              {ruleDropped === undefined ? null : (
                <p className="dsh-invest-wizard-lead" role="status" data-testid="wizard-rules-dropped">{t('trading.wizard.risk.rulesDropped', { id: ruleDropped })}</p>
              )}
              <h4>{t('trading.wizard.risk.limits')}</h4>
              {/* 两个金额并排:它们是同一类输入,竖排会把窗口撑高一级。 */}
              <div className="dsh-invest-wizard-grid">
                <label className="dsh-invest-wizard-field">
                  {t('trading.wizard.risk.maxOrder')}
                  <input data-testid="wizard-max-order" inputMode="decimal" value={maxOrder} onChange={(event) => { setMaxOrder(event.target.value); }} />
                </label>
                <label className="dsh-invest-wizard-field">
                  {t('trading.wizard.risk.maxDaily')}
                  <input data-testid="wizard-max-daily" inputMode="decimal" value={maxDaily} onChange={(event) => { setMaxDaily(event.target.value); }} />
                </label>
              </div>
              <label className="dsh-invest-wizard-field">
                {t('trading.wizard.risk.allowlist')}
                <input data-testid="wizard-allowlist" autoComplete="off" placeholder={t('trading.wizard.risk.allowlistHint')} value={allowlist} onChange={(event) => { setAllowlist(event.target.value); }} />
              </label>
              {/* 本步只收三项;其余上限跟着账户走,不解释清楚会让用户以为它们也归自己填。 */}
              <p className="dsh-invest-wizard-lead">{t('trading.wizard.risk.inherited')}</p>
              {limitsOk ? null : <p className="dsh-invest-trade-error" role="status">{t('trading.wizard.risk.invalidLimits')}</p>}
            </section>
          ) : null}

          {step === 5 ? (
            <section>
              <h3 data-testid="wizard-step-title">{t('trading.wizard.confirm.title')}</h3>
              <dl className="dsh-invest-wizard-summary">
                <div><dt>{t('trading.wizard.confirm.sourceKind')}</dt><dd>{choice === 'template' ? `${t('trading.wizard.confirm.template')} · ${template?.name ?? '—'}` : t('trading.wizard.confirm.prompt')}</dd></div>
                <div><dt>{t('trading.wizard.name')}</dt><dd>{name.trim()}</dd></div>
                <div><dt>{t('trading.wizard.path')}</dt><dd data-testid="wizard-confirm-path">{path}</dd></div>
                <div><dt>{t('trading.wizard.sources')}</dt><dd>{sourceIds.length === 0 ? '—' : sourceIds.map(labelOfSource).join(', ')}</dd></div>
                <div><dt>{t('trading.wizard.confirm.rule')}</dt><dd>{`${labelOfRule(riskRuleId)} · ${formatMoney(orderLimit)} / ${formatMoney(dailyLimit)}`}</dd></div>
                <div><dt>{t('trading.wizard.confirm.allowlist')}</dt><dd>{allowlist.trim() === '' ? '—' : allowlist}</dd></div>
              </dl>
            </section>
          ) : null}

        </div>

        {/* 失败说明在滚动区外:正文滚到最下面才看得到的错误等于没提示。 */}
        {error === undefined ? null : <p className="dsh-invest-trade-error dsh-invest-wizard-error" role="alert">{error}</p>}

        {discard ? (
          <div className="dsh-invest-wizard-discard" role="alertdialog" aria-label={t('trading.wizard.discard.title')}>
            <p><strong>{t('trading.wizard.discard.title')}</strong> {t('trading.wizard.discard.body')}</p>
            <div>
              {/* 确认框出现时把焦点收进来,键盘用户不用再 Tab 一遍才找得到它。 */}
              <button type="button" data-testid="wizard-keep" autoFocus onClick={() => { setDiscard(false); }}>{t('trading.wizard.discard.keep')}</button>
              <button type="button" data-testid="wizard-discard" onClick={onClose}>{t('trading.wizard.discard.discard')}</button>
            </div>
          </div>
        ) : null}

        <footer className="dsh-invest-wizard-actions">
          {footerReason === '' ? null : <span className="dsh-invest-wizard-reason" id="wizard-reason" data-testid="wizard-reason">{footerReason}</span>}
          <button type="button" data-testid="wizard-cancel" disabled={busy} onClick={requestClose}>{t('trading.wizard.cancel')}</button>
          {step > 1 ? <button type="button" data-testid="wizard-back" disabled={busy} onClick={() => { setStep(step - 1); }}>{t('trading.wizard.back')}</button> : null}
          {step < 5 ? (
            <button type="button" data-testid="wizard-next" aria-describedby={footerReason === '' ? undefined : 'wizard-reason'} disabled={!canNext || busy} onClick={() => { setStep(step + 1); }}>{t('trading.wizard.next')}</button>
          ) : (
            <button type="button" data-testid="wizard-create" aria-describedby={footerReason === '' ? undefined : 'wizard-reason'} disabled={!canCreate} onClick={() => { void create(); }}>{t(busy ? 'trading.wizard.creating' : 'trading.wizard.create')}</button>
          )}
        </footer>
      </div>
    </Modal>
  );
}
