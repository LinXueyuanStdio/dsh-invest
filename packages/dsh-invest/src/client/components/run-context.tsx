/**
 * Run 身份条:名称、状态、风控/执行模式、路径、Started、账户、引擎。
 *
 * 只回答「这是哪个 Run」;按钮留在 `run-workspace`(busy 与 API 都在那边)。
 *
 * 缺的东西一律不画或画 `—`,不拿相近字段顶替:
 * - 路径缺 strategy slug 时整条不画(调用方拼不出 `strategies/<slug>/runs/<slug>`
 *   时不传 `path`,这里不猜一个目录名)。
 * - 引擎在 `TradingRun` 上**还没有字段**:`provenance.providerId` 是数据来源、
 *   `riskRuleId` 是风控规则、`execution` 是执行目标,都不是执行引擎,所以画 `—`。
 *
 * @module dsh-invest/client/components/run-context
 */

import type { ReactElement, ReactNode } from 'react';
import { executionModeOf, type TradingRun } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { StatusPill } from './status-pill.tsx';

/** 缺失数据的占位符。 */
const MISSING = '—';

/** 身份条入参。 */
export interface RunContextProps {
  readonly t: Translate;
  readonly run: TradingRun;
  /** 账户显示名。Run 只存 accountId,由调用方解析成 label 后再传。 */
  readonly account?: string;
  /** `strategies/<strategy.slug>/runs/<run.slug>`;拼不出来时不给。 */
  readonly path?: string;
  /** 启动时间(ms);没有就是 `—`。 */
  readonly startedAt?: number;
  /** 执行/回测引擎的人话名字;拿不到就是 `—`(界面不画引擎标识符)。 */
  readonly engine?: string;
  /**
   * 控制组(Reconcile / Pause / Kill switch)画在身份卡**内部**。
   *
   * 放这里而不是 Header:这三个动作属于「这条 Run 的当前状态」,和名称/路径是同一
   * 张卡片的内容(输入 44);页面只负责按钮的 disabled 与回调。
   */
  readonly children?: ReactNode;
}

/**
 * 启动时间:精确到分钟、UTC 记录。
 *
 * 不写「12 min ago」:Run 页会开着很久,相对时间要么过期要么得每秒重算,
 * 而且它没法被复核(和详情页日期只到天同一个理由)。
 * @param ms - 毫秒时间戳。
 * @returns `2026-10-19 08:02` 形式;缺失/非法/非正数时 `—`。
 */
function stampOf(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms <= 0) return MISSING;
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
}

/**
 * Run 身份条。
 * @param props - 见 {@link RunContextProps}。
 * @returns 头部身份区。
 */
export function RunContext({ t, run, account, path, startedAt, engine, children }: RunContextProps): ReactElement {
  return (
    <section className="dsh-invest-run-context" data-status={run.status}>
      <div className="dsh-invest-run-ident">
        <div className="dsh-invest-run-mark" aria-hidden="true">{run.name.slice(0, 1).toUpperCase()}</div>
        <div className="dsh-invest-run-ident-body">
          <div className="dsh-invest-run-name">
            <strong>{run.name}</strong>
            <StatusPill status={run.status} label={t(`trading.run.status.${run.status}`)} />
            <span className="dsh-invest-run-tag">{run.riskRuleId === 'human-approval'
              ? t('trading.risk.human')
              : run.riskRuleId === 'full-access' ? t('trading.risk.fullAccess') : run.riskRuleId}</span>
            {/* 回测 Run 的执行模式就是『回测』:把 data-tag 挂在同一个胶囊上,不重复画。 */}
            <span className="dsh-invest-run-tag" {...(run.execution.kind === 'backtest' ? { 'data-tag': 'backtest' } : {})}>{t(`trading.mode.${executionModeOf(run)}`)}</span>
          </div>
          <div className="dsh-invest-run-meta">
            {path === undefined ? null : <span className="dsh-invest-run-path">{path}</span>}
            <span>{t('trading.run.startedAt', { at: stampOf(startedAt) })}</span>
            <span>{t('trading.run.meta.account', { account: account ?? MISSING })}</span>
            <span>{t('trading.run.meta.engine', { engine: engine ?? MISSING })}</span>
          </div>
        </div>
      </div>
      {children === undefined ? null : <div className="dsh-invest-run-controls">{children}</div>}
    </section>
  );
}
