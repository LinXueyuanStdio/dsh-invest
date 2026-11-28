/**
 * Executor Session 状态页:持仓/挂单/决策与手工下单。
 *
 * 只消费 host 已判定的事实;页面不复制风控规则。所有按钮的 disabled 条件都在
 * 这里显式写出,以免「看起来能点、点了报错」——错误仍由 host 兜底。
 *
 * @module dsh-invest/client/components/session-workspace
 */

import { parseExecutorId } from '../../shared/trading/executor-id.ts';
import { shouldPollNow } from '../panel-visibility.ts';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { Menu, MenuItemButton, Toast } from '@deepseek-ai/dsh-client-ui-primitives';
import { CalendarDays, ChevronDown, Copy, FolderOpen, Gauge, Landmark, Play, Receipt, Square, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { accountIdOfExecutorSession, accountIdsOfExecutorSession, riskLimitsOf, type AccountSummary, type EquityPoint, type HoldingView, type TradingAccount, type ExecutorSession, type TriggerSpec, type TriggerState } from '../../shared/trading/index.ts';
import type { BacktestEngineInfo } from '../../shared/backtest/engines.ts';
import type { Translate } from '../i18n.ts';
import { getSessionId, getShell } from '../shell.ts';
import { getOpenSession, openSidebarResource } from '../navigation.ts';
import { sessionFileAddress } from '../file-address.ts';
import { fillSummariesOf, type FillSummary } from '../trading-decisions.ts';
import type { ExecutorSessionAgentLink } from './session-context.tsx';
import type { PendingApproval, PlaceOrderInput, ExecutorSessionFile, TradingApi, TradingState } from '../trading-api.ts';
import { messageOf } from '../trading-errors.ts';
import { formatDateTime, formatMoney, formatPct, formatSignedMoney, pnlTone } from '../trading-format.ts';
import { ManualOrderDrawer } from './manual-order-drawer.tsx';
import { ManualOrderRiskDialog } from './manual-order-risk.tsx';
import { ExecutorSessionContext } from './session-context.tsx';
import { ExecutorSessionEquityChart } from './session-equity-chart.tsx';

/** 页面入参。 */
export interface ExecutorSessionWorkspaceProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  readonly executorSessionId: string;
  /** 手动下单抽屉是否打开;打开状态由页面持有(Header 按钮是唯一开关)。 */
  readonly manualOrderOpen?: boolean;
  /** 抽屉请求关闭;页面负责把焦点还给 Header 按钮。 */
  readonly onManualOrderClose?: () => void;
  /** 日期渲染用的语言标签;缺省时用 ISO。 */
  readonly locale?: string;
  /**
   * 外部要求重读事实的信号(审批在「待审批与审计」对话框里处理完之后)。
   * 变化即重读:页面自己没法知道对话框里动了哪一条。
   */
  readonly refreshNonce?: number;
}

/** 缺失数据的占位符。 */
const MISSING = '—';

/** 交易数据在工作区里的根目录(界面只画它下面的 `strategies/...`)。 */
const INVEST_DIR = '.dsh/invest';

/**
 * 权益曲线每页点数。回填一页 = 一次 `position.csv` 读取;太大首屏会等文件,
 * 太小长 Executor Session 会翻十几页。500 在「首屏快」与「翻页少」之间。
 */
const EQUITY_PAGE = 500;
/**
 * 客户端最多保留的权益点数。
 *
 * 2000 点对一条面积线已经远超可分辨范围，而它同时是内存上限：合成的「现在」
 * 点每轮一个，没有这个上限时数组会随页面存活时长线性增长。
 */
const EQUITY_MAX_POINTS = 2_000;

/**
 * `result.json` 的 metrics 是按 key 读的未知对象:只有有限数字才算「有值」。
 *
 * 关键在「读不到」与「0」的区别:手续费这条数据不存在时不能让界面画出 `$0.00`,
 * 那是把「不知道」说成「没有」。
 * @param metrics - `report.metrics`。
 * @param key - 指标名。
 * @returns 有限数字,或 undefined。
 */
function metricNumber(metrics: Record<string, unknown>, key: string): number | undefined {
  const value = metrics[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 敞口是比率,不是涨跌:不带 `+` 号,保留一位小数(设计稿 `14.2%`)。
 *
 * 刻意不用 `formatPct`:它给正数加 `+`,那是 PnL 的语法,用在敞口上会把
 * 「仓位占比」读成「今天赚了」。
 * @param value - 百分数。
 * @returns 例如 `14.2%`;缺失时 `—`。
 */
function percentOf(value: number | undefined): string {
  return value === undefined ? MISSING : `${value.toFixed(1)}%`;
}

/**
 * 数量:不分组、不带货币、最多 8 位小数(币的最小单位可以很小)。
 * @param value - 数量(带符号)。
 * @returns 例如 `0.012`、`-2`。
 */
function quantityOf(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 8, useGrouping: false }) : MISSING;
}

/**
 * 人工订单的 clientOrderId。
 *
 * 页面要按这个 id 把日志里的 intent 标成「人手动提交」。host 在没有 id 时会自己
 * 生成一个,但那样页面就认不出哪一条是自己的 —— 所以由页面先订下来。
 * @param at - 提交时刻（epoch 毫秒）。
 * @returns 例如 `manual_mf3k_1a2b3c`。
 */
