/**
 * 右侧栏「dsh-invest」tab 的正文 —— 静态预览界面。
 *
 * 这一版**不读任何数据**(不发请求、不订阅状态),所以渲染是纯函数:
 *  · host 侧的 /dsh-invest/* 路由挂了/没注册,这里照样出完整界面;
 *  · 没有 loading / error 分支要维护,预览阶段不会因为后端未就绪而白屏。
 *
 * 结构与样式的分工:结构只依赖 `src/shared/stages.ts` 的阶段表,
 * 类名全部由 `styles.ts` 那份作用域化样式表负责(见那里的两条硬规矩)。
 * @module dsh-invest/client/invest-page
 */

import type { ReactElement } from 'react';
import { INVEST_IDENTITY, LIFECYCLE_STAGES } from '../shared/stages.ts';

/**
 * 投资全生命周期页面。
 * @returns 右侧栏面板内容。
 */
export function InvestPage(): ReactElement {
  return (
    <div className="dsh-invest-root">
      <header className="dsh-invest-header">
        <h2 className="dsh-invest-title">{INVEST_IDENTITY.tagline}</h2>
        <span className="dsh-invest-chip">{`v${INVEST_IDENTITY.version} · 静态数据`}</span>
      </header>

      <p className="dsh-invest-intro">
        一笔投资从线索到复盘要走完四个阶段。每个阶段都该有明确的产出物,
        也有它最容易犯的错 —— 缺了产出,流程会退化成仪式;忘了错误,同类亏损会重复发生。
      </p>

      <div className="dsh-invest-banner">
        <span className="dsh-invest-banner-dot" aria-hidden="true" />
        <span>
          四个阶段的模型已就绪;行情、持仓与交易记录尚未接入,
          所以下面的产出物与常见错误是这套流程的检查清单,不是你的账户数据。
        </span>
      </div>

      <ol className="dsh-invest-stages">
        {LIFECYCLE_STAGES.map((stage, index) => (
          <li className="dsh-invest-stage" key={stage.id}>
            <div className="dsh-invest-stage-head">
              <span className="dsh-invest-stage-index">{index + 1}</span>
              <span className="dsh-invest-stage-title">{stage.title}</span>
              <span className="dsh-invest-stage-slug">{stage.slug}</span>
            </div>
            <p className="dsh-invest-stage-question">{stage.question}</p>
            <div className="dsh-invest-row">
              <span className="dsh-invest-row-label">产出</span>
              {stage.artifacts.map((artifact) => (
                <span className="dsh-invest-tag" key={artifact}>{artifact}</span>
              ))}
            </div>
            <div className="dsh-invest-row">
              <span className="dsh-invest-row-label">常见错误</span>
              <ul className="dsh-invest-pitfalls">
                {stage.pitfalls.map((pitfall) => (
                  <li key={pitfall}>{pitfall}</li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ol>

      <p className="dsh-invest-footer">
        {INVEST_IDENTITY.name} · v{INVEST_IDENTITY.version} · 行情、持仓与交易记录尚未接入;
        后续在这里把它们接到这张阶段表上。
      </p>
    </div>
  );
}
