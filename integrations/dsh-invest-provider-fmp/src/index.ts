/**
 * 宿主半入口:把 Financial Modeling Prep 的美股行情注册进核心的微内核。
 *
 * 三个面:
 *  · `investSources`    —— 美股 EOD venue(图表 / 自选 / 标的目录)
 *  · `investLakeVenues` —— 日线历史采集驱动
 *  · `investDetails`    —— 标的详情的简况 / 资讯(美股)
 *
 * 本模块**不** value-import 核心,也不被核心 import —— 两侧只共享类型契约。
 * 核心不认识 FMP;缺了这个包,图表里就没有 `FMP.HOST`,湖里也没有 `fmp/stock`,
 * 详情面板的美股简况/资讯会显示 `not-covered`。
 *
 * 与其它 provider 的唯一差别是**需要 API Key**:配置里给一个明文 `apiKey`(逃生口)
 * 或一个引用名 `apiKeyEnv`(默认 `FMP_API_KEY`),值由宿主凭据域/启动环境持有。
 * 解析发生在**每次请求**,所以在线改引用名不需要重启;Key 本身不进 URL、不进日志。
 *
 * @module dsh-invest-provider-fmp
 */

import type { InvestHostCtx } from 'dsh-invest';
import { readConfig, type ConfigInput } from './config.ts';
import { createFmpAuth, type FmpCredentialOptions } from './host/auth.ts';
import { fmpDetailProvider } from './host/detail.ts';
import { createFmpDriver } from './host/lake.ts';
import { LOG_PREFIX, PLUGIN_NAME } from './shared/descriptor.ts';
import { fmpManifests } from './shared/manifest.ts';
import { registerAll, type CtxLike } from './shared/register.ts';

export { Config, readConfig } from './config.ts';
export type { ConfigInput, FmpConfig } from './config.ts';

/** 插件名(宿主 loader 诊断用)。 */
export const name = PLUGIN_NAME;

/** 行情源静态注入注册面；湖/详情仍各自动态注入、缺席只告警。 */
export const inject = ['invest'];

/**
 * 从宿主 context 里取凭据缝。
 *
 * 每次解析现取(`ctx.get`),服务晚到也不会把「已经配好的 Key」变成永远读不到;
 * 缝不存在时解析器退到启动环境。
 * @param ctx - 宿主 context。
 * @returns `ctx.credentials`(没有就是 undefined)。
 */
function credentialsOf(ctx: CtxLike): unknown {
  return typeof ctx.get === 'function' ? ctx.get('credentials') : undefined;
}

/**
 * 插件入口。
 *
 * 两个面各自动态注入、各自告警:任何一个服务缺席都不该把宿主启动链拖下去。
 * @param ctx - 宿主插件 context。
 * @param config - loader 行 `config:`(三个字段都是 volatile)。
 */
export function apply(ctx: InvestHostCtx & CtxLike, config?: ConfigInput): void {
  /** 每次请求重新读:`apiKey` / `apiKeyEnv` / `intraday` 都是可以在线改的。 */
  const options = (): FmpCredentialOptions => readConfig(config);

  const auth = createFmpAuth({
    options,
    credentials: () => credentialsOf(ctx),
    environment: () => process.env,
  });

  const initial = readConfig(config);
  // 只报「从哪来」,不报值:日志会被贴进 issue。
  console.info(
    `${LOG_PREFIX} 数据源 fmp 已注册(Key 来源:${initial.literalApiKey === undefined
      ? `凭据/环境 ${initial.credentialRef === '' ? '(未配置)' : initial.credentialRef}`
      : '配置明文 apiKey'};盘中取数:${initial.intraday ? '开' : '关(周期表仍是全集,请求时本地拒绝)'})`,
  );

  // 行情源：一份 manifest；凭据与 intraday 由闭包持有（改配置不需重注册）。
  ctx.effect(() => ctx.invest.provideVenues(fmpManifests({
    auth,
    intraday: () => readConfig(config).intraday,
  })), 'fmp:venues');

  registerAll(ctx, {
    lakeDrivers: [(http) => createFmpDriver(http, { auth })],
    details: [fmpDetailProvider({ auth })],
  });
}
