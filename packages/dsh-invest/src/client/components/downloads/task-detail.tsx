/**
 * 任务详情:一张标的卡的全部序列行与这张卡的写操作。
 *
 * ### 每一行是一条 `(kind, tf)` 序列
 *
 * 卡片上的百分比是这组序列的平均值;详情必须把它拆开,否则「50%」到底是哪几条缺、
 * 缺多少段,用户只能猜。所以每行画覆盖条、分区/尾段、被谁要求(`wantedBy`)与被谁
 * 挡死(`blockedBy`),最后再给数据的时间范围。
 *
 * ### 操作用的是卡片的口径
 *
 * 暂停/继续/重试/删除一次作用于这张卡的**全部成员 Intent**:卡是按标的聚合的,只写
 * 一条会留下一半的序列继续跑(或继续被挡),而卡片状态由聚合结果决定,用户会看到
 * 「点了没反应」。可见性规则与任务卡同一套(见 `task-list.tsx` 的 PAUSABLE 等)。
 *
 * ### 居中弹窗,不是右侧抽屉
 *
 * 交易页根带 `container-type`,尺寸 containment 会把 `position: fixed` 的后代钉在
 * 那个容器上 —— 抽屉会被面板裁掉。弹窗 portal 到 `document.body`(AGENTS「样式」)。
 *
 * ### 只读
 *
 * 只读实例上四个写按钮都禁用(不是隐藏:隐藏会让「为什么这里没有删除」变成谜)。
 *
 * @module dsh-invest/client/components/downloads/task-detail
 */

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Button, useModalLayer } from '@deepseek-ai/dsh-client-ui-primitives';
import type { IntentState, SeriesView } from '../../downloads-api.ts';
import { displaySymbol, type TaskView } from '../../downloads-workspace.ts';
import type { Translate } from '../../i18n.ts';
import { formatDay } from './date-picker-dialog.tsx';
import { SegmentsBar } from './coverage-panel.tsx';

/** 哪些状态给「暂停」;与任务卡同一条规则。 */
const PAUSABLE: ReadonlySet<IntentState> = new Set(['running', 'queued', 'live']);
/** 哪些状态给「继续」。 */
const RESUMABLE: ReadonlySet<IntentState> = new Set(['paused']);
/** 哪些状态给「重试」:失败与受阻都能重来一次。 */
const RETRYABLE: ReadonlySet<IntentState> = new Set(['failed', 'blocked']);
/** 第一次按下删除后多久自动收回确认:窗口短到不会误触第二下,长到够看清文案变了。 */
const DELETE_ARM_MS = 3_000;

/** 详情入参。 */
export interface TaskDetailProps {
  readonly t: Translate;
  readonly task: TaskView;
  /** 这张卡的序列行(页面已按标的过滤);可以是空数组(还没读到事实)。 */
  readonly series: readonly SeriesView[];
  readonly readOnly: boolean;
  readonly onClose: () => void;
  readonly onPause: (intentIds: readonly string[]) => void;
  readonly onResume: (intentIds: readonly string[]) => void;
  readonly onRetry: (intentIds: readonly string[]) => void;
  readonly onDelete: (intentIds: readonly string[]) => Promise<void>;
  /** 点序列行：切到覆盖并只看这条序列。 */
  readonly onOpenCoverage?: (seriesId: string) => void;
}

/**
 * 任务详情弹窗。
 * @param props - 见 {@link TaskDetailProps}。
 * @returns 居中弹窗(portal 到 body)。
 */
