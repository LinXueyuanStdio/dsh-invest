import { describe, expect, it } from 'vitest';
import { mountPredictionLegend, renderPredictionLegend } from '../../../src/client/chart/prediction-legend.ts';

describe('predictionLegend', () => {
  it('列出每个 outcome 的概率并标出当前项', () => {
    const cell = document.createElement('div');
    document.body.append(cell);
    const root = mountPredictionLegend(cell);
    renderPredictionLegend(root, {
      venue: 'POLYMARKET',
      ticker: '561974.1',
      question: 'Will Vance win?',
      locale: 'en',
      outcomes: [
        { ticker: '561974.1', label: 'No', probability: 0.62, selected: true, color: '#f59e0b' },
        { ticker: '561974', label: 'Yes', probability: 0.38, selected: false, color: '#8b5cf6' },
      ],
    });
    expect(root.textContent).toContain('POLYMARKET · 561974.1');
    expect(root.textContent).toContain('No62%');
    expect(root.textContent).toContain('Yes38%');
    expect(root.querySelector('[aria-current="true"]')?.getAttribute('data-ticker')).toBe('561974.1');
    expect(root.getAttribute('role')).toBe('list');
    expect(root.getAttribute('aria-label')).toContain('Will Vance win?');
    expect(root.querySelector('[data-testid="prediction-legend-overlay"]')).not.toBeNull();
  });
});