function manualClientOrderId(at: number): string {
  return `manual_${at.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 实盘 Executor Session 的「引擎」就是执行器。
 *
 * 身份条第二行要回答「钱在哪条执行链路上」;`ExecutorSession` 上没有引擎字段,
 * 但账户的执行器就是这个答案。名字按账户的 `venue` 查字典,不拿整条 id 当 key
 * （那永远命中不了）。
 * @param t - 翻译函数。
 * @param account - 账户视图。
 * @returns 人话名字;没有账户时 undefined(界面画 —)。
 */
export function executorEngineLabel(
  t: Translate,
  account: { readonly mode: string; readonly venue?: string; readonly executorId: string; readonly label?: string } | undefined,
): string | undefined {
  if (account === undefined) return undefined;
  if (account.mode === 'paper') return t('trading.provider.name.paper');
  const venue = (account.venue ?? '').trim();
  if (venue === '') return account.label;
  // 聚合器的 venue 是 `ccxt.okx`：先试全名，再试命名空间最后一段。
  const key = `trading.provider.name.${venue}`;
  const translated = t(key);
  if (translated !== key) return translated;
  const leaf = venue.includes('.') ? venue.slice(venue.lastIndexOf('.') + 1) : venue;
  const leafKey = `trading.provider.name.${leaf}`;
  const leafTranslated = t(leafKey);
  return leafTranslated === leafKey ? venue : leafTranslated;
}

/** Executor Session 页的四个明细页签。 */
type ExecutorSessionTab = 'orders' | 'triggers' | 'history' | 'trades';

/**
 * 右栏只有两档:决策与日志。
 *
 * 独立的活动页已经并进「日志」—— 输入 39 要的是交易记录，不是第三个页签；
 * 事件与 Executor Session 审计是日志的另一半，不是另一种页面。
 */
type FeedTab = 'decisions' | 'logs';

/** 页签顺序就是方向键的行走顺序。 */
const SESSION_TABS: readonly ExecutorSessionTab[] = ['orders', 'triggers', 'history', 'trades'];
const FEED_TABS: readonly FeedTab[] = ['decisions', 'logs'];

/**
 * 页签的键盘语义:Left/Right 环绕,Home/End 到两端。
 *
 * 只移动选中项与焦点,不改变面板内容之外的 DOM 结构 —— 面板由各自的 selected
 * 条件渲染,所以焦点必须落在页签本身上,不能等重渲染后再找。
 */
function tabKeyTarget<T extends string>(key: string, ids: readonly T[], current: T): number | undefined {
  const index = ids.indexOf(current);
  if (key === 'ArrowRight') return (index + 1) % ids.length;
  if (key === 'ArrowLeft') return (index - 1 + ids.length) % ids.length;
  if (key === 'Home') return 0;
  if (key === 'End') return ids.length - 1;
  return undefined;
}

/** 处理一次页签按键;返回是否消费了这次按键。 */
function moveTab<T extends string>(
  event: KeyboardEvent<HTMLButtonElement>,
  ids: readonly T[],
  current: T,
  select: (id: T) => void,
): void {
  const target = tabKeyTarget(event.key, ids, current);
  if (target === undefined) return;
  event.preventDefault();
  select(ids[target]!);
  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[target]?.focus();
}

/**
 * 日志行的类型。
 *
 * 六档都进字典:Journal 里的 `intent`/`order-*` 都读作订单,`signal` 读作风控,
 * 其余 Executor Session 生命周期记录读作 `executorSession`。界面上画的**标签**因此不会出现 journal 的
 * 内部类型名(明细在没别的字段时才把原始类型当兜底文本)。
 *
 * `manual` 不是 journal 的自有类型:它是「这一笔是人手动提交的」,由页面按
 * clientOrderId 给对应 intent 打标 —— 日志要能一眼分清人和 Agent。
 */
type FeedKind = 'order' | 'fill' | 'risk' | 'approval' | 'session' | 'manual';

/** 日志的一行。 */
interface FeedItem {
  readonly at: number;
  readonly type: FeedKind;
  readonly label: string;
  readonly detail: string;
}

/** 带稳定 key 的日志行（交易、事件、审计三本 journal 的序号会撞）。 */
interface LogEntry extends FeedItem {
  readonly key: string;
}

/** 文件卡的读取状态。 */
type FilesState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'ready'; readonly files: readonly ExecutorSessionFile[] }
  | { readonly kind: 'error'; readonly message: string };

/** JSON 对象收窄。 */
function objectOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** 标量转文本;空串与不可用值一律当作「没有」。 */
function textOf(value: unknown): string | undefined {
  if (typeof value === 'string' && value !== '') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

/**
 * Journal 的 `at` 是 epoch 毫秒;截到时分秒(UTC),与活动页同一套口径。
 * @param at - epoch 毫秒;0 表示记录没带时间。
 * @returns 例如 `08:14:22`;缺失时 `—`。
 */
function timeOf(at: number): string {
  return at > 0 ? new Date(at).toISOString().slice(11, 19) : MISSING;
}

/**
 * Journal 记录的原始类型 → 日志的六档。
 * @param type - `record.type`。
 * @returns 类型档。
 */
function feedKindOf(type: unknown): FeedKind {
  const raw = typeof type === 'string' ? type : '';
  if (raw === 'fill') return 'fill';
  if (raw.startsWith('approval')) return 'approval';
  // `signal` 是运行时把风控/成交事件写进 events 的样子,和 risk 一样是「发生了什么」。
  if (raw === 'signal' || raw.startsWith('risk')) return 'risk';
  if (raw === 'intent' || raw.startsWith('order')) return 'order';
  return 'session';
}

/**
 * 取一笔记录对应的 clientOrderId（intent/fill 可能是嵌套的）。
 * @param record - journal 记录。
 * @returns 订单 id;记录没带时 undefined。
 */
function clientOrderIdOf(record: Record<string, unknown>): string | undefined {
  return textOf(record['clientOrderId'])
    ?? textOf(objectOf(record['intent'])?.['clientOrderId'])
    ?? textOf(objectOf(record['fill'])?.['clientOrderId']);
}

/**
 * 取一行的时刻:优先记录自己的 `at`,再读嵌套的成交/意图时刻,审批记录退回
 * `approval.createdAt`。
 *
 * journal 顶层的 `at` 是**落盘**时刻;回测成交要显示的是 K 线时刻,所以嵌套的
 * `fill.at` / `intent.at` 必须先读。
 * @param record - journal 记录。
 * @returns epoch 毫秒;都没有时 0。
 */
function feedAtOf(record: Record<string, unknown>): number {
  const nested = objectOf(record['fill'])?.['at'] ?? objectOf(record['intent'])?.['at'];
  if (typeof nested === 'number' && Number.isFinite(nested) && nested > 0) return nested;
  const at = record['at'];
  if (typeof at === 'number' && Number.isFinite(at)) return at;
  const createdAt = objectOf(record['approval'])?.['createdAt'];
  return typeof createdAt === 'number' && Number.isFinite(createdAt) ? createdAt : 0;
}

/**
 * 方向:协议值是 `buy` / `sell`,界面必须给字典里的词;未知值原样保留,
 * 免得把一个新的协议值悄悄说成买/卖。
 * @param t - 翻译函数。
 * @param value - 记录里的 side。
 * @returns 可读方向,或原值/undefined。
 */
function sideLabel(t: Translate, value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (value === 'buy') return t('trading.buy');
  if (value === 'sell') return t('trading.sell');
  return value;
}

/**
 * 触发器的协议 kind → 字典文案。未知值原样保留。
 * @param t - 翻译函数。
 * @param kind - `price.cross` / `pct.change`。
 * @returns 可读文案。
 */
function triggerKindLabel(t: Translate, kind: string): string {
  if (kind === 'price.cross') return t('trading.trigger.kind.priceCross');
  if (kind === 'pct.change') return t('trading.trigger.kind.pctChange');
  return kind;
}

/**
 * 一行的明细:只拼记录里已有的字段,读不到就空串。
 * @param record - journal 记录。
 * @param t - 翻译函数(方向这类协议值要落成字典文案)。
 * @returns 例如 `BTC/USDT Buy 0.01 @ 60000`、审批摘要或信号摘要。
 */
function feedDetailOf(record: Record<string, unknown>, t: Translate): string {
  const intent = objectOf(record['intent']);
  const fill = objectOf(record['fill']);
  const instrumentId = textOf(fill?.['instrumentId'] ?? intent?.['instrumentId']);
  const side = sideLabel(t, textOf(fill?.['side'] ?? intent?.['side']));
  const qty = textOf(fill?.['qty'] ?? intent?.['qty']);
  const price = textOf(fill?.['price'] ?? intent?.['limitPrice']);
  const parts = [instrumentId, side, qty].filter((part): part is string => part !== undefined);
  if (price !== undefined && parts.length > 0) parts.push(`@ ${price}`);
  const status = textOf(intent?.['status']);
  if (status !== undefined && parts.length > 0) parts.push(`· ${t(`chart.trading.orderStatus.${status}`)}`);
  if (parts.length > 0) return parts.join(' ');
  return textOf(objectOf(record['approval'])?.['summary'])
    ?? textOf(objectOf(record['signal'])?.['digest'])
    ?? textOf(fill?.['clientOrderId'])
    ?? textOf(intent?.['clientOrderId'])
    ?? textOf(record['clientOrderId'])
    ?? textOf(record['type'])
    ?? '';
}

/**
 * 造一条日志行:类型走字典,不用 journal 的内部类型名。
 * @param record - journal 记录。
 * @param t - 翻译函数。
 * @param manualIds - 人工提交的 clientOrderId;命中的 intent 画成 `manual`。
 * @returns 日志行。
 */
function feedItemOf(record: Record<string, unknown>, t: Translate, manualIds?: ReadonlySet<string>): FeedItem {
  const id = clientOrderIdOf(record);
  /*
   * 只有 **intent** 是「人手动提交」这件事本身。成交(fill)与它共用同一个
   * clientOrderId,但成交仍是成交 —— 把 fill 也标成 manual 会让一笔单在日志里
   * 出现两行「手动」。
   */
  const isManualIntent = record['type'] === 'intent' && id !== undefined && manualIds?.has(id) === true;
  const type = isManualIntent ? 'manual' : feedKindOf(record['type']);
  return { at: feedAtOf(record), type, label: t(`trading.feed.type.${type}`), detail: feedDetailOf(record, t) };
}

/**
 * 审计行的明细。
 *
 * 审计记录没有可读摘要:保留协议类型本身(它是「发生了什么」的证据)并补上
 * 记录带的标识。只画标识会让 `session.created` 与 `session.started` 难以区分。
 * @param record - 审计记录。
 * @param t - 翻译函数。
 * @returns 明细文本;没有可显示的字段时为空串。
 */
function auditDetailOf(record: Record<string, unknown>, t: Translate): string {
  const detail = feedDetailOf(record, t);
  if (detail !== textOf(record['type'])) return detail;
  const latched = record['latched'];
  /*
   * 审计记录没有可供人读的摘要;协议类型本身就是「发生了什么」的证据,保留它并
   * 跟上记录带的标识(账户/信号/订单/latch)。只把标识画出来会让 session.created
   * 与 session.started 长得一样。
   */
  return [
    textOf(record['type']),
    ...([record['accountId'], record['signalId'], record['clientOrderId'], latched === undefined ? undefined : String(latched)]
      .map((value) => textOf(value))),
  ].filter((part): part is string => part !== undefined).join(' ');
}

/**
 * 成交信号是否已有等价的交易记录。
 *
 * 运行时在成交后既写 `transactions` 的 fill，又发一条 `signal/order.fill` 事件。
 * 决策流可以把这条事件当成一帖通知；日志里再画一遍就是同一笔成交两行。只过滤
 * 这一种信号，风控/拒单等没有等价交易记录的事件仍然保留。
 * @param record - 事件记录。
 * @returns 是否应从日志里略过。
 */
function derivedFillSignal(record: Record<string, unknown>): boolean {
  return record['type'] === 'signal' && textOf(objectOf(record['signal'])?.['kind']) === 'order.fill';
}

/**
 * 造一条审计日志行。
 * @param record - 审计记录。
 * @param key - React key(三本 journal 分开编号,序号会撞)。
 * @param t - 翻译函数。
 * @returns 日志行。
 */
function auditEntryOf(record: Record<string, unknown>, key: string, t: Translate): LogEntry {
  const type = feedKindOf(record['type']);
  return { key, at: feedAtOf(record), type, label: t(`trading.feed.type.${type}`), detail: auditDetailOf(record, t) };
}

/**
 * 一张 KPI 卡。
 *
 * 三行是刻意的:标签(带图标)/ 数值 / 附加信息。附加信息必须和这个指标同源
 * (总收益 ↔ 收益率、敞口 ↔ 持仓市值),不能拿一条无关的数字凑第三行。
 */
interface ExecutorSessionKpi {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly sub: string;
  readonly icon: ReactNode;
  readonly tone?: 'up' | 'down' | 'flat';
  /** 第三行的颜色:收益率跟涨跌走,「相对峰值」跟回撤走,其余中性。 */
  readonly subTone?: 'up' | 'down' | 'flat';
}

/**
 * 决策操作卡的一行。
 *
 * 只放**记录里已经有**的字段:读不到就画 `—`,不补一个看起来合理的数字。
 */
interface FeedTicketRow {
  readonly label: string;
  readonly value: string;
  readonly tone?: 'up' | 'down' | 'flat';
}

/**
 * 决策帖里的操作卡。
 *
 * 两种类型必须靠**文字**区分(输入 38):下单卡有方向(BUY/SELL)与订单字段,
 * hold 卡只有 HOLD 与状态。颜色只是辅助。
 */
interface FeedTicket {
  readonly kind: 'order' | 'hold';
  readonly side?: 'buy' | 'sell';
  readonly instrument?: string;
  readonly status: string;
  readonly rows: readonly FeedTicketRow[];
  /** 订单的成交聚合;`hold` 卡没有。 */
  readonly fill?: FillSummary;
  /** 这一笔在开仓/平仓里的角色;没有成交时缺省。 */
  readonly role?: 'open' | 'close' | 'mixed';
  /** 手动帖保留委托数量/价格,成交摘要晚到时才能重算行。 */
  readonly orderQty?: number;
  readonly orderPrice?: number;
}

/** 一帖决策:理由在上,操作卡在下。 */
interface FeedPost {
  readonly key: string;
  readonly at: number;
  readonly author: 'agent' | 'you';
  readonly reason: string;
  /** agent 写下的退出计划;缺省不画这一段。 */
  readonly exitPlan?: string;
  /** 手动帖按这个 id 找成交摘要;intent 帖自己已经聚合过。 */
  readonly clientOrderId?: string;
  readonly ticket?: FeedTicket;
}

/** 协议里的 severity → 字典文案;未知值原样保留,不悄悄说成 normal。 */
function severityLabel(t: Translate, severity: string): string {
  if (severity === 'info') return t('trading.signal.severity.info');
  if (severity === 'attention') return t('trading.signal.severity.attention');
  if (severity === 'risk') return t('trading.signal.severity.risk');
  return severity === '' ? t('trading.feed.status.hold') : severity;
}

/** 协议里的 signal kind → 字典文案;未知值原样保留。 */
function signalKindLabel(t: Translate, kind: string): string {
  if (kind === 'price.cross') return t('trading.trigger.kind.priceCross');
  if (kind === 'pct.change') return t('trading.trigger.kind.pctChange');
  if (kind === 'bar.close') return t('trading.signal.kind.barClose');
  if (kind === 'account.risk') return t('trading.signal.kind.accountRisk');
  if (kind === 'order.fill') return t('trading.signal.kind.orderFill');
  if (kind === 'order.rejected') return t('trading.signal.kind.orderRejected');
  return kind;
}

/** 有限数字才算有值。 */
function finiteOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 金额:缺失画 `—`,不画 `$0.00`。 */
function moneyOrDash(value: number | undefined): string {
  return value === undefined ? MISSING : formatMoney(value);
}

/** 成交百分比:整数百分比;读不到数量时 0。 */
function fillPctText(fill: FillSummary | undefined): string {
  return `${Math.round(fill?.fillPct ?? 0)}%`;
}

/**
 * 订单状态:以成交聚合成一句话,而不是只看 intent。
 *
 * 委托在、一笔没成交时是「挂单中」;成交一部分是「部分成交 40%」;全成交才是
 * 「已成交」。market 单没有 fill 记录时也落「挂单中」—— 它至少说明页面没拿到
 * 成交事实,而不是假装成交。
 */
function fillStatusOf(fill: FillSummary | undefined, t: Translate): string {
  if (fill === undefined) return t('trading.feed.status.submitted');
  if (fill.count === 0 || fill.fillPct <= 0) return t('trading.feed.status.open');
  if (fill.fillPct >= 99.999) return t('trading.feed.status.filled');
  return t('trading.feed.status.partial', { pct: Math.round(fill.fillPct) });
}

/** 一笔决策在开/平仓里的角色。 */
function roleLabelOf(t: Translate, role: 'open' | 'close' | 'mixed'): string {
  if (role === 'open') return t('trading.feed.role.open');
  if (role === 'close') return t('trading.feed.role.close');
  return t('trading.feed.role.mixed');
}

/** 盈亏口径的标签。 */
function pnlLabelOf(t: Translate, kind: FillSummary['pnlKind']): string {
  if (kind === 'unrealized') return t('trading.feed.pnl.unrealized');
  if (kind === 'mixed') return t('trading.feed.pnl.mixed');
  return t('trading.feed.pnl.realized');
}

/**
 * 订单明细行。
 *
 * 有成交摘要时,数量写成「已成交 / 委托」并补上均价、成交比例、手续费和这份
 * 决策的盈亏;没有成交摘要(待审批、手动帖)时退回原来的三件套,不伪造 0%。
 * @param qty - intent 的委托数量。
 * @param price - intent 的限价/参考价。
 * @param t - 翻译函数。
 * @param fill - 同一 clientOrderId 的成交聚合。
 * @returns 明细行。
 */
function orderRows(qty: number | undefined, price: number | undefined, t: Translate, fill?: FillSummary): readonly FeedTicketRow[] {
  if (fill === undefined) {
    return [
      { label: t('trading.order.qty'), value: qty === undefined ? MISSING : quantityOf(qty) },
      { label: t('trading.order.price'), value: moneyOrDash(price) },
      { label: t('trading.order.orderValue'), value: qty === undefined || price === undefined ? MISSING : formatMoney(qty * price) },
    ];
  }
  const rows: FeedTicketRow[] = [];
  const ordered = fill.orderQty > 0 ? fill.orderQty : qty;
  rows.push({
    label: t('trading.order.qty'),
    value: ordered === undefined || ordered <= 0
      ? quantityOf(fill.filledQty)
      : `${quantityOf(fill.filledQty)} / ${quantityOf(ordered)}`,
  });
  rows.push({
    label: fill.count === 0 ? t('trading.order.price') : t('trading.feed.avgFill'),
    value: fill.avgPrice === undefined ? moneyOrDash(price) : formatMoney(fill.avgPrice),
  });
  rows.push({
    label: t('trading.order.orderValue'),
    value: fill.avgPrice === undefined ? MISSING : formatMoney(fill.avgPrice * fill.filledQty),
  });
  rows.push({ label: t('trading.feed.fillPct'), value: fillPctText(fill) });
  if (fill.fee !== undefined) rows.push({ label: t('trading.metric.fees'), value: formatMoney(fill.fee) });
  if (fill.pnl !== undefined) {
    rows.push({
      label: pnlLabelOf(t, fill.pnlKind),
      value: formatSignedMoney(fill.pnl),
      tone: pnlTone(fill.pnl),
    });
  }
  return rows;
}

/** signal 事件 → 一帖 hold 决策(理由就是 digest)。 */
function signalPostOf(record: Record<string, unknown>, t: Translate, key: string, index: number): FeedPost {
  const signal = objectOf(record['signal']) ?? {};
  const kind = textOf(signal['kind']) ?? '';
  const rows: FeedTicketRow[] = kind === '' ? [] : [{ label: t('trading.signal.kind'), value: signalKindLabel(t, kind) }];
  return {
    key: `${key}-${index}`,
    at: feedAtOf(record),
    author: 'agent',
    reason: textOf(signal['digest']) ?? '',
    ticket: {
      kind: 'hold',
      ...(textOf(signal['instrumentId']) === undefined ? {} : { instrument: textOf(signal['instrumentId']) }),
      status: severityLabel(t, textOf(signal['severity']) ?? ''),
      rows,
    },
  };
}

/** 非 signal 的事件(风控/Executor Session 生命周期)也进 feed,但不伪装成下单。 */
function eventPostOf(record: Record<string, unknown>, t: Translate, key: string, index: number): FeedPost {
  const item = feedItemOf(record, t);
  return {
    key: `${key}-${index}`,
    at: item.at,
    author: 'agent',
    reason: item.detail,
    ticket: { kind: 'hold', status: item.label, rows: [] },
  };
}

/** 订单意图 → 一帖下单决策。 */
function intentPostOf(
  record: Record<string, unknown>,
  t: Translate,
  index: number,
  fills: ReadonlyMap<string, FillSummary>,
  manualIds: ReadonlySet<string>,
): FeedPost | undefined {
  const intent = objectOf(record['intent']);
  if (intent === undefined) return undefined;
  const side = textOf(intent['side']);
  const qty = finiteOf(intent['qty']);
  const price = finiteOf(intent['limitPrice']) ?? finiteOf(intent['referencePrice']);
  const basis = textOf(intent['basis']) ?? '';
  const id = textOf(intent['clientOrderId']) ?? textOf(record['clientOrderId']);
  /*
   * 人手动下的单已经有一条 author=you 的帖子;再画一条 author=agent 的 intent 帖
   * 会变成同一笔决策两行,而且会让「没有记录开仓理由」挂在 agent 头上。
   */
  if (id !== undefined && manualIds.has(id)) return undefined;
  const fill = id === undefined ? undefined : fills.get(id);
  /*
   * 回测引擎把 `backtest:<engine id>` 写进 basis —— 那是注册表标识符,不是给人读的
   * 决策理由(输入 74)。换成一句人话;真实 Agent 的 basis 原样保留。
   */
  const reason = basis.startsWith('backtest:')
    ? t('trading.feed.backtestReason')
    : basis === 'protective' ? t('trading.feed.protectiveReason') : basis;
  const exitPlan = textOf(intent['exitPlan']);
  const intentStatus = textOf(intent['status']);
  const status = intentStatus === 'canceled'
    ? t('trading.feed.status.canceled')
    : intentStatus === 'resolved'
      ? t('trading.feed.status.resolved')
      : intentStatus === 'unknown'
        ? t('trading.feed.status.unknown')
        : fillStatusOf(fill, t);
  return {
    key: `intent-${index}`,
    at: feedAtOf(record),
    author: 'agent',
    reason,
    ...(exitPlan === undefined ? {} : { exitPlan }),
    ticket: {
      kind: 'order',
      ...(side === 'buy' || side === 'sell' ? { side } : {}),
      instrument: textOf(intent['instrumentId']) ?? MISSING,
      status,
      rows: orderRows(qty, price, t, fill),
      ...(fill === undefined ? {} : { fill }),
      ...(fill?.role === undefined ? {} : { role: fill.role }),
    },
  };
}

/** 待审批单 → 一帖下单决策(卡里说清楚是在等人批准)。 */
function pendingPostOf(pending: { approval: PendingApproval; order: PlaceOrderInput }, t: Translate): FeedPost {
  return {
    key: `pending-${pending.approval.id}`,
    at: pending.approval.createdAt,
    author: 'agent',
    reason: pending.approval.summary,
    ...(pending.order.exitPlan === undefined || pending.order.exitPlan.trim() === '' ? {} : { exitPlan: pending.order.exitPlan }),
    ticket: {
      kind: 'order',
      side: pending.order.side,
      instrument: pending.order.instrumentId,
      status: t('trading.feed.status.awaitingApproval'),
      rows: orderRows(pending.order.qty, pending.order.limitPrice, t),
    },
  };
}

/** 手动下单成功 → feed 顶部一条「你」的决策(输入 38)。 */
function manualPostOf(order: PlaceOrderInput, t: Translate, at: number, key: string): FeedPost {
  /*
   * 市价单没有限价,它的价格就是提交时的参考价(一键平仓用的是持仓的标记价)。
   * 只读 limitPrice 会让这类帖子的价格一格永远画 `—`。
   */
  const price = order.type === 'market' ? order.referencePrice : order.limitPrice;
  return {
    key,
    at,
    author: 'you',
    reason: t('trading.feed.manual.reason', {
      side: t(order.side === 'buy' ? 'trading.buy' : 'trading.sell'),
      instrument: order.instrumentId,
    }),
    ...(order.clientOrderId === undefined ? {} : { clientOrderId: order.clientOrderId }),
    ticket: {
      kind: 'order',
      side: order.side,
      instrument: order.instrumentId,
      status: t('trading.feed.status.submitted'),
      rows: orderRows(order.qty, price, t),
      orderQty: order.qty,
      ...(price === undefined ? {} : { orderPrice: price }),
    },
  };
}

/**
 * 手动帖的成交摘要晚于帖子到达:成交写在 journal 里,帖子在点击那一刻就插进
 * 决策流了。渲染时按 `clientOrderId` 补一次,否则「你」的帖子永远停在「已提交」。
 * @param post - 页面持有的手动决策帖。
 * @param fill - 同一 clientOrderId 的成交聚合。
 * @param t - 翻译函数。
 * @returns 补上成交状态/行/进度后的帖子;没有摘要时原样返回。
 */
function withManualFill(post: FeedPost, fill: FillSummary | undefined, t: Translate): FeedPost {
  if (fill === undefined || post.ticket === undefined || post.ticket.kind !== 'order') return post;
  return {
    ...post,
    ticket: {
      ...post.ticket,
      status: fillStatusOf(fill, t),
      rows: orderRows(post.ticket.orderQty, post.ticket.orderPrice, t, fill),
      fill,
      ...(fill.role === undefined ? {} : { role: fill.role }),
    },
  };
}

/**
 * 文件大小的显示串。
 * @param size - 字节数。
 * @returns 例如 `512 B`、`4.2 KB`、`5.0 MB`;非有限数时 `—`。
 */
function sizeOf(size: number): string {
  if (!Number.isFinite(size) || size < 0) return MISSING;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}


/**
 * 合并两批权益点(按时刻去重、升序)。
 *
 * 最新页会覆盖同刻的旧值;回填页只补更早的点。不能用「后到的数组替换旧数组」:
 * 最新页只有最近 500 个点,替换会把刚回填好的历史整段丢掉。
 * @param current - 已经持有的点(含回填)。
 * @param next - 新读到的一页。
 * @returns 合并后的升序序列。
 */
export function mergeEquityPoints(current: readonly EquityPoint[], next: readonly EquityPoint[]): EquityPoint[] {
  /*
   * 上一帧的「合成点」必须先丢掉。
   *
   * host 每次请求都会现算一个 `at = now()` 的点（`live: true`），它的时刻每次
   * 都不同。若只按 `at` 去重，这个点会**每轮多留一个、永不回收** —— 页面挂几
   * 小时，曲线数组就以每轮一个点的速度无限长，Vela 每轮还要重画整条，这就是
   * 长时间运行后卡顿的来源。合成点的语义是「现在」，同一时刻只该有一份。
   */
  const byAt = new Map<number, EquityPoint>();
  for (const point of current) if (point.live !== true) byAt.set(point.at, point);
  for (const point of next) byAt.set(point.at, point);
  const merged = [...byAt.values()].sort((left, right) => left.at - right.at);
  /*
   * 兜底上限：即使将来又有某条路径往这里塞新时刻，数组也不会无限长。
   * 超出时丢最老的 —— 曲线关心的是最近的形状，不是全部历史。
   */
  return merged.length <= EQUITY_MAX_POINTS ? merged : merged.slice(-EQUITY_MAX_POINTS);
}

/**
 * Executor Session 工作区。
 * @param props - 见 {@link ExecutorSessionWorkspaceProps}。
 * @returns 右侧栏正文。
 */
/** 多市场 Executor Session 的持仓：同一标的按数量/名义合并，均价按绝对值加权。 */
function mergePositions(lists: readonly (readonly HoldingView[])[]): readonly HoldingView[] {
  const merged = new Map<string, HoldingView>();
  for (const list of lists) {
    for (const position of list) {
      const existing = merged.get(position.instrumentId);
      if (existing === undefined) { merged.set(position.instrumentId, { ...position }); continue; }
      const qty = existing.qty + position.qty;
      const notional = existing.notional + position.notional;
      const weight = Math.abs(existing.qty) + Math.abs(position.qty);
      merged.set(position.instrumentId, {
        ...existing,
        qty,
        notional,
        avgPrice: weight === 0 ? position.avgPrice : (Math.abs(existing.qty) * existing.avgPrice + Math.abs(position.qty) * position.avgPrice) / weight,
        markPrice: position.markPrice,
        ...(existing.leverage === undefined && position.leverage === undefined ? {} : { leverage: Math.max(existing.leverage ?? 1, position.leverage ?? 1) }),
      });
    }
  }
  return [...merged.values()];
}

/**
 * 执行器 → 交易所/券商展示名与市场展示名。
 * @param t - 翻译函数。
 * @param executorId - 账户的执行器 id。
 * @param venueHint - 账户上的 venue（`/trading/state` 派生）；优先用它。
 * @returns 展示名与市场名。
 */
function accountVenue(
  t: Translate,
  executorId: string,
  venueHint?: string,
): { readonly venue: string; readonly market: string; readonly label: string } {
  const parsed = parseExecutorId(executorId);
  const venue = venueHint?.trim() || parsed.venue || executorId;
  const market = parsed.marketType ?? '';
  const venueKey = `trading.provider.name.${venue}`;
  const venueTranslated = t(venueKey);
  const venueName = venueTranslated === venueKey
    ? venue.charAt(0).toUpperCase() + venue.slice(1)
    : venueTranslated;
  const marketKey = `trading.market.${market}`;
  const marketTranslated = market === '' ? '' : t(marketKey);
  const marketName = market === '' ? '' : marketTranslated === marketKey ? market : marketTranslated;
  return { venue, market, label: marketName === '' ? venueName : `${venueName} · ${marketName}` };
}

/** 账户当日的百分比变化；没有昨收基线时 undefined。 */
function dayPctOf(summary: AccountSummary | undefined): number | undefined {
  if (summary === undefined) return undefined;
  const base = summary.equity - summary.dayPnl;
  return base === 0 || !Number.isFinite(base) ? undefined : (summary.dayPnl / base) * 100;
}

function sumSummaries(list: readonly AccountSummary[]): AccountSummary {
  const starting = list.map((summary) => summary.startingEquity).filter((value): value is number => value !== undefined);
  return {
    cash: list.reduce((sum, summary) => sum + summary.cash, 0),
    positionsValue: list.reduce((sum, summary) => sum + summary.positionsValue, 0),
    equity: list.reduce((sum, summary) => sum + summary.equity, 0),
    pnl: list.reduce((sum, summary) => sum + summary.pnl, 0),
    dayPnl: list.reduce((sum, summary) => sum + summary.dayPnl, 0),
    ...(starting.length === 0 ? {} : { startingEquity: starting.reduce((sum, value) => sum + value, 0) }),
  };
}

/**
 * 待审批卡：倒计时自己走 1Hz。
 *
 * 时钟原先挂在页面根上，于是只要有一条待审批，整页（数千行 JSX + 三本 journal 的
 * 聚合）每秒重渲染一次。倒计时只影响这一张卡的两个按钮与一行文案，把定时器收进
 * 卡片本身，其它区域在倒计时期间完全不动。
 */
function PendingApprovalCard(props: {
  readonly pending: { readonly approval: PendingApproval; readonly order: PlaceOrderInput };
  readonly t: Translate;
  readonly busy: boolean;
  readonly onDecide: (outcome: 'allowed-once' | 'rejected') => void;
}): ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => { setNow(Date.now()); }, 1_000);
    return () => { clearInterval(timer); };
  }, []);
  const { approval } = props.pending;
  const expired = approval.expiresAt <= now;
  const seconds = Math.max(0, Math.ceil((approval.expiresAt - now) / 1000));
  return (
    <section className="dsh-invest-session-card dsh-invest-trade-pending">
      <h3>{props.t('trading.order.pending')}</h3>
      <p>{approval.summary}</p>
      <p className="dsh-invest-trade-muted">
        {expired ? props.t('trading.order.expired') : props.t('trading.order.expires', { seconds })}
      </p>
      <div className="dsh-invest-session-order-row">
        <button type="button" disabled={expired || props.busy} onClick={() => { props.onDecide('allowed-once'); }}>{props.t('trading.order.approve')}</button>
        <button type="button" disabled={expired || props.busy} onClick={() => { props.onDecide('rejected'); }}>{props.t('trading.order.reject')}</button>
      </div>
    </section>
  );
}

export function ExecutorSessionWorkspace({ t, api, executorSessionId, manualOrderOpen, onManualOrderClose, locale, refreshNonce }: ExecutorSessionWorkspaceProps): ReactElement {
  const client = api ?? getShell()?.trading;
  /*
   * 页签 id 必须按实例唯一:同一页可能同时挂两个工作区(例如两栏布局),
   * 固定 id 会让 aria-controls 指到别人的面板。useId 的冒号只用于属性,这里
   * 去掉以便拼出无转义负担的 id。
   */
  const uid = useId().replace(/:/g, '');
  const sessionTabId = (id: ExecutorSessionTab): string => `session-tab-${uid}-${id}`;
  const sessionPanelId = (id: ExecutorSessionTab): string => `session-panel-${uid}-${id}`;
  const feedTabId = (id: FeedTab): string => `feed-tab-${uid}-${id}`;
  const feedPanelId = (id: FeedTab): string => `feed-panel-${uid}-${id}`;
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  /*
   * 通知走宿主 Toast(portal 到 body,不占页面高度),不再用页面内的一行
   * 页面内 notice:那条通知出现/消失会把下面的卡片推上推下。
   */
  const [toast, setToast] = useState<{ readonly seq: number; readonly text: string; readonly tone?: 'success' } | null>(null);
  const toastSeq = useRef(0);
  const notify = useCallback((text: string, tone?: 'success'): void => {
    toastSeq.current += 1;
    setToast({ seq: toastSeq.current, text, ...(tone === undefined ? {} : { tone }) });
  }, []);
  const [busy, setBusy] = useState(false);
  const [positions, setPositions] = useState<readonly HoldingView[]>([]);
  const [summary, setSummary] = useState<AccountSummary | undefined>(undefined);
  /*
   * 账户市值曲线由 host 采样(position.csv)。这里只持有最近一帧;旧 host 没有
   * 这条路由时画「没有这个能力」,不拿成交重算一条看起来像权益的线。
   */
  const [equityPoints, setEquityPoints] = useState<readonly EquityPoint[]>([]);
  const [equityError, setEquityError] = useState<string | undefined>(undefined);
  const [equityUnsupported, setEquityUnsupported] = useState(false);
  const [equityLoading, setEquityLoading] = useState(false);
  const [equityAttempt, setEquityAttempt] = useState(0);
  /** 还有更早的一页没读;`hasMore` 由 host 的 `before` 分页回答。 */
  const [equityHasMore, setEquityHasMore] = useState(false);
  const [equityBackfilling, setEquityBackfilling] = useState(false);
  const equityBackfillBusy = useRef(false);
  /** 这一条 Executor Session 的历史已经读完:之后的「最新页」还会说 hasMore,不能因此重新回填。 */
  const equityBackfillDone = useRef(false);
  /*
   * 账户事实(权益/持仓)的读取失败单独记:表与 KPI 是同一对请求的产物,失败时
   * 该画「读不到 + 重试」,而不是把空数组画成「这个账户没有持仓」。
   */
  const [factsError, setFactsError] = useState<string | undefined>(undefined);
  const [factsAttempt, setFactsAttempt] = useState(0);
  const [report, setReport] = useState<Record<string, unknown> | undefined>(undefined);
  const [engines, setEngines] = useState<readonly BacktestEngineInfo[]>([]);
  const [transactions, setTransactions] = useState<readonly Record<string, unknown>[]>([]);
  const [events, setEvents] = useState<readonly Record<string, unknown>[]>([]);
  const [sessionAudit, setExecutorSessionAudit] = useState<readonly Record<string, unknown>[]>([]);
  const [openOrders, setOpenOrders] = useState<readonly Record<string, unknown>[]>([]);
  const [triggers, setTriggers] = useState<readonly TriggerSpec[]>([]);
  const [triggerStates, setTriggerStates] = useState<readonly TriggerState[]>([]);
  const [triggerInstrument, setTriggerInstrument] = useState('');
  const [triggerThreshold, setTriggerThreshold] = useState('');
  const [triggerKind, setTriggerKind] = useState<'price.cross' | 'pct.change'>('price.cross');
  const [triggerDirection, setTriggerDirection] = useState<'above' | 'below'>('above');
  const [tab, setTab] = useState<ExecutorSessionTab>('orders');
  const [feedTab, setFeedTab] = useState<FeedTab>('decisions');
  const [files, setFiles] = useState<FilesState>({ kind: 'loading' });
  const [filesAttempt, setFilesAttempt] = useState(0);
  /** Executor Session files 的「Go to file」过滤词;只过滤清单,不改请求。 */
  const [fileQuery, setFileQuery] = useState('');
  const [pending, setPending] = useState<{ approval: PendingApproval; order: PlaceOrderInput } | undefined>(undefined);
  /*
   * 手动下单成功后的「你」的决策帖。它是**页面状态**而不是 host 记录:host 已经写了
   * 一条 intent(日志里有),但「谁下的」只有界面知道。换 Executor Session 时清空 —— 截图里的
   * 帖子属于那一次打开,不是永不消失的历史。
   */
  const [manualPosts, setManualPosts] = useState<readonly FeedPost[]>([]);
  /**
   * 人工提交过的 clientOrderId。
   *
   * 日志行本身来自 host 的 intent;「这一笔是人点的」只有页面知道,所以按 id 打标,
   * 而不是再插一行重复的日志。换 Executor Session 时随 manualPosts 一起清空。
   */
  const [manualOrderIds, setManualOrderIds] = useState<readonly string[]>([]);
  /** 本 Executor Session 的首次手动下单是否已经确认过风险(只活在内存里)。 */
  const [riskAcknowledged, setRiskAcknowledged] = useState(false);
  const contextRef = useRef<HTMLDivElement | null>(null);
  const [factsNonce, setFactsNonce] = useState(0);
  const [confirmingUnknown, setConfirmingUnknown] = useState(false);
  /** 一键平仓是破坏性动作:第一次点只是把它变成确认态。 */
  const [confirmingCloseAll, setConfirmingCloseAll] = useState(false);
  const [closingAll, setClosingAll] = useState(false);

  /*
   * 关闭回调保持稳定:抽屉的 Esc 监听依赖它,页面每渲染一次就换一个函数会让监听
   * 每帧拆装一次。
   */
  const closeManualOrder = useCallback((): void => { onManualOrderClose?.(); }, [onManualOrderClose]);

  const load = useCallback(async (): Promise<void> => {
    if (client === undefined) { setError(t('trading.unavailable')); return; }
    try {
      const next = await client.readState();
      setState(next);
      setError(next.executorSessions.some((executorSession) => executorSession.id === executorSessionId) ? undefined : t('trading.error.sessionNotFound'));
    } catch (caught) {
      setError(messageOf(caught, t));
    }
  }, [client, executorSessionId, t]);

  /*
   * `refreshNonce` 必须在这里也生效。
   *
   * 这一份 `state` 才是详情页显示的 `session.status`。只依赖 `load` 的话它**只在挂载
   * 时读一次** —— 于是 agent `session.start` 之后，徽标会一直停在 `interrupted`，直到
   * 人手动刷新（2026-11-01 实测，日志已证明通知到达、处理器也跑了）。
   *
   * 页面里还有一个 5 秒轮询，但它被 `session.status === 'running'` 挡着 —— **正好在
   * executorSession 是 interrupted 时不会跑**，也就是最需要它的那一刻它不在。
   */
  useEffect(() => { void load(); }, [load, refreshNonce]);

  const executorSession: ExecutorSession | undefined = state?.executorSessions.find((item) => item.id === executorSessionId);
  const isBacktest = executorSession?.execution.kind === 'backtest';
  /*
   * 「活动」只有 `running` 一种。非活动 Executor Session 的页面是只读的:交易类按钮(全部平仓…)
   * 不画 —— 那些动作会被订单门拒绝,画出来只会让人点了才收到错误。
   */
  const isRunning = executorSession?.status === 'running';
  /*
   * 平仓确认态不能跨过「Executor Session 停下来了」:按钮整组消失后如果状态还留着,恢复运行后
   * 第一次点击就会直接提交,跳过用户本该看到的那次确认。
   */
  useEffect(() => {
    if (!isRunning) setConfirmingCloseAll(false);
  }, [isRunning]);
  const allAccounts = state === undefined
    ? []
    : [...state.accounts.items, ...(state.paperAccounts ?? [])];
  const sessionAccountIds = executorSession === undefined ? [] : accountIdsOfExecutorSession(executorSession);
  const sessionAccounts = allAccounts.filter((item) => sessionAccountIds.includes(item.id));
  const [accountViewId, setAccountViewId] = useState('all');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [accountFacts, setAccountFacts] = useState<Readonly<Record<string, AccountSummary>>>({});
  const accountTrigger = useRef<HTMLButtonElement | null>(null);
  const accountAnchorRect = useCallback((): DOMRect | null => accountTrigger.current?.getBoundingClientRect() ?? null, []);
  const selectedAccount = sessionAccounts.find((item) => item.id === accountViewId);
  const account = selectedAccount ?? sessionAccounts[0];
  const viewAccounts = accountViewId === 'all' || selectedAccount === undefined ? sessionAccounts : [selectedAccount];
  const sessionAccountKey = sessionAccounts.map((item) => item.id).join(',');
  const viewAccountKey = viewAccounts.map((item) => item.id).join(',');
  const strategy = state?.strategies.items.find((item) => item.id === executorSession?.strategyId);

  /*
   * 触发器标的首选项来自**真实配置**:账户白名单第一项,或当前持仓的标的。
   * 以前预填 `BTC/USDT`/`100`,那是两个与这个账户、这条 Executor Session 都无关的常量。
   */
  const firstTradable = riskLimitsOf(executorSession?.riskRuleConfigSnapshot).symbolAllowlist[0] ?? positions[0]?.instrumentId;
  useEffect(() => {
    if (triggerInstrument !== '' || firstTradable === undefined) return;
    setTriggerInstrument(firstTradable);
  }, [firstTradable, triggerInstrument]);

  useEffect(() => {
    setManualPosts([]);
    setManualOrderIds([]);
    setRiskAcknowledged(false);
    setConfirmingCloseAll(false);
    // 权益是 Executor Session 级历史:换 Executor Session 时不能把上一条的曲线留在屏幕上。
    setEquityPoints([]);
    setEquityHasMore(false);
    setEquityBackfilling(false);
    equityBackfillBusy.current = false;
    equityBackfillDone.current = false;
    setAccountViewId('all');
  }, [executorSessionId]);

  useEffect(() => {
    if (client === undefined || executorSession === undefined) return undefined;
    /*
     * 回测 Executor Session 不描述账户现状:账户权益/持仓属于 live 面,画在回测页上会让人以为
     * 回测动过那个账户。
     */
    const execution = executorSession.execution;
    if (execution.kind === 'backtest') {
      setPositions([]);
      setSummary(undefined);
      setFactsError(undefined);
      return undefined;
    }
    let cancelled = false;
    // 重试/刷新时先收起上一条错误:否则读成功了还挂着旧失败说明。
    setFactsError(undefined);
    const ids = sessionAccounts.map((item) => item.id);
    void Promise.all(ids.map(async (id) => {
      const [nextPositions, nextSummary] = await Promise.all([
        client.accountPositions(id),
        // 带 executorSessionId:live 的 PnL 基线是这条 Executor Session 启动时账户里真实的权益,不是 10_000。
        client.accountSummary(id, executorSession.id),
      ]);
      return { id, positions: nextPositions, summary: nextSummary };
    })).then((facts) => {
      if (!cancelled) {
        setAccountFacts(Object.fromEntries(facts.map((fact) => [fact.id, fact.summary])));
        const visible = facts.filter((fact) => viewAccounts.some((item) => item.id === fact.id));
        setPositions(mergePositions(visible.map((fact) => fact.positions)));
        setSummary(visible.length === 0 ? undefined : sumSummaries(visible.map((fact) => fact.summary)));
      }
    }).catch((caught: unknown) => {
      if (cancelled) return;
      /*
       * 不把 [] 当成结果:那是「账户没有持仓」,而这里的事实是「没读到」。数字
       * 一并退回未定义(KPI 画 —),免得拿成交前的旧权益冒充成交后的。
       */
      setPositions([]);
      setSummary(undefined);
      setFactsError(messageOf(caught, t));
    });
    return () => { cancelled = true; };
    /*
     * `factsNonce` 是成交/审批/熔断后的重读信号:没有它,下单成功后这一页会一直
     * 显示成交前的权益与持仓。`factsAttempt` 只服务上面那条「重试」。
     */
  }, [client, executorSession?.execution, executorSessionId, sessionAccountKey, viewAccountKey, factsNonce, factsAttempt, refreshNonce, t]);

  /*
   * 账户市值曲线:与事实同一轮轮询(事实计数变化即重读)。host 的 GET 会按需追加
   * 一个采样点,所以打开页面后的第一帧就有「启动时 → 现在」两段。
   */
  useEffect(() => {
    if (client === undefined || executorSession === undefined) return undefined;
    if (executorSession.execution.kind === 'backtest') {
      // 回测没有账户;引擎账本不是账户权益,不画。
      setEquityPoints([]);
      setEquityUnsupported(false);
      setEquityError(undefined);
      setEquityLoading(false);
      return undefined;
    }
    const read = client.readExecutorSessionEquity;
    if (read === undefined) {
      setEquityUnsupported(true);
      setEquityLoading(false);
      return undefined;
    }
    let cancelled = false;
    setEquityLoading(true);
    void read.call(client, executorSessionId, { limit: EQUITY_PAGE }).then((next) => {
      if (cancelled) return;
      setEquityPoints((current) => mergeEquityPoints(current, next.points));
      // 历史读完之后,最新页仍会报 hasMore;不要让 5 秒轮询把它重新点着。
      if (!equityBackfillDone.current) setEquityHasMore(next.hasMore);
      setEquityError(undefined);
      setEquityUnsupported(false);
    }).catch((caught: unknown) => {
      if (!cancelled) setEquityError(messageOf(caught, t));
    }).finally(() => {
      if (!cancelled) setEquityLoading(false);
    });
    return () => { cancelled = true; };
  }, [client, executorSession?.execution.kind, executorSessionId, factsNonce, refreshNonce, equityAttempt, t]);

  /*
   * 历史回填:从当前最老的点往前一页页读 position.csv,直到 host 说没有更早的
   * 点。读完这一段才进入「每 5 秒读最新页」的跟随;回填失败只停回填,不清掉已经
   * 画出来的曲线 —— 过去的点仍然是事实。
   */
  useEffect(() => {
    if (client === undefined || executorSession === undefined || executorSession.execution.kind === 'backtest') return undefined;
    if (!equityHasMore || equityBackfillBusy.current || equityPoints.length === 0) return undefined;
    const read = client.readExecutorSessionEquity;
    if (read === undefined) return undefined;
    const before = equityPoints[0]!.at;
    let cancelled = false;
    equityBackfillBusy.current = true;
    setEquityBackfilling(true);
    void read.call(client, executorSessionId, { before, limit: EQUITY_PAGE }).then((next) => {
      if (cancelled) return;
      // 空页但 hasMore=true 是 host 侧异常:停,不无限翻同一页。
      if (next.points.length === 0) {
        equityBackfillDone.current = true;
        setEquityHasMore(false);
        return;
      }
      setEquityPoints((current) => mergeEquityPoints(current, next.points));
      setEquityHasMore(next.hasMore);
      if (!next.hasMore) equityBackfillDone.current = true;
    }).catch(() => {
      if (!cancelled) {
        equityBackfillDone.current = true;
        setEquityHasMore(false);
      }
    }).finally(() => {
      equityBackfillBusy.current = false;
      if (!cancelled) setEquityBackfilling(false);
    });
    return () => {
      cancelled = true;
      equityBackfillBusy.current = false;
    };
  }, [client, executorSession?.execution.kind, executorSessionId, equityHasMore, equityPoints]);

  useEffect(() => {
    if (client === undefined) return undefined;
    let cancelled = false;
    void Promise.all([
      client.readExecutorSessionReport(executorSessionId),
      client.readExecutorSessionJournal(executorSessionId, 'transactions', 200),
      client.readExecutorSessionJournal(executorSessionId, 'events', 20),
      /*
       * Executor Session 审计是**时间线的一半**(session.created / kill_switch / order_resolved)。
       * 旧 host 没有这个 kind 时只该让时间线少一半,不能让整页事实变成错误。
       */
      client.readExecutorSessionJournal(executorSessionId, 'audit', 20).catch(() => ({ records: [], lastSeq: 0, badTail: false })),
      Promise.resolve(client.syncOrders?.(executorSessionId)).catch(() => undefined).then(() => client.openOrders(executorSessionId)),
      client.listTriggers(executorSessionId),
      client.listTriggerStates(executorSessionId),
    ]).then(([nextReport, nextTransactions, nextEvents, nextAudit, nextOrders, nextTriggers, nextStates]) => {
      if (cancelled) return;
      setReport(nextReport);
      setTransactions(nextTransactions.records);
      setEvents(nextEvents.records);
      setExecutorSessionAudit(nextAudit.records);
      setOpenOrders(nextOrders as Array<Record<string, unknown>>);
      setTriggers(nextTriggers);
      setTriggerStates(nextStates);
    }).catch((caught: unknown) => { if (!cancelled) setError(messageOf(caught, t)); });
    return () => { cancelled = true; };
  }, [client, executorSessionId, factsNonce, refreshNonce, t]);

  /*
   * 运行中的 Executor Session 每 5 秒自己重读一次:价格由宿主的行情轮询喂进 marks,这一页只要把
   * 「权益 / 盈亏 / 持仓 / 状态」读回来。回测不描述账户现状,停了的 Executor Session 也不再动。
   */
  useEffect(() => {
    if (client === undefined || executorSession === undefined) return undefined;
    if (executorSession.execution.kind === 'backtest' || executorSession.status !== 'running') return undefined;
    const timer = window.setInterval(() => {
      // 页面在后台就跳过这一拍:5 秒一次的账户/挂单读不该为看不见的页面打上游。
      if (!shouldPollNow()) return;
      void load();
      setFactsNonce((value) => value + 1);
    }, 5_000);
    return () => { window.clearInterval(timer); };
  }, [client, executorSession?.execution.kind, executorSession?.status, load]);

  /*
   * 文件清单单独一条请求:旧 host 没有 `/files` 路由,它的失败只该让这一张卡说话,
   * 不能把整页事实一起压成错误。
   */
  useEffect(() => {
    if (client === undefined) return undefined;
    const readFiles = client.readExecutorSessionFiles;
    if (readFiles === undefined) {
      setFiles({ kind: 'unsupported' });
      return undefined;
    }
    let cancelled = false;
    setFiles({ kind: 'loading' });
    void readFiles.call(client, executorSessionId).then((next) => {
      if (!cancelled) setFiles({ kind: 'ready', files: next });
    }).catch((caught: unknown) => {
      if (!cancelled) setFiles({ kind: 'error', message: messageOf(caught, t) });
    });
    return () => { cancelled = true; };
  }, [client, executorSessionId, filesAttempt, t]);

  /*
   * 回测 Executor Session 的身份里要写引擎名字。界面不画 `builtin:simple` 这类标识符,所以
   * 从注册表取 label;旧 host 没有这条路由时留空(画 —)。
   */
  useEffect(() => {
    if (executorSession?.execution.kind !== 'backtest' || client?.listBacktestEngines === undefined) return undefined;
    let cancelled = false;
    void client.listBacktestEngines().then((next) => { if (!cancelled) setEngines(next); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [client, executorSession?.execution.kind]);

  /*
   * 审批可能在对话框里被处理掉:那张卡是本页自己记的状态,不会自动消失。
   * 重读信号到达时核对一次 —— 已不在待办里就收起卡片,否则只让它继续倒计时。
   */
  useEffect(() => {
    if (pending === undefined || client === undefined || typeof client.listApprovals !== 'function') return;
    void client.listApprovals().then((list) => {
      if (!list.some((entry) => entry.id === pending.approval.id && entry.status === 'pending')) setPending(undefined);
    }).catch(() => undefined);
  }, [refreshNonce, pending, client]);

  async function perform(task: () => Promise<unknown>, okKey = 'trading.done'): Promise<void> {
    /* v8 ignore next -- 渲染出按钮后 client 必在;保留防御分支避免回调里非空断言。 */
    if (client === undefined) return;
    setBusy(true);
    try {
      await task();
      notify(t(okKey), 'success');
      await load();
      setFactsNonce((value) => value + 1);
    } catch (caught) {
      setError(messageOf(caught, t));
    } finally {
      setBusy(false);
    }
  }

  /**
   * 抽屉下单。失败时**重新抛出翻好的文案**而不是 setError:提示要画在遮罩里面的抽屉里,
   * 抽屉背后那行错误用户看不见。
   */
  async function submitManualOrder(order: PlaceOrderInput): Promise<void> {
    /* v8 ignore next -- 抽屉只在 executorSession 存在时渲染,而 executorSession 存在时 client 必在。 */
    if (client === undefined) return;
    try {
      const placedAt = Date.now();
      const clientOrderId = order.clientOrderId ?? manualClientOrderId(placedAt);
      const placed = { ...order, clientOrderId };
      const result = await client.placeOrder(placed) as { approval?: PendingApproval; order?: unknown };
      setPending(result.approval === undefined ? undefined : { approval: result.approval, order: placed });
      // 需要审批时只提交了审批请求；挂单还没成交，两者都不能说成「已成交」。
      notify(t(result.approval !== undefined
        ? 'trading.order.pendingSubmitted'
        : result.order === undefined ? 'trading.order.placed' : 'trading.order.resting'));
      // 直接成交/提交时,feed 顶部插一条「你」的帖子;等审批的不算完成,不插。
      if (result.approval === undefined) {
        setManualOrderIds((current) => [...current, clientOrderId]);
        setManualPosts((current) => [manualPostOf(placed, t, placedAt, `manual-${clientOrderId}`), ...current]);
      }
      await load();
      setFactsNonce((value) => value + 1);
    } catch (caught) {
      throw new Error(messageOf(caught, t));
    }
  }

  function decide(outcome: 'allowed-once' | 'rejected'): void {
    /* v8 ignore next -- 按钮只在 pending 存在时渲染。 */
    if (pending === undefined) return;
    void perform(async () => {
      await client!.decideApproval(pending.approval.id, outcome);
      if (outcome === 'allowed-once') {
        const placedAt = Date.now();
        const clientOrderId = pending.order.clientOrderId ?? manualClientOrderId(placedAt);
        const placed = { ...pending.order, clientOrderId, approvalId: pending.approval.id };
        await client!.placeOrder(placed);
        // 批准之后它才真的成为一笔人工订单:feed/日志都要把它当「你」的。
        setManualOrderIds((current) => [...current, clientOrderId]);
        setManualPosts((current) => [manualPostOf(placed, t, placedAt, `manual-${clientOrderId}`), ...current]);
      }
      setPending(undefined);
    }, outcome === 'allowed-once' ? 'trading.order.placed' : 'trading.order.rejected');
  }

  function addTrigger(event: FormEvent): void {
    event.preventDefault();
    void perform(() => client!.addTrigger({
      executorSessionId, instrumentId: triggerInstrument, kind: triggerKind, threshold: Number(triggerThreshold),
      ...(triggerKind === 'price.cross' ? { direction: triggerDirection } : {}), cooldownMs: 60_000,
    }), 'trading.trigger.added');
  }

  /**
   * 一键平仓:对每个持仓提交一笔**只减仓市价单**。
   *
   * 用 `reduceOnly` 而不是普通反手单:风控对只减仓单始终放行(否则触到回撤上限后
   * 就无法平仓),而反手单会在平掉多头的同一个动作里开出一个空头。市价单的参考价
   * 取持仓的真实标记价 —— 读不到标记价的持仓在这里不存在(`markPrice` 必有值)。
   *
   * 失败不吞:已经提交的那几笔照实计入决策流,错误画在页面上;成功后重读账户事实,
   * 否则表格里会一直留着刚平掉的仓位。
   */
  async function closeAll(): Promise<void> {
    /* v8 ignore next -- 按钮只在有持仓且 client 存在时渲染。 */
    if (client === undefined || positions.length === 0) return;
    setClosingAll(true);
    setError(undefined);
    const placedAt = Date.now();
    const ordered: Array<{ id: string; post?: FeedPost }> = [];
    let pendingOrder: PlaceOrderInput | undefined;
    let approval: PendingApproval | undefined;
    try {
      for (const [index, position] of positions.entries()) {
        const qty = Math.abs(position.qty);
        if (!(qty > 0)) continue;
        const clientOrderId = `close_${placedAt.toString(36)}_${index}_${Math.random().toString(36).slice(2, 6)}`;
        const order: PlaceOrderInput = {
          executorSessionId,
          instrumentId: position.instrumentId,
          // 多头卖出、空头买回;两边都带 reduceOnly。
          side: position.qty > 0 ? 'sell' : 'buy',
          type: 'market',
          qty,
          referencePrice: position.markPrice,
          reduceOnly: true,
          clientOrderId,
        };
        const result = await client.placeOrder(order) as { approval?: PendingApproval };
        if (result.approval === undefined) ordered.push({ id: clientOrderId, post: manualPostOf(order, t, placedAt, `manual-${clientOrderId}`) });
        else {
          ordered.push({ id: clientOrderId });
          // 卡片只放第一张待审批;其余的在工作区的收件箱里。
          if (approval === undefined) { approval = result.approval; pendingOrder = order; }
        }
      }
      const ids = ordered.map((entry) => entry.id);
      const posts = ordered.flatMap((entry) => entry.post === undefined ? [] : [entry.post]);
      setManualOrderIds((current) => [...current, ...ids]);
      if (posts.length > 0) setManualPosts((current) => [...posts, ...current]);
      if (approval !== undefined && pendingOrder !== undefined) setPending({ approval, order: pendingOrder });
      notify(t(approval === undefined ? 'trading.positions.closeAllDone' : 'trading.positions.closeAllPending'), 'success');
      await load();
      setFactsNonce((value) => value + 1);
    } catch (caught) {
      /*
       * 第 N 笔失败时,前 N-1 笔已经真的提交了:把它们的「你」的帖子与手动标记补上,
       * 否则日志里会有几笔无人认领的订单。
       */
      const ids = ordered.map((entry) => entry.id);
      const posts = ordered.flatMap((entry) => entry.post === undefined ? [] : [entry.post]);
      setManualOrderIds((current) => [...current, ...ids]);
      if (posts.length > 0) setManualPosts((current) => [...posts, ...current]);
      setError(messageOf(caught, t));
      // 部分成交也要让表格回到真实状态。
      setFactsNonce((value) => value + 1);
    } finally {
      setClosingAll(false);
      setConfirmingCloseAll(false);
    }
  }

  const resolvedUnknown = new Set(transactions.filter((record) => record['type'] === 'order-resolved' && typeof record['clientOrderId'] === 'string').map((record) => record['clientOrderId'] as string));
  const unknownOrder = transactions.find((record) => {
    if (record['type'] !== 'order-unknown') return false;
    const intent = record['intent'];
    const id = typeof intent === 'object' && intent !== null ? (intent as { clientOrderId?: unknown }).clientOrderId : undefined;
    return typeof id !== 'string' || !resolvedUnknown.has(id);
  });
  const unknownOrderId = (() => {
    const intent = unknownOrder?.['intent'];
    return typeof intent === 'object' && intent !== null && typeof (intent as { clientOrderId?: unknown }).clientOrderId === 'string'
      ? (intent as { clientOrderId: string }).clientOrderId
      : undefined;
  })();
  const metrics = (report?.['metrics'] ?? {}) as Record<string, unknown>;
  /*
   * 回测的数字只从 result.json 读:finalEquity 用和 live 同一个 `equity` 键(host
   * 写的是期末权益),PnL/回撤/成交数各有一条。缺的那条画 —,不填 0。
   */
  const backtestPnl = metricNumber(metrics, 'pnl');
  const backtestDrawdown = metricNumber(metrics, 'maxDrawdownPct');
  /*
   * 路径 = `strategies/<strategy.slug>/sessions/<executorSession.slug>`。strategy 读不到(slug 为空)
   * 时整条不画:拿 strategyId 顶替会指向一个不存在的目录。
   */
  const executorSessionPath = executorSession === undefined || strategy === undefined || strategy.slug === '' ? undefined : `strategies/${strategy.slug}/sessions/${executorSession.slug}`;
  const engineId = typeof report?.['engineId'] === 'string' ? report['engineId'] : undefined;
  /*
   * 回测的引擎来自 result.json 的 engineId（映射成注册表里的人类名字）；
   * 实盘 Executor Session 的「引擎」就是账户的执行器 —— 画 — 等于说「钱不知道走哪条链路」。
   */
  const engineLabel = isBacktest
    ? engines.find((item) => item.id === engineId)?.label
    : executorEngineLabel(t, account);
  const visibleExecutorSessionFiles = files.kind === 'ready'
    ? files.files.filter((file) => file.name.toLowerCase().includes(fileQuery.trim().toLowerCase()))
    : [];
  /*
   * 决策 feed:待审批帖 + 手动帖 + 事件帖 + 订单意图帖,按时间倒序(输入 38)。
   * 日志:交易记录、事件流与 Executor Session 审计三本 journal 合成一条时间线,同样倒序
   * (输入 39:Activity 就是交易记录,和决策一起构成两档)。
   */
  /*
   * 成交聚合:决策卡上的「成交了多少 / 均价 / 盈亏」全部从这本 journal 重放,
   * 不读账户快照(快照是当前事实,不是某一笔决策的事实)。标记价只用来算开仓
   * 组合的浮动盈亏,读不到时退回最后一笔成交价。
   */
  /*
   * 三本 journal 的聚合很贵(逐笔配对 + 两次全量排序 + 每条的格式化文本),而它
   * 只跟这几本账有关。memo 住之后,页面上任何别的 state 变化(文件搜索框、对话框、
   * 抽屉)都不再重放整份账本;页签切换也不需要重算另一边的数据。
   */
  const { decisionPosts, logItems, orderRecords, tradeRecords }: {
    readonly decisionPosts: FeedPost[];
    readonly logItems: LogEntry[];
    readonly orderRecords: Record<string, unknown>[];
    readonly tradeRecords: Record<string, unknown>[];
  } = useMemo(() => {
    const manualIds = new Set(manualOrderIds);
    const marks = new Map(positions.map((position) => [position.instrumentId, position.markPrice] as const));
    const fills = fillSummariesOf(transactions, marks);
    /*
     * `order.fill` 信号是成交的**通知**,不是第二条决策:它已经聚合进对应的
     * intent 卡里了。日志侧也不重复(见 derivedFillSignal),决策侧同理。
     */
    const recordPosts = events.filter((record) => !derivedFillSignal(record)).map((record, index) => (
      record['type'] === 'signal' ? signalPostOf(record, t, 'event', index) : eventPostOf(record, t, 'event', index)
    ));
    const intentPosts = transactions.flatMap((record, index) => {
      if (record['type'] !== 'intent') return [];
      const post = intentPostOf(record, t, index, fills, manualIds);
      return post === undefined ? [] : [post];
    });
    const pendingPosts = pending === undefined ? [] : [pendingPostOf(pending, t)];
    const manualDecisionPosts = manualPosts.map((post) => withManualFill(
      post,
      post.clientOrderId === undefined ? undefined : fills.get(post.clientOrderId),
      t,
    ));
    const decisionPosts = [...manualDecisionPosts, ...pendingPosts, ...recordPosts, ...intentPosts]
      .sort((left, right) => right.at - left.at);
    // 三本 journal 的序号各自编号,所以 key 必须带来源前缀。
    const logItems: LogEntry[] = [
      ...transactions.map((record, index): LogEntry => ({ key: `tx-${index}`, ...feedItemOf(record, t, manualIds) })),
      ...events.filter((record) => !derivedFillSignal(record)).map((record, index): LogEntry => ({ key: `event-${index}`, ...feedItemOf(record, t) })),
      ...sessionAudit.map((record, index) => auditEntryOf(record, `audit-${index}`, t)),
    ].sort((left, right) => right.at - left.at);
    // 订单历史只收 intent(提交过的单),成交只收 fill;同一笔不在两处各算一次。
    const orderRecords = transactions.filter((record) => record['type'] === 'intent');
    const tradeRecords = transactions.filter((record) => record['type'] === 'fill');
    return { decisionPosts, logItems, orderRecords, tradeRecords };
  }, [transactions, events, sessionAudit, pending, manualPosts, positions, manualOrderIds, t]);
  const feedEmptyCount = feedTab === 'decisions' ? decisionPosts.length : logItems.length;
  /*
   * journal 只读最近 20 条(10 笔成交就是 20 条记录),页签计数不能拿窗口长度冒充
   * 总数。总数优先读 result.json 的 metrics(host 每次刷新都写),没有才退回窗口;
   * 取 max 是为了不出现「表格 20 行、页签写 10」这种倒退。
   */
  const orderTotal = Math.max(metricNumber(metrics, 'orders') ?? 0, orderRecords.length);
  const tradeTotal = Math.max(metricNumber(metrics, 'trades') ?? 0, tradeRecords.length);

  /*
   * KPI 从七张压到四张:每张的第三行必须是同一件事的另一个口径,而不是凑数。
   * 权益配启动资金、盈亏配收益率、今日配手续费、敞口配持仓市值 —— 这样一眼看
   * 的是「这个数字从哪来」,不是七张互不相干的黄页。
   */
  const startingEquity = executorSession === undefined
    ? undefined
    : executorSession.execution.kind === 'backtest' ? executorSession.execution.initialCash : summary?.startingEquity;
  const returnPct = metricNumber(metrics, 'returnPct');
  const fees = metricNumber(metrics, 'fees');
  /*
   * 数值颜色必须和数字的含义一致:权益高于启动资金是赚(绿)、低于它是亏(红);
   * 收益率跟盈亏同色;回撤/相对峰值是风险(红);敞口与成交数是中性量,不染红绿。
   */
  const equityTone = (equity: number | undefined): 'up' | 'down' | 'flat' =>
    equity === undefined || startingEquity === undefined ? 'flat' : pnlTone(equity - startingEquity);
  const returnTone = pnlTone(returnPct ?? Number.NaN);
  const kpis: readonly ExecutorSessionKpi[] = executorSession === undefined ? [] : isBacktest ? [
    {
      key: 'equity',
      label: t('trading.backtest.finalEquity'),
      value: formatMoney(metricNumber(metrics, 'equity')),
      sub: t('trading.kpi.sub.startingEquity', { value: formatMoney(startingEquity) }),
      icon: <Wallet size={11} aria-hidden="true" />,
      tone: equityTone(metricNumber(metrics, 'equity')),
    },
    {
      key: 'pnl',
      label: t('trading.metric.pnl'),
      value: backtestPnl === undefined ? MISSING : formatSignedMoney(backtestPnl),
      sub: t('trading.kpi.sub.returnPct', { value: formatPct(returnPct) }),
      icon: <TrendingUp size={11} aria-hidden="true" />,
      tone: pnlTone(backtestPnl ?? Number.NaN),
      subTone: returnTone,
    },
    {
      key: 'drawdown',
      label: t('trading.backtest.maxDrawdown'),
      value: backtestDrawdown === undefined ? MISSING : `${backtestDrawdown.toFixed(2)}%`,
      sub: t('trading.kpi.sub.fromPeak'),
      icon: <TrendingDown size={11} aria-hidden="true" />,
      tone: backtestDrawdown === undefined ? 'flat' : 'down',
      subTone: 'down',
    },
    {
      key: 'trades',
      label: t('trading.backtest.trades'),
      value: String(metricNumber(metrics, 'trades') ?? MISSING),
      sub: t('trading.kpi.sub.fees', { value: formatMoney(fees) }),
      icon: <Receipt size={11} aria-hidden="true" />,
      subTone: 'flat',
    },
  ] : [
    {
      key: 'equity',
      label: t('trading.metric.equity'),
      value: formatMoney(summary?.equity),
      sub: t('trading.kpi.sub.startingEquity', { value: formatMoney(startingEquity) }),
      icon: <Wallet size={11} aria-hidden="true" />,
      tone: equityTone(summary?.equity),
    },
    {
      key: 'pnl',
      label: t('trading.metric.pnl'),
      value: summary === undefined ? MISSING : formatSignedMoney(summary.pnl),
      sub: t('trading.kpi.sub.returnPct', { value: formatPct(returnPct) }),
      icon: <TrendingUp size={11} aria-hidden="true" />,
      tone: pnlTone(summary?.pnl ?? Number.NaN),
      subTone: returnTone,
    },
    {
      key: 'today',
      label: t('trading.metric.dayPnl'),
      value: summary === undefined ? MISSING : formatSignedMoney(summary.dayPnl),
      sub: t('trading.kpi.sub.fees', { value: formatMoney(fees) }),
      icon: <CalendarDays size={11} aria-hidden="true" />,
      tone: pnlTone(summary?.dayPnl ?? Number.NaN),
      subTone: 'flat',
    },
    {
      key: 'exposure',
      label: t('trading.metric.exposure'),
      value: percentOf(metricNumber(metrics, 'exposurePct')),
      sub: t('trading.kpi.sub.positionsValue', { value: formatMoney(summary?.positionsValue) }),
      icon: <Gauge size={11} aria-hidden="true" />,
      tone: 'flat',
      subTone: 'flat',
    },
  ];

  /** 写剪贴板;没有 clipboard 时返回 false,由调用方决定说什么(不弹假成功)。 */
  async function copyText(value: string): Promise<boolean> {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard === undefined) return false;
    try {
      await clipboard.writeText(value);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 把这条 Executor Session 交给当前 Agent:复制连接提示词,由 Agent 读 playbook 后接管并开始交易。
   *
   * 控制组里的「开始交易」不再直接调 `start`/`resume`:操作这条 Executor Session 的永远是会话里的
   * Agent,界面只负责把提示词递过去(与「未连接」事实上的点击同一个动作)。
   */
  function copyConnectPrompt(): void {
    /* v8 ignore next -- 按钮只在 executorSession 存在时渲染。 */
    if (executorSession === undefined) return;
    void copyText(t('trading.agent.prompt', { name: executorSession.name, executorSessionId: executorSession.id, strategyId: executorSession.strategyId })).then((ok) => {
      if (ok) notify(t('trading.agent.promptCopied'), 'success');
      else setError(t('trading.agent.copyPromptFailed'));
    });
  }

  /**
   * Agent 会话事实。
   *
   * 判据是 **Executor Session 自己的 `sessionId`**,不是策略的 `attachedSessionId`:它记录的是
   * 「谁在操作这条 Executor Session」,和 host 的 `not-operator` 判定同源。为空就是没连上。
   */
  const agent: ExecutorSessionAgentLink | undefined = executorSession === undefined ? undefined : executorSession.sessionId === '' ? {
    state: 'none',
    label: t('trading.agent.disconnected'),
    hint: t('trading.agent.disconnectedHint'),
    onActivate: copyConnectPrompt,
  } : executorSession.sessionId === getSessionId() ? {
    state: 'current',
    label: t('trading.agent.connectedCurrent'),
    hint: t('trading.agent.connectedCurrentHint'),
  } : {
    state: 'other',
    label: t('trading.agent.connectedOther'),
    hint: t('trading.agent.otherHint'),
    onActivate: () => {
      const open = getOpenSession();
      if (open === undefined) {
        notify(t('trading.agent.cannotSwitch'));
        return;
      }
      open(executorSession.sessionId);
    },
  };

  /**
   * 走 sidebar 宿主打开一个资源。
   *
   * 文件交给文档预览认领;目录显式给 `files`,否则会被预览当成一个读不出来的
   * 文件。没有会话就没有地址可拼 —— 说「这个宿主打不开」,而不是静默。
   */
  function openExecutorSessionResource(relative: string, directory: boolean): void {
    const sessionId = getSessionId();
    if (sessionId === undefined) {
      setError(t('trading.files.openUnavailable'));
      return;
    }
    /*
     * 物理路径比页面上的逻辑路径多一层 `.dsh/invest`:交易数据根是
     * `<workspace>/.dsh/invest`,而界面只画 `strategies/...`(见 ui.md「路径显示」)。
     * 侧栏读的是文件系统,所以这里必须补上数据根,否则预览会报「文件不存在」。
     */
    const physical = `${INVEST_DIR}/${relative}`;
    const result = openSidebarResource(
      sessionFileAddress(sessionId, physical),
      directory ? { kind: 'files', params: { path: physical } } : undefined,
    );
    if (result.ok) return;
    setError(result.cause === 'unavailable'
      ? t('trading.files.openUnavailable')
      : t('trading.files.openFailed', { message: result.message ?? '' }));
  }

  function openExecutorSessionFile(name: string): void {
    if (executorSessionPath === undefined) return;
    openExecutorSessionResource(`${executorSessionPath}/${name}`, false);
  }

  function openExecutorSessionFolder(): void {
    if (executorSessionPath === undefined) return;
    openExecutorSessionResource(executorSessionPath, true);
  }

  function copyExecutorSessionPath(): void {
    if (executorSessionPath === undefined) return;
    void copyText(executorSessionPath).then((ok) => {
      if (ok) notify(t('trading.files.pathCopied'), 'success');
      else setError(t('trading.files.copyFailed'));
    });
  }

  /** 复制理由:没有 clipboard 就什么都不做(不弹一个假成功)。 */
  function copyReason(reason: string): void {
    void copyText(reason);
  }

  const executorOf = (item: TradingAccount): string => (
    executorSession?.execution.kind === 'paper'
      ? executorSession.execution.accounts.find((spec) => spec.accountId === item.id)?.executorId
      : undefined
  ) ?? item.executorId;
  const overviewFacts = sessionAccounts
    .map((item) => accountFacts[item.id])
    .filter((item): item is AccountSummary => item !== undefined);
  const overviewSummary = overviewFacts.length === sessionAccounts.length && sessionAccounts.length > 0
    ? sumSummaries(overviewFacts)
    : undefined;
  const currentAccountLabel = accountViewId === 'all' && sessionAccounts.length > 1
    ? t('trading.session.accountOverview')
    : account === undefined ? t('trading.mode.paper') : accountVenue(t, executorOf(account), account.venue).label;
  const accountOption = (id: string, label: string, icon: ReactNode, summary: AccountSummary | undefined): ReactNode => {
    const pct = dayPctOf(summary);
    const tone = summary === undefined ? 'flat' : pnlTone(summary.dayPnl);
    return (
      <span className="dsh-invest-session-account-option" data-current={id === accountViewId ? 'true' : undefined}>
        <span className="dsh-invest-session-account-option-icon" aria-hidden="true">{icon}</span>
        <span className="dsh-invest-session-account-option-copy">
          <strong>{label}</strong>
          <small>{t('trading.session.asset')} {summary === undefined ? MISSING : formatMoney(summary.equity)}</small>
        </span>
        <span className="dsh-invest-session-account-option-pnl" data-tone={tone}>
          <strong>{summary === undefined ? MISSING : formatSignedMoney(summary.dayPnl)}</strong>
          <small>{pct === undefined ? MISSING : formatPct(pct)}</small>
        </span>
      </span>
    );
  };

  return (
    <div className="dsh-invest-session-page">
      {toast === null ? null : (
        <Toast
          key={toast.seq}
          text={toast.text}
          {...(toast.tone === 'success' ? { tone: 'success' as const } : {})}
          onDone={() => { setToast(null); }}
        />
      )}
      {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
      {unknownOrder === undefined ? null : (
        <div className="dsh-invest-trade-unknown" role="alert">
          <span>{t('trading.unknownOrder', { id: unknownOrderId ?? '—' })}</span>
          <span className="dsh-invest-trade-unknown-actions">
            <button type="button" onClick={() => { void perform(async () => { const result = await client!.reconcileExecutorSession(executorSessionId); if (!result.ok) throw new Error(result.message ?? t('trading.reconcile.failed')); }, 'trading.reconcile.done'); }}>{t('trading.reconcile')}</button>
            {unknownOrderId === undefined ? null : (
              <button type="button" className="is-danger" onClick={() => {
                if (!confirmingUnknown) { setConfirmingUnknown(true); return; }
                void perform(() => client!.resolveUnknown(executorSessionId, unknownOrderId), 'trading.unknown.resolved').then(() => { setConfirmingUnknown(false); });
              }}>{t(confirmingUnknown ? 'trading.unknown.confirm' : 'trading.unknown.resolve')}</button>
            )}
          </span>
        </div>
      )}
      {executorSession === undefined ? (error === undefined ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : null) : (
        <>
          {/*
            * 左右两栏:右栏(决策记录)从内容区顶部开始,左侧前两行(身份卡/KPI)
            * 不能横跨过去 —— 输入 47 的「第一行第二行要把右边空间空出来」。
            */}
          <div className="dsh-invest-session-columns">
            <div className="dsh-invest-session-main">
              <div ref={contextRef}>
                <ExecutorSessionContext
                  t={t}
                  executorSession={executorSession}
                  account={currentAccountLabel}
                  startedAt={executorSession.startedAt}
                  {...(engineLabel === undefined ? {} : { engine: engineLabel })}
                  {...(agent === undefined ? {} : { agent })}
                >
                  {/*
                    * 回测是只读 Executor Session:连禁用的控制组都不画 —— 灰按钮只会让人猜「是不是坏了」。
                    * 实盘只剩停止/开始交易;对账不再是一个常驻按钮,只在出现 unknown 订单时
                    * 由页面顶部那条告警给出入口。
                    *
                    * 非运行中的「开始交易」不调 start/resume:它复制一段连接提示词,由当前
                    * Agent 接管这条 Executor Session。所以它永远可点(已停止也是),不再有禁用态。
                    */}
                  {isBacktest ? undefined : (executorSession.status === 'running' ? (
                    <button type="button" data-testid="session-stop" data-action="stop" className="dsh-invest-session-stop" disabled={busy} onClick={() => { void perform(() => client!.stopExecutorSession(executorSession.id), 'trading.session.stop'); }}>
                      <Square size={11} fill="currentColor" aria-hidden="true" />{t('trading.session.stop')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="session-start"
                      data-action="copy-prompt"
                      className="dsh-invest-session-start"
                      title={t('trading.session.startTradingHint')}
                      onClick={copyConnectPrompt}
                    >
                      <Play size={11} fill="currentColor" aria-hidden="true" />{t('trading.session.startTrading')}
                    </button>
                  ))}
                </ExecutorSessionContext>
              </div>
              {sessionAccounts.length > 1 ? (
                <div className="dsh-invest-session-account-bar">
                  <Menu
                    open={accountMenuOpen}
                    selectedId={accountViewId}
                    portal
                    getAnchorRect={accountAnchorRect}
                    listClassName="dsh-invest-session-account-menu"
                    onClose={() => { setAccountMenuOpen(false); }}
                    onSelect={(id) => { setAccountViewId(id); setAccountMenuOpen(false); }}
                    items={[]}
                    anchor={(
                      <button
                        ref={accountTrigger}
                        type="button"
                        className="dsh-invest-session-account-trigger"
                        data-testid="session-account-view"
                        aria-haspopup="menu"
                        aria-expanded={accountMenuOpen}
                        aria-label={t('trading.session.account')}
                        onClick={() => { setAccountMenuOpen((current) => !current); }}
                      >
                        <Wallet size={13} aria-hidden="true" />
                        <span className="dsh-invest-session-account-trigger-label">{currentAccountLabel}</span>
                        <ChevronDown size={11} aria-hidden="true" />
                      </button>
                    )}
                  >
                    <MenuItemButton data-testid="session-account-option-all" key="all" onSelect={() => { setAccountViewId('all'); setAccountMenuOpen(false); }}>
                      {accountOption('all', t('trading.session.accountOverview'), <Wallet size={13} aria-hidden="true" />, overviewSummary)}
                    </MenuItemButton>
                    {sessionAccounts.map((item) => {
                      const meta = accountVenue(t, executorOf(item), item.venue);
                      return (
                        <MenuItemButton data-testid={`session-account-option-${item.id}`} key={item.id} onSelect={() => { setAccountViewId(item.id); setAccountMenuOpen(false); }}>
                          {accountOption(item.id, meta.label, <Landmark size={13} aria-hidden="true" />, accountFacts[item.id])}
                        </MenuItemButton>
                      );
                    })}
                  </Menu>
                </div>
              ) : null}
              {/* 回测已完成:没有控制组,用一句话说明这里为什么不能操作。 */}
              {isBacktest ? <p className="dsh-invest-trade-muted">{t('trading.session.backtest.finished')}</p> : null}

              <section className="dsh-invest-session-kpis" aria-label={t(isBacktest ? 'trading.session.backtest.result' : 'trading.session.accountSummary')}>
                {kpis.map((kpi) => (
                  <div key={kpi.key} className="dsh-invest-session-kpi" data-kpi={kpi.key} data-tone={kpi.tone ?? 'flat'}>
                    <div className="dsh-invest-session-kpi-head">
                      <span className="dsh-invest-session-kpi-icon" aria-hidden="true">{kpi.icon}</span>
                      <span className="dsh-invest-session-kpi-label">{kpi.label}</span>
                      <span className="dsh-invest-session-kpi-dot" data-tone={kpi.tone ?? 'flat'} aria-hidden="true" />
                    </div>
                    <strong className="dsh-invest-session-kpi-value" data-tone={kpi.tone}>{kpi.value}</strong>
                    <span className="dsh-invest-session-kpi-sub" data-tone={kpi.subTone ?? 'flat'}>{kpi.sub}</span>
                  </div>
                ))}
              </section>

              {/*
                * 账户市值曲线:live/testnet/paper 才有账户。回测的账本是引擎模拟的,
                * 不是账户权益,所以整张卡在回测 Executor Session 上不出现。
                */}
              {isBacktest ? null : (
                <ExecutorSessionEquityChart
                  t={t}
                  points={equityPoints}
                  loading={equityLoading}
                  backfilling={equityBackfilling}
                  unsupported={equityUnsupported}
                  {...(equityError === undefined ? {} : { error: equityError })}
                  {...(startingEquity === undefined ? {} : { startingEquity })}
                  {...(fees === undefined ? {} : { fees })}
                  onRetry={() => { setEquityAttempt((value) => value + 1); }}
                />
              )}

              {/*
                * 持仓属于**账户**现状,不属于回测。回测页画一张「Positions 0」的卡
                * 会让人以为回测动过那个账户 —— 整张卡在回测 Executor Session 上不出现。
                */}
              {isBacktest ? null : (
              <section className="dsh-invest-session-card">
                <div className="dsh-invest-card-head dsh-invest-session-card-head">
                  <h3>{t('trading.positions')}</h3>
                  {/* 读失败时计数也是「不知道」,不能画成 0 条持仓。 */}
                  <span className="dsh-invest-session-card-count" data-testid="positions-count">{factsError === undefined ? positions.length : MISSING}</span>
                  {isRunning && positions.length > 0 ? (
                    <div className="dsh-invest-session-card-actions">
                      {/*
                        * 平仓是不可逆动作:第一次点只变成确认态,第二次才提交。
                        *
                        * 只在运行中画:暂停/停止时下单会被订单门拒绝,而这里不再画一个
                        * 禁用按钮 —— Executor Session 不在活动状态时这一整组动作都不出现。
                        */}
                      <button
                        type="button"
                        data-testid="positions-close-all"
                        className={confirmingCloseAll ? 'is-danger' : undefined}
                        disabled={busy || closingAll}
                        title={t('trading.positions.closeAll')}
                        onClick={() => {
                          if (!confirmingCloseAll) { setConfirmingCloseAll(true); return; }
                          void closeAll();
                        }}
                      >
                        {t(confirmingCloseAll ? 'trading.positions.closeAllConfirm' : 'trading.positions.closeAll')}
                      </button>
                      {confirmingCloseAll ? (
                        <button type="button" data-testid="positions-close-all-cancel" disabled={closingAll} onClick={() => { setConfirmingCloseAll(false); }}>{t('trading.order.drawerCancel')}</button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {isRunning && confirmingCloseAll ? <p className="dsh-invest-trade-muted" data-testid="positions-close-all-note">{t('trading.positions.closeAllNote')}</p> : null}
                {/*
                  * 七列都 nowrap,窄侧栏里必须让表格自己横向滚动,否则会把卡片撑破
                  * 或把数字裁掉(设计稿的 table-wrap 是同一个处理)。
                  */}
                {factsError === undefined ? null : (
                  <div className="dsh-invest-session-files-error" data-testid="session-facts-error">
                    <p className="dsh-invest-trade-muted" role="alert">{t('trading.account.factsError', { message: factsError })}</p>
                    <button type="button" data-testid="session-facts-retry" onClick={() => { setFactsAttempt((value) => value + 1); }}>{t('trading.files.retry')}</button>
                  </div>
                )}
                {factsError === undefined ? (
                  <div className="dsh-invest-session-table-wrap">
                    <table className="dsh-invest-session-table dsh-invest-position-table">
                      <thead>
                        <tr>
                          <th data-col="symbol">{t('trading.instrument')}</th>
                          <th data-col="side">{t('trading.side')}</th>
                          <th data-col="qty">{t('trading.qty')}</th>
                          <th data-col="avg">{t('trading.avgPrice')}</th>
                          <th data-col="mark">{t('trading.markPrice')}</th>
                          <th data-col="upnl">{t('trading.upnl')}</th>
                          <th data-col="notional">{t('trading.notional')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {positions.map((position) => {
                          const upnl = (position.markPrice - position.avgPrice) * position.qty;
                          return (
                            <tr key={position.instrumentId}>
                              <td data-col="symbol">{position.instrumentId}</td>
                              <td data-col="side">
                                <span className="dsh-invest-position-side" data-side={position.qty < 0 ? 'short' : 'long'}>
                                  {t(position.qty < 0 ? 'trading.position.short' : 'trading.position.long')}
                                </span>
                              </td>
                              <td data-col="qty">{quantityOf(position.qty)}</td>
                              <td data-col="avg">{formatMoney(position.avgPrice)}</td>
                              <td data-col="mark">{formatMoney(position.markPrice)}</td>
                              <td data-col="upnl" data-tone={pnlTone(upnl)}>{formatSignedMoney(upnl)}</td>
                              <td data-col="notional">{formatMoney(position.notional)}</td>
                            </tr>
                          );
                        })}
                        {positions.length === 0 ? <tr><td colSpan={7} className="dsh-invest-trade-muted">{t('trading.positions.empty')}</td></tr> : null}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </section>
              )}

              <section className="dsh-invest-session-card">
                <div className="dsh-invest-card-head">
                  <div className="dsh-invest-session-tabs" role="tablist" aria-label={t('trading.session.details')}>
                    <button type="button" role="tab" id={sessionTabId('orders')} aria-controls={tab === 'orders' ? sessionPanelId('orders') : undefined} data-testid="session-tab-orders" aria-selected={tab === 'orders'} tabIndex={tab === 'orders' ? 0 : -1} onKeyDown={(event) => { moveTab(event, SESSION_TABS, tab, setTab); }} onClick={() => { setTab('orders'); }}>{t('trading.openOrders')}<span className="dsh-invest-session-tab-count">{openOrders.length}</span></button>
                    <button type="button" role="tab" id={sessionTabId('triggers')} aria-controls={tab === 'triggers' ? sessionPanelId('triggers') : undefined} data-testid="session-tab-triggers" aria-selected={tab === 'triggers'} tabIndex={tab === 'triggers' ? 0 : -1} onKeyDown={(event) => { moveTab(event, SESSION_TABS, tab, setTab); }} onClick={() => { setTab('triggers'); }}>{t('trading.triggers')}<span className="dsh-invest-session-tab-count">{triggers.length}</span></button>
                    <button type="button" role="tab" id={sessionTabId('history')} aria-controls={tab === 'history' ? sessionPanelId('history') : undefined} data-testid="session-tab-history" aria-selected={tab === 'history'} tabIndex={tab === 'history' ? 0 : -1} onKeyDown={(event) => { moveTab(event, SESSION_TABS, tab, setTab); }} onClick={() => { setTab('history'); }}>{t('trading.session.history')}<span className="dsh-invest-session-tab-count">{orderTotal}</span></button>
                    <button type="button" role="tab" id={sessionTabId('trades')} aria-controls={tab === 'trades' ? sessionPanelId('trades') : undefined} data-testid="session-tab-trades" aria-selected={tab === 'trades'} tabIndex={tab === 'trades' ? 0 : -1} onKeyDown={(event) => { moveTab(event, SESSION_TABS, tab, setTab); }} onClick={() => { setTab('trades'); }}>{t('trading.session.trades')}<span className="dsh-invest-session-tab-count">{tradeTotal}</span></button>
                  </div>
                </div>

                {tab === 'orders' ? (
                  <div className="dsh-invest-session-panel" role="tabpanel" id={sessionPanelId('orders')} aria-labelledby={sessionTabId('orders')} tabIndex={0} data-testid="session-panel-orders">
                    <ul className="dsh-invest-session-list">
                      {openOrders.map((order, index) => {
                        const id = String(order['clientOrderId'] ?? order['id'] ?? 'order');
                        const filledQty = typeof order['filledQty'] === 'number' ? order['filledQty'] : undefined;
                        const qty = typeof order['qty'] === 'number' ? order['qty'] : undefined;
                        const partial = order['status'] === 'partial';
                        return (
                          <li key={index}>
                            <span>{id}</span>
                            <span>{sideLabel(t, textOf(order['side'])) ?? ''} {String(order['qty'] ?? '')}</span>
                            {partial ? <span>{t('trading.openOrders.partial')}</span> : null}
                            {filledQty === undefined || qty === undefined ? null : <span>{t('trading.openOrders.filled', { filled: filledQty, qty })}</span>}
                            <button type="button" disabled={busy} onClick={() => { void perform(async () => { if (client !== undefined) await client.cancelOrder(executorSessionId, id); }, 'trading.openOrders.cancelled'); }}>{t('trading.openOrders.cancel')}</button>
                          </li>
                        );
                      })}
                      {openOrders.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.openOrders.empty')}</li> : null}
                    </ul>
                  </div>
                ) : null}

                {tab === 'triggers' ? (
                  <div className="dsh-invest-session-panel" role="tabpanel" id={sessionPanelId('triggers')} aria-labelledby={sessionTabId('triggers')} tabIndex={0} data-testid="session-panel-triggers">
                    <form className="dsh-invest-session-trigger-form" onSubmit={addTrigger}>
                      <input aria-label={t('trading.order.instrument')} value={triggerInstrument} onChange={(event) => { setTriggerInstrument(event.target.value); }} />
                      <select aria-label={t('trading.trigger.kind')} value={triggerKind} onChange={(event) => { setTriggerKind(event.target.value as 'price.cross' | 'pct.change'); }}><option value="price.cross">{t('trading.trigger.kind.priceCross')}</option><option value="pct.change">{t('trading.trigger.kind.pctChange')}</option></select>
                      <input aria-label={t('trading.trigger.threshold')} value={triggerThreshold} inputMode="decimal" onChange={(event) => { setTriggerThreshold(event.target.value); }} />
                      {triggerKind === 'price.cross' ? <select aria-label={t('trading.trigger.direction')} value={triggerDirection} onChange={(event) => { setTriggerDirection(event.target.value as 'above' | 'below'); }}><option value="above">{t('trading.trigger.direction.above')}</option><option value="below">{t('trading.trigger.direction.below')}</option></select> : null}
                      <button type="submit" disabled={busy || triggerInstrument.trim() === '' || Number(triggerThreshold) <= 0}>{t('trading.trigger.add')}</button>
                    </form>
                    <ul className="dsh-invest-session-list">
                      {triggers.map((trigger) => {
                        const state = triggerStates.find((item) => item.id === trigger.id);
                        return <li key={trigger.id}><span>{trigger.instrumentId} · {triggerKindLabel(t, trigger.kind)} {String(trigger.threshold)}</span><span className="dsh-invest-session-trigger-actions">{state === undefined ? null : <span className="dsh-invest-trade-muted">{t('trading.trigger.fired', { count: state.fireCount })}</span>}<button type="button" disabled={busy} onClick={() => { void perform(() => client!.removeTrigger(trigger.id), 'trading.trigger.removed'); }}>{t('trading.trigger.remove')}</button></span></li>;
                      })}
                      {triggers.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.trigger.empty')}</li> : null}
                    </ul>
                  </div>
                ) : null}

                {/* 历史与成交都来自同一份 transactions journal,不另造 host 路由。 */}
                {tab === 'history' ? (
                  <div className="dsh-invest-session-panel" role="tabpanel" id={sessionPanelId('history')} aria-labelledby={sessionTabId('history')} tabIndex={0} data-testid="session-panel-history">
                    {orderTotal > orderRecords.length ? <p className="dsh-invest-trade-muted">{t('trading.session.recent', { shown: orderRecords.length, total: orderTotal })}</p> : null}
                    <ul className="dsh-invest-session-list">
                      {orderRecords.map((record, index) => <li key={index}><time className="dsh-invest-session-list-time">{timeOf(feedAtOf(record))}</time><span className="dsh-invest-session-list-main">{feedDetailOf(record, t)}</span></li>)}
                      {orderRecords.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.session.historyEmpty')}</li> : null}
                    </ul>
                  </div>
                ) : null}

                {tab === 'trades' ? (
                  <div className="dsh-invest-session-panel" role="tabpanel" id={sessionPanelId('trades')} aria-labelledby={sessionTabId('trades')} tabIndex={0} data-testid="session-panel-trades">
                    {tradeTotal > tradeRecords.length ? <p className="dsh-invest-trade-muted">{t('trading.session.recent', { shown: tradeRecords.length, total: tradeTotal })}</p> : null}
                    <ul className="dsh-invest-session-list">
                      {tradeRecords.map((record, index) => {
                        const fee = objectOf(record['fill'])?.['feeNotional'];
                        return <li key={index}><time className="dsh-invest-session-list-time">{timeOf(feedAtOf(record))}</time><span className="dsh-invest-session-list-main">{feedDetailOf(record, t)}</span><span className="dsh-invest-trade-muted">{formatMoney(typeof fee === 'number' ? fee : undefined)}</span></li>;
                      })}
                      {tradeRecords.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.session.tradesEmpty')}</li> : null}
                    </ul>
                  </div>
                ) : null}
              </section>

              <section className="dsh-invest-session-card" data-testid="session-files">
                <div className="dsh-invest-card-head dsh-invest-session-card-head">
                  <h3>{t('trading.files.title')}</h3>
                  {executorSessionPath === undefined ? null : (
                    <>
                      <span className="dsh-invest-session-path">{executorSessionPath}</span>
                      {/* 路径不是可复制的文本块:两个小按钮把「复制」与「打开」做成明确动作。 */}
                      <span className="dsh-invest-session-path-actions">
                        <button
                          type="button"
                          className="dsh-invest-session-icon-button"
                          data-testid="session-files-copy"
                          title={t('trading.files.copyPath')}
                          aria-label={t('trading.files.copyPath')}
                          onClick={copyExecutorSessionPath}
                        >
                          <Copy size={12} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="dsh-invest-session-icon-button"
                          data-testid="session-files-open"
                          title={t('trading.files.openFolder')}
                          aria-label={t('trading.files.openFolder')}
                          onClick={openExecutorSessionFolder}
                        >
                          <FolderOpen size={12} aria-hidden="true" />
                        </button>
                      </span>
                    </>
                  )}
                  {/* GitHub 式的「Go to file」:只过滤这张清单,不重新请求。 */}
                  {files.kind === 'ready' ? (
                    <input
                      className="dsh-invest-session-files-jump"
                      data-testid="session-files-jump"
                      aria-label={t('trading.files.goToFile')}
                      placeholder={t('trading.files.goToFile')}
                      value={fileQuery}
                      onChange={(event) => { setFileQuery(event.target.value); }}
                    />
                  ) : null}
                </div>
                {files.kind === 'ready' ? (
                  files.files.length === 0 ? <p className="dsh-invest-trade-muted">{t('trading.session.filesEmpty')}</p>
                    : visibleExecutorSessionFiles.length === 0 ? <p className="dsh-invest-trade-muted" data-testid="session-files-no-match">{t('trading.files.noMatch')}</p> : (
                    <div className="dsh-invest-session-table-wrap">
                      <table className="dsh-invest-session-table">
                        <thead>
                          <tr>
                            <th data-col="name">{t('trading.files.name')}</th>
                            <th data-col="size">{t('trading.files.size')}</th>
                            <th data-col="updated">{t('trading.files.updated')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleExecutorSessionFiles.map((file) => (
                            <tr key={file.name}>
                              <td data-col="name">
                                <button
                                  type="button"
                                  className="dsh-invest-session-file-link"
                                  data-testid={`session-file-${file.name}`}
                                  title={t('trading.files.openFile')}
                                  aria-label={`${t('trading.files.openFile')}: ${file.name}`}
                                  onClick={() => { openExecutorSessionFile(file.name); }}
                                >
                                  {file.name}
                                </button>
                              </td>
                              <td data-col="size">{sizeOf(file.size)}</td>
                              <td data-col="updated">{formatDateTime(file.updatedAt, locale)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : files.kind === 'loading' ? <p className="dsh-invest-trade-muted" role="status">{t('trading.files.loading')}</p>
                  : files.kind === 'unsupported' ? <p className="dsh-invest-trade-muted">{t('trading.session.filesUnavailable')}</p>
                    : (
                      <div className="dsh-invest-session-files-error">
                        <p className="dsh-invest-trade-muted" role="alert">{t('trading.session.filesError', { message: files.message })}</p>
                        <button type="button" data-testid="session-files-retry" onClick={() => { setFilesAttempt((value) => value + 1); }}>{t('trading.files.retry')}</button>
                      </div>
                    )}
              </section>
            </div>

            <aside className="dsh-invest-session-side">
              {/*
                * 待审批卡在 feed **之上**:它是「要人现在做」的东西,混进 feed 会被
                * 后面的帖子冲走(输入 38)。过期后按钮禁用并说明,不静默消失。
                */}
              {pending === undefined ? null : (
                <PendingApprovalCard pending={pending} t={t} busy={busy} onDecide={decide} />
              )}

              <section className="dsh-invest-session-card">
                <div className="dsh-invest-card-head dsh-invest-session-feed-head">
                  <div className="dsh-invest-session-tabs" role="tablist" aria-label={t('trading.session.records')}>
                    <button type="button" role="tab" id={feedTabId('decisions')} aria-controls={feedTab === 'decisions' ? feedPanelId('decisions') : undefined} data-testid="feed-tab-decisions" aria-selected={feedTab === 'decisions'} tabIndex={feedTab === 'decisions' ? 0 : -1} onKeyDown={(event) => { moveTab(event, FEED_TABS, feedTab, setFeedTab); }} onClick={() => { setFeedTab('decisions'); }}>{t('trading.session.decision')}<span className="dsh-invest-session-tab-count">{decisionPosts.length}</span></button>
                    <button type="button" role="tab" id={feedTabId('logs')} aria-controls={feedTab === 'logs' ? feedPanelId('logs') : undefined} data-testid="feed-tab-log" aria-selected={feedTab === 'logs'} tabIndex={feedTab === 'logs' ? 0 : -1} onKeyDown={(event) => { moveTab(event, FEED_TABS, feedTab, setFeedTab); }} onClick={() => { setFeedTab('logs'); }}>{t('trading.session.log')}<span className="dsh-invest-session-tab-count">{logItems.length}</span></button>
                  </div>
                  <span className="dsh-invest-session-feed-tail">
                    {/* LIVE 只在 Executor Session 真的在跑时出现:停着的 Executor Session 不会再有新决策。 */}
                    {executorSession.status === 'running' ? <span className="dsh-invest-session-feed-live"><span className="dsh-invest-session-feed-dot" />{t('trading.session.live')}</span> : null}
                  </span>
                </div>
                <div className="dsh-invest-session-feed-panel" role="tabpanel" id={feedPanelId(feedTab)} aria-labelledby={feedTabId(feedTab)}>
                  <ul className="dsh-invest-decision-feed" data-testid="decision-feed" tabIndex={0}>
                    {feedTab === 'decisions' ? decisionPosts.map((post) => (
                      <li key={post.key} className="dsh-invest-decision-post" data-author={post.author} data-kind={post.ticket?.kind ?? 'hold'} data-testid={`feed-post-${post.key}`}>
                        <span className="dsh-invest-decision-avatar" data-author={post.author} aria-hidden="true">
                          {t(post.author === 'you' ? 'trading.feed.author.youShort' : 'trading.feed.author.agentShort')}
                        </span>
                        <div className="dsh-invest-decision-body">
                          <div className="dsh-invest-decision-head">
                            <strong>{t(post.author === 'you' ? 'trading.feed.author.you' : 'trading.feed.author.agent')}</strong>
                            <time className="dsh-invest-decision-time">{timeOf(post.at)}</time>
                          </div>
                          {post.reason === '' ? (
                            <p className="dsh-invest-decision-text dsh-invest-decision-missing">{t('trading.feed.noReason')}</p>
                          ) : <p className="dsh-invest-decision-text">{post.reason}</p>}
                          {post.exitPlan === undefined ? null : (
                            <div className="dsh-invest-decision-plan">
                              <span className="dsh-invest-decision-plan-label">{t('trading.feed.exitPlan')}</span>
                              <p>{post.exitPlan}</p>
                            </div>
                          )}
                          {post.ticket === undefined ? null : (
                            <div className="dsh-invest-decision-ticket">
                              <div className="dsh-invest-decision-ticket-head">
                                {post.ticket.kind === 'order' ? (
                                  <span className="dsh-invest-decision-side" data-side={post.ticket.side}>{t(post.ticket.side === 'sell' ? 'trading.sell' : 'trading.buy')}</span>
                                ) : (
                                  <span className="dsh-invest-decision-side" data-side="hold">{t('trading.feed.hold')}</span>
                                )}
                                {post.ticket.instrument === undefined ? null : <span className="dsh-invest-decision-symbol">{post.ticket.instrument}</span>}
                                {post.ticket.role === undefined ? null : (
                                  <span className="dsh-invest-decision-role" data-role={post.ticket.role}>{roleLabelOf(t, post.ticket.role)}</span>
                                )}
                                <span className="dsh-invest-decision-status">{post.ticket.status}</span>
                              </div>
                              {post.ticket.fill === undefined || post.ticket.fill.orderQty <= 0 ? null : (
                                <div
                                  className="dsh-invest-decision-fill"
                                  data-state={post.ticket.fill.fillPct >= 99.999 ? 'complete' : post.ticket.fill.fillPct > 0 ? 'partial' : 'none'}
                                  role="progressbar"
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  aria-valuenow={Math.round(post.ticket.fill.fillPct)}
                                  aria-label={t('trading.feed.fillProgress', { pct: Math.round(post.ticket.fill.fillPct) })}
                                  data-testid={`decision-fill-${post.key}`}
                                >
                                  <span className="dsh-invest-decision-fill-bar" style={{ width: `${Math.max(0, Math.min(100, post.ticket.fill.fillPct))}%` }} />
                                </div>
                              )}
                              {post.ticket.rows.length === 0 ? null : (
                                <dl className="dsh-invest-decision-rows">
                                  {post.ticket.rows.map((row) => (
                                    <div key={row.label}><dt>{row.label}</dt><dd data-tone={row.tone}>{row.value}</dd></div>
                                  ))}
                                </dl>
                              )}
                            </div>
                          )}
                          <div className="dsh-invest-decision-actions">
                            <button type="button" className="dsh-invest-decision-action" onClick={() => { contextRef.current?.scrollIntoView({ block: 'start' }); }}>{t('trading.feed.viewExecutorSession')}</button>
                            {post.reason === '' ? null : (
                              <button type="button" className="dsh-invest-decision-action" data-testid={`feed-copy-${post.key}`} onClick={() => { copyReason(post.reason); }}>{t('trading.feed.copyReason')}</button>
                            )}
                            {post.author === 'you' ? <span className="dsh-invest-decision-notify">{t('trading.feed.manual.notified')}</span> : null}
                            {post.author === 'agent' && post.ticket?.kind === 'order' && executorSession.riskRuleId === 'human-approval' ? <span className="dsh-invest-decision-notify">{t('trading.feed.notifiedApproval')}</span> : null}
                          </div>
                        </div>
                      </li>
                    )) : null}
                    {feedTab === 'logs' ? logItems.map((item) => (
                      <li key={item.key} className="dsh-invest-trade-log-row" data-kind={item.type}>
                        <time className="dsh-invest-trade-log-time">{timeOf(item.at)}</time>
                        <span className="dsh-invest-trade-log-main">{item.detail}</span>
                        <span className="dsh-invest-trade-log-kind">{item.label}</span>
                      </li>
                    )) : null}
                    {feedEmptyCount === 0 ? <li className="dsh-invest-trade-muted">{t('trading.session.noEvents')}</li> : null}
                  </ul>
                </div>
              </section>
            </aside>
          </div>

          {/*
            * 抽屉由**这里**托管而不是页面:它要的 summary/positions 与下单后的 facts
            * 刷新都住在本组件;页面只持有 open。key=executorSession.id 让「首次确认」按 Executor Session 归零 ——
            * 换一个 Executor Session 就是一次新的首次下单。
            */}
          {account === undefined || isBacktest ? null : (
            <>
              {/*
                * 第一次点「手动下单」先出风险模态(输入 38);确认后才打开抽屉,
                * 之后再点直接进抽屉。取消则整个动作结束,不打开抽屉。
                */}
              <ManualOrderRiskDialog
                t={t}
                open={manualOrderOpen === true && !riskAcknowledged}
                onCancel={closeManualOrder}
                onContinue={() => { setRiskAcknowledged(true); }}
              />
              <ManualOrderDrawer
                key={executorSession.id}
                t={t}
                open={manualOrderOpen === true && riskAcknowledged}
                onClose={closeManualOrder}
                executorSession={executorSession}
                account={account}
                summary={summary}
                positions={positions}
                onSubmit={submitManualOrder}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
