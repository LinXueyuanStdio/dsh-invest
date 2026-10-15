/**
 * 服务层(host 半)。
 *
 * 目前只有行情读取的编排:选源 → 缓存 → 调用 → 校验回声 → 回填。
 * 它**不碰 IO**:provider 拿到的能力由更外层的端口实现给出(见
 * `docs/architecture/05-data.md` 的五层依赖只向下)。
 * @module dsh-invest/host/service
 */

export * from './market-data.ts';
