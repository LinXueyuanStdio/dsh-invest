import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { createTicketDraft, createTicketModel, translatorFor } from '../src/index.ts';
import { Ticket } from '../src/Ticket.tsx';
import { actionView } from './helpers.ts';

/*
 * 一张票的中英文各渲染一次。业务数据（标的 0700.HK、数量）不在断言范围，
 * 只钉界面装饰词与 aria-label。
 */
it('renders the ticket in English when the translator says so', () => {
  const model = createTicketModel(actionView({ kind: 'ashare', pluginId: 'eastmoney', capabilities: { instruments: [{ symbol: '600519.SH' }] } }));
  const en = renderToStaticMarkup(
    <Ticket t={translatorFor('en')} model={model} draft={createTicketDraft(model)} onChange={() => {}} onSubmit={() => {}} />,
  );
  expect(en).toContain('Order type');
  expect(en).toContain('Order quantity');
  expect(en).toContain('Take profit / stop loss');
  expect(en).toContain('A-shares');
  expect(en).not.toContain('订单类型');

  const zh = renderToStaticMarkup(
    <Ticket t={translatorFor('zh')} model={model} draft={createTicketDraft(model)} onChange={() => {}} onSubmit={() => {}} />,
  );
  expect(zh).toContain('订单类型');
  expect(zh).toContain('A 股');
  expect(zh).not.toContain('Order type');
});
