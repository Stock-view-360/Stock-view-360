import type { MarketFolderConfig } from '../types.ts';

export const indiaMarketConfig: MarketFolderConfig = {
  id: 'india',
  folderName: 'india',
  defaultSymbol: 'RELIANCE',
  quickChartSymbols: ['RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN'],
  defaultPanelTab: 'groww',
  defaultCurrency: 'INR',
  exchanges: ['ALL', 'NSE', 'BSE'],
  timezoneLabel: 'IST',
  sessionType: 'STOCK_HOURS',
};
