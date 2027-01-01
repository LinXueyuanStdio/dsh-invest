/** 每个平台单独订阅。合约张数、成交额和代币成交量不可跨平台相加。 */
import type { SceneDeclaration } from 'dsh-invest';
import { scenePath } from './scene-title.ts';
import { isNumber, isRecord, isText } from './scene-validate.ts';

export const PREDICTION_VENUES = ['polymarket', 'kalshi', 'fortytwo'] as const;
export type PredictionVenue = typeof PREDICTION_VENUES[number];

export interface PredictionOutcome {
  readonly ticker: string;
  readonly label: string;
  /** 固定赔付合约为 0–1，42.space 为 USDT。 */
  readonly price: number;
  /** 24 小时概率绝对变化，0.01 是一个百分点。 */
  readonly delta?: number;
}

export interface PredictionMarket {
  readonly id: string;
  readonly question: string;
  /** 平台提供的类别、标签或合约系列对应的主题。 */
  readonly topics?: readonly string[];
  readonly endsAt?: number;
  /** Polymarket 24h 美元成交额，Kalshi 24h 张数，42.space 累计成交量。 */
  readonly volume?: number;
  readonly outcomes: readonly PredictionOutcome[];
}

export interface PredictionPayload {
  readonly nextCursor?: string;
  readonly rows: readonly PredictionMarket[];
}

export function predictionScene(venue: PredictionVenue): string {
  return `market:prediction-${venue}`;
}

function validate(data: unknown, venue: PredictionVenue): true | string {
  if (!isRecord(data) || !Array.isArray(data['rows'])) return 'Missing prediction markets';
  const next = data['nextCursor'];
  if (next !== undefined && (!isText(next) || next.length > 1024)) return 'Invalid prediction cursor';
  const ids = new Set<string>();
  for (const row of data['rows']) {
    if (!isRecord(row) || !isText(row['question']) || !isText(row['id']) || ids.has(row['id'])) {
      return 'Invalid prediction market';
    }
    ids.add(row['id']);
    const { endsAt, volume, outcomes, topics } = row;
    if (topics !== undefined && (!Array.isArray(topics) || !topics.every(isText))) return 'Invalid topics';
    if (endsAt !== undefined && (!isNumber(endsAt) || !Number.isFinite(new Date(endsAt).getTime()))) return 'Invalid end time';
    if (volume !== undefined && (!isNumber(volume) || volume < 0)) return 'Invalid volume';
    if (!Array.isArray(outcomes) || !outcomes.length) return 'Missing outcomes';
    const tickers = new Set<string>();
    for (const outcome of outcomes) {
      if (!isRecord(outcome)) return 'Invalid outcome';
      const { ticker, label, price, delta } = outcome;
      if (!isText(ticker) || tickers.has(ticker) || !isText(label)) return 'Invalid outcome identity';
      tickers.add(ticker);
      if (!isNumber(price) || price < 0 || (venue !== 'fortytwo' && price > 1)) return 'Invalid price';
      if (delta !== undefined && (venue === 'fortytwo' || !isNumber(delta) || Math.abs(delta) > 1)) return 'Invalid change';
    }
  }
  return true;
}

const names = { polymarket: 'Polymarket', kalshi: 'Kalshi', fortytwo: '42.space' };
export const PREDICTION_SCENES: readonly SceneDeclaration[] = PREDICTION_VENUES.map((venue) => ({
  id: predictionScene(venue),
  title: scenePath('prediction', { zh: names[venue], en: names[venue] }),
  version: 1,
  budgetMs: 8_000,
  minIntervalMs: 60_000,
  validate: (data) => validate(data, venue),
}));

export type TakerFlow = { count: 0 } | {
  count: number; buy: number; sell: number; start: number; end: number;
};

export const TAKER_FLOW_SCENE: SceneDeclaration = {
  id: 'market:polymarket-flow',
  version: 1,
  title: scenePath('prediction', { zh: 'Polymarket 主动成交', en: 'Polymarket taker flow' }),
  budgetMs: 8_000,
  minIntervalMs: 60_000,
  validate(data) {
    if (!isRecord(data)) return 'Missing taker flow';
    const { count, buy, sell, start, end } = data;
    if (count === 0) return Object.keys(data).length === 1 || 'Unexpected empty trade sample';
    return (isNumber(count) && Number.isInteger(count) && count > 0 && count <= 500
      && isNumber(buy) && buy >= 0 && isNumber(sell) && sell >= 0 && Number.isFinite(buy + sell)
      && isNumber(start) && isNumber(end) && start > 0 && end >= start && end <= 8.64e15)
      || 'Invalid taker flow';
  },
};
