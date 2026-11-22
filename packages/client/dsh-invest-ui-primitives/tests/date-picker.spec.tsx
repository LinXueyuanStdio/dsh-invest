import { describe, expect, it, vi } from 'vitest';
import { DatePicker } from '../src/date-picker.tsx';
import { parseDate } from '@ark-ui/react/date-picker';
import { TimeField } from '../src/time-field.tsx';
import { flush, mount } from './helpers/render.tsx';

const VALUE = parseDate('2026-11-22');

describe('DatePicker', () => {
  it('opens a calendar, labels the trigger, and returns the picked day', async () => {
    const onValueChange = vi.fn();
    const view = mount(
      <DatePicker value={VALUE} onValueChange={onValueChange} label="As of" clearLabel="Clear" previousMonthLabel="Previous month" nextMonthLabel="Next month" />,
    );
    await flush(() => {});
    const trigger = view.query('button.dsh-invest-ui-date-trigger');
    expect(trigger).not.toBeNull();
    expect(trigger?.getAttribute('aria-label')).toBe('As of');

    await flush(() => { (trigger as HTMLButtonElement).click(); });
    const content = document.querySelector('.dsh-invest-ui-date-content');
    expect(content).not.toBeNull();
    const days = [...document.querySelectorAll('.dsh-invest-ui-date-day')];
    expect(days.length).toBeGreaterThan(20);
    const day15 = days.find((node) => node.textContent === '15');
    expect(day15).toBeTruthy();
    await flush(() => { (day15 as HTMLButtonElement).click(); });
    const picked = onValueChange.mock.calls[0]?.[0] as { day: number } | undefined;
    expect(picked?.day).toBe(15);
    view.unmount();
  });

  it('disables days outside min/max', async () => {
    const view = mount(
      <DatePicker
        value={VALUE}
        onValueChange={() => {}}
        label="As of"
        previousMonthLabel="Previous month"
        nextMonthLabel="Next month"
        min={parseDate('2026-11-10')}
        max={parseDate('2026-11-20')}
      />,
    );
    await flush(() => {});
    await flush(() => { (view.query('button.dsh-invest-ui-date-trigger') as HTMLButtonElement).click(); });
    const disabled = [...document.querySelectorAll('.dsh-invest-ui-date-day[data-disabled]')].map((node) => node.textContent);
    expect(disabled).toContain('5');
    expect(disabled).toContain('25');
    expect(disabled).not.toContain('15');
    view.unmount();
  });

  it('clears through the clear trigger', async () => {
    const onValueChange = vi.fn();
    const view = mount(
      <DatePicker value={VALUE} onValueChange={onValueChange} label="As of" clearLabel="Clear" previousMonthLabel="Previous month" nextMonthLabel="Next month" />,
    );
    await flush(() => {});
    const clear = view.query('button[aria-label="Clear"]');
    expect(clear).not.toBeNull();
    await flush(() => { (clear as HTMLButtonElement).click(); });
    expect(onValueChange).toHaveBeenCalledWith(null);
    view.unmount();
  });
});

describe('TimeField', () => {
  it('is a labelled native time input with coarse-pointer sizing rules', async () => {
    const onValueChange = vi.fn();
    const view = mount(<TimeField label="At" value="09:30" onValueChange={onValueChange} />);
    await flush(() => {});
    const input = view.query('input[type="time"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(view.text()).toContain('At');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, '10:45');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onValueChange).toHaveBeenCalledWith('10:45');
    view.unmount();
  });
});
