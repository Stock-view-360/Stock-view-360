import type { MarketId } from '../types/market.ts';
import type { MarketFolderConfig } from './types.ts';
import { IndiaMarket, indiaMarketConfig } from './india/index.ts';
import { UsMarket, usMarketConfig } from './us/index.ts';
import { BitcoinMarket, bitcoinMarketConfig } from './bitcoin/index.ts';
import { CryptoMarket, cryptoMarketConfig } from './crypto/index.ts';
import { ForexMarket, forexMarketConfig } from './forex/index.ts';

export const MARKET_CONFIGS: Record<MarketId, MarketFolderConfig> = {
  india: indiaMarketConfig,
  us: usMarketConfig,
  bitcoin: bitcoinMarketConfig,
  crypto: cryptoMarketConfig,
  forex: forexMarketConfig,
};

export {
  IndiaMarket,
  indiaMarketConfig,
  UsMarket,
  usMarketConfig,
  BitcoinMarket,
  bitcoinMarketConfig,
  CryptoMarket,
  cryptoMarketConfig,
  ForexMarket,
  forexMarketConfig,
};
export type { MarketFolderConfig, MarketModuleProps, MarketPanelTab } from './types.ts';
