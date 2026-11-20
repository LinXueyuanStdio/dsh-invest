/**
 * 尚未覆盖的分类页：加密货币 / ETF / 可转债。
 *
 * 它**不订阅任何 dataset**：没有数据源时订阅只会得到一条空帧或错误，然后把
 * 「这里本来就没有」伪装成「这次取失败了」。这里只回答三件事：这是什么分类、
 * 为什么现在是空的、要装哪个插件。
 *
 * @module dsh-invest-market/client/tabs/placeholder-tab
 */

import type { ReactNode } from 'react';
import type { MarketTabProps } from '../types.ts';
import { useLocale, useReportDataTime } from '../components/modules/shared.tsx';

/**
 * 缺口分类页。
 * @param props - 语言面、分类注册表与引导入口。
 * @returns 页面内容。
 */
export function PlaceholderTab(props: MarketTabProps): ReactNode {
  const { t } = useLocale(props.localeSource);
  const meta = props.categories.find((one) => one.id === props.activeId);
  // 没有订阅：页头的「更新于」应当是「等待数据」，而不是一个好几年不会变的时间。
  useReportDataTime([], props.onDataTime);

  return (
    <div className="dsh-invest-market-page">
      <section className="dsh-invest-market-placeholder" role="status">
        <h2 className="dsh-invest-market-placeholder-title">{t('category.placeholder.title')}</h2>
        <p className="dsh-invest-market-placeholder-body">
          {meta === undefined ? t('category.placeholder.body') : t(meta.summaryKey)}
        </p>
        <section className="dsh-invest-market-provider-note" aria-label={t('category.provider.title')}>
          <h3 className="dsh-invest-market-provider-note-title">{t('category.provider.title')}</h3>
          <p className="dsh-invest-market-provider-note-body">
            {meta?.providerKey === undefined ? t('category.placeholder.body') : t(meta.providerKey)}
          </p>
        </section>
        {props.onRestartGuide === undefined ? null : (
          <button
            type="button"
            className="dsh-invest-market-empty-card-action"
            onClick={props.onRestartGuide}
          >
            {t('emptyCard.action')}
          </button>
        )}
      </section>
    </div>
  );
}
