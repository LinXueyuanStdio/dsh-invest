/**
 * 插件页的「场景选择」段：每个场景的候选、权重、样本读数与逐候选排除开关。
 *
 * 只用现有板式类，不新增卡片与样式：这一页的视觉权威是
 * `docs/architecture/24-workbench-plugin-page.md`，新段应当像它的一部分。
 *
 * @module dsh-invest/client/components/scene-selection
 */

import { createElement, useCallback, useEffect, useState, type ReactElement } from 'react';
import { Button, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { RefreshCw } from 'lucide-react';
import { NAMESPACE } from '../constants.ts';
import { describeError } from '../../shared/errors.ts';
import type { LocaleSource } from '../locale-source.ts';
import type { SceneCandidateReport, SceneReport, SceneSelectionMode } from '../../shared/invest/scene.ts';
import type { ScenesApi } from '../scenes-api.ts';
import { useInvestKit } from '../viewkit.ts';

/** 读取状态。 */
type ReadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'ready'; readonly scenes: readonly SceneReport[]; readonly mode: SceneSelectionMode };

/** 一个候选的键。 */
function keyOf(scene: string, source: string): string {
  return `${scene}\u0000${source}`;
}

/** 百分比（四舍五入；没有样本时调用方不展示）。 */
function percent(value: number): number {
  return Math.round(value * 100);
}

/** 场景选择段。 */
export function SceneSelection(props: {
  readonly localeSource: LocaleSource;
  readonly api: ScenesApi;
}): ReactElement {
  const kit = useInvestKit(props.localeSource, NAMESPACE);
  const { api } = props;
  const [state, setState] = useState<ReadState>({ kind: 'loading' });
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState<string | undefined>(undefined);
  const [writeError, setWriteError] = useState<string | undefined>(undefined);

  useEffect(() => {
    let live = true;
    setState({ kind: 'loading' });
    void (async () => {
      try {
        const state = await api.list();
        if (live) setState({ kind: 'ready', scenes: state.scenes, mode: state.mode });
      } catch (error) {
        if (live) setState({ kind: 'failed', message: describeError(error) });
      }
    })();
    return () => { live = false; };
  }, [api, revision]);

  const reload = useCallback(() => { setRevision((count) => count + 1); }, []);

  /** 切换一个候选的参与状态；失败只提示，不把整段判成读失败。 */
  const toggle = async (scene: SceneReport, candidate: SceneCandidateReport, participate: boolean): Promise<void> => {
    const key = keyOf(scene.id, candidate.source);
    setPending(key);
    setWriteError(undefined);
    try {
      await api.setExcluded(scene.id, candidate.source, !participate);
      setState((current) => current.kind !== 'ready'
        ? current
        : {
          kind: 'ready',
          mode: current.mode,
          scenes: current.scenes.map((one) => one.id !== scene.id
            ? one
            : {
              ...one,
              candidates: one.candidates.map((item) => item.source !== candidate.source
                ? item
                : { ...item, excluded: !participate }),
            }),
        });
    } catch (error) {
      setWriteError(describeError(error));
    } finally {
      setPending(undefined);
    }
  };

  return createElement('section', {
    className: 'dsh-invest-board-section',
    'data-testid': 'plugin-scenes',
  },
  createElement('div', { className: 'dsh-invest-board-section-head' },
    createElement('h3', { className: 'dsh-invest-board-section-title' }, kit.t('pluginPage.scenesSection')),
    createElement('span', { className: 'dsh-invest-board-section-meta' },
      state.kind === 'ready'
        ? kit.t('pluginPage.groupCount', { count: state.scenes.length })
        : '—')),
  state.kind === 'loading'
    ? createElement('p', { className: 'dsh-invest-board-row-desc' }, kit.t('pluginPage.readingState'))
    : state.kind === 'failed'
      ? createElement('div', { className: 'dsh-invest-board-row' },
        createElement('div', { className: 'dsh-invest-board-row-text' },
          createElement('span', { className: 'dsh-invest-board-row-desc' },
            kit.t('pluginPage.scenesFailed', { message: state.message }))),
        createElement('div', { className: 'dsh-invest-board-row-side' },
          createElement(Button, {
            variant: 'ghost',
            size: 'sm',
            icon: createElement(RefreshCw, { size: 13, 'aria-hidden': true }),
            onClick: reload,
          }, kit.t('pluginPage.retry'))))
      : state.scenes.length === 0
        ? createElement('p', { className: 'dsh-invest-board-row-desc' }, kit.t('pluginPage.scenesEmpty'))
        : createElement('div', null,
          state.mode === 'declared'
            ? createElement('p', { className: 'dsh-invest-board-row-desc' }, kit.t('pluginPage.scenesDeclared'))
            : null,
          ...state.scenes.map((scene) => createElement('div', { key: scene.id },
            sceneHeader(scene, kit),
            ...scene.candidates.map((candidate) => candidateRow(
              scene,
              candidate,
              kit,
              pending === keyOf(scene.id, candidate.source),
              state.mode === 'declared',
              (participate) => { void toggle(scene, candidate, participate); },
            )))),
          writeError === undefined
            ? null
            : createElement('p', {
              className: 'dsh-invest-board-row-desc dsh-invest-dialog-error',
              'data-testid': 'plugin-scenes-write-error',
            }, kit.t('pluginPage.sceneToggleFailed', { message: writeError }))));
}

