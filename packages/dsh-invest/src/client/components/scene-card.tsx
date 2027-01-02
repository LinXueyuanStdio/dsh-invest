import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button, Menu, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives';
import { ArrowLeft, KeyRound, Settings2, SlidersHorizontal } from 'lucide-react';
import type { SceneSelectionApi } from '../scenes-api.ts';
import type { InvestPreferencesApi } from '../invest/preferences.ts';

export interface SceneCardContext {
  preferences?: InvestPreferencesApi | undefined;
  sceneSelection?: SceneSelectionApi | undefined;
  seat?: 'tab' | 'main' | undefined;
  text: (key: string, params?: Record<string, string | number>) => string;
  sourceName: (id: string) => string;
  title: (scene: string) => string;
}

type Choices = Awaited<ReturnType<NonNullable<SceneCardContext['sceneSelection']>['choices']>>;
type Point = { x: number; y: number };
type Trigger = { target: HTMLElement; point?: Point };
export type SceneCardFrame = { id: string; name: string; scene?: string; paramsKey?: string; unconfigured?: boolean };

function CardMenu({ context, trigger, frames, close, customize }: {
  context: SceneCardContext; trigger: Trigger; frames: SceneCardFrame[]; close: () => void; customize?: (() => void) | undefined;
}) {
  const { sceneSelection: api, preferences, seat, text: copy, title, sourceName } = context;
  const scenes = [...new Set(frames.flatMap(frame => frame.scene ? [frame.scene] : []))];
  // Menu 的 CSS 定位要求锚点先于浮层挂载。翻页容器会变换坐标，指针锚点也要挂到 body。
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    document.addEventListener('contextmenu', close, true);
    return () => document.removeEventListener('contextmenu', close, true);
  }, [close]);
  const [chosen, choose] = useState<string>();
  const scene = scenes.length === 1 ? scenes[0] : chosen;
  const active = frames.filter(frame => frame.scene === scene);
  const params = '[' + [...new Set(active.map(frame => frame.paramsKey ?? '{}'))].join(',') + ']';
  const [choices, setChoices] = useState<Choices>();
  const [reload, retry] = useState(0);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!api || !scene) return;
    let live = true;
    setError(false);
    setChoices(undefined);
    void api.choices(scene, JSON.parse(params)).then(
      value => { if (live) setChoices(value); },
      () => { if (live) setError(true); },
    );
    return () => { live = false; };
  }, [api, scene, params, reload]);

  const items: MenuEntry[] = [];
  let selectedId: string | undefined;
  if (api && !scene && scenes.length) {
    items.push({ type: 'label', id: 'pick', text: copy('source.pickScene') });
    for (const id of scenes) {
      const labels = new Set(frames.filter(row => row.scene === id && row.name).map(row => row.name));
      items.push({ id: 'scene/' + id, label: [title(id), ...labels].join(' · ') });
    }
  } else if (api && scene) {
    if (scenes.length > 1) items.push({ id: 'back', label: copy('source.pickScene'), icon: <ArrowLeft size={14} /> });
    items.push({ type: 'label', id: 'scope', text: title(scene) + ' · ' + copy('source.scope') });
    if (error) items.push({ id: 'retry', label: copy('source.failed') });
    else if (!choices || saving) items.push({ id: 'pending', label: copy('state.loading'), disabled: true });
    else {
      const fixed = choices.mode === 'declared';
      if (fixed) items.push({ id: 'fixed', label: copy('source.fixed'), disabled: true });
      else {
        selectedId = choices.pinned ? 'pin/' + choices.pinned : 'auto';
        items.push({ id: 'auto', label: copy('source.auto') });
      }
      for (const { source, status, providerId } of choices.candidates) {
        const name = sourceName(source);
        const unique = choices.candidates.filter(row => sourceName(row.source) === name).length === 1;
        const label = unique ? name : name + ' · ' + source.split(':').slice(1).join(':');
        if (status === 'unconfigured' && providerId && preferences) {
          items.push({ id: 'key/' + source, label: label + ' · ' + copy('source.addKey'), icon: <KeyRound size={14} /> });
        } else {
          const current = active.some(frame => frame.id === source);
          const suffix = status !== 'available' ? copy('source.' + status) : current ? copy('source.current') : '';
          items.push({ id: 'pin/' + source, label: suffix ? label + ' · ' + suffix : label,
            disabled: fixed || status !== 'available' });
        }
      }
    }
  }
  if (items.length && (preferences || customize)) items.push({ type: 'separator', id: 'divider' });
  if (preferences) items.push({ id: 'providers', label: copy('source.settings'), icon: <Settings2 size={14} /> });
  if (customize) items.push({ id: 'layout', label: copy('layout.customize'), icon: <SlidersHorizontal size={14} /> });

  function select(id: string) {
    if (saving) return;
    if (id === 'back' || id.startsWith('scene/')) {
      setChoices(undefined);
      choose(id === 'back' ? undefined : id.slice(6));
      return;
    }
    if (id === 'retry') { retry(value => value + 1); return; }
    if (id === 'layout') { close(); customize?.(); return; }
    if (id === 'providers' || id.startsWith('key/')) {
      const provider = id === 'providers' ? undefined : choices?.candidates.find(row => row.source === id.slice(4))?.providerId;
      close();
      preferences?.open('providers', seat, provider);
      return;
    }
    if (!api || !scene || !choices || choices.mode === 'declared') return;
    if (id === selectedId) { close(); return; }
    const source = id === 'auto' ? null : id.slice(4);
    if (source && !choices.candidates.some(row => row.source === source && row.status === 'available')) return;
    setSaving(true);
    void api.setPinned(scene, source).then(close, () => { setSaving(false); setError(true); });
  }
  return createPortal(<Menu open={mounted} portal contextual autoFocus anchor={null}
    anchorRef={trigger.point ? undefined : { current: trigger.target }}
    anchorPoint={trigger.point} align={!trigger.point ? 'end' : 'start'}
    isExternalTrigger={node => node === trigger.target} returnFocus={() => trigger.target}
    items={items} selectedId={selectedId} onClose={close} onSelect={select} />, document.body);
}

