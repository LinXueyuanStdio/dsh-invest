import { describe, expect, test } from 'vitest';
import { csvField, rangeSince, type RangeId } from '../../src/client/components/table-kit.ts';

describe('rangeSince / csvField', () => {
  test('a known range subtracts its days and an unknown one means no lower bound', () => {
    const now = Date.UTC(2026, 9, 20);
    expect(rangeSince('7d', now)).toBe(now - 7 * 24 * 60 * 60 * 1000);
    expect(rangeSince('30d', now)).toBe(now - 30 * 24 * 60 * 60 * 1000);
    expect(rangeSince('all', now)).toBe(0);
    // 类型外传来的 id(旧文档/拼错)退回「不限」,不抛错。
    expect(rangeSince('bogus' as RangeId, now)).toBe(0);
  });

  test('csvField only quotes what needs quoting', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('two\nlines')).toBe('"two\nlines"');
  });
});
