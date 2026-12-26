/** 数据中心静态入口。资讯切到首页标签，其他入口沿用行情页。 */
import type { ReactElement } from 'react';
import type { HomeCardProps } from 'dsh-invest-home/client/service';
import { DATA_CENTER_PAGE_ID } from '../../shared/datasets.ts';
import type { DictKey } from '../i18nZh.ts';
import { translator } from './common.tsx';

/** 一个入口:稳定 id(测试/埋点用)、名称与一行说明。 */
interface Entry {
  readonly id: string;
  readonly name: DictKey;
  readonly hint: DictKey;
}

/** 四个入口;顺序就是卡片里的阅读顺序。 */
const ENTRIES: readonly Entry[] = [
  { id: 'announcements', name: 'dc.announcements', hint: 'dc.announcementsHint' },
  { id: 'research', name: 'dc.research', hint: 'dc.researchHint' },
  { id: 'data', name: 'dc.data', hint: 'dc.dataHint' },
  { id: 'news', name: 'dc.news', hint: 'dc.newsHint' },
];

/** 四个入口的行内图标;手画 16px 线稿,不引第二个图标库。 */
function EntryIcon(props: { readonly id: string }): ReactElement {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (props.id) {
    case 'announcements':
      return (
        <svg {...common}>
          <path d="M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" />
          <path d="M14 3.5V8h4M8.5 12h7M8.5 15.5h5" />
        </svg>
      );
    case 'research':
      return (
        <svg {...common}>
          <path d="M4 5.5h16v13H4z" />
          <path d="M8 9h8M8 12.5h8M8 16h4" />
        </svg>
      );
    case 'data':
      return (
        <svg {...common}>
          <path d="M4 20V10M9.3 20V5M14.7 20v-8M20 20V8" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M4 6.5h13v12H4z" />
          <path d="M17 9h2.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H17M7.5 10h6M7.5 13h4" />
        </svg>
      );
  }
}

/**
 * 卡片 body。数据视图恒为 `static`(宿主不订阅 dataset),所以不画五态。
 * @param props - 首页卡片 props;使用首页的标签和页面导航。
 * @returns 静态入口卡。
 */
export function DataCenterCard(props: HomeCardProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-card dsh-invest-eastmoney-dc" data-eastmoney-card="data-center">
      <div className="dsh-invest-eastmoney-dc-caption">
        <span className="dsh-invest-eastmoney-dc-caption-title">{t('dc.caption')}</span>
        <span className="dsh-invest-eastmoney-dc-caption-hint" title={t('dc.captionHint')}>{t('dc.captionHint')}</span>
      </div>
      <div className="dsh-invest-eastmoney-dc-list">
        {ENTRIES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="dsh-invest-eastmoney-dc-row"
            data-card-interactive="true"
            data-data-center-entry={entry.id}
            onClick={() => {
              if (entry.id === 'news' && props.openTab) props.openTab('news');
              else props.openPage(DATA_CENTER_PAGE_ID);
            }}
          >
            <span className="dsh-invest-eastmoney-dc-icon" aria-hidden="true">
              <EntryIcon id={entry.id} />
            </span>
            <span className="dsh-invest-eastmoney-dc-main">
              <span className="dsh-invest-eastmoney-dc-name">{t(entry.name)}</span>
              <span className="dsh-invest-eastmoney-dc-hint" title={t(entry.hint)}>{t(entry.hint)}</span>
            </span>
            <span className="dsh-invest-eastmoney-dc-arrow" aria-hidden="true">↗</span>
          </button>
        ))}
      </div>
      <p className="dsh-invest-eastmoney-dc-note" data-data-center-note="true">{t('dc.note')}</p>
    </div>
  );
}
