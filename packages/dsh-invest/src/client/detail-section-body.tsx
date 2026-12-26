/**
 * 标的详情三段内容的纯渲染器：资讯 / 公告 / 简况。
 *
 * 与壳无关：只认 `DetailSectionState` 与回调。旧的 Vela 面板与新的详情实例
 * 共用这一份，避免两套 loading/error/empty 文案漂移。
 *
 * @module dsh-invest/client/detail-section-body
 */

import { createElement, useEffect, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { BusinessChart, FinancialChart, ProfileArt, ShareBar, maxFee } from './detail-profile-visuals.tsx';
import type {
  DetailSection,
  ProfileDocument,
  ProfileLink,
  ProfileSection,
} from '../shared/detail.ts';
import { formatRelativeTime } from './detail-format.ts';
import {
  copy,
  newsOf,
  profileOf,
  type DetailSectionState,
} from './detail-model.ts';

/** 失败卡。 */
function ErrorBody(props: {
  readonly state: DetailSectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
}): ReactNode {
  return createElement('div', {
    className: 'dsh-invest-detail-state dsh-invest-detail-error',
    'data-testid': 'stock-detail-error',
    role: 'alert',
  },
  createElement('span', null, props.state.message ?? copy(props.locale, '读取失败。', 'Could not load.')),
  props.state.code === undefined ? null : createElement('span', { className: 'dsh-invest-detail-code' }, props.state.code),
  createElement('button', {
    type: 'button',
    className: 'dsh-invest-detail-retry',
    'data-testid': 'stock-detail-retry',
    onClick: props.onRetry,
  }, copy(props.locale, '重试', 'Retry')));
}

/** 新闻列表。 */
function NewsBody(props: {
  readonly state: DetailSectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
  readonly onMore: () => void;
}): ReactNode {
  const { state, locale, onRetry, onMore } = props;
  if (state.status === 'loading') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-loading' },
      copy(locale, '正在读取资讯…', 'Loading news…'));
  }
  if (state.status === 'empty') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      state.message ?? copy(locale, '暂无相关资讯。', 'No news yet.'));
  }
  if (state.status === 'error') return ErrorBody({ state, locale, onRetry });
  const feed = newsOf(state);
  if (feed === undefined) return null;
  return createElement('div', { className: 'dsh-invest-detail-news' },
    createElement('div', { className: 'dsh-invest-detail-news-list', 'data-testid': 'stock-detail-news-list' },
      ...feed.items.map((item) => {
        const external = item.url !== undefined && /^https?:\/\//i.test(item.url);
        const content = [
          createElement('div', { className: 'dsh-invest-detail-news-top', key: 'top' },
            createElement('span', { className: 'dsh-invest-detail-news-source' }, item.source),
            createElement('span', { className: 'dsh-invest-detail-news-time' }, formatRelativeTime(item.publishedAt))),
          createElement('span', { className: 'dsh-invest-detail-news-title', key: 't' }, item.title),
          item.summary === undefined ? null : createElement('span', { className: 'dsh-invest-detail-news-summary', key: 's' }, item.summary),
        ];
        return external
          ? createElement('a', {
            key: item.id,
            className: 'dsh-invest-detail-news-item',
            'data-testid': 'stock-detail-news-item',
            href: item.url,
            target: '_blank',
            rel: 'noopener noreferrer',
          }, ...content)
          : createElement('div', {
            key: item.id,
            className: 'dsh-invest-detail-news-item',
            'data-testid': 'stock-detail-news-item',
          }, ...content);
      })),
    state.nextCursor === undefined ? null : createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-more',
      'data-testid': 'stock-detail-news-more',
      onClick: onMore,
    }, copy(locale, '加载更多', 'Load more')));
}

/** 顶部数字带的标题、期间与 3–4 个关键数字。 */
interface ProfileFigures {
  readonly title: string;
  readonly period?: string;
  readonly items: readonly { readonly label: string; readonly value: string }[];
}

/**
 * 简况顶部的数字带：财务表优先（营收 / 归母净利 / ROE / 毛利率），
 * 没有财务时退到行情 facts（加密的 24h 行情、ETF 的规模）。
 *
 * 期间要与数字一起出现 —— 一串「1504.20亿」不写清是三季报还是年报，
 * 读者会把它当成最新一期而不知道口径。
 * @param sections - 简况各段。
 * @param selected - 选中的报告期行号。
 * @returns 数字带；没有可用的数字时 undefined。
 */
