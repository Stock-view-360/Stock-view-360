import type { MarketFolderConfig } from '../types.ts';

export const cryptoMarketConfig: MarketFolderConfig = {
  id: 'crypto',
  folderName: 'crypto',
  defaultSymbol: 'ETH',
  quickChartSymbols: ['ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA'],
  defaultPanelTab: 'delta_depth',
  defaultCurrency: 'USD',
  exchanges: ['BINANCE', 'SPOT'],
  timezoneLabel: 'UTC',
  sessionType: '24_7',
};
