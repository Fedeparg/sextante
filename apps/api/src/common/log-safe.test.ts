import { describe, expect, it } from 'vitest';

import { logSafe } from './log-safe.js';

describe('logSafe', () => {
  it('leaves ordinary tickers and ISINs untouched', () => {
    for (const value of ['AAPL', 'BRK.B', '^GSPC', 'EURUSD=X', 'IE00B4L5Y983']) {
      expect(logSafe(value)).toBe(value);
    }
  });

  it('neutralises line breaks, escapes and bidi overrides', () => {
    expect(logSafe('AAPL\n[Nest] 1  - LOG fake')).toBe('AAPL?[Nest] 1  - LOG fake');
    expect(logSafe('A\r\u001b[31mB')).toBe('A??[31mB');
    expect(logSafe('ab‮dc')).toBe('ab?dc');
  });

  it('cuts very long values', () => {
    expect(logSafe('x'.repeat(100))).toBe(`${'x'.repeat(64)}…`);
  });
});
