import type { ClosedPosition } from '../types/market.ts';
import type { JournalEntryMeta } from '../context/ProSuiteContext.tsx';

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) before CSV quoting.
 */
export function sanitizeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildClosedTradesCsv(
  closedPositions: ClosedPosition[],
  journalNotes: Record<string, JournalEntryMeta> = {},
  aiMatchedIds?: Set<string>
): string {
  const headers = [
    'Closed At',
    'Symbol',
    'Market',
    'Side',
    'Quantity',
    'Avg Entry (INR)',
    'Exit (INR)',
    'Realized PnL (INR)',
    'Return (%)',
    'Close Reason',
    'AI Assisted',
    'Tag',
    'Note',
  ];

  const rows = closedPositions.map((cp) => {
    const meta = journalNotes[cp.id];
    const isAi = Boolean(aiMatchedIds?.has(cp.id) || meta?.tag === 'AI Signal');
    return [
      cp.closedAt,
      cp.symbol,
      cp.market.toUpperCase(),
      cp.positionSide,
      cp.quantity,
      cp.avgEntryPriceInr.toFixed(2),
      cp.exitPriceInr.toFixed(2),
      cp.realizedPnlInr.toFixed(2),
      cp.realizedPnlPercent.toFixed(2),
      cp.closeReason,
      isAi ? 'YES' : 'NO',
      meta?.tag || '',
      meta?.note || '',
    ].map(sanitizeCsvCell);
  });

  return [headers.map(sanitizeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Triggers the browser/WebView print dialog cleanly without window.open popups
 * (safe inside sandboxed iframes and Capacitor WebViews).
 */
export function triggerPrintReport(): void {
  if (typeof window !== 'undefined' && typeof window.print === 'function') {
    window.print();
  }
}
