import type { MarketAsset } from '../types/market.ts';
import { formatInr, formatSignedPercent } from './formatters.ts';

export function buildDailyMarketSummaryText(params: {
  isHindi: boolean;
  totalPortfolioInr: number;
  totalPnlInr: number;
  openCount: number;
  assets: MarketAsset[];
}): string {
  const { isHindi, totalPortfolioInr, totalPnlInr, openCount, assets } = params;
  const dateStr = new Date().toLocaleDateString(isHindi ? 'hi-IN' : 'en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const valid = assets.filter(
    (a) => !a.quotePending && Number.isFinite(a.changePercent) && a.priceNative > 0
  );
  const topGainer = [...valid].sort((a, b) => b.changePercent - a.changePercent)[0];
  const topLoser = [...valid].sort((a, b) => a.changePercent - b.changePercent)[0];

  const lines = isHindi
    ? [
        `Stock View 360 — दैनिक सारांश (${dateStr})`,
        `डेमो पोर्टफ़ोलियो: ${formatInr(totalPortfolioInr, 0)} (P&L: ${totalPnlInr >= 0 ? '+' : ''}${formatInr(totalPnlInr, 0)})`,
        `खुले डेमो ट्रेड: ${openCount}`,
      ]
    : [
        `Stock View 360 — Daily Summary (${dateStr})`,
        `Demo Portfolio: ${formatInr(totalPortfolioInr, 0)} (P&L: ${totalPnlInr >= 0 ? '+' : ''}${formatInr(totalPnlInr, 0)})`,
        `Open Demo Positions: ${openCount}`,
      ];

  if (topGainer) {
    lines.push(
      isHindi
        ? `टॉप गेनर: ${topGainer.symbol} (${formatSignedPercent(topGainer.changePercent)})`
        : `Top Gainer: ${topGainer.symbol} (${formatSignedPercent(topGainer.changePercent)})`
    );
  }
  if (topLoser) {
    lines.push(
      isHindi
        ? `टॉप लूज़र: ${topLoser.symbol} (${formatSignedPercent(topLoser.changePercent)})`
        : `Top Loser: ${topLoser.symbol} (${formatSignedPercent(topLoser.changePercent)})`
    );
  }
  lines.push(
    isHindi
      ? 'नोट: केवल शैक्षणिक डेमो सिमुलेशन — असली निवेश सलाह नहीं।'
      : 'Note: Educational demo simulation only — not financial advice.'
  );
  return lines.join('\n');
}
