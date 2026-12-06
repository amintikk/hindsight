export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }

export interface Trade {
  id: string;
  side: 'long' | 'short';
  qty: number;
  entryId: string;
  entryTime: number;
  entryPrice: number;
  exitId?: string;
  exitTime?: number;
  exitPrice?: number;
  open: boolean;
  /** Net profit including commission (open trades: mark-to-market at the last bar). */
  pnl: number;
  commission: number;
  /** Max adverse excursion in account currency (positive number). */
  mae: number;
  /** Max favourable excursion in account currency (positive number). */
  mfe: number;
}

export interface SymbolInfo {
  id: string;           // canonical "BINANCE:BTCUSDT"
  exchange: string;     // BINANCE | BINANCE_FUTURES | BITSTAMP | COINBASE
  ticker: string;       // BTCUSDT, BTCUSDT.P, BTCUSD, BTC-USD
  base: string;
  quote: string;
  type: 'spot' | 'perpetual';
  name?: string;
  logo?: string;
  rank?: number;
  listedAt?: number;
  /** Delisted Binance perpetual: time of its final settlement (no bars after it). */
  delistedAt?: number;
  pricescale?: number;
  mintick?: number;
}
