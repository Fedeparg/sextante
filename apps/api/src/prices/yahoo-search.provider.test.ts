import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { YahooInstrumentSearchProvider } from './yahoo-search.provider.js';

const BODY = { quotes: [{ symbol: 'AAPL', longname: 'Apple Inc.', quoteType: 'EQUITY', exchDisp: 'NASDAQ' }] };

describe('YahooInstrumentSearchProvider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('logs a failed search without the line breaks of the raw query (no forged log lines)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('', { status: 503 }))),
    );
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await new YahooInstrumentSearchProvider().search('apple\n[Nest] LOG forged');

    const [message] = warn.mock.calls.at(-1) ?? [];
    expect(String(message)).toContain('apple?[Nest] LOG forged');
    expect(String(message)).not.toContain('\n');
  });

  it('caches a repeated query: the second one does not hit Yahoo', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(Response.json(BODY)));
    vi.stubGlobal('fetch', fetchMock);
    const provider = new YahooInstrumentSearchProvider();

    const first = await provider.search('apple');
    const second = await provider.search(' apple ');

    expect(first).toEqual([{ symbol: 'AAPL', name: 'Apple Inc.', type: 'equity', exchange: 'NASDAQ' }]);
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not cache a Yahoo failure: the next attempt asks again', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(Response.json(BODY));
    vi.stubGlobal('fetch', fetchMock);
    const provider = new YahooInstrumentSearchProvider();

    await expect(provider.search('apple')).resolves.toEqual([]);
    await expect(provider.search('apple')).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not query for searches shorter than the minimum', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(new YahooInstrumentSearchProvider().search('a')).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
