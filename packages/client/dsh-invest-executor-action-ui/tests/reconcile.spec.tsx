import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ReconcileThread } from '../src/ReconcileThread.tsx';
import { reconcile } from './helpers.ts';

it('keeps the original diff after it resolves', () => {
  const html = renderToStaticMarkup(<ReconcileThread view={reconcile({ status: 'resolved', resolvedBy: 'agent', source: 'reconciled' })} />);
  expect(html).toContain('已恢复');
  expect(html).toContain('position.0700.HK');
  expect(html).toContain('本地');
  expect(html).toContain('交易所');
  expect(html).toContain('处理人 agent');
});

it('labels an external diff and never hides an unresolved one', () => {
  const drift = renderToStaticMarkup(<ReconcileThread view={reconcile()} />);
  expect(drift).toContain('发现差异');
  expect(drift).toContain('外部成交');
  expect(renderToStaticMarkup(<ReconcileThread view={reconcile({ status: 'failed', diff: [] })} />)).toContain('无差异');
});
