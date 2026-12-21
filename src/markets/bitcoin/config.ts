import type { MarketFolderConfig } from '../types.ts';

export const bitcoinMarketConfig: MarketFolderConfig = {
  id: 'bitcoin',
  folderName: 'bitcoin',
  defaultSymbol: 'BTC',
  quickChartSymbols: ['BTC'],
  defaultPanelTab: 'delta_depth',
  defaultCurrency: 'USD',
  exchanges: ['BINANCE', 'COINBASE'],
  timezoneLabel: 'UTC',
  sessionType: '24_7',
};