// 保留拖柄的排序手势、输入框的系统菜单和横向划动。长按后的合成 click 不能再打开卡片详情。
export function useSceneCardMenu(context: SceneCardContext | null, frames: SceneCardFrame[], customize?: () => void) {
  const [trigger, open] = useState<Trigger>();
  const press = useRef<(Point & { timer: ReturnType<typeof setTimeout> }) | null>(null);
  const suppressClick = useRef(false);
  function cancel() {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => cancel, []);
  const selectable = context?.sceneSelection && frames.some(row => row.scene);
  if (!context || !(selectable || context.preferences || customize)) return {};
  const ignore = (target: EventTarget) => !(target instanceof Element)
    || target.closest('input, textarea, [contenteditable=true], [aria-haspopup=dialog], [role=menu]');
  const events: HTMLAttributes<HTMLElement> & { 'data-card-menu': string } = {
    'data-card-menu': '',
    onContextMenu(event) {
      if (ignore(event.target) || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      if (press.current) suppressClick.current = true;
      cancel();
      open({ target: event.currentTarget, point: { x: event.clientX, y: event.clientY } });
    },
    onPointerDown(event) {
      // 分区内部可再有独立排序的卡片，长按只交给最近一层。
      if (!(event.target instanceof Element) || event.target.closest('[data-card-menu]') !== event.currentTarget) return;
      cancel();
      suppressClick.current = false;
      if (event.pointerType !== 'touch' || !event.isPrimary || ignore(event.target)) return;
      const target = event.currentTarget;
      const point = { x: event.clientX, y: event.clientY };
      press.current = { ...point, timer: setTimeout(() => {
        press.current = null;
        suppressClick.current = true;
        open({ target, point });
      }, 500) };
    },
    onPointerMove(event) {
      const start = press.current;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) cancel();
    },
    onPointerCancel: cancel, onPointerUp: cancel,
    onClickCapture(event) {
      if (suppressClick.current && event.currentTarget.contains(event.target as Node)) {
        suppressClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }
    },
  };
  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const target = event.currentTarget;
    open(trigger ? undefined : { target });
  };
  return {
    events, onClick: selectable ? onClick : undefined, expanded: !!trigger,
    prompt: frames.some(frame => frame.unconfigured) ? context.text('source.unconfigured') : undefined,
    menu: trigger && <CardMenu context={context} frames={frames} trigger={trigger}
      customize={customize} close={() => open(undefined)} />,
  };
}

type Provider = { id: string; source: string };

/** 同一张卡的多组参数合并查询，避免每个指数都给出一份相同的配置入口。 */
type SceneRequest = { scene: string; key: string };
function groupsOf(requests: readonly SceneRequest[]) {
  const groups = new Map<string, Set<string>>();
  for (const { scene, key } of requests) {
    const keys = groups.get(scene) ?? new Set<string>();
    keys.add(key);
    groups.set(scene, keys);
  }
  return [...groups].map(([scene, keys]) => ({ scene, keys: [...keys] }));
}

/** 保留原有订阅，保存凭据后由宿主 refreshScenes 推来新帧。 */
export function SceneSourceSetup({ context, requests, className, label, srClassName }: {
  context: SceneCardContext;
  requests: readonly SceneRequest[];
  className: string;
  label?: string | undefined;
  srClassName?: string;
}) {
  const { sceneSelection, preferences, seat, text: copy, sourceName } = context;
  const key = JSON.stringify(groupsOf(requests));
  const [result, setResult] = useState<{ key: string; providers: Provider[] }>();
  useEffect(() => {
    if (!preferences || !sceneSelection) return;
    let live = true;
    const groups: ReturnType<typeof groupsOf> = JSON.parse(key);
    void Promise.all(groups.map(({ scene, keys }) =>
      sceneSelection.choices(scene, keys.map(params => JSON.parse(params))).catch(() => undefined)))
      .then(options => {
        if (!live) return;
        const providers = new Map<string, Provider>();
        for (const choice of options) {
          if (!choice) continue;
          for (const { status, providerId, source } of choice.candidates) {
            if (choice.mode === 'auto' && choice.pinned && source !== choice.pinned) continue;
            if (status === 'unconfigured' && providerId) providers.set(providerId, { id: providerId, source });
          }
        }
        setResult({ key, providers: [...providers.values()] });
      });
    return () => { live = false; };
  }, [key, preferences, sceneSelection]);

  const providers = result?.key === key ? result.providers : [];
  const loading = sceneSelection && result?.key !== key;
  return <div className={className} data-compact={label ? true : undefined}>
    <strong><KeyRound size={15} aria-hidden="true" />{label ?? copy('state.unconfigured')}</strong>
    <span role="status" className={label ? srClassName : undefined}>{copy('state.unconfiguredHint')}</span>
    {preferences && <div>
      {loading ? <Button size="sm" variant="outline" disabled>{copy('state.loading')}</Button>
        : providers.length ? providers.map(provider => (
        <Button key={provider.id} size="sm" variant="outline"
          onClick={() => preferences.open('providers', seat, provider.id)}>
          {copy('source.configure', { name: sourceName(provider.source) })}
        </Button>
      )) : <Button size="sm" variant="outline" onClick={() => preferences.open('providers', seat)}>
        {copy('source.settings')}
      </Button>}
    </div>}
  </div>;
}
