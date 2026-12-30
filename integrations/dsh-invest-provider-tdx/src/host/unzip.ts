/**
 * 盘后包的解压：只认 zip 的 store / deflate 两种方法，不引第三方依赖。
 *
 * 扫描尾部 EOCD 拿中心目录，再从每个条目的本地文件头算数据起点：本地头的
 * name/extra 长度可以和中心目录不同（尤其中央目录带 zip64 扩展字段时），所以
 * 数据偏移必须从本地头读，不能拿中心目录的字段硬算。
 *
 * 纯函数：入参字节，出参 `文件名 → 解压后字节`，不做任何 I/O。
 *
 * @module dsh-invest-provider-tdx/host/unzip
 */

import { inflateRawSync } from 'node:zlib';
import { TdxError } from './parse.ts';

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const EOCD = 0x06054b50;
const EOCD_BYTES = 22;

/** 中心目录一条的大小（不含变长的 name/extra/comment）。 */
const CENTRAL_FIXED = 46;

/** 本地文件头固定部分的大小。 */
const LOCAL_FIXED = 30;

/** 日包解压通常约 35 MiB，给市场扩容留余量，所有条目共用预算。 */
const MAX_UNPACKED_BYTES = 96 * 1024 * 1024;

/**
 * 解压一个 zip。
 * @param bytes - 完整 zip 字节。
 * @param maxBytes - 所有条目解压后合计字节上限。
 * @returns 文件名到内容的映射（顺序按中心目录）。
 * @throws TdxError `upstream-error` 当不是 zip、条目越界或压缩方法不支持。
 */
export function unzip(bytes: Uint8Array, maxBytes = MAX_UNPACKED_BYTES): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number): number => view.getUint16(at, true);
  const u32 = (at: number): number => view.getUint32(at, true);

  let eocd = -1;
  for (let at = bytes.byteLength - EOCD_BYTES; at >= 0 && at >= bytes.byteLength - EOCD_BYTES - 0xffff; at -= 1) {
    if (u32(at) === EOCD) {
      eocd = at;
      break;
    }
  }
  if (eocd < 0) throw new TdxError('upstream-error', '盘后包不是 zip：找不到 EOCD。');

  const count = u16(eocd + 10);
  let at = u32(eocd + 16);
  if (count === 0 || at + CENTRAL_FIXED > bytes.byteLength) {
    throw new TdxError('upstream-error', '盘后包是空 zip 或中心目录越界。');
  }

  const files = new Map<string, Uint8Array>();
  let remaining = maxBytes;
  for (let index = 0; index < count; index += 1) {
    if (at + CENTRAL_FIXED > bytes.byteLength || u32(at) !== CENTRAL_HEADER) {
      throw new TdxError('upstream-error', `盘后包中心目录第 ${index} 条损坏。`);
    }
    const method = u16(at + 10);
    const compressedSize = u32(at + 20);
    const size = u32(at + 24);
    if (size > remaining) throw new TdxError('upstream-error', '盘后包解压总量超出预算。');
    remaining -= size;
    const nameLength = u16(at + 28);
    const extraLength = u16(at + 30);
    const commentLength = u16(at + 32);
    const localAt = u32(at + 42);
    const name = new TextDecoder().decode(bytes.subarray(at + CENTRAL_FIXED, at + CENTRAL_FIXED + nameLength));

    if (localAt + LOCAL_FIXED > bytes.byteLength || u32(localAt) !== LOCAL_HEADER) {
      throw new TdxError('upstream-error', `盘后包 ${name} 的本地文件头损坏。`);
    }
    const dataAt = localAt + LOCAL_FIXED + u16(localAt + 26) + u16(localAt + 28);
    const end = dataAt + compressedSize;
    if (end > bytes.byteLength) {
      throw new TdxError('upstream-error', `盘后包 ${name} 的压缩数据越界。`);
    }
    const raw = bytes.subarray(dataAt, end);
    let data: Uint8Array;
    if (method === 0) {
      data = raw;
    } else if (method === 8) {
      try {
        // 声明值也可能偏小，解码器在实际输出超过声明时就停止。
        data = inflateRawSync(raw, { maxOutputLength: Math.max(1, size) });
      } catch {
        throw new TdxError('upstream-error', `盘后包 ${name} 解压失败或长度异常。`);
      }
    } else {
      throw new TdxError('upstream-error', `盘后包 ${name} 用了不支持的压缩方法 ${method}。`);
    }
    if (data.byteLength !== size) throw new TdxError('upstream-error', `盘后包 ${name} 的解压长度与目录不符。`);
    files.set(name, new Uint8Array(data));
    at += CENTRAL_FIXED + nameLength + extraLength + commentLength;
  }
  return files;
}
