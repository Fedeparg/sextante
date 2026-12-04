import type { InstrumentSearchResult } from '@sextante/core/portfolio/types';

export type { InstrumentSearchResult, InstrumentType } from '@sextante/core/portfolio/types';

/** Free-text search that returns the source's exact symbol ("BTC" is an ETF; Bitcoin is "BTC-USD"). */
export interface InstrumentSearchProvider {
  /** Empty list when nothing matches or the query is short; never throws on a source failure. */
  search(query: string): Promise<InstrumentSearchResult[]>;
}

export const INSTRUMENT_SEARCH = Symbol('INSTRUMENT_SEARCH');