function profileFigures(sections: readonly ProfileSection[], selected: number): ProfileFigures | undefined {
  const financials = sections.find((one) => one.id === 'financials');
  if (financials?.kind === 'table' && financials.rows.length > 0) {
    const row = financials.rows[selected] ?? financials.rows[0]!;
    const pick = (index: number): { label: string; value: string } | undefined => {
      const label = financials.columns[index];
      const value = row[index];
      return label === undefined || value === undefined ? undefined : { label, value };
    };
    const items = [pick(1), pick(3), pick(7), pick(8)].filter((one): one is { label: string; value: string } => one !== undefined);
    if (items.length >= 2) {
      return {
        title: financials.title,
        ...(row[0] === undefined ? {} : { period: row[0] }),
        items,
      };
    }
  }
  const market = sections.find((one) => one.id === 'asset-market' || one.id === 'coin-market' || one.id === 'fund-size');
  if (market?.kind === 'facts') {
    const items = market.facts.filter((one) => one.value !== '—').slice(0, 4);
    const date = market.id === 'fund-size' ? items.find((one) => /^\d{4}-\d{2}-\d{2}$/.test(one.value)) : undefined;
    const metrics = items.filter((one) => one !== date);
    if (metrics.length > 0) return { title: market.title, period: date?.value, items: metrics };
  }
  return undefined;
}

/**
 * 简况的时间口径：中文用相对时间，英文自己拼一句话。
 *
 * 不复用 `formatRelativeTime` 的返回值：它写死中文（「3小时前」），
 * 英文界面里会突然冒出一段中文。
 * @param updatedAt - 数据源给的更新时间（epoch ms）。
 * @param locale - 插件语言。
 * @returns 可读的更新时间；缺失时 undefined。
 */
