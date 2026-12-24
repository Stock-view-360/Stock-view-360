import type { MarketFolderConfig } from '../types.ts';

export const indiaMarketConfig: MarketFolderConfig = {
  id: 'india',
  folderName: 'india',
  defaultSymbol: 'NIFTY50',
  quickChartSymbols: ['NIFTY50', 'SENSEX', 'NIFTY100', 'NIFTY500', 'RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN'],
  defaultPanelTab: 'groww',
  defaultCurrency: 'INR',
  exchanges: ['ALL', 'NSE', 'BSE'],
  timezoneLabel: 'IST',
  sessionType: 'STOCK_HOURS',
};
