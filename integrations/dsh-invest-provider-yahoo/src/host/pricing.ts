import { Buffer } from 'node:buffer';
import type { StreamTicker } from 'dsh-invest';
import { record } from './parse.ts';

/** Yahoo PricingData 的基础行情字段。字段定义见 yfinance/yfinance/pricing.proto。
 * 只读需要的 wire 类型，未知字段按长度跳过。截断或溢出的帧整条丢弃。 */
function decode(bytes: Buffer) {
  let offset = 0;
  const varint = () => {
    let value = 0;
    for (let shift = 0; shift < 64; shift += 7) {
      const byte = bytes.readUInt8(offset++);
      if (shift === 63 && byte > 1) throw new RangeError('varint overflow');
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new RangeError('unterminated varint');
  };
  const fields = new Map<number, number>();
  let symbol = '';
  while (offset < bytes.length) {
    const tag = varint();
    if (tag < 8 || tag > 0xffffffff) return;
    const field = tag >>> 3;
    switch (tag & 7) {
      case 0: {
        const raw = varint();
        if (field === 7) fields.set(field, raw);
        if ((field === 3 || field === 9) && Number.isSafeInteger(raw)) {
          // sint64 使用 ZigZag，时间戳不能按 32 位位运算解码。
          fields.set(field, raw % 2 ? -(raw + 1) / 2 : raw / 2);
        }
        break;
      }
      case 1: offset += 8; break;
      case 2: {
        const size = varint();
        if (size > bytes.length - offset) return;
        if (field === 1) symbol = bytes.toString('utf8', offset, offset + size);
        offset += size;
        break;
      }
      case 5: {
        const value = bytes.readFloatLE(offset);
        offset += 4;
        if (Number.isFinite(value)) fields.set(field, value);
        break;
      }
      default: return;
    }
  }
  const last = fields.get(2);
  const timestamp = fields.get(3);
  if (offset !== bytes.length || !symbol || last === undefined || last <= 0
    || timestamp === undefined || timestamp < 1e12 || timestamp >= 1e13) return;
  const ticker: StreamTicker = {
    last, timestamp, changePct: fields.get(8), baseVolume: fields.get(9),
    high: fields.get(10), low: fields.get(11), open: fields.get(15), prevClose: fields.get(16),
    bid: fields.get(23), ask: fields.get(25),
  };
  return { symbol, ticker, marketHours: fields.get(7) ?? 0 };
}

export function pricingOf(data: string) {
  if (data.length > 65536) return;
  try {
    const envelope: unknown = JSON.parse(data);
    if (!record(envelope) || envelope.type !== 'pricing' || typeof envelope.message !== 'string') return;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.message)) return;
    return decode(Buffer.from(envelope.message, 'base64'));
  } catch {
    return;
  }
}
