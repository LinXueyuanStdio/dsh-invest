/**
 * 标准 tablist + 面板。
 *
 * 交互、焦点与 ARIA 全部交给 Ark UI 的 Tabs 状态机；这个组件只负责三件事：
 * 把数据驱动成 trigger/content、把视觉变体收成一个 prop、把窄容器下的
 * 触控高度与横向滚动写进共享样式。
 *
 * 不按宽度分支渲染：桌面与手机是同一份 DOM，由具名容器查询改尺寸。
 *
 * @module dsh-invest-ui-primitives/tabs
 */

import { useId, type ReactElement, type ReactNode } from 'react';
import { Tabs as ArkTabs } from '@ark-ui/react/tabs';
import { clsx } from 'clsx';
import { useUiPrimitivesStyles } from './use-styles.ts';

/** 一个页签。 */
export interface TabItem {
  readonly value: string;
  readonly label: ReactNode;
  readonly content: ReactNode;
  readonly disabled?: boolean;
}

/** 页签组。 */
export type TabsVariant = 'line' | 'segmented';

/** tablist 的入参。 */
export interface TabsProps {
  readonly items: readonly TabItem[];
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  /** 无障碍名字，例如「行情分类」。 */
  readonly label: string;
  readonly variant?: TabsVariant;
  readonly orientation?: 'horizontal' | 'vertical';
  /** 首次激活才挂载面板；默认开，长面板不必在打开页签时就跑。 */
  readonly lazyMount?: boolean;
  readonly unmountOnExit?: boolean;
  readonly className?: string;
}

/**
 * tablist + 面板。
 * @param props - 见 {@link TabsProps}。
 * @returns 页签组。
 */
export function Tabs({
  items,
  value,
  onValueChange,
  label,
  variant = 'line',
  orientation = 'horizontal',
  lazyMount = true,
  unmountOnExit = false,
  className,
}: TabsProps): ReactElement {
  useUiPrimitivesStyles();
  const id = useId();
  return (
    <ArkTabs.Root
      id={id}
      className={clsx('dsh-invest-ui-tabs', className)}
      data-variant={variant}
      value={value}
      onValueChange={(details) => {
        if (typeof details.value === 'string' && details.value !== '') onValueChange(details.value);
      }}
      orientation={orientation}
      lazyMount={lazyMount}
      unmountOnExit={unmountOnExit}
    >
      <ArkTabs.List className="dsh-invest-ui-tabs-list" aria-label={label}>
        {items.map((item) => (
          <ArkTabs.Trigger
            key={item.value}
            value={item.value}
            className="dsh-invest-ui-tabs-trigger"
            disabled={item.disabled === true}
          >
            {item.label}
          </ArkTabs.Trigger>
        ))}
        <ArkTabs.Indicator className="dsh-invest-ui-tabs-indicator" />
      </ArkTabs.List>
      {items.map((item) => (
        <ArkTabs.Content key={item.value} value={item.value} className="dsh-invest-ui-tabs-content">
          {item.content}
        </ArkTabs.Content>
      ))}
    </ArkTabs.Root>
  );
}
