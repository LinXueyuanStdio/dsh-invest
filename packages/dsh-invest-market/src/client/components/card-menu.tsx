import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Menu, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives';
import { ArrowLeft, KeyRound, Settings2, SlidersHorizontal } from 'lucide-react';
import { MARKET_SCENES } from '../../shared/scenes.ts';
import { DICT_ZH, type Translate } from '../i18n.ts';
import type { MarketInvestService } from '../types.ts';
import { ModuleHandleContext } from './module-handle.tsx';

export interface CardMenuServices extends Pick<MarketInvestService, 'preferences' | 'sceneSelection'> {
  seat?: 'tab' | 'main';
}
type Context = CardMenuServices & { t: Translate; locale: string };
export const CardMenuContext = createContext<Context | null>(null);
type Choices = Awaited<ReturnType<NonNullable<Context['sceneSelection']>['choices']>>;
type Point = { x: number; y: number };
type Trigger = { target: HTMLElement; point?: Point };
export type Frame = { id: string; name: string; scene?: string; paramsKey?: string; unconfigured?: boolean };

export function sourceName(id: string, t: Translate): string {
  const provider = id.split(':')[0]!;
  if (provider === 'market') return t('source.aggregate');
  const key = 'source.' + provider;
  return Object.hasOwn(DICT_ZH, key) ? t(key) : provider;
}

function CardMenu({ context, trigger, frames, close, customize }: {
  context: Context; trigger: Trigger; frames: Frame[]; close: () => void; customize?: () => void;
}) {
  const { sceneSelection: api, preferences, seat, t, locale } = context;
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
  const title = (id: string) => MARKET_SCENES.find(item => item.id === id)
    ?.title[locale.startsWith('zh') ? 'zh' : 'en'].split(' > ').at(-1) ?? id;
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
    items.push({ type: 'label', id: 'pick', text: t('source.pickScene') });
    for (const id of scenes) {
      const labels = new Set(frames.filter(row => row.scene === id && row.name).map(row => row.name));
      items.push({ id: 'scene/' + id, label: [title(id), ...labels].join(' · ') });
    }
  } else if (api && scene) {
    if (scenes.length > 1) items.push({ id: 'back', label: t('source.pickScene'), icon: <ArrowLeft size={14} /> });
    items.push({ type: 'label', id: 'scope', text: title(scene) + ' · ' + t('source.scope') });
    if (error) items.push({ id: 'retry', label: t('source.failed') });
    else if (!choices || saving) items.push({ id: 'pending', label: t('state.loading'), disabled: true });
    else {
      const fixed = choices.mode === 'declared';
      if (fixed) items.push({ id: 'fixed', label: t('source.fixed'), disabled: true });
      else {
        selectedId = choices.pinned ? 'pin/' + choices.pinned : 'auto';
        items.push({ id: 'auto', label: t('source.auto') });
      }
      for (const { source, status, providerId } of choices.candidates) {
        const name = sourceName(source, t);
        const unique = choices.candidates.filter(row => sourceName(row.source, t) === name).length === 1;
        const label = unique ? name : name + ' · ' + source.split(':').slice(1).join(':');
        if (status === 'unconfigured' && providerId && preferences) {
          items.push({ id: 'key/' + source, label: label + ' · ' + t('source.addKey'), icon: <KeyRound size={14} /> });
        } else {
          const current = active.some(frame => frame.id === source);
          const suffix = status !== 'available' ? t('source.' + status) : current ? t('source.current') : '';
          items.push({ id: 'pin/' + source, label: suffix ? label + ' · ' + suffix : label,
            disabled: fixed || status !== 'available' });
        }
      }
    }
  }
  if (items.length && (preferences || customize)) items.push({ type: 'separator', id: 'divider' });
  if (preferences) items.push({ id: 'providers', label: t('source.settings'), icon: <Settings2 size={14} /> });
  if (customize) items.push({ id: 'layout', label: t('layout.customize'), icon: <SlidersHorizontal size={14} /> });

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

// 保留拖柄的排序手势、输入框的系统菜单和横向划动。长按后的合成 click 不能再打开行情详情。
export function useCardMenu(frames: Frame[], shared: boolean) {
  const context = useContext(CardMenuContext);
  const handle = useContext(ModuleHandleContext);
  const [trigger, open] = useState<Trigger>();
  const press = useRef<(Point & { timer: ReturnType<typeof setTimeout> }) | null>(null);
  const suppressClick = useRef(false);
  function cancel() {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => cancel, []);
  const selectable = context?.sceneSelection && frames.some(row => row.scene);
  if (shared || !context || !(selectable || context.preferences || handle)) return {};
  const ignore = (target: EventTarget) => !(target instanceof Element)
    || target.closest('input, textarea, [contenteditable=true], .dsh-invest-market-module-handle, [role=menu]');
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
    prompt: frames.some(frame => frame.unconfigured) ? context.t('source.unconfigured') : undefined,
    menu: trigger && <CardMenu context={context} frames={frames} trigger={trigger}
      customize={handle?.customize} close={() => open(undefined)} />,
  };
}
