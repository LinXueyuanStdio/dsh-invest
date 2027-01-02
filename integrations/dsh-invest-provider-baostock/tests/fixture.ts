import { crc32, deflateSync } from 'node:zlib';
import { expect, vi } from 'vitest';
import type { EgressPort } from 'dsh-invest';

const SEP = '\x01';
const basic = 'code,code_name,ipoDate,outDate,type,status';
export const stocks = [
  ['sh.600000', '浦发银行', '1999-11-10', '', '1', '1'],
  ['sz.000001', '平安银行', '1991-04-03', '', '1', '1'],
  ['sh.000001', '上证指数', '', '', '2', '1'],
  ['sh.600001', '邯郸钢铁', '1998-01-22', '2009-12-29', '1', '0'],
];

function packet(type: string, parts: string[]) {
  const body = Buffer.from(parts.join(SEP));
  const payload = ['96', '99', '9B', '9D'].includes(type) ? deflateSync(body) : body;
  const header = Buffer.from(['00.9.10', type, String(payload.length).padStart(10, '0')].join(SEP));
  return Buffer.concat([header, payload, Buffer.from(SEP + '123<![CDATA[]]>\n')]);
}

/** 验证完整出站帧，响应分割在包头、正文和尾标记内部。 */
export function fixture(
  data: (method: string, page: number, args: string[]) => string[][],
  blocked = false,
  columns = '',
  pagedReply?: { type: string; method?: string },
) {
  const checksums: number[] = [];
  const calls: string[][] = [];
  const close = vi.fn();
  const openTcp = vi.fn(async (host: string, port: number) => {
    expect([host, port]).toEqual(['public-api.baostock.com', 10030]);
    const chunks: Buffer[] = [];
    return {
      close,
      send(bytes: Uint8Array) {
        const frame = Buffer.from(bytes).toString();
        const request = frame.slice(0, frame.lastIndexOf(SEP));
        expect(frame).toBe(request + SEP + String(crc32(request)) + '\n');
        const [version, type, length] = request.slice(0, 21).split(SEP);
        expect(version).toBe('00.9.40');
        expect(Number(length)).toBe(request.length - 21);
        const parts = request.slice(21).split(SEP);
        const [method, user, page, size, ...args] = parts;
        checksums.push(crc32(request));
        calls.push(parts);
        let reply: Buffer;
        if (blocked) reply = packet('04', ['10001011', '访问受限']);
        else if (type === '00' || type === '02') {
          reply = packet(type === '00' ? '01' : '03', ['0', 'ok', method!, user!]);
        } else if (['98', '9A', '9C'].includes(type!)) {
          expect(parts).toHaveLength(3);
          const records = data(method!, 1, [page!]);
          reply = packet(type === '98' ? '99' : type === '9A' ? '9B' : '9D', [
            '0', 'ok', method!, user!, JSON.stringify({ record: records }), columns,
          ]);
        } else {
          const records = data(method!, Number(page), args);
          const tail = type === '45' ? [...args, basic]
            : type === '33' ? [...args, 'calendar_date,is_trading_day']
            : type === '95' ? args : [...args, columns];
          reply = packet(pagedReply?.type ?? String(Number(type) + 1), [
            '0', 'ok', pagedReply?.method ?? method!, user!, page!, size!, JSON.stringify({ record: records }), ...tail,
          ]);
        }
        chunks.push(reply.subarray(0, 7), reply.subarray(7, 24), reply.subarray(24, -5), reply.subarray(-5));
      },
      async receive() {
        const chunk = chunks.shift();
        if (!chunk) throw new Error('unexpected read');
        return chunk;
      },
    };
  });
  const port: EgressPort = { fetchJson: async () => { throw new Error('unexpected HTTP'); }, openTcp };
  return { port, openTcp, close, calls, checksums };
}
