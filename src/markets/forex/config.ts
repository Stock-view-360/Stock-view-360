import type { MarketFolderConfig } from '../types.ts';

export const forexMarketConfig: MarketFolderConfig = {
  id: 'forex',
  folderName: 'forex',
  defaultSymbol: 'EUR/USD',
  quickChartSymbols: ['EUR/USD', 'USD/INR', 'GBP/USD', 'USD/JPY', 'AUD/USD'],
  defaultPanelTab: 'delta_depth',
  defaultCurrency: 'USD',
  exchanges: ['FX'],
  timezoneLabel: 'UTC',
  sessionType: '24_5',
};