function updatedText(updatedAt: number | undefined, locale: 'zh' | 'en'): string | undefined {
  if (updatedAt === undefined || !Number.isFinite(updatedAt)) return undefined;
  if (locale === 'zh') return `更新于 ${formatRelativeTime(updatedAt)}`;
  const diff = Date.now() - updatedAt;
  if (diff < 60_000) return 'Updated just now';
  if (diff < 3_600_000) return `Updated ${Math.floor(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `Updated ${Math.floor(diff / 3_600_000)} h ago`;
  return `Updated ${new Date(updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

/** 一列是否该按数字右对齐：除首列外每一格都是数字 / 百分比 / 金额或 —。 */
function numericColumns(section: Extract<ProfileSection, { kind: 'table' }>): readonly boolean[] {
  return section.columns.map((_, index) => {
    if (index === 0) return false;
    const cells = section.rows
      .map((row) => row[index]?.trim())
      .filter((cell): cell is string => cell !== undefined && cell !== '');
    if (cells.length === 0) return false;
    return cells.every((cell) => cell === '—' || /^[-+]?\d[\d,.]*(?:%|亿|万|千|倍|元|股|手|份)?$/.test(cell));
  });
}

/** 摘要仍然要截断:视觉上有省略号,但装进 DOM 的应该是它真正显示的那一段。 */
function clipDigest(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 60 ? `${clean.slice(0, 60)}…` : clean;
}

/** 折叠时的一行摘要：让 15 段在展开前也能扫。 */
function sectionDigest(section: ProfileSection): string | undefined {
  if (section.kind === 'facts') {
    const fact = section.facts.find((one) => one.value !== '—' && one.value.trim() !== '');
    return fact === undefined ? undefined : clipDigest(fact.value);
  }
  if (section.kind === 'table') {
    const row = section.rows[0];
    if (row === undefined) return undefined;
    const cells = row.filter((cell) => cell !== '—' && cell.trim() !== '').slice(0, 2);
    return cells.length === 0 ? undefined : clipDigest(cells.join(' · '));
  }
  const text = clipDigest(section.text);
  return text === '' ? undefined : text;
}

type OpenProfileLink = (link: ProfileLink) => void;

/** 只把提供方可以定位的片段变成按钮，其他字符（包括行业层级分隔符）原样保留。 */
function linkedText(text: string, links: readonly ProfileLink[] | undefined, open?: OpenProfileLink): ReactNode {
  if (!open || !links?.length) return text;
  const parts: ReactNode[] = [];
  let from = 0;
  for (const link of links) {
    if (!link.text || !link.venue?.trim() || !link.ticker?.trim()) continue;
    const at = text.indexOf(link.text, from);
    if (at < 0) continue;
    parts.push(text.slice(from, at),
      <button key={at} className="dsh-invest-profile-link" type="button" onClick={() => open(link)}
        title={`${link.name} · ${link.ticker}`}>
        {link.text}<ChevronRight size={13} aria-hidden="true" />
      </button>);
    from = at + link.text.length;
  }
  return [...parts, text.slice(from)];
}

/** 只在展开时做列扫描、构造图形和表格。 */
function ProfileSectionBody({ section, onOpen }: {
  readonly section: ProfileSection;
  readonly onOpen?: OpenProfileLink;
}): ReactNode {
  if (section.kind === 'text') {
    return <div className="dsh-invest-detail-section-body"><p className="dsh-invest-detail-text">{section.text}</p></div>;
  }
  if (section.kind === 'facts') {
    const feeMax = maxFee(section);
    const dates = ['ipo', 'listing', 'fund-overview'].includes(section.id)
      ? section.facts.filter((fact) => /^\d{4}-\d{2}-\d{2}$/.test(fact.value) && !fact.links)
      : [];
    const milestones = dates.length === 2 && dates[0]!.value <= dates[1]!.value ? dates : [];
    return (
      <div className="dsh-invest-detail-section-body">
        {milestones.length > 0 && (
          <dl className="dsh-invest-profile-dates">
            {milestones.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd><time dateTime={fact.value}>{fact.value}</time></dd>
              </div>
            ))}
          </dl>
        )}
        <dl className="dsh-invest-detail-facts">
          {section.facts.filter((fact) => !milestones.includes(fact)).map((fact, index) => (
            <div className="dsh-invest-detail-fact" key={index}>
              <dt>{fact.label}</dt>
              <dd>
                {linkedText(fact.value, fact.links, onOpen)}
                {feeMax !== undefined && <ShareBar text={fact.value} max={feeMax} />}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    );
  }
  const numeric = numericColumns(section);
  return (
    <div className="dsh-invest-detail-section-body is-table">
      {section.id === 'business' && <BusinessChart section={section} />}
      <div className={`dsh-invest-detail-table-wrap${section.columns.length >= 5 ? ' is-wide' : ''}`}>
        <table className="dsh-invest-detail-table">
          <thead><tr>{section.columns.map((col, at) =>
            <th key={at} className={numeric[at] ? 'is-numeric' : undefined}>{col}</th>)}</tr></thead>
          <tbody>{section.rows.map((row, index) => {
            const link = section.rowLinks?.[index];
            return (
              <tr key={index}>{row.map((cell, at) => (
                <td key={at} className={numeric[at] ? 'is-numeric' : undefined}>
                  {at === 0 && link ? linkedText(cell, [link], onOpen) : cell}
                  {at === 1 && (section.id === 'outcomes' || section.id === 'pledge') && <ShareBar text={cell} />}
                </td>
              ))}</tr>
            );
          })}</tbody>
        </table>
      </div>
      {section.note && <p className="dsh-invest-detail-text">{section.note}</p>}
    </div>
  );
}

/** 一段简况。 */
function ProfileSectionView(props: {
  readonly section: ProfileSection;
  readonly onOpen?: OpenProfileLink;
  readonly open: boolean;
  readonly onToggle: () => void;
}): ReactNode {
  const { section, onOpen, open, onToggle } = props;
  const digest = open ? undefined : sectionDigest(section);
  return createElement('section', {
    className: 'dsh-invest-detail-section',
    'data-testid': `stock-detail-section-${section.id}`,
    'data-open': open ? '1' : '0',
  },
  createElement('button', {
    type: 'button',
    className: 'dsh-invest-detail-section-toggle',
    'data-testid': 'stock-detail-section-toggle',
    'aria-expanded': open ? 'true' : 'false',
    onClick: onToggle,
  },
  createElement('span', { className: 'dsh-invest-detail-section-caret', 'aria-hidden': 'true' }),
  createElement('span', { className: 'dsh-invest-detail-section-title' }, section.title),
  digest === undefined ? null : createElement('span', { className: 'dsh-invest-detail-section-digest' }, digest)),
  open ? createElement(ProfileSectionBody, { section, onOpen }) : null);
}

/** 简况。 */
function ProfileBody(props: {
  readonly state: DetailSectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
  readonly onOpen?: OpenProfileLink;
}): ReactNode {
  const { state, locale, onRetry } = props;
  if (state.status === 'loading') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-loading' },
      copy(locale, '正在读取简况…', 'Loading profile…'));
  }
  if (state.status === 'empty') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      state.message ?? copy(locale, '该标的暂无可展示的简况。', 'No profile for this instrument.'));
  }
  if (state.status === 'error') return ErrorBody({ state, locale, onRetry });
  const doc = profileOf(state);
  if (doc === undefined) return null;
  return createElement(ProfileDocumentView, { doc, locale, onRetry, onOpen: props.onOpen });
}

