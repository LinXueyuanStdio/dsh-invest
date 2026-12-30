import { useId, useState, type HTMLAttributes } from 'react';

/** 工具栏、卡片和分组共用的列表移动。越界夹回两端，原地移动不写入。 */
export function moveTo<T>(ids: readonly T[], id: T, to: number): T[] | undefined {
  const from = ids.indexOf(id);
  if (from < 0) return undefined;
  const target = Math.max(0, Math.min(ids.length - 1, to));
  if (target === from) return undefined;
  const next = [...ids];
  next.splice(from, 1);
  next.splice(target, 0, id);
  return next;
}

/** 拖动和键盘移动共用同一个落点。只记稳定标识，列表刷新后按最新顺序移动。 */
export function useRowReorder(move: (id: string, to: number) => void) {
  const hintId = useId();
  const [drag, setDrag] = useState<string | null>(null);
  const rowProps = (id: string, index: number, label = id): HTMLAttributes<HTMLDivElement> => ({
    draggable: true,
    tabIndex: 0,
    'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown',
    'aria-describedby': hintId,
    onDragStart(event) {
      setDrag(id);
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', label);
    },
    onDragEnd: () => setDrag(null),
    onDragOver: (event) => event.preventDefault(),
    onDrop(event) {
      event.preventDefault();
      if (drag !== null) move(drag, index);
      setDrag(null);
    },
    onKeyDown(event) {
      if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
      event.preventDefault();
      move(id, index + (event.key === 'ArrowUp' ? -1 : 1));
    },
  });
  return { drag, hintId, rowProps };
}
