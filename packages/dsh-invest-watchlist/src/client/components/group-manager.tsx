/**
 * 自选分组管理 + 分享。
 *
 * 这个文件只处理「分组」这一层：排序/颜色/描述/删除/分享。行情与文档写入由
 * 自选表面传入（`onPatch` / `loadQuotes`），所以管理页不会自己再开一条读取链。
 *
 * 分享图片是画出来的，不是 html2canvas：宿主里没有截图库，而这里的内容是一张
 * 可预测的长卡片（标题 + 行），用 canvas 画能保证字体/颜色/长图在导出时一致。
 *
 * @module dsh-invest-watchlist/client/components/group-manager
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Image as ImageIcon,
  Pencil,
  Share2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  WatchlistDocument,
  WatchlistGroup,
  WatchlistItem,
  WatchlistQuote,
} from 'dsh-invest/client/service';
import type { Translate } from '../i18n.ts';
import { displayNameOf } from '../query.ts';
import { formatPrice, formatSigned } from '../grid.ts';

/** 允许的分组颜色（与核心类型一致）。 */
type GroupColor = 'accent' | 'blue' | 'green' | 'red' | 'muted';

const COLORS: ReadonlyArray<{ id: GroupColor; zh: string; en: string }> = [
  { id: 'accent', zh: '强调', en: 'Accent' },
  { id: 'blue', zh: '蓝', en: 'Blue' },
  { id: 'green', zh: '绿', en: 'Green' },
  { id: 'red', zh: '红', en: 'Red' },
  { id: 'muted', zh: '灰', en: 'Muted' },
];

const COLOR_HEX: Readonly<Record<GroupColor, string>> = {
  accent: '#4d8dff',
  blue: '#3b82f6',
  green: '#0ecb81',
  red: '#f6465d',
  muted: '#8a8f98',
};

/** 一组的子分组 id（含自己）。 */
function groupIdsOf(groupId: string, groups: readonly WatchlistGroup[]): Set<string> {
  const ids = new Set([groupId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const group of groups) {
      if (group.parentId !== null && ids.has(group.parentId) && !ids.has(group.id)) {
        ids.add(group.id);
        changed = true;
      }
    }
  }
  return ids;
}

/** 组内 membership（含子组，保持文档顺序）。 */
function groupItemsOf(groupId: string, groups: readonly WatchlistGroup[], items: readonly WatchlistItem[]): WatchlistItem[] {
  const ids = groupIdsOf(groupId, groups);
  return items.filter((item) => ids.has(item.groupId));
}

/** 今天（本地日历）的键。 */
function todayKey(now: number): string {
  const date = new Date(now);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** 浏览过的天数。 */
function browseDaysOf(group: WatchlistGroup): number {
  return Object.keys(group.views ?? {}).length;
}

/** 今天在这个分组里被选中的次数。 */
function todayViewsOf(group: WatchlistGroup, now: number): number {
  return group.views?.[todayKey(now)] ?? 0;
}

/** 今天的平均涨跌幅（只算有行情的）。 */
function groupChangeOf(
  groupId: string,
  groups: readonly WatchlistGroup[],
  items: readonly WatchlistItem[],
  quotes: ReadonlyMap<string, WatchlistQuote>,
): number | undefined {
  const members = groupItemsOf(groupId, groups, items);
  let sum = 0;
  let count = 0;
  for (const item of members) {
    const pct = quotes.get(String(item.instrumentId))?.pct;
    if (typeof pct === 'number' && Number.isFinite(pct)) {
      sum += pct;
      count += 1;
    }
  }
  return count === 0 ? undefined : sum / count;
}

/** 截到 60 个词（按空白切词；中文句子通常算一个词）。 */
function clampWords(text: string, max = 60): string {
  const words = text.trim().split(/\s+/).filter((one) => one !== '');
  return words.slice(0, max).join(' ');
}

/** 复制文本；剪贴板不可用时退回 textarea。 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** 一组标的的 Markdown（agent 可读）。 */
function markdownOf(
  group: WatchlistGroup,
  groups: readonly WatchlistGroup[],
  items: readonly WatchlistItem[],
  quotes: ReadonlyMap<string, WatchlistQuote>,
  t: Translate,
  locale: string,
  now: number,
): string {
  const members = groupItemsOf(group.id, groups, items);
  const rows = members.map((item) => {
    const display = displayNameOf(item, quotes.get(String(item.instrumentId)), undefined);
    const quote = quotes.get(String(item.instrumentId));
    return `| ${display.name || display.code} | ${display.code} | ${formatPrice(quote?.price, locale)} | ${formatSigned(quote?.pct, locale, '%')} |`;
  });
  return [
    `# ${group.name}`,
    group.description === undefined || group.description === '' ? '' : `> ${group.description}`,
    `_${new Date(now).toISOString().slice(0, 10)} · ${t('group.manageTitle')}_`,
    '',
    `| ${t('column.name')} | ${t('column.price')} | ${t('group.todayChange')} |`,
    '| --- | ---: | ---: |',
    ...rows,
    '',
    t('group.count', { n: members.length }),
  ].filter((line) => line !== '').join('\n');
}

/** 一格的文字宽度估算（中文按 12px）。 */
function textWidthOf(text: string): number {
  let width = 0;
  for (const char of text) width += char.codePointAt(0)! > 0x2e7f ? 12 : 7;
  return width;
}

/** 在 canvas 里按宽度换行。 */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const char of text) {
    const next = line + char;
    if (ctx.measureText(next).width > maxWidth && line !== '') {
      lines.push(line);
      line = char;
    } else {
      line = next;
    }
  }
  if (line !== '') lines.push(line);
  return lines;
}

