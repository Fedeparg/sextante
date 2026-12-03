import { describe, expect, it, vi } from 'vitest';

import { firstItem } from '@sextante/core/arrays';
import { valuePosition } from '@sextante/core/portfolio/positions';

import { PortfolioValuationService } from './portfolio-valuation.service.js';

/**
 * Per-position rows of `get_portfolio_valuation` / `get_position` must value exactly like the web
 * table, which uses `valuePosition` from core: a price in another currency is converted with FX.
 */
const RATES = { USD: 1, EUR: 1.1 };

const positions = [
  // A USD-listed ETF bought in EUR: the price comes in USD.
  { id: 'p1', ticker: 'CSPX', name: 'S&P 500', quantity: 4, avgPrice: 400, broker: 'TR', currency: 'EUR' },
  // Priced in a currency without a rate.
  { id: 'p2', ticker: 'XYZ', name: 'Unknown', quantity: 1, avgPrice: 10, broker: null, currency: 'EUR' },
  // Closed position: nothing invested, so no return in %.
  { id: 'p3', ticker: 'IWDA.AS', name: 'World', quantity: 0, avgPrice: 80, broker: 'TR', currency: 'EUR' },
].map((p) => ({ ...p, isDerivative: false, assetClass: null, createdAt: '2026-01-01T00:00:00.000Z' }));

const prices = new Map([
  ['CSPX', { symbol: 'CSPX', close: 550, currency: 'USD', date: '2026-10-01', fetchedAt: '', previousClose: null }],
  ['XYZ', { symbol: 'XYZ', close: 12, currency: 'ZZZ', date: '2026-10-01', fetchedAt: '', previousClose: null }],
  [
    'IWDA.AS',
    { symbol: 'IWDA.AS', close: 100, currency: 'EUR', date: '2026-10-01', fetchedAt: '', previousClose: null },
  ],
]);

function makeService() {
  return new PortfolioValuationService(
    { findAllByUser: vi.fn().mockResolvedValue(positions) } as never,
    {
      getPrices: vi.fn().mockResolvedValue(prices),
      getFxRates: vi.fn().mockResolvedValue({ rates: RATES, asOf: '2026-10-01' }),
    } as never,
  );
}

describe('PortfolioValuationService per-position rows', () => {
  it('converts a price in another currency like the web (core valuePosition)', async () => {
    const { positions: rows } = await makeService().valuate('user-1', 'EUR');
    const row = rows.find((r) => r.id === 'p1');
    const expected = valuePosition(firstItem(positions), prices.get('CSPX'), RATES);

    expect(row).toMatchObject({ ...expected, priced: true, priceCurrency: 'USD', priceDate: '2026-10-01' });
    expect(row?.unpricedReason).toBeUndefined();
    // 4 × 550 $ = 2,200 $ = 2,000 € against 1,600 € invested.
    expect(row?.marketValue).toBeCloseTo(2000, 9);
    expect(row?.pnlAbs).toBeCloseTo(400, 9);
    expect(row?.pnlPct).toBeCloseTo(25, 9);
    // The quote stays as listed, next to its currency; only value and P&L are converted.
    expect(row?.currentPrice).toBe(550);
  });

  it('values the single position of get_position the same way', async () => {
    const row = await makeService().valuateOne('user-1', 'p1');

    expect(row).toMatchObject(valuePosition(firstItem(positions), prices.get('CSPX'), RATES));
    expect(row.priced).toBe(true);
  });

  it('leaves a position without a rate unvalued, flagged no_rate', async () => {
    const row = await makeService().valuateOne('user-1', 'p2');

    expect(row).toMatchObject({
      invested: 10,
      currentPrice: null,
      marketValue: null,
      pnlAbs: null,
      pnlPct: null,
      priced: false,
      unpricedReason: 'no_rate',
    });
  });

  it('gives no return in % for a closed position, with the same guard as the web', async () => {
    const row = await makeService().valuateOne('user-1', 'p3');

    expect(row).toMatchObject({ invested: 0, marketValue: 0, pnlAbs: 0, pnlPct: null, priced: true });
  });
});
