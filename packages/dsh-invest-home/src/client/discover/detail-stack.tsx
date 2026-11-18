/**
 * 卡片详情的**栈顶**:发现 tab 内容区里显示的那一页。
 *
 * 详情不是一级导航页、也不是浮窗,而是发现 tab 里的一个 push/pop 栈 —— 点卡片 →
 * 同一内容区换成详情 → 返回回到原来的滚动位置,tab 条始终可见。因此这里只画栈顶,
 * 栈本身(保存滚动位置、焦点归还、openCardDetail 的解析顺序)归外壳
 * (`discover/shell.tsx`),这样详情组件换掉时栈的行为不会跟着换。
 *
 * 三条交互约定:
 *
 *  · **Esc 只关栈顶**:监听挂在 document 上,返回按钮与 Esc 走同一个 `close`;
 *    详情不是宿主 Modal,不复用 Modal 的 Esc 语义。
 *  · **push 后焦点进详情**:返回到第一个可操作元素,读屏器也随之知道内容换了。
 *  · **标题用 `aria-labelledby`**:region 的可读名就是卡片标题,不再另造文案。
 *
 * 详情组件自己负责 body(列表/排序/第二份 dataset),这里只给同一个
 * {@link HomeCardData} 视图与两个打开动作 —— 与卡片组件拿到的是同一套契约。
 *
 * @module dsh-invest-home/client/discover/detail-stack
 */

import {
  createElement,
  useEffect,
  useId,
  useRef,
  type ComponentType,
  type ReactElement,
} from 'react';
import type { HomeCardData, HomeCardView } from '../../shared/cards.ts';
import { DICT_EN } from '../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';

/**
 * 卡片详情组件收到的 props。
 *
 * `data` 与卡片组件看到的是同一条 dataset 视图(shell 在详情打开期间为它保持一份
 * demand);要第二条 dataset 时详情自己订:详情不是卡片,不该复用卡的参数。
 */
export interface HomeCardDetailProps {
  /** 这张卡在布局里的视图(name / description / dataset)。 */
  readonly card: HomeCardView;
  /** 宿主语言;缺省中文(与卡片组件一致)。 */
  readonly locale?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
  /** 与卡片同一个 dataset 视图;详情不该出现「卡片有数据、详情空白」。 */
  readonly data: HomeCardData;
  /** pop;Esc 与返回按钮都走它。 */
  close(): void;
  /** 打开标的详情(复用核心的详情面)。 */
  openInstrument(instrumentId: string, template?: string): void;
  /** 切到一级导航页。 */
  openPage(pageId: string): void;
}

/** 栈顶详情的 props。 */
export interface DetailStackProps {
  /** 栈顶卡片;标题与 `aria-labelledby` 都从它来。 */
  readonly card: HomeCardView;
  /** 详情组件;缺席时什么都不画(外壳也不会 push 一条没有组件的详情)。 */
  readonly detail?: ComponentType<HomeCardDetailProps>;
  readonly data: HomeCardData;
  readonly locale?: string;
  readonly sessionId?: string;
  readonly workspace?: string;
  /**
   * 发现 tab 是不是当前 tab。为假时详情仍挂载(切回来还在原详情),但**不监听**
   * Esc —— 否则在别的 tab 里按 Esc 会悄悄弹掉这里看不见的详情。
   */
  readonly active?: boolean;
  close(): void;
  openInstrument(instrumentId: string, template?: string): void;
  openPage(pageId: string): void;
}

/**
 * 是否英文界面。
 *
 * 与 `CardFrame` 的标题规则**逐字一致**(只认 `en`):标题是卡片外框画的,详情标题
 * 若用 `startsWith('en')`,在 `en-US` 这类区域标签下就会出现「英文详情标题 + 中文
 * 卡片标题」的撕裂。字典与标题共用这一个判断,不各自发明一套。
 * @param locale - 宿主语言。
 * @returns 英文时为 true。
 */
function isEnglish(locale: string | undefined): boolean {
  return locale === 'en';
}

/** 按语言取字典;缺语言时按中文(与卡片外框的缺省一致)。 */
function dictionaryFor(locale: string | undefined): Readonly<Record<DictKey, string>> {
  return isEnglish(locale) ? DICT_EN : DICT_ZH;
}

/** 卡片标题:按语言取双语名,缺语言时用中文名/ id。 */
function titleOf(card: HomeCardView, locale: string | undefined): string {
  const zh = card.name?.zh ?? card.id;
  const en = card.name?.en ?? zh;
  return isEnglish(locale) ? en : zh;
}

/**
 * 栈顶详情。
 * @param props - 栈顶卡片、详情组件、数据视图与打开动作。
 * @returns region;没有详情组件时为 null。
 */
export function DetailStack(props: DetailStackProps): ReactElement | null {
  const { card, detail: Detail, data, locale, sessionId, workspace, active, close, openInstrument, openPage } = props;
  const titleId = useId();
  const backRef = useRef<HTMLButtonElement | null>(null);
  const escEnabled = active !== false;

  // Esc 只关栈顶:详情卸载时监听一起拆掉,不会在关掉之后还吞掉宿主的 Escape。
  // 已经被别人处理过的事件(defaultPrevented,例如宿主 Modal)不再接;宿主还开着
  // 模态层(搜索/自定义首页)时,Escape 归那一层 —— 否则一次 Esc 会同时关掉两层。
  useEffect(() => {
    if (!escEnabled) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (event.key !== 'Escape' && event.key !== 'Esc') return;
      if (typeof document !== 'undefined' && document.querySelector('[aria-modal="true"]') !== null) return;
      close();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('keydown', onKeyDown); };
  }, [close, escEnabled]);

  // push 后焦点进详情。返回按钮是第一个控件,也是「退回卡片」的唯一出口。
  useEffect(() => { backRef.current?.focus(); }, []);

  if (Detail === undefined) return null;

  const t = (key: DictKey): string => dictionaryFor(locale)[key];

  return createElement('section', {
    className: 'dsh-invest-home-detail',
    role: 'region',
    'aria-labelledby': titleId,
    'data-card-id': card.id,
  },
  createElement('div', { className: 'dsh-invest-home-detail-head' },
    createElement('button', {
      ref: backRef,
      type: 'button',
      className: 'dsh-invest-home-detail-back',
      'aria-label': t('detail.back'),
      onClick: () => { close(); },
    },
    createElement('span', { 'aria-hidden': 'true' }, '←'),
    t('detail.back')),
    createElement('h2', { id: titleId, className: 'dsh-invest-home-detail-title' },
      titleOf(card, locale))),
  createElement('div', { className: 'dsh-invest-home-detail-body' },
    createElement(Detail, {
      card,
      data,
      close,
      openInstrument: (instrumentId: string, template?: string): void => {
        openInstrument(instrumentId, template);
      },
      openPage: (pageId: string): void => { openPage(pageId); },
      ...(locale === undefined ? {} : { locale }),
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(workspace === undefined ? {} : { workspace }),
    })));
}
