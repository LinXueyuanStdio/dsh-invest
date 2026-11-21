import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';

export interface TrajectoryViewProps {
  readonly view: ExecutorSessionView;
}

const EVENT_LABEL: Readonly<Record<string, string>> = {
  'session/created': '创建会话',
  'session/running': '开始运行',
  'session/paused': '暂停',
  'session/stopped': '停止',
  'session/interrupted': '中断',
  'session/failed': '失败',
  'title/title': '标题更新',
  'turn/start': '轮次开始',
  'turn/end': '轮次结束',
  'step/start': '步骤开始',
  'step/end': '步骤结束',
  'action/call': '提交动作',
  'action/result': '动作结果',
  'risk/assess': '风控评估',
  'venue/call': '请求交易所',
  'venue/result': '交易所返回',
  'venue/error': '交易所错误',
  'order/intent': '订单意向',
  'order/ack': '订单受理',
  'order/partial': '部分成交',
  'order/filled': '全部成交',
  'order/canceled': '订单撤销',
  'order/rejected': '订单拒绝',
  'order/unknown': '订单状态未知',
  'fill/fill': '成交回报',
  'account/snapshot': '账户快照',
  'position/snapshot': '持仓快照',
  'error/error': '执行错误',
  'clock/started': '时钟启动',
  'clock/tick': '时钟推进',
  'clock/coalesced': '时钟合并',
  'clock/stopped': '时钟停止',
};

function eventLabel(type: string): string {
  if (EVENT_LABEL[type] !== undefined) return EVENT_LABEL[type];
  if (type.startsWith('order/')) return '订单状态';
  if (type.startsWith('clock/')) return '时钟状态';
  if (type.startsWith('action/')) return '动作状态';
  return '会话事件';
}

export function TrajectoryView({ view }: TrajectoryViewProps): ReactElement {
  const items = view.activity.length > 0
    ? view.activity
    : view.inbox.map((item) => ({ seq: item.time, time: item.time, type: item.name, data: item }));
  return (
    <section className="dsh-invest-executor-session-pane dsh-invest-executor-session-trajectory" data-trajectory>
      <header className="dsh-invest-executor-session-trajectory-head">
        <h2>执行轨迹</h2>
        <span data-trajectory-seq>已读到 #{view.asOfSeq}</span>
        <span>{items.length} 条事件</span>
      </header>
      <ol className="dsh-invest-executor-session-trajectory-list">
        {items.map((item) => (
          <li key={String(item.seq)} className="dsh-invest-executor-session-trajectory-row" data-trajectory-row>
            <span className="dsh-invest-executor-session-trajectory-seq">{item.seq}</span>
            <span className="dsh-invest-executor-session-trajectory-time">{new Date(item.time).toLocaleTimeString('zh-CN', { hour12: false })}</span>
            <strong className="dsh-invest-executor-session-trajectory-type">{eventLabel(item.type)}</strong>
            <span className="dsh-invest-executor-session-trajectory-detail">{typeof item.data === 'object' && item.data !== null ? '结构化字段' : '—'}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