/** 简况文档（拆出来是因为折叠状态要跟着文档变）。 */
function ProfileDocumentView(props: {
  readonly doc: ProfileDocument;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
  readonly onOpen?: OpenProfileLink;
}): ReactNode {
  const { doc, locale, onRetry } = props;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(doc.sections.slice(0, 3).map((one) => one.id)));
  const [selected, setSelected] = useState(0);
  const allOpen = doc.sections.every((section) => open.has(section.id));
  useEffect(() => {
    setSelected(0);
    setOpen(new Set(doc.sections.slice(0, 3).map((one) => one.id)));
  }, [doc]);
  const toggle = (id: string): void => {
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleAll = (): void => {
    if (allOpen) setOpen(new Set());
    else setOpen(new Set(doc.sections.map((one) => one.id)));
  };
  const figures = profileFigures(doc.sections, selected);
  const financials = doc.sections.find((one) => one.id === 'financials');
  const overview = doc.sections.find((one) => one.id === 'overview');
  const subtitleLinks = overview?.kind === 'facts'
    ? overview.facts.find((fact) => fact.links && doc.subtitle?.endsWith(fact.value))?.links
    : undefined;
  const updated = updatedText(doc.updatedAt, locale);
  const count = copy(locale, `${doc.sections.length} 段`, `${doc.sections.length} sections`);
  return createElement('div', { className: 'dsh-invest-detail-profile', 'data-testid': 'stock-detail-profile' },
    createElement('div', { className: 'dsh-invest-detail-profile-head' },
      <div className="dsh-invest-detail-profile-meta">
        <div>
          <strong>{doc.title}</strong>
          {doc.subtitle && <span className="dsh-invest-detail-subtitle">{linkedText(doc.subtitle, subtitleLinks, props.onOpen)}</span>}
          {updated && <span className="dsh-invest-detail-profile-updated">{updated}</span>}
        </div>
        <ProfileArt sections={doc.sections} />
      </div>,
      figures === undefined
        ? null
        : createElement('div', { className: 'dsh-invest-detail-profile-figures' },
          createElement('div', { className: 'dsh-invest-detail-profile-figures-head' },
            createElement('span', { className: 'dsh-invest-detail-profile-figures-caption' }, figures.title),
            figures.period === undefined
              ? null
              : createElement('span', { className: 'dsh-invest-detail-profile-figures-period' }, figures.period)),
          createElement('div', { className: 'dsh-invest-detail-profile-kpis', 'data-testid': 'stock-detail-profile-kpis' },
            ...figures.items.map((one) => createElement('div', { className: 'dsh-invest-detail-profile-kpi', 'data-testid': 'stock-detail-profile-kpi', key: one.label },
              createElement('span', { className: 'dsh-invest-detail-profile-kpi-label' }, one.label),
              createElement('strong', { className: 'dsh-invest-detail-profile-kpi-value' }, one.value))))),
      financials?.kind === 'table' ? <FinancialChart section={financials} selected={selected} onSelect={setSelected} /> : null,
      createElement('div', { className: 'dsh-invest-detail-profile-tools' },
        createElement('span', { className: 'dsh-invest-detail-profile-count' }, count),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-detail-expand',
          'data-testid': 'stock-detail-expand-all',
          'aria-pressed': allOpen ? 'true' : 'false',
          onClick: toggleAll,
        }, allOpen ? copy(locale, '全部收起', 'Collapse all') : copy(locale, '全部展开', 'Expand all')))),
    ...doc.sections.map((section) => createElement(ProfileSectionView, {
      key: section.id,
      section,
      onOpen: props.onOpen,
      open: open.has(section.id),
      onToggle: () => { toggle(section.id); },
    })),
    ...(doc.warnings ?? []).map((warning, index) => createElement('div', {
      key: `warning-${index}`,
      className: 'dsh-invest-detail-warning',
      'data-testid': 'stock-detail-warning',
      role: 'status',
    },
    warning,
    createElement('button', {
      type: 'button',
      className: 'dsh-invest-detail-retry',
      'data-testid': 'stock-detail-retry',
      onClick: onRetry,
    }, copy(locale, '重试', 'Retry')))));
}

/** 内容区。 */
export function DetailSectionBody(props: {
  readonly tab: DetailSection;
  readonly state: DetailSectionState;
  readonly locale: 'zh' | 'en';
  readonly onRetry: () => void;
  readonly onOpen?: OpenProfileLink;
  readonly onMore: () => void;
}): ReactNode {
  // 公告与资讯同形状（`NewsFeed`），共用同一个渲染器；只有 section 不同。
  if (props.tab === 'news' || props.tab === 'announcements') return NewsBody(props);
  if (props.tab === 'profile') return ProfileBody(props);
  return null;
}
