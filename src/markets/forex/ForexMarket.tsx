import React from 'react';
import { MarketScreen } from '../../components/MarketScreen.tsx';
import type { MarketModuleProps } from '../types.ts';

export const ForexMarket: React.FC<MarketModuleProps> = ({
  onBack,
  onSelectAsset,
  onOpenAuth,
  onSwitchMarket,
  onOpenGlobalSettings,
}) => (
  <MarketScreen
    marketId="forex"
    onBack={onBack}
    onSelectAsset={onSelectAsset}
    onOpenAuth={onOpenAuth}
    onSwitchMarket={onSwitchMarket}
    onOpenGlobalSettings={onOpenGlobalSettings}
  />
);
