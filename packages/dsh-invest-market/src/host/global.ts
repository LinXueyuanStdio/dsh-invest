import type { InvestSeam, SceneBinding } from 'dsh-invest';
import { SIGNAL } from '../shared/a-share-signals.ts';
import { GLOBAL, REGIONAL_INDICES, ZONES } from '../shared/global-scenes.ts';
import { isRecord } from '../shared/scene-validate.ts';

const hours = 'market:world-hours';
// 同源同参数与主板共享宿主的请求和缓存，仅投影本场景负责的行。
function subset(scene: string, source: string, ids: string[]): SceneBinding {
  return { scene, source, sceneVersion: 1, adapt(data) {
    if (!isRecord(data) || !Array.isArray(data.quotes)) return undefined;
    const quotes = data.quotes.filter(q => isRecord(q) && typeof q.id === 'string' && ids.includes(q.id));
    return { quotes, unavailable: ids.filter(id => !quotes.some(q => q.id === id)) };
  } };
}

const bindings: SceneBinding[] = [
  { scene: GLOBAL.official, source: 'cnindex:index-valuation', sceneVersion: 1 },
  { scene: GLOBAL.policy, source: 'bis:policy-board', sceneVersion: 1 },
  { scene: GLOBAL.shibor, source: 'chinamoney:shibor', sceneVersion: 1 },
  { scene: GLOBAL.overnight, source: 'fed:sofr', sceneVersion: 1,
    adapt: data => isRecord(data) && Array.isArray(data.readings) ? data.readings[0]?.points : undefined },
  { scene: GLOBAL.positions, source: 'cftc:cot', sceneVersion: 1, adapt(data) {
    if (!isRecord(data) || !Array.isArray(data.markets)) return;
    const market = data.markets.find(item => isRecord(item) && item.code === '088691');
    if (!Array.isArray(market?.categories)) return;
    const net = market.categories.find((row: unknown) => isRecord(row) && row.category === 'non-commercial');
    return net && { date: data.date, ...net };
  } },
  subset(GLOBAL.asia, 'sina:futures', ['a50', 'hsiF', 'nkF', 'if', 'ic', 'ih', 'im', 'i']),
  subset(GLOBAL.regional, 'yahoo:world-extra', REGIONAL_INDICES),
  subset(GLOBAL.russell, 'yahoo:world-contracts', ['rty']),
  { scene: SIGNAL.repo, source: 'chinamoney:repo-fixing', sceneVersion: 1 },
  { scene: SIGNAL.north, source: 'hkex:northbound', sceneVersion: 1,
    adapt: data => isRecord(data) ? { date: data.date, markets: data.markets } : undefined },
  { scene: SIGNAL.fx, source: 'ecb:usd-cny', sceneVersion: 1 },
  { scene: GLOBAL.hours, source: hours, sceneVersion: 1 },
  { scene: GLOBAL.fixing, source: 'chinamoney:ccpr', sceneVersion: 1 },
  { scene: GLOBAL.curve, source: 'fed:h15', sceneVersion: 1,
    adapt: data => isRecord(data) ? data.curve : undefined },
  { scene: GLOBAL.euro, source: 'ecb:yield-curve', sceneVersion: 1,
    adapt: data => isRecord(data) && Array.isArray(data.readings) ? data.readings[0]?.points : undefined },
];

export function registerGlobal(invest: InvestSeam, plugin: string, disposers: Array<() => void>) {
  if (!invest.provideSceneBinding) return;
  if (invest.provideDataset) {
    disposers.push(invest.provideDataset({
      id: hours, plugin,
      title: { zh: '全球股市常规交易时段', en: 'Regular equity sessions' },
      description: { zh: '按已注册市场读取时区、时段和休市日', en: 'Exchange time zones, sessions and holidays from registered markets' },
      minIntervalMs: 3600000, cacheTtlMs: 3600000,
      async read() {
        const clocks = (invest.venues?.() ?? []).flatMap(v => v.markets.flatMap(m =>
          m.family === 'stock' && m.clock?.sessions.length ? [m.clock] : []));
        return ZONES.flatMap(zone => {
          const matches = clocks.filter(clock => clock.timezone === zone);
          const clock = matches.find(c => c.holidays?.length) ?? matches[0];
          return clock ? [clock] : [];
        });
      },
    }));
  }
  for (const binding of bindings) {
    disposers.push(invest.provideSceneBinding({ ...binding, plugin }));
  }
}