export function TaskDetail({
  t, task, series, readOnly, onClose, onPause, onResume, onRetry, onDelete, onOpenCoverage,
}: TaskDetailProps): ReactElement {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const intents = task.intentIds;
  /*
   * 两段删除:删除作用的是一整张卡的成员 Intent,误触没有撤销入口。所以第一次按下只
   * 把按钮「上膛」并改文案,第二次才真的删;3 秒内没有第二下就收回。
   */
  const [armed, setArmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const armTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const disarm = useCallback((): void => {
    if (armTimer.current !== undefined) {
      clearTimeout(armTimer.current);
      armTimer.current = undefined;
    }
    setArmed(false);
  }, []);

  useEffect(() => () => {
    if (armTimer.current !== undefined) clearTimeout(armTimer.current);
  }, []);

  const pressDelete = async (): Promise<void> => {
    if (deleting) return;
    if (!armed) {
      armTimer.current = setTimeout(() => {
        armTimer.current = undefined;
        setArmed(false);
      }, DELETE_ARM_MS);
      setArmed(true);
      return;
    }
    disarm();
    setDeleting(true);
    try {
      await onDelete(intents);
    } finally {
      setDeleting(false);
    }
  };

  const close = (): void => {
    disarm();
    onClose();
  };
  useModalLayer(dialogRef, true, close);
  return createPortal(
    (
      <div className="dsh-invest-downloads-modal-backdrop">
        <div
          ref={dialogRef}
          className="dsh-invest-downloads-dialog is-wide"
          role="dialog"
          aria-modal="true"
          aria-label={t('downloads.detail.title', { symbol: displaySymbol(task.symbol) })}
          data-testid="downloads-task-detail"
          data-task-id={task.taskId}
          data-state={task.state}
        >
          <div className="dsh-invest-downloads-dialog-head">
            <h3 className="dsh-invest-downloads-dialog-title">{displaySymbol(task.symbol)}</h3>
            <span className="dsh-invest-downloads-state" data-state={task.state}>
              {t(`downloads.state.${task.state}`)}
            </span>
          </div>
          <p className="dsh-invest-downloads-dialog-hint">
            {task.venue} · {task.marketType} · {t('downloads.detail.intents', { count: intents.length })}
          </p>
          {/* blocked 的原因必须说出来:详情是用户点「详情」来问「为什么不动」的地方。 */}
          {task.state === 'blocked' && task.reason !== undefined ? (
            <p className="dsh-invest-downloads-reason" data-reason={task.reason} role="alert">
              {t(`downloads.reason.${task.reason}`)}
            </p>
          ) : null}
          <div className="dsh-invest-downloads-detail-body">
            {series.length === 0 ? (
              <p className="dsh-invest-downloads-placeholder" data-testid="downloads-detail-empty">
                {t('downloads.detail.empty')}
              </p>
            ) : (
              <ul className="dsh-invest-downloads-detail-series">
                {[...series]
                  .sort((left, right) => compareText(left.kind, right.kind) || compareText(left.tf, right.tf))
                  .map((row) => (
                    <li key={row.seriesId}>
                      <button
                        type="button"
                        className="dsh-invest-downloads-detail-row"
                        data-testid="downloads-detail-row"
                        data-series-id={row.seriesId}
                        data-kind={row.kind}
                        data-tf={row.tf}
                        disabled={onOpenCoverage === undefined}
                        onClick={() => { onOpenCoverage?.(row.seriesId); }}
                      >
                      <div className="dsh-invest-downloads-detail-row-head">
                        <span className="dsh-invest-downloads-detail-kind">{row.kind} · {row.tf}</span>
                        {row.lastTs === undefined ? null : (
                          <span className="dsh-invest-downloads-detail-last">
                            {t('downloads.detail.last', { date: formatDay(row.lastTs) })}
                          </span>
                        )}
                      </div>
                      <SegmentsBar t={t} segments={row.segments} />
                      <p className="dsh-invest-downloads-detail-facts">
                        {t('downloads.detail.partsTail', { parts: row.parts, tail: row.tailRows })}
                        {' · '}
                        {t('downloads.detail.wantedBy', { count: row.wantedBy.length })}
                        {row.blockedBy === undefined || row.blockedBy.length === 0
                          ? ''
                          : ` · ${t('downloads.detail.blockedBy', { count: row.blockedBy.length })}`}
                      </p>
                      </button>
                    </li>
                  ))}
              </ul>
            )}
          </div>
          {/*
            * 一次动作作用于**全部成员 Intent**:一张卡是按标的聚合的,而一条 Intent 可能
            * 带着别的标的。不说这一句的话,用户点完暂停会在另一个标的上看到任务也停了,
            * 那看起来像 bug。
            */}
          {intents.length > 1 ? (
            <p className="dsh-invest-downloads-detail-scope" data-testid="downloads-detail-scope">
              {t('downloads.detail.scope', { count: intents.length })}
            </p>
          ) : null}
          <div className="dsh-invest-downloads-dialog-foot">
            {/* 写入口一次作用于全部成员 Intent:单点一条会留下半张卡在动。 */}
            {PAUSABLE.has(task.state) ? (
              <Button
                size="sm"
                variant="outline"
                data-action="pause"
                disabled={readOnly}
                onClick={() => { onPause(intents); }}
              >
                {t('downloads.pause')}
              </Button>
            ) : null}
            {RESUMABLE.has(task.state) ? (
              <Button
                size="sm"
                variant="outline"
                data-action="resume"
                disabled={readOnly}
                onClick={() => { onResume(intents); }}
              >
                {t('downloads.resume')}
              </Button>
            ) : null}
            {RETRYABLE.has(task.state) ? (
              <Button
                size="sm"
                variant="outline"
                data-action="retry"
                disabled={readOnly}
                onClick={() => { onRetry(intents); }}
              >
                {t('downloads.retry')}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              className="dsh-invest-downloads-danger"
              data-action="delete"
              data-armed={armed}
              data-deleting={deleting}
              disabled={readOnly || deleting}
              onClick={() => { void pressDelete(); }}
            >
              {deleting
                ? t('downloads.detail.deleting')
                : armed ? t('downloads.detail.deleteConfirm') : t('downloads.detail.delete')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              data-action="detail-close"
              onClick={close}
            >
              {t('downloads.detail.close')}
            </Button>
          </div>
        </div>
      </div>
    ),
    document.body,
  );
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
