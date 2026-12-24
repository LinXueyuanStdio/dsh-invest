import type { InvestHostCtx } from 'dsh-invest';
import { createTwelveAuth } from './host/auth.ts';
import { createProviderConfig } from './host/provider-config.ts';
import { createTokenGate } from './host/gate.ts';
import { GATE_LIMIT, GATE_WAIT_MS, GATE_WINDOW_MS, PLUGIN_NAME } from './shared/descriptor.ts';
import { twelveManifests } from './shared/manifest.ts';

export const name = PLUGIN_NAME;
export const inject = ['invest'];

/** 免费 Basic 8 credits/分钟；翻页也要排队。 */
const gate = createTokenGate({
  limit: GATE_LIMIT,
  windowMs: GATE_WINDOW_MS,
  waitMs: GATE_WAIT_MS,
  now: () => Date.now(),
});

export function apply(ctx: InvestHostCtx): void {
  const auth = createTwelveAuth({
    environment: () => process.env,
    credentials: () => ctx.invest.credentials,
  });
  ctx.effect(
    () => ctx.invest.provideVenues(twelveManifests({ auth, gate }).map((manifest) => ({ ...manifest, plugin: PLUGIN_NAME }))),
    'twelvedata:venues',
  );
  if (typeof ctx.invest.provideProviderConfig === 'function') {
    try {
      const backend = createProviderConfig(() => ctx.invest.credentials, () => process.env);
      ctx.effect(() => ctx.invest.provideProviderConfig!(backend), 'twelvedata:provider-config');
    } catch (error) {
      console.warn(`[${PLUGIN_NAME}] provider 配置未注册:${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