/** 一个场景的头行。 */
function sceneHeader(
  scene: SceneReport,
  kit: ReturnType<typeof useInvestKit>,
): ReactElement {
  const next = scene.next === null ? undefined : scene.next;
  const reason = reasonText(scene.reason, kit);
  return createElement('div', { className: 'dsh-invest-board-row', 'data-scene': scene.id },
    createElement('div', { className: 'dsh-invest-board-row-text' },
      createElement('span', { className: 'dsh-invest-board-row-title' }, kit.text(scene.title)),
      createElement('span', { className: 'dsh-invest-board-row-desc' },
        `${scene.id} · v${scene.version}`)),
    next === undefined
      ? null
      : createElement('span', { className: 'dsh-invest-board-row-meta' },
        [kit.t('pluginPage.sceneNext', { source: next }), reason].filter(Boolean).join(' · ')));
}

/** 选择理由 → 可读文案；未知理由原样显示，不把诊断吞掉。 */
function reasonText(reason: string | null, kit: ReturnType<typeof useInvestKit>): string | undefined {
  if (reason === null) return undefined;
  const key = reason === 'max-utility' ? 'pluginPage.sceneReason.maxUtility'
    : reason === 'only-candidate' ? 'pluginPage.sceneReason.onlyCandidate'
      : reason === 'probe-cold' ? 'pluginPage.sceneReason.probeCold'
        : reason === 'probe-refresh' ? 'pluginPage.sceneReason.probeRefresh'
          : reason === 'probe-half-open' ? 'pluginPage.sceneReason.probeHalfOpen'
            : reason === 'all-breaker-open' ? 'pluginPage.sceneReason.allBreakerOpen'
              : reason === 'forward-only' ? 'pluginPage.sceneReason.forwardOnly'
                : reason === 'unconfigured' ? 'pluginPage.sceneReason.unconfigured'
                  : undefined;
  return key === undefined ? reason : kit.t(key);
}

/** 一个候选行：读数 + 参与开关。 */
function candidateRow(
  scene: SceneReport,
  candidate: SceneCandidateReport,
  kit: ReturnType<typeof useInvestKit>,
  pending: boolean,
  declared: boolean,
  onToggle: (participate: boolean) => void,
): ReactElement {
  const samples = candidate.n === 0 || candidate.okRate === null
    ? kit.t('pluginPage.sceneNoSamples')
    : kit.t('pluginPage.sceneSamples', {
      n: candidate.n,
      ok: percent(candidate.okRate),
    });
  const parts = [
    kit.t('pluginPage.sceneWeight', { weight: percent(candidate.weight) }),
    samples,
    candidate.p50Ms === null ? undefined : `p50 ${Math.round(candidate.p50Ms)}ms`,
    candidate.configured === false ? kit.t('pluginPage.sceneUnconfigured') : undefined,
    candidate.blocked ? kit.t('pluginPage.sceneBlocked') : undefined,
    candidate.excluded ? kit.t('pluginPage.sceneExcluded') : undefined,
    candidate.lastError === null
      ? undefined
      : kit.t('pluginPage.sceneLastError', { code: candidate.lastError.code }),
  ].filter((part): part is string => part !== undefined);
  return createElement('div', {
    className: 'dsh-invest-board-row',
    'data-candidate': candidate.source,
    'data-excluded': candidate.excluded ? 'true' : 'false',
  },
  createElement('div', { className: 'dsh-invest-board-row-text' },
    createElement('span', { className: 'dsh-invest-board-row-title' }, candidate.source),
    createElement('span', { className: 'dsh-invest-board-row-desc' }, parts.join(' · '))),
  createElement('div', { className: 'dsh-invest-board-row-side' },
    createElement(Switch, {
      checked: !candidate.excluded,
      label: `${kit.t('pluginPage.sceneParticipate')} ${candidate.source}`,
      disabled: pending || declared,
      onChange: (next: boolean) => { if (!declared) onToggle(next); },
    })));
}
