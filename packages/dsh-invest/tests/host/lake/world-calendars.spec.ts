import { describe, expect, it } from 'vitest';
import { cboeManifests } from '../../../../../integrations/dsh-invest-provider-cboe/src/shared/manifest.ts';
import { ecbManifests } from '../../../../../integrations/dsh-invest-provider-ecb/src/shared/manifest.ts';
import { futuManifests } from '../../../../../integrations/dsh-invest-provider-futu/src/shared/manifest.ts';
import { infowayManifests } from '../../../../../integrations/dsh-invest-provider-infoway/src/shared/manifest.ts';
import { jpxManifests } from '../../../../../integrations/dsh-invest-provider-jpx/src/shared/manifest.ts';
import { krxManifests } from '../../../../../integrations/dsh-invest-provider-krx/src/shared/manifest.ts';
import { nseManifests } from '../../../../../integrations/dsh-invest-provider-nse/src/shared/manifest.ts';
import { twseManifests } from '../../../../../integrations/dsh-invest-provider-twse/src/shared/manifest.ts';
import { yahooManifests } from '../../../../../integrations/dsh-invest-provider-yahoo/src/shared/manifest.ts';
import { US_STOCK_CALENDAR } from '../../../../../integrations/dsh-invest-provider-fmp/src/shared/calendar.ts';
import { MARKET_CLOCKS } from '../../../../../integrations/dsh-invest-provider-longbridge/src/host/venue.ts';
import { lakeCalendars } from '../../../../../integrations/dsh-invest-provider-massive/src/shared/calendar.ts';
import { openRanges } from '../../../src/host/lake/market.ts';
import { openWindows } from '../../../src/shared/venue-session.ts';

const venues = [...yahooManifests(), ...infowayManifests(), ...futuManifests()];
function market(id: string) {
  return venues.find(venue => venue.id === id)!.markets[0]!;
}

function dayRange(day: string) {
  const from = Date.parse(day);
  return { from, to: from + 86_400_000 - 1 };
}

describe('跨市场日历', () => {
  it.each([
    { region: 'jp', venue: jpxManifests()[0]!, count: 17, closed: '2027-03-22', open: '2027-03-23' },
    { region: 'kr', venue: krxManifests()[0]!, count: 16, closed: '2027-12-31', open: '2027-12-30' },
    { region: 'tw', venue: twseManifests()[0]!, count: 19, closed: '2027-02-02', open: '2027-02-01' },
    { region: 'in', venue: nseManifests()[0]!, count: 9, closed: '2027-01-26', open: '2027-10-29' },
  ])('$region 的本地源、Yahoo 与 Infoway 对交易日的判定一致', ({ region, venue, count, closed, open }) => {
    const clock = venue.markets[0]!.clock!;
    const holidays = clock.holidays!;
    expect(holidays.filter(date => date.startsWith('2027-'))).toHaveLength(count);
    expect(holidays).toEqual([...new Set(holidays)].sort());
    for (const current of [clock, market('yahoo.' + region).clock!, market('infoway.' + region).clock!]) {
      expect(current.holidays).toEqual(holidays);
      expect(openWindows(current, dayRange(closed), 'regular')).toEqual([]);
      expect(openWindows(current, dayRange(open), 'regular').length).toBeGreaterThan(0);
    }
    for (const source of [venue, venues.find(v => v.id === 'yahoo.' + region)!]) {
      const calendar = source.facets.lake!.caps.calendars.stock!;
      expect(openRanges({ calendar }, dayRange(closed), '1d')).toEqual([]);
      expect(openRanges({ calendar }, dayRange(open), '1d')).toHaveLength(1);
    }
  });

  it('港股除夕半日市保留日线，春节后复市日与沪深不同', () => {
    for (const clock of [MARKET_CLOCKS.HK, ...['futu.hk', 'yahoo.hk', 'infoway.hk'].map(id => market(id).clock!)]) {
      expect(clock.holidays).toEqual(MARKET_CLOCKS.HK.holidays);
      expect(openWindows(clock, dayRange('2027-02-05'), 'regular').length).toBeGreaterThan(0);
      expect(openWindows(clock, dayRange('2027-02-09'), 'regular')).toEqual([]);
      expect(openWindows(clock, dayRange('2027-02-10'), 'regular').length).toBeGreaterThan(0);
    }
    expect(market('yahoo.index.world').clocks!['.HK']!.holidays).toEqual(MARKET_CLOCKS.HK.holidays);
    expect(market('yahoo.sg').clock!.holidays).toEqual(MARKET_CLOCKS.SG.holidays);
    expect(MARKET_CLOCKS.SG.holidays).toContain('2027-02-08');
  });

  it('美股指数和股票共用补休与临时休市日，周末和提前收盘日分别处理', () => {
    for (const clock of [cboeManifests()[0]!.markets[0]!.clock!, MARKET_CLOCKS.US,
      ...['futu.us', 'yahoo.index', 'yahoo.us', 'infoway.us'].map(id => market(id).clock!)]) {
      expect(clock.holidays).toEqual(MARKET_CLOCKS.US.holidays);
      expect(clock.holidays).toContain('2025-01-09');
      expect(clock.holidays).toContain('2027-06-18');
      expect(clock.holidays).toContain('2029-07-04');
    }
    for (const calendar of [US_STOCK_CALENDAR, lakeCalendars.stock, lakeCalendars.index]) {
      for (const day of ['2027-07-05', '2028-07-04', '2029-11-24']) {
        expect(openRanges({ calendar }, dayRange(day), '1d')).toEqual([]);
      }
      expect(openRanges({ calendar }, dayRange('2027-11-26'), '1d')).toHaveLength(1);
    }
    expect(openRanges({ calendar: lakeCalendars.crypto }, dayRange('2027-07-05'), '1d')).toHaveLength(1);
  });

  it('各地股票、指数和央行参考汇率使用各自的日历', () => {
    const eu = market('yahoo.eu');
    expect(eu.clocks!['.DE']!.holidays).toContain('2027-12-24');
    expect(eu.clock!.holidays).not.toContain('2027-12-24');
    expect(market('yahoo.uk').clock!.holidays).toContain('2027-08-30');
    expect(market('yahoo.ca').clock!.holidays).toContain('2027-07-01');
    expect(market('yahoo.ch').clock!.holidays).toContain('2027-05-06');
    expect(market('yahoo.au').clock!.holidays).not.toContain('2027-04-26');
    expect(market('yahoo.au').clock!.holidays).toContain('2027-06-14');
    expect(market('yahoo.br').clock!.holidays).toContain('2027-02-09');
    expect(market('yahoo.br').clock!.holidays).not.toContain('2027-02-10');
    const ecb = ecbManifests()[0]!;
    expect(openWindows(ecb.markets[0]!.clock, dayRange('2027-03-29'), 'regular')).toEqual([]);
    const calendar = ecb.facets.lake!.caps.calendars.fx!;
    expect(openRanges({ calendar }, dayRange('2027-03-29'), '1d')).toEqual([]);
    expect(openRanges({ calendar }, dayRange('2027-03-30'), '1d')).toHaveLength(1);
  });
});
