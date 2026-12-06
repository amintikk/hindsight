import type { Bar, SymbolInfo } from '../../shared/types.ts';

export interface Source {
  exchange: string;
  /** Native timeframe keys served by the venue (canonical, see shared/timeframes). */
  natives: string[];
  /** Max bars returned by one REST call. */
  pageSize: number;
  /** Open time of the first bar the venue has for (ticker, tf), or null if none. */
  genesis(ticker: string, tf: string): Promise<number | null>;
  /** Ascending pages of bars with from <= t <= to. */
  pages(ticker: string, tf: string, from: number, to: number): AsyncGenerator<Bar[]>;
  /** Optional bulk download (monthly archives) for large historical ranges. */
  bulk?(ticker: string, tf: string, from: number, to: number): AsyncGenerator<Bar[]>;
  listSymbols(): Promise<SymbolInfo[]>;
}