/** 分享图片的渲染浮层。 */
export interface GroupShareImageProps {
  readonly group: WatchlistGroup;
  readonly groups: readonly WatchlistGroup[];
  readonly items: readonly WatchlistItem[];
  readonly quotes: ReadonlyMap<string, WatchlistQuote>;
  readonly t: Translate;
  readonly locale: string;
  readonly now: number;
  readonly onClose: () => void;
}

function GroupShareImage(props: GroupShareImageProps): ReactElement {
  const { group, groups, items, quotes, t, now, onClose } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [failed, setFailed] = useState(false);
  const members = useMemo(() => groupItemsOf(group.id, groups, items), [group.id, groups, items]);
  const change = groupChangeOf(group.id, groups, items, quotes);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const ctx = canvas.getContext('2d');
    if (ctx === null) { setFailed(true); return; }
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const width = 720;
    const header = 190;
    const rowHeight = 46;
    const footer = 54;
    const height = header + Math.max(1, members.length) * rowHeight + footer;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const host = document.querySelector('.dsh-invest-watchlist-root') ?? document.body;
    const style = getComputedStyle(host);
    const text = style.getPropertyValue('--wl-text').trim() || '#e6e8eb';
    const muted = style.getPropertyValue('--wl-text-mute').trim() || '#8a8f98';
    const border = style.getPropertyValue('--wl-border').trim() || 'rgba(128,128,128,.25)';
    const up = style.getPropertyValue('--wl-up').trim() || '#f6465d';
    const down = style.getPropertyValue('--wl-down').trim() || '#0ecb81';
    const accent = COLOR_HEX[group.color ?? 'accent'] ?? COLOR_HEX.accent;
    const grad = ctx.createLinearGradient(0, 0, width, header);
    grad.addColorStop(0, '#0b1220');
    grad.addColorStop(0.62, '#111a2d');
    grad.addColorStop(1, accent);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, header);
    ctx.fillStyle = 'rgba(255,255,255,.68)';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('WATCHLIST · 自选组合', 34, 42);
    ctx.fillStyle = '#fff';
    ctx.font = '700 34px system-ui, sans-serif';
    ctx.fillText(group.name, 34, 92);
    if (group.description !== undefined && group.description !== '') {
      ctx.fillStyle = 'rgba(255,255,255,.78)';
      ctx.font = '400 14px system-ui, sans-serif';
      const lines = wrapText(ctx, group.description, width - 68);
      lines.slice(0, 2).forEach((line, index) => ctx.fillText(line, 34, 120 + index * 20));
    }
    ctx.fillStyle = 'rgba(255,255,255,.66)';
    ctx.font = '500 12px system-ui, sans-serif';
    ctx.fillText(t('group.count', { n: members.length }), 34, 168);
    if (change !== undefined) {
      ctx.fillStyle = change >= 0 ? up : down;
      ctx.font = '650 13px system-ui, sans-serif';
      ctx.fillText(`${t('group.todayChange')} ${formatSigned(change, undefined, '%')}`, width - 170, 168);
    }
    ctx.fillStyle = text;
    ctx.fillRect(0, header, width, height - header);
    members.forEach((item, index) => {
      const y = header + index * rowHeight;
      if (index % 2 === 1) {
        ctx.fillStyle = 'rgba(128,128,128,.06)';
        ctx.fillRect(0, y, width, rowHeight);
      }
      ctx.strokeStyle = border;
      ctx.globalAlpha = 0.4;
      ctx.beginPath();
      ctx.moveTo(24, y + rowHeight);
      ctx.lineTo(width - 24, y + rowHeight);
      ctx.stroke();
      ctx.globalAlpha = 1;
      const quote = quotes.get(String(item.instrumentId));
      const display = displayNameOf(item, quote, undefined);
      const name = display.name !== '' ? display.name : display.code;
      ctx.fillStyle = text;
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillText(name, 34, y + 21);
      ctx.fillStyle = muted;
      ctx.font = '500 11px system-ui, sans-serif';
      ctx.fillText(display.code, 34, y + 36);
      ctx.fillStyle = text;
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(formatPrice(quote?.price, props.locale), width - 150, y + 28);
      ctx.fillStyle = (quote?.pct ?? 0) >= 0 ? up : down;
      ctx.font = '650 13px system-ui, sans-serif';
      ctx.fillText(formatSigned(quote?.pct, props.locale, '%'), width - 34, y + 28);
      ctx.textAlign = 'left';
    });
    if (members.length === 0) {
      ctx.fillStyle = muted;
      ctx.font = '500 14px system-ui, sans-serif';
      ctx.fillText(t('group.empty'), 34, header + 32);
    }
    ctx.fillStyle = muted;
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.fillText(`${new Date(now).toLocaleDateString()} · DeepSeek Harness`, 34, height - 22);
  }, [group, groups, items, members, props.locale, quotes, t, now]);

  const download = (): void => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const link = document.createElement('a');
    link.download = `${group.name.replace(/[\\/:*?"<>|]+/g, '-') || 'watchlist'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return createPortal(
    <div className="dsh-invest-watchlist-manager-backdrop is-image" role="presentation">
      <div className="dsh-invest-watchlist-share-image" data-testid="group-share-image" role="dialog" aria-modal="true" aria-label={t('group.groupShareTitle')}>
        <div className="dsh-invest-watchlist-manager-head">
          <div>
            <h2>{t('group.groupShareTitle')}</h2>
            <p>{group.name}</p>
          </div>
          <div className="dsh-invest-watchlist-manager-head-actions">
            <button type="button" className="dsh-invest-watchlist-icon-button" data-testid="group-share-download" onClick={download} title={t('group.downloadImage')} aria-label={t('group.downloadImage')}>
              <ImageIcon size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <button type="button" className="dsh-invest-watchlist-icon-button" data-testid="group-share-close" onClick={onClose} aria-label={t('group.close')} title={t('group.close')}>
              <X size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        </div>
        {failed
          ? <div className="dsh-invest-watchlist-detail-empty">{t('group.copyFailed')}</div>
          : <div className="dsh-invest-watchlist-share-image-body"><canvas ref={canvasRef} /></div>}
        <div className="dsh-invest-watchlist-share-image-foot">
          <span>{t('group.manageHint')}</span>
          <button type="button" className="dsh-invest-watchlist-manager-primary" onClick={download}>{t('group.downloadImage')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** 管理分组浮层。 */
export interface GroupManagerProps {
  readonly groups: readonly WatchlistGroup[];
  readonly items: readonly WatchlistItem[];
  readonly quotes: ReadonlyMap<string, WatchlistQuote>;
  readonly t: Translate;
  readonly locale: string;
  readonly now?: number;
  readonly loadQuotes?: (ids: readonly string[]) => Promise<readonly WatchlistQuote[]>;
  /**
   * 写分组/成员的变化。
   *
   * 入参用**当前文档**算:管理页打开时手上那份可能比服务端旧,直接提交算好的
   * 数组会把另一个窗口刚加的组盖掉。
   */
  readonly onPatch: (build: (document: WatchlistDocument) => {
    readonly groups?: readonly WatchlistGroup[];
    readonly items?: readonly WatchlistItem[];
  } | undefined) => void;
  readonly onDeleted?: (groupId: string) => void;
  readonly onNotify: (message: string) => void;
  readonly onClose: () => void;
}

export function GroupManager(props: GroupManagerProps): ReactElement {
  const { groups, items, quotes, t, locale, onPatch, onNotify, onClose } = props;
  const now = props.now ?? Date.now();
  const [sortMode, setSortMode] = useState<'manual' | 'auto'>('manual');
  const [editing, setEditing] = useState<string | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [shareId, setShareId] = useState<string | null>(null);
  const [imageId, setImageId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<ReadonlyMap<string, WatchlistQuote>>(new Map());
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const loadQuotesRef = useRef(props.loadQuotes);
  loadQuotesRef.current = props.loadQuotes;

  const allQuotes = useMemo(() => new Map([...quotes, ...loaded]), [quotes, loaded]);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); };
  }, [onClose]);

  useEffect(() => {
    const load = loadQuotesRef.current;
    if (load === undefined) return;
    const ids = [...new Set(items.map((item) => String(item.instrumentId)))];
    if (ids.length === 0) return;
    let alive = true;
    void load(ids).then((list) => {
      if (alive) setLoaded(new Map(list.map((quote) => [String(quote.instrumentId), quote])));
    }).catch(() => { /* 没有行情就显示 — */ });
    return () => { alive = false; };
  }, [items]);

  useEffect(() => {
    if (shareId === null) return;
    const onPointer = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Element && target.closest('.dsh-invest-watchlist-share-menu') !== null) return;
      if (target instanceof Element && target.closest('[data-share-trigger]') !== null) return;
      setShareId(null);
    };
    document.addEventListener('pointerdown', onPointer, true);
    return () => { document.removeEventListener('pointerdown', onPointer, true); };
  }, [shareId]);

  const siblingsOf = (group: WatchlistGroup): readonly WatchlistGroup[] =>
    groups
      .filter((one) => (one.parentId ?? null) === (group.parentId ?? null))
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

  const move = (group: WatchlistGroup, delta: number): void => {
    onPatch((document) => {
      const siblings = document.groups
        .filter((one) => (one.parentId ?? null) === (group.parentId ?? null))
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
      const at = siblings.findIndex((one) => one.id === group.id);
      const target = at + delta;
      if (at < 0 || target < 0 || target >= siblings.length) return undefined;
      const next = [...siblings];
      [next[at], next[target]] = [next[target]!, next[at]!];
      const orders = new Map(next.map((one, index) => [one.id, index]));
      return {
        groups: document.groups.map((one) => (orders.has(one.id) ? { ...one, order: orders.get(one.id)! } : one)),
      };
    });
  };

  const autoSort = (): void => {
    onPatch((document) => {
      const next = [...document.groups]
        .sort((a, b) => browseDaysOf(b) - browseDaysOf(a) || a.order - b.order || a.name.localeCompare(b.name));
      const orders = new Map(next.map((one, index) => [one.id, index]));
      return {
        groups: document.groups.map((one) => (orders.has(one.id) ? { ...one, order: orders.get(one.id)! } : one)),
      };
    });
    setSortMode('auto');
  };

  const update = (groupId: string, patch: Partial<WatchlistGroup>): void => {
    onPatch((document) => ({
      groups: document.groups.map((one) => (one.id === groupId ? { ...one, ...patch } : one)),
    }));
  };

  const startEdit = (group: WatchlistGroup): void => {
    setEditing(group.id);
    setDescriptionDraft(group.description ?? '');
  };

  const saveEdit = (group: WatchlistGroup): void => {
    update(group.id, { description: clampWords(descriptionDraft) || undefined });
    setEditing(null);
  };

  const confirmDelete = (group: WatchlistGroup): void => {
    onPatch((document) => {
      const ids = groupIdsOf(group.id, document.groups);
      return {
        groups: document.groups.filter((one) => !ids.has(one.id)),
        items: document.items.filter((one) => !ids.has(one.groupId)),
      };
    });
    setDeleteId(null);
    props.onDeleted?.(group.id);
  };

  const shareMarkdown = async (group: WatchlistGroup): Promise<void> => {
    const ok = await copyText(markdownOf(group, groups, items, allQuotes, t, locale, now));
    onNotify(ok ? t('group.copied') : t('group.copyFailed'));
    setShareId(null);
  };

  const imageGroup = imageId === null ? undefined : groups.find((one) => one.id === imageId);
  const ordered = [...groups].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

  return createPortal(
    <div className="dsh-invest-watchlist-manager-backdrop" role="presentation">
      <div className="dsh-invest-watchlist-manager" role="dialog" aria-modal="true" aria-label={t('group.manageTitle')} data-testid="group-manager">
        <div className="dsh-invest-watchlist-manager-head">
          <div>
            <h2>{t('group.manageTitle')}</h2>
            <p>{t('group.manageSubtitle', { n: groups.length, m: items.length })}</p>
          </div>
          <button ref={closeRef} type="button" className="dsh-invest-watchlist-icon-button" data-testid="group-manager-close" onClick={onClose} aria-label={t('group.close')} title={t('group.close')}>
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        <div className="dsh-invest-watchlist-manager-tools">
          <button type="button" className={`dsh-invest-watchlist-manager-sort${sortMode === 'manual' ? ' is-active' : ''}`} onClick={() => setSortMode('manual')}>
            <SlidersHorizontal size={14} aria-hidden="true" />{t('group.sortManual')}
          </button>
          <button type="button" className={`dsh-invest-watchlist-manager-sort${sortMode === 'auto' ? ' is-active' : ''}`} onClick={autoSort} title={t('group.sortAutoHint')}>
            <ArrowDown size={14} aria-hidden="true" />{t('group.sortAuto')}
          </button>
        </div>
        <div className="dsh-invest-watchlist-manager-list">
          {ordered.length === 0 ? <div className="dsh-invest-watchlist-detail-empty">{t('group.empty')}</div> : null}
          {ordered.map((group) => {
            const days = browseDaysOf(group);
            const today = todayViewsOf(group, now);
            const change = groupChangeOf(group.id, groups, items, allQuotes);
            const siblings = siblingsOf(group);
            const at = siblings.findIndex((one) => one.id === group.id);
            const depth = group.parentId === null ? 0 : 1;
            return (
              <div className="dsh-invest-watchlist-manager-row" key={group.id} data-testid={`group-manager-row-${group.id}`} style={{ paddingLeft: 16 + depth * 18 }}>
                <div className="dsh-invest-watchlist-manager-main">
                  <div className="dsh-invest-watchlist-manager-title">
                    <span className="dsh-invest-watchlist-manager-dot" style={{ background: COLOR_HEX[group.color ?? 'accent'] }} />
                    <strong>{group.name}</strong>
                    {group.dynamic === undefined ? null : <span className="dsh-invest-watchlist-manager-tag">{t('group.dynamicTag')}</span>}
                    <span className={`dsh-invest-watchlist-manager-change ${change === undefined ? '' : change >= 0 ? 'is-up' : 'is-down'}`}>
                      {t('group.todayChange')} {change === undefined ? '—' : formatSigned(change, locale, '%')}
                    </span>
                  </div>
                  <div className="dsh-invest-watchlist-manager-meta">
                    <span>{t('group.views', { n: days })}</span>
                    <span>{t('group.todayViews', { n: today })}</span>
                    {group.description === undefined || group.description === ''
                      ? <span className="is-mute">{t('group.noDescription')}</span>
                      : <span className="dsh-invest-watchlist-manager-desc">{group.description}</span>}
                  </div>
                  {editing === group.id ? (
                    <div className="dsh-invest-watchlist-manager-edit">
                      <input
                        autoFocus
                        value={descriptionDraft}
                        placeholder={t('group.descriptionPlaceholder')}
                        aria-label={t('group.description')}
                        onChange={(event) => setDescriptionDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') saveEdit(group);
                          if (event.key === 'Escape') setEditing(null);
                        }}
                      />
                      <span>{t('group.words', { n: Math.min(60, descriptionDraft.split(/\s+/).filter(Boolean).length) })}</span>
                      <button type="button" className="dsh-invest-watchlist-manager-primary" onClick={() => saveEdit(group)}>{t('group.save')}</button>
                    </div>
                  ) : null}
                  <div className="dsh-invest-watchlist-manager-colors" aria-label={t('group.color')}>
                    {COLORS.map((color) => (
                      <button
                        key={color.id}
                        type="button"
                        className={`dsh-invest-watchlist-manager-color${(group.color ?? 'accent') === color.id ? ' is-active' : ''}`}
                        style={{ background: COLOR_HEX[color.id] }}
                        title={locale === 'en' ? color.en : color.zh}
                        aria-label={locale === 'en' ? color.en : color.zh}
                        onClick={() => update(group.id, { color: color.id })}
                      >
                        {(group.color ?? 'accent') === color.id ? <Check size={10} aria-hidden="true" /> : null}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="dsh-invest-watchlist-manager-actions">
                  {sortMode === 'manual' ? (
                    <>
                      <button type="button" className="dsh-invest-watchlist-icon-button" disabled={at <= 0} onClick={() => move(group, -1)} aria-label={t('group.moveUp')} title={t('group.moveUp')}><ArrowUp size={14} aria-hidden="true" /></button>
                      <button type="button" className="dsh-invest-watchlist-icon-button" disabled={at < 0 || at >= siblings.length - 1} onClick={() => move(group, 1)} aria-label={t('group.moveDown')} title={t('group.moveDown')}><ArrowDown size={14} aria-hidden="true" /></button>
                    </>
                  ) : null}
                  <button type="button" className="dsh-invest-watchlist-icon-button" onClick={() => (editing === group.id ? setEditing(null) : startEdit(group))} aria-label={t('group.description')} title={t('group.description')}><Pencil size={13} aria-hidden="true" /></button>
                  <div className="dsh-invest-watchlist-manager-share">
                    <button type="button" className="dsh-invest-watchlist-icon-button" data-share-trigger data-testid={`group-share-${group.id}`} aria-label={t('group.share')} title={t('group.share')} onClick={() => setShareId((current) => (current === group.id ? null : group.id))}><Share2 size={14} aria-hidden="true" /></button>
                    {shareId === group.id ? (
                      <div className="dsh-invest-watchlist-share-menu" role="menu">
                        <button type="button" role="menuitem" onClick={() => { void shareMarkdown(group); }}><Copy size={13} aria-hidden="true" />{t('group.copyMarkdown')}</button>
                        <button type="button" role="menuitem" onClick={() => { setShareId(null); setImageId(group.id); }}><ImageIcon size={13} aria-hidden="true" />{t('group.shareImage')}</button>
                      </div>
                    ) : null}
                  </div>
                  {deleteId === group.id ? (
                    <div className="dsh-invest-watchlist-manager-confirm">
                      <span>{t('group.deleteConfirm', { name: group.name, n: groupItemsOf(group.id, groups, items).length })}</span>
                      <button type="button" onClick={() => confirmDelete(group)}>{t('group.deleteAction')}</button>
                      <button type="button" onClick={() => setDeleteId(null)}>{t('group.cancel')}</button>
                    </div>
                  ) : (
                    <button type="button" className="dsh-invest-watchlist-icon-button is-danger" onClick={() => setDeleteId(group.id)} aria-label={t('group.delete')} title={t('group.delete')}><Trash2 size={14} aria-hidden="true" /></button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {imageGroup === undefined ? null : (
        <GroupShareImage
          group={imageGroup}
          groups={groups}
          items={items}
          quotes={allQuotes}
          t={t}
          locale={locale}
          now={now}
          onClose={() => setImageId(null)}
        />
      )}
    </div>,
    document.body,
  );
}
