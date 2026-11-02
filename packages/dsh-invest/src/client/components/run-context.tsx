/**
 * Run 身份卡:大图标、名称/状态/执行方式、启动时间、账户/引擎/风控/Agent 事实,
 * 以及右侧的控制组。
 *
 * 只回答「这是哪个 Run」;按钮留在 `run-workspace`(busy 与 API 都在那边)。
 *
 * 缺的东西一律画 `—`,不拿相近字段顶替:
 * - 引擎在 `TradingRun` 上**还没有字段**:`provenance.providerId` 是数据来源、
 *   `riskRuleId` 是风控规则、`execution` 是执行目标,都不是执行引擎,所以画 `—`。
 * - 目录路径不在这张卡里:它和文件清单一起画在 Files 卡上,一处显示一份。
 *
 * @module dsh-invest/client/components/run-context
 */

import type { ReactElement, ReactNode } from 'react';
import { Bot, ChevronRight, Cpu, ShieldCheck, Wallet } from 'lucide-react';
import { executionModeOf, type TradingRun } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { StatusPill } from './status-pill.tsx';

/** 缺失数据的占位符。 */
const MISSING = '—';

/** 这个 Run 与 agent 会话的连接状态;三种状态各有各的语义,不能合并。 */
export interface RunAgentLink {
  /** `current` = 就是当前会话;`other` = 挂在别的会话;`none` = 没挂。 */
  readonly state: 'current' | 'other' | 'none';
  /** 已翻译的状态文案(三种状态各一条字典 key)。 */
  readonly label: string;
  /** 悬停提示;`none` 的提示要说清「点击复制提示词」。 */
  readonly hint?: string;
  /** 点击动作;`current` 不传(点了没有动作)。 */
  readonly onActivate?: () => void;
}

/** 身份卡入参。 */
export interface RunContextProps {
  readonly t: Translate;
  readonly run: TradingRun;
  /** 账户显示名。Run 只存 accountId,由调用方解析成 label 后再传。 */
  readonly account?: string;
  /** 启动时间(ms);没有就是 `—`。 */
  readonly startedAt?: number;
  /** 执行/回测引擎的人话名字;拿不到就是 `—`(界面不画引擎标识符)。 */
  readonly engine?: string;
  /** Agent 会话连接状态;不传就不画那一枚事实。 */
  readonly agent?: RunAgentLink;
  /**
   * 控制组(对账 / 停止或开始交易)画在身份卡**内部**的右侧。
   *
   * 放这里而不是 Header:这些动作属于「这条 Run 的当前状态」,和名称/时间/事实是
   * 同一张卡片的内容;页面只负责按钮的 disabled 与回调。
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
 * 风控规则 → 人话。未知 id 原样保留,便于诊断插件规则。
 * @param t - 翻译函数。
 * @param ruleId - `run.riskRuleId`。
 * @returns 已翻译的规则名。
 */
function riskLabelOf(t: Translate, ruleId: string): string {
  if (ruleId === 'full-access') return t('trading.risk.fullAccess');
  if (ruleId === 'human-approval') return t('trading.risk.human');
  if (ruleId === 'autonomous') return t('trading.risk.autonomous');
  return ruleId === '' ? MISSING : ruleId;
}

/**
 * Run 身份卡。
 * @param props - 见 {@link RunContextProps}。
 * @returns 头部身份区。
 */
export function RunContext({ t, run, account, startedAt, engine, agent, children }: RunContextProps): ReactElement {
  return (
    <section className="dsh-invest-run-context" data-status={run.status}>
      <div className="dsh-invest-run-mark" aria-hidden="true">{run.name.slice(0, 1).toUpperCase() || MISSING}</div>
      <div className="dsh-invest-run-ident-body">
        <div className="dsh-invest-run-name">
          <strong>{run.name}</strong>
          <StatusPill status={run.status} label={t(`trading.run.status.${run.status}`)} />
          {/* 执行方式是这一行唯一的 tag:风控已经是一枚带图标的事实,不在这里重复。 */}
          <span className="dsh-invest-run-tag">{t(`trading.mode.${executionModeOf(run)}`)}</span>
        </div>
        <div className="dsh-invest-run-meta">
          <span>{t('trading.run.startedAt', { at: stampOf(startedAt) })}</span>
        </div>
        <div className="dsh-invest-run-facts">
          <span className="dsh-invest-run-fact" data-kind="account" title={account ?? MISSING}>
            <Wallet size={11} aria-hidden="true" />
            <span>{account ?? MISSING}</span>
          </span>
          <span className="dsh-invest-run-fact" data-kind="engine" title={engine ?? MISSING}>
            <Cpu size={11} aria-hidden="true" />
            <span>{engine ?? MISSING}</span>
          </span>
          <span className="dsh-invest-run-fact" data-kind="risk" title={riskLabelOf(t, run.riskRuleId)}>
            <ShieldCheck size={11} aria-hidden="true" />
            <span>{riskLabelOf(t, run.riskRuleId)}</span>
          </span>
          {agent === undefined ? null : (
            <button
              type="button"
              className="dsh-invest-run-fact dsh-invest-run-fact-agent"
              data-kind="agent"
              data-state={agent.state}
              title={agent.hint}
              aria-label={agent.hint === undefined ? agent.label : `${agent.label}：${agent.hint}`}
              {...(agent.state === 'current' ? { 'aria-disabled': 'true' as const } : {})}
              {...(agent.onActivate === undefined || agent.state === 'current' ? {} : { onClick: agent.onActivate })}
            >
              <Bot size={11} aria-hidden="true" />
              <span>{agent.label}</span>
              {agent.state === 'other' ? <ChevronRight size={11} aria-hidden="true" /> : null}
            </button>
          )}
        </div>
      </div>
      {children === undefined ? null : <div className="dsh-invest-run-controls">{children}</div>}
    </section>
  );
}
