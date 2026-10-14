/**
 * 右侧栏 tab 的正文根:把环境能力组装进受错误边界保护的面板。
 *
 * 分成「tab 根」与「面板」两层的原因是**依赖方向**:面板只认识
 * {@link InvestPageProps} 那三个东西(翻译、双语读取、偏好),它完全不知道
 * 宿主服务长什么样。宿主契约的知情面因此收窄到这一个文件。
 * @module dsh-invest/client/components/invest-tab
 */

import type { ReactElement } from 'react';
import { NAMESPACE } from '../constants.ts';
import type { LocaleSource } from '../locale-source.ts';
import type { InvestSettingsStore } from '../settings.ts';
import { useInvestKit } from '../viewkit.ts';
import { InvestErrorBoundary } from './error-boundary.tsx';
import { InvestPage } from './invest-page.tsx';

/** tab 正文根的入参。 */
export interface InvestTabProps {
  /** 语言面持有者(语言服务可能晚到)。 */
  localeSource: LocaleSource;
  /** 偏好 store。 */
  settings: InvestSettingsStore;
}

/**
 * tab 正文根。
 * @param props - 见 {@link InvestTabProps}。
 * @returns 受保护的面板。
 */
export function InvestTab({ localeSource, settings }: InvestTabProps): ReactElement {
  const kit = useInvestKit(localeSource, NAMESPACE);
  return (
    <InvestErrorBoundary t={kit.t}>
      <InvestPage t={kit.t} text={kit.text} settings={settings} />
    </InvestErrorBoundary>
  );
}
