/**
 * 行情湖「下载历史数据」页壳:标题、返回、只读提示与四个面板 tab。
 *
 * 它是投资策略 tab 正文里的**局部视图**,不是 shell 路由(策略 tab 只注册了
 * `page`,切路由就没有回到策略的入口)。面板内容由后续任务填进来,这一层只定
 * 页面的骨架、tab 语义与可断言的落点。
 *
 * @module dsh-invest/client/components/downloads/downloads-page
 */

import { ArrowLeft } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import type { DownloadsApi } from '../../downloads-api.ts';
import type { Translate } from '../../i18n.ts';

/** 四个面板;顺序就是 tab 的显示顺序。 */
const TABS = ['tasks', 'coverage', 'markets', 'storage'] as const;
/** 一个 tab 的 id。 */
type TabId = (typeof TABS)[number];

/** 下载页入参。 */
export interface DownloadsPageProps {
  readonly t: Translate;
  /**
   * 行情湖客户端;缺省由页面自己取的壳客户端提供。
   *
   * 壳阶段还不读数据,但接缝先定下来:注入它是测试唯一能把假 API 送进来的方式。
   */
  readonly api?: DownloadsApi;
  readonly onBack: () => void;
}

/**
 * 下载历史数据页壳。
 * @param props - 见 {@link DownloadsPageProps}。
 * @returns 页面骨架。
 */
export function DownloadsPage({ t, onBack }: DownloadsPageProps): ReactElement {
  const [tab, setTab] = useState<TabId>('tasks');
  return (
    <section className="dsh-invest-downloads-page" data-testid="downloads-page" aria-label={t('downloads.title')}>
      <div className="dsh-invest-downloads-head">
        <button type="button" className="dsh-invest-downloads-back" data-action="back" onClick={onBack}>
          <ArrowLeft size={12} aria-hidden="true" />
          {t('downloads.back')}
        </button>
        <h2 className="dsh-invest-downloads-title">{t('downloads.title')}</h2>
      </div>
      {/*
        * 只读是写操作的禁用条件:黄条先常驻,等页面读到信封里的 `readOnly` 再
        * 决定画不画。文案本身必须可断言 —— 只靠颜色在测试里读不出来。
        */}
      <p className="dsh-invest-downloads-readonly" data-testid="downloads-readonly" role="status">
        {t('downloads.readonly')}
      </p>
      <div className="dsh-invest-downloads-tabs" role="tablist" aria-label={t('downloads.title')}>
        {TABS.map((one) => (
          <button
            key={one}
            type="button"
            role="tab"
            id={`downloads-tab-${one}`}
            className="dsh-invest-downloads-tab"
            data-action={`tab-${one}`}
            data-active={tab === one ? 'true' : undefined}
            aria-selected={tab === one}
            aria-controls={`downloads-panel-${one}`}
            onClick={() => { setTab(one); }}
          >
            {t(`downloads.tabs.${one}`)}
          </button>
        ))}
      </div>
      <div
        className="dsh-invest-downloads-panel"
        role="tabpanel"
        id={`downloads-panel-${tab}`}
        data-testid={`downloads-panel-${tab}`}
        aria-labelledby={`downloads-tab-${tab}`}
      >
        <p className="dsh-invest-downloads-placeholder">{t('downloads.panelEmpty')}</p>
      </div>
    </section>
  );
}
