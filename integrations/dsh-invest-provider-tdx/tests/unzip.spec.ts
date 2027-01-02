import { describe, expect, it } from 'vitest';
import { unzip } from '../src/host/unzip.ts';
import { TdxError } from '../src/host/parse.ts';
import { gbk, makeZip } from './fixtures.ts';

const encoder = new TextEncoder();

/** 跑一次并取错误码；没抛错返回 undefined。 */
function codeOf(run: () => void): string | undefined {
  try {
    run();
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

describe('解压', () => {
  it('deflate 条目解开后字节与原文一致', () => {
    const files = unzip(makeZip([
      { name: 'sh261204.cod', data: encoder.encode('hello') },
      { name: 'sz261204.md1', data: gbk('贵州茅台') },
    ]));
    expect([...files.keys()]).toEqual(['sh261204.cod', 'sz261204.md1']);
    expect(new TextDecoder().decode(files.get('sh261204.cod'))).toBe('hello');
    expect(files.get('sz261204.md1')).toEqual(gbk('贵州茅台'));
  });

  it('store（method 0）条目也能解', () => {
    const files = unzip(makeZip([{ name: 'bj261204.cod', data: encoder.encode('stored'), method: 0 }]));
    expect(new TextDecoder().decode(files.get('bj261204.cod'))).toBe('stored');
  });

  it('不是 zip：upstream-error', () => {
    expect(() => unzip(encoder.encode('not a zip at all'))).toThrow(TdxError);
    expect(() => unzip(encoder.encode('not a zip at all'))).toThrow(/EOCD/);
    expect(codeOf(() => unzip(encoder.encode('not a zip at all')))).toBe('upstream-error');
  });

  it('空 zip：upstream-error', () => {
    expect(codeOf(() => unzip(makeZip([])))).toBe('upstream-error');
  });

  it('限制整包解压量，并校验压缩条目实际长度', () => {
    const zip = makeZip([
      { name: 'a', data: encoder.encode('12345'), method: 0 },
      { name: 'b', data: encoder.encode('67890') },
    ]);
    expect(unzip(zip, 10).size).toBe(2);
    expect(codeOf(() => unzip(zip, 9))).toBe('upstream-error');
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const directory = view.getUint32(zip.length - 22 + 16, true);
    const second = directory + 46 + 1;
    view.setUint32(second + 24, 4, true);
    expect(codeOf(() => unzip(zip))).toBe('upstream-error');
    view.setUint32(second + 24, 6, true);
    expect(codeOf(() => unzip(zip))).toBe('upstream-error');
  });
});
