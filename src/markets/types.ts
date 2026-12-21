import type { MarketAsset, MarketId } from '../types/market.ts';

export type MarketPanelTab = 'groww' | 'delta_depth' | 'options';

export interface MarketFolderConfig {
  id: MarketId;
  folderName: string;
  defaultSymbol: string;
  quickChartSymbols: string[];
  defaultPanelTab: MarketPanelTab;
  defaultCurrency: 'INR' | 'USD';
  exchanges: string[];
  timezoneLabel: 'IST' | 'ET' | 'UTC';
  sessionType: 'STOCK_HOURS' | '24_7' | '24_5';
}

export interface MarketModuleProps {
  onBack: () => void;
  onSelectAsset: (asset: MarketAsset) => void;
  onOpenAuth?: () => void;
  onSwitchMarket?: (market: MarketId) => void;
  onOpenGlobalSettings?: () => void;
}
