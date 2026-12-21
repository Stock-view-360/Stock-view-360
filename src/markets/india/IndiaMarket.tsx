import React from 'react';
import { MarketScreen } from '../../components/MarketScreen.tsx';
import type { MarketModuleProps } from '../types.ts';

export const IndiaMarket: React.FC<MarketModuleProps> = ({
  onBack,
  onSelectAsset,
  onOpenAuth,
  onSwitchMarket,
  onOpenGlobalSettings,
}) => (
  <MarketScreen
    marketId="india"
    onBack={onBack}
    onSelectAsset={onSelectAsset}
    onOpenAuth={onOpenAuth}
    onSwitchMarket={onSwitchMarket}
    onOpenGlobalSettings={onOpenGlobalSettings}
  />
);
