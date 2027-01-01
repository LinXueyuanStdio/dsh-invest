import { useEffect, useRef, useState } from 'react';
import { CARD_SCENES, type CardId } from '../card-scenes.ts';
import type { ModulePrefsView } from '../module-prefs.ts';

// 跨卡共享的订阅在父组件，不能直接读单卡的可见性 context。
// 同一场景只要有一张卡可见就保持订阅，全部滚出视口时保留最后一帧。
export function useGlobalScenes(prefs: ModulePrefsView) {
  const root = useRef<HTMLDivElement>(null);
  const slots = prefs.rows.filter(r => r.enabled).map(r => r.id);
  const enabled = new Set<string>(slots.flatMap(id => CARD_SCENES[id as CardId] ?? []));
  const key = slots.join(' ');
  const [visible, set] = useState<Set<string> | null>(() => typeof IntersectionObserver === 'undefined' ? null : new Set());
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === 'undefined') return;
    const cards = new Set<Element>();
    let timer: ReturnType<typeof setTimeout>;
    let observer: IntersectionObserver;
    try {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) cards.add(entry.target);
          else cards.delete(entry.target);
        }
        // 瀑布流首帧尚未测高，多张卡会短暂重叠。不为这些过渡位置启动轮询。
        clearTimeout(timer);
        timer = setTimeout(() => set(new Set([...cards].flatMap(el => [
          el.getAttribute('data-module-slot')!, ...(el.getAttribute('data-scenes')?.split(' ') ?? []),
        ]))), 100);
      });
    } catch {
      set(null);
      return;
    }
    for (const el of root.current.querySelectorAll('[data-module-slot]')) observer.observe(el);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [key]);
  return { root, visible, scene: (id: string) => ({ enabled: enabled.has(id), visible: visible?.has(id) ?? true }) };
}
