import { BinanceFunding, BinanceFutures, BinancePremium, BinanceSpot } from './binance.ts';
import { Bitstamp } from './bitstamp.ts';
import { Coinbase } from './coinbase.ts';
import type { Source } from './types.ts';

export const SOURCES: Record<string, Source> = {
  BINANCE: new BinanceSpot(),
  BINANCE_FUTURES: new BinanceFutures(),
  BINANCE_PREMIUM: new BinancePremium(),
  BINANCE_FUNDING: new BinanceFunding(),
  BITSTAMP: new Bitstamp(),
  COINBASE: new Coinbase(),
};

export type { Source };
