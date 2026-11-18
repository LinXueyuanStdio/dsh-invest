/**
 * 数据中心卡(静态入口)。
 *
 * 首页 seed 里它是唯一**没有 dataset** 的卡:卡片 body 不订阅、不渲染任何行情,
 * 只画公告 / 研报 / 数据 / 资讯四个入口。每个入口与整卡标题都切到同一个一级页
 * (`DATA_CENTER_PAGE_ID`),所以这里没有行内标的动作,也不注册详情组件。
 *
 * 行情页并没有公告/研报分区(它只有全球/指数/脉搏/排行/热点/资讯),所以卡片底部
 * 必须写明入口去哪、公告与研报实际在哪 —— 否则那两行 hint 会承诺一个不存在的分区。
 *
 * 入口是原生 `button` 并标 `[data-card-interactive]`:首页外框的整卡点击必须给它们
 * 让路,否则一次点击会既切页又叠一层详情意图。
 *
 * @module dsh-invest-provider-eastmoney/client/cards/data-center
 */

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

/**
 * 卡片 body。数据视图恒为 `static`(宿主不订阅 dataset),所以不画五态。
 * @param props - 首页卡片 props;只用到语言与 `openPage`。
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
            onClick={() => { props.openPage(DATA_CENTER_PAGE_ID); }}
          >
            <span className="dsh-invest-eastmoney-dc-main">
              <span className="dsh-invest-eastmoney-dc-name">{t(entry.name)}</span>
              <span className="dsh-invest-eastmoney-dc-hint" title={t(entry.hint)}>{t(entry.hint)}</span>
            </span>
            <span className="dsh-invest-eastmoney-dc-arrow" aria-hidden="true">→</span>
          </button>
        ))}
      </div>
      <p className="dsh-invest-eastmoney-dc-note" data-data-center-note="true">{t('dc.note')}</p>
    </div>
  );
}
