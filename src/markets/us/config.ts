import type { MarketFolderConfig } from '../types.ts';

export const usMarketConfig: MarketFolderConfig = {
  id: 'us',
  folderName: 'us',
  defaultSymbol: 'AAPL',
  quickChartSymbols: ['AAPL', 'MSFT', 'TSLA', 'NVDA', 'GOOGL', 'AMZN', 'META'],
  defaultPanelTab: 'groww',
  defaultCurrency: 'USD',
  exchanges: ['ALL', 'NASDAQ', 'NYSE'],
  timezoneLabel: 'ET',
  sessionType: 'STOCK_HOURS',
};
