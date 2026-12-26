import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowDownRight,
  ArrowUpRight,
  Ban,
  Briefcase,
  CheckCircle2,
  Clock,
  History,
  Lock,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserPlus,
  X,
} from 'lucide-react';
import { BookOpenCheck } from 'lucide-react';
import { useTrading } from '../context/TradingContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useProSuite } from '../context/ProSuiteContext.tsx';
import { getProLabels } from '../utils/proLabels.ts';

const TradeJournalPanel = lazy(() =>
  import('./TradeJournalPanel.tsx').then((m) => ({ default: m.TradeJournalPanel }))
);
import type {
  ClosedPosition,
  ClosePositionReason,
  DemoPosition,
  DemoTrade,
  MarketAsset,
  MarketId,
  OrderStatus,
} from '../types/market.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  formatQuoteTimestamp,
  formatSignedInr,
  formatSignedPercent,
  translateMarketName,
  translateQuoteStatus,
} from '../utils/formatters.ts';
import type { AppScreen } from './HomeDashboard.tsx';
import { DemoTradeModal } from './DemoTradeModal.tsx';
import { ClosePositionModal } from './ClosePositionModal.tsx';
import { EditSlTpModal } from './EditSlTpModal.tsx';
import { LiveTickFlash } from './LiveTickValue.tsx';
import { PortfolioAllocationCard } from './PortfolioAllocationCard.tsx';

interface PortfolioScreenProps {
  onNavigate: (screen: AppScreen) => void;
  onSelectAsset: (asset: MarketAsset) => void;
  onOpenAuthModal?: (mode: 'login' | 'register') => void;
}

type PortfolioTab = 'positions' | 'closed' | 'pending' | 'cancelled' | 'history' | 'journal';
type StatusFilter = 'ALL' | OrderStatus;

function formatOrderPrice(trade: DemoTrade): string {
  const nativePrice = trade.limitPriceNative ?? trade.priceNative;
  const nativeCurrency =
    trade.market === 'india' ? 'INR' : trade.market === 'forex' ? 'FX' : 'USD';
  return formatNativeAssetPrice({
    market: trade.market,
    nativeCurrency,
    symbol: trade.symbol,
    priceNative: nativePrice,
  });
}

export const PortfolioScreen: React.FC<PortfolioScreenProps> = ({
  onNavigate,
  onSelectAsset,
  onOpenAuthModal,
}) => {
  const {
    authReady,
    firebaseUser,
    isTradingUnlocked,
    isSyncingCloud,
    signInWithGoogle,
    resendVerificationEmail,
    refreshVerificationStatus,
    signOutUser,
    positions,
    closedPositions,
    trades,
    pendingOrders,
    cancelledOrders,
    portfolioMetrics,
    positionMetrics,
    allAssetsMap,
    getReservedSellQuantity,
    getAvailableSellQuantity,
    cancelPendingOrder,
    refreshHeldPositionQuotes,
  } = useTrading();
  const { t, language } = useLanguage();
  const { enabled: proSuiteOn, journalEnabled } = useProSuite();
  const showJournalTab = proSuiteOn && journalEnabled;
  const [authBusy, setAuthBusy] = useState(false);
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (positions.length > 0) {
      void refreshHeldPositionQuotes();
    }
  }, [positions.length, refreshHeldPositionQuotes]);

  const handleManualRefreshQuotes = async () => {
    setRefreshingQuotes(true);
    try {
      await refreshHeldPositionQuotes();
    } finally {
      setRefreshingQuotes(false);
    }
  };

  const [activeTab, setActiveTab] = useState<PortfolioTab>('positions');
  const [marketFilter, setMarketFilter] = useState<'all' | MarketId>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [tradeModalState, setTradeModalState] = useState<{
    asset: MarketAsset;
    side: 'BUY' | 'SELL';
  } | null>(null);
  const [closeTarget, setCloseTarget] = useState<DemoPosition | null>(null);
  const [slTpTarget, setSlTpTarget] = useState<DemoPosition | null>(null);

  const [cancelTarget, setCancelTarget] = useState<DemoTrade | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<{ ok: boolean; message: string } | null>(null);

  const showToast = (ok: boolean, message: string) => {
    setActionToast({ ok, message });
    setTimeout(() => {
      setActionToast(null);
    }, 5000);
  };

  const filteredTrades = useMemo(() => {
    return trades.filter((tr) => {
      if (marketFilter !== 'all' && tr.market !== marketFilter) return false;
      if (statusFilter !== 'ALL' && tr.status !== statusFilter) return false;
      return true;
    });
  }, [trades, marketFilter, statusFilter]);

  const isTotalUp = portfolioMetrics.totalPnlInr >= 0;
  const isUnrealizedUp = portfolioMetrics.unrealizedPnlInr >= 0;

  const statusBadge = (status: OrderStatus) => {
    if (status === 'PENDING') {
      return {
        label: t('statusPending'),
        cls: 'bg-amber-50 text-amber-800 border border-amber-200',
      };
    }
    if (status === 'CANCELLED') {
      return {
        label: t('statusCancelled'),
        cls: 'bg-slate-100 text-slate-700 border border-slate-300',
      };
    }
    if (status === 'REJECTED') {
      return {
        label: t('statusRejected'),
        cls: 'bg-red-50 text-red-700 border border-red-200',
      };
    }
    return {
      label: t('statusExecuted'),
      cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    };
  };

  const closeReasonBadge = (reason: ClosePositionReason) => {
    if (reason === 'STOP_LOSS') {
      return {
        label: t('closeReasonSl'),
        cls: 'bg-red-50 text-red-700 border border-red-200',
      };
    }
    if (reason === 'TAKE_PROFIT') {
      return {
        label: t('closeReasonTp'),
        cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
      };
    }
    if (reason === 'PARTIAL_CLOSE') {
      return {
        label: t('closeReasonPartial'),
        cls: 'bg-blue-50 text-blue-700 border border-blue-200',
      };
    }
    if (reason === 'REVERSE') {
      return {
        label: t('closeReasonReverse'),
        cls: 'bg-amber-50 text-amber-800 border border-amber-200',
      };
    }
    return {
      label: t('closeReasonManual'),
      cls: 'bg-slate-100 text-slate-700 border border-slate-300',
    };
  };

  const formatTimestamp = (iso: string) =>
    new Date(iso).toLocaleString(language || 'en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const handleConfirmCancelOrder = async () => {
    if (!cancelTarget) return;
    setCancellingId(cancelTarget.id);
    const res = await cancelPendingOrder(cancelTarget.id);
    setCancellingId(null);
    setCancelTarget(null);
    showToast(res.ok, res.message || '');
  };

  const renderOrderRow = (trade: DemoTrade, allowCancelAction: boolean) => {
    const isBuy = trade.side === 'BUY';
    const badge = statusBadge(trade.status);
    const displayTimestamp = formatTimestamp(
      trade.status === 'CANCELLED' && trade.cancelledAt
        ? trade.cancelledAt
        : trade.createdAt || trade.executedAt
    );
    const isPending = trade.status === 'PENDING';
    const reservedCash =
      isPending && (typeof trade.reservedInr === 'number' ? trade.reservedInr > 0 : isBuy)
        ? typeof trade.reservedInr === 'number' && trade.reservedInr > 0
          ? trade.reservedInr
          : trade.totalInr
        : 0;

    return (
      <div
        key={trade.id}
        className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
      >
        <div className="min-w-[220px] flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-xs font-extrabold px-2 py-0.5 rounded-md ${
                isBuy
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-red-50 text-red-700 border border-red-200'
              }`}
            >
              {isBuy ? t('demoBuy') : t('demoSell')}
            </span>
            {trade.positionSide && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                {trade.positionSide === 'LONG' ? t('positionSideLong') : t('positionSideShort')}
              </span>
            )}
            <span className="text-sm font-bold text-slate-900" dir="ltr">
              {trade.symbol}
            </span>
            <span className="text-xs font-medium text-slate-700 truncate max-w-[180px]">
              {trade.name}
            </span>
            <span className="text-[11px] font-semibold text-slate-500">
              · {trade.orderType === 'LIMIT' ? t('limitOrderLabel') : t('marketOrderLabel')}
            </span>
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${badge.cls}`}>
              {badge.label}
            </span>
          </div>

          <div className="text-xs text-slate-500 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span dir="ltr">{displayTimestamp}</span>
            <span>·</span>
            <span>{translateMarketName(t, trade.market)} ({trade.exchange})</span>
            <span>·</span>
            <span>
              {t('qtyLabel')}: <strong className="text-slate-800" dir="ltr">{trade.quantity}</strong>
            </span>
            <span>·</span>
            <span>
              {t('orderPriceLabel')}:{' '}
              <strong className="text-slate-800" dir="ltr">
                {formatOrderPrice(trade)}
              </strong>{' '}
              ({formatInr(trade.limitPriceInr ?? trade.priceInr)})
            </span>
          </div>

          {isPending && (
            <div className="text-[11px] font-semibold text-amber-800">
              {reservedCash > 0
                ? `${t('reservedVirtualCash')}: ${formatInr(reservedCash)}`
                : `${t('reservedVirtualQty')}: ${trade.quantity} ${trade.symbol}`}
            </div>
          )}

          {trade.status === 'REJECTED' && trade.rejectionReason && (
            <div className="text-[11px] text-red-700 font-medium">{trade.rejectionReason}</div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-end font-mono tabular-nums" dir="ltr">
            <div className="text-sm font-bold text-slate-900">{formatInr(trade.totalInr)}</div>
            {trade.status === 'EXECUTED' && trade.realizedPnlInr !== 0 && (
              <div
                className={`text-xs font-semibold ${
                  trade.realizedPnlInr >= 0 ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                {t('realizedPnlLabel')}: {formatSignedInr(trade.realizedPnlInr)}
              </div>
            )}
          </div>

          {allowCancelAction && isPending && (
            <button
              type="button"
              disabled={cancellingId === trade.id}
              onClick={() => setCancelTarget(trade)}
              className="min-h-[38px] px-3.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <Ban className="w-3.5 h-3.5" />
              {t('cancelOrderBtn')}
            </button>
          )}

          {trade.status === 'EXECUTED' && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 whitespace-nowrap">
              <Lock className="w-3 h-3" />
              {t('executedOrdersCannotBeCancelled')}
            </span>
          )}
        </div>
      </div>
    );
  };

  const renderClosedRow = (cp: ClosedPosition) => {
    const isLong = cp.positionSide === 'LONG';
    const isUp = cp.realizedPnlInr >= 0;
    const reason = closeReasonBadge(cp.closeReason);

    return (
      <div
        key={cp.id}
        className="p-4 hover:bg-slate-50/70 transition-colors space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-xs font-extrabold px-2 py-0.5 rounded-md ${
                isLong
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-red-50 text-red-700 border border-red-200'
              }`}
            >
              {isLong ? t('positionSideLong') : t('positionSideShort')}
            </span>
            <span className="text-base font-bold text-slate-900" dir="ltr">
              {cp.symbol}
            </span>
            <span className="text-xs text-slate-600 truncate max-w-[180px]">{cp.name}</span>
            <span className="text-[11px] text-slate-400">
              · {translateMarketName(t, cp.market)} ({cp.exchange})
            </span>
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${reason.cls}`}>
              {reason.label}
            </span>
          </div>

          <div className="text-end font-mono tabular-nums" dir="ltr">
            <div
              className={`text-sm font-extrabold inline-flex items-center gap-0.5 ${
                isUp ? 'text-emerald-600' : 'text-red-600'
              }`}
            >
              {isUp ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
              {formatSignedInr(cp.realizedPnlInr)} ({formatSignedPercent(cp.realizedPnlPercent)})
            </div>
            <div className="text-[11px] text-slate-500">
              {t('marginReleasedLabel')}: {formatInr(cp.usedMarginInr)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs font-mono tabular-nums">
          <div>
            <div className="text-[11px] text-slate-500 font-sans">{t('qtyLabel')}</div>
            <div className="font-bold text-slate-900 mt-0.5" dir="ltr">{cp.quantity}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 font-sans">{t('entryPriceLabel')}</div>
            <div className="font-bold text-slate-900 mt-0.5" dir="ltr">{formatInr(cp.entryPriceInr)}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 font-sans">{t('avgPriceLabel')}</div>
            <div className="font-bold text-slate-900 mt-0.5" dir="ltr">{formatInr(cp.avgEntryPriceInr)}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 font-sans">{t('exitPriceLabel')}</div>
            <div className="font-bold text-slate-900 mt-0.5" dir="ltr">{formatInr(cp.exitPriceInr)}</div>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <div className="text-[11px] text-slate-500 font-sans">{t('closedAtLabel')}</div>
            <div className="font-semibold text-slate-700 mt-0.5 text-[11px]" dir="ltr">
              {formatTimestamp(cp.closedAt)}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const handleGoogleSignIn = async () => {
    setVerifyNotice(null);
    setAuthBusy(true);
    const res = await signInWithGoogle();
    setAuthBusy(false);
    if (!res.ok) {
      setVerifyNotice({ ok: false, text: res.message || t('authErrGeneric') });
    }
  };

  const handleRefreshVerify = async () => {
    setVerifyNotice(null);
    setAuthBusy(true);
    const ok = await refreshVerificationStatus();
    setAuthBusy(false);
    setVerifyNotice({ ok, text: ok ? t('emailVerifiedBadge') : t('emailPendingBadge') });
  };

  const handleResendVerify = async () => {
    setVerifyNotice(null);
    setAuthBusy(true);
    const res = await resendVerificationEmail();
    setAuthBusy(false);
    setVerifyNotice({ ok: res.ok, text: res.message || t('authErrGeneric') });
  };

  const openLoginScreen = (mode: 'login' | 'register') => {
    if (onOpenAuthModal) onOpenAuthModal(mode);
    else onNavigate(mode);
  };

  if (!authReady || (firebaseUser && firebaseUser.emailVerified && isSyncingCloud)) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t('virtualPortfolio')}</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t('virtualPortfolioSub')}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-600">{t('syncingWalletMsg')}</p>
        </div>
      </div>
    );
  }

  if (!isTradingUnlocked && !firebaseUser) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t('virtualPortfolio')}</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t('virtualPortfolioSub')}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-10 max-w-2xl mx-auto text-center space-y-5 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
              {t('walletLockedBadge')}
            </span>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
              {t('personalWalletLabel')} · ₹10,00,000
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              {t('portfolioAuthGateDesc')}
            </p>
          </div>

          {verifyNotice && (
            <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800 max-w-md mx-auto">
              {verifyNotice.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={authBusy}
              onClick={() => openLoginScreen('login')}
              className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <LogIn className="w-4 h-4" />
              {t('loginBtn')}
            </button>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => openLoginScreen('register')}
              className="min-h-[44px] px-5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" />
              {t('createAccountBtn')}
            </button>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleGoogleSignIn()}
              className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              {t('signInWithGoogle')}
            </button>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => onNavigate('india')}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
            >
              {t('exploreIndianStocks')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('bitcoin')}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
            >
              {t('exploreBitcoin')}
            </button>
          </div>

          <p className="text-[11px] text-slate-400">{t('demoOnlyWarning')}</p>
        </div>
      </div>
    );
  }

  if (!isTradingUnlocked && firebaseUser) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t('virtualPortfolio')}</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t('virtualPortfolioSub')}</p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-white p-6 sm:p-10 max-w-xl mx-auto text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
            <Mail className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">{t('verifyEmailTitle')}</h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            {t('verifyRequiredTradeDesc', { email: firebaseUser.email || '' })}
          </p>

          {verifyNotice && (
            <div
              className={`p-3 rounded-xl border text-xs font-semibold ${
                verifyNotice.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {verifyNotice.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleRefreshVerify()}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {t('iveVerifiedBtn')}
            </button>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleResendVerify()}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('resendVerificationBtn')}
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              {t('logoutBtn')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t('virtualPortfolio')}</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t('virtualPortfolioSub')}</p>
        </div>
        {positions.length > 0 && (
          <button
            type="button"
            disabled={refreshingQuotes}
            onClick={() => void handleManualRefreshQuotes()}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingQuotes ? 'animate-spin' : ''}`} />
            {t('refreshQuotes')}
          </button>
        )}
      </div>

      {actionToast && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            actionToast.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionToast.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            )}
            <span>{actionToast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionToast(null)}
            aria-label={t('close')}
            className="text-current opacity-70 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">{t('currentPortfolioValue')}</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
            {formatInr(portfolioMetrics.totalPortfolioValueInr)}
          </div>
          <div className="text-xs text-slate-500 mt-1">{t('cashOpenPositions')}</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">{t('availableDemoBalanceLabel')}</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-blue-700 mt-1" dir="ltr">
            {formatInr(portfolioMetrics.cashBalanceInr)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {portfolioMetrics.reservedBuyInr > 0 ? (
              <span className="text-amber-700 font-semibold font-mono tabular-nums">
                {t('reservedVirtualCash')}: {formatInr(portfolioMetrics.reservedBuyInr)}
              </span>
            ) : (
              t('availableDemoOrders')
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">{t('usedMarginLabel')}</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
            {formatInr(portfolioMetrics.usedMarginInr)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {t('unrealizedPnl')}:{' '}
            <span
              className={`font-mono tabular-nums font-semibold ${
                isUnrealizedUp ? 'text-emerald-600' : 'text-red-600'
              }`}
              dir="ltr"
            >
              <LiveTickFlash value={portfolioMetrics.unrealizedPnlInr}>
                {formatSignedInr(portfolioMetrics.unrealizedPnlInr)}
              </LiveTickFlash>
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">{t('totalProfitLoss')}</div>
          <div
            className={`text-2xl font-extrabold font-mono tabular-nums mt-1 inline-flex items-center gap-1 ${
              isTotalUp ? 'text-emerald-600' : 'text-red-600'
            }`}
            dir="ltr"
          >
            {isTotalUp ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownRight className="w-5 h-5" />}
            <LiveTickFlash value={portfolioMetrics.totalPnlInr}>
              {formatSignedInr(portfolioMetrics.totalPnlInr)}
            </LiveTickFlash>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums mt-1">
            {t('returnLabel')}: <span dir="ltr">{formatSignedPercent(portfolioMetrics.totalPnlPercent)}</span> ·{' '}
            {t('realizedLabel')}: <span dir="ltr">{formatSignedInr(portfolioMetrics.realizedPnlInr)}</span>
          </div>
        </div>
      </div>

      {/* Quick Order & Position Status Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setActiveTab('positions')}
          className={`p-3 rounded-xl border text-start transition-colors ${
            activeTab === 'positions'
              ? 'border-blue-500 bg-blue-50/70'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <div className="text-[11px] font-semibold text-slate-500">{t('openPositionsCount')}</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900">
            {positions.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('closed')}
          className={`p-3 rounded-xl border text-start transition-colors ${
            activeTab === 'closed'
              ? 'border-emerald-500 bg-emerald-50/70'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <div className="text-[11px] font-semibold text-slate-500">{t('closedPositionsCount')}</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700">
            {closedPositions.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('pending')}
          className={`p-3 rounded-xl border text-start transition-colors ${
            activeTab === 'pending'
              ? 'border-amber-500 bg-amber-50/70'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <div className="text-[11px] font-semibold text-slate-500">{t('pendingOrdersCount')}</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-amber-700">
            {pendingOrders.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('cancelled')}
          className={`p-3 rounded-xl border text-start transition-colors ${
            activeTab === 'cancelled'
              ? 'border-slate-500 bg-slate-100'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <div className="text-[11px] font-semibold text-slate-500">{t('cancelledOrdersCount')}</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-slate-700">
            {cancelledOrders.length}
          </div>
        </button>
      </div>

      {/* Portfolio Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto no-scrollbar max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab('positions')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeTab === 'positions'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            {t('openPositions', { count: positions.length })}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('closed')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeTab === 'closed'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            {t('closedPositionsTab', { count: closedPositions.length })}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeTab === 'pending'
                ? 'bg-white text-amber-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            {t('openOrdersTab', { count: pendingOrders.length })}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('cancelled')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeTab === 'cancelled'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Ban className="w-3.5 h-3.5" />
            {t('cancelledOrdersTab', { count: cancelledOrders.length })}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {t('tradeHistory', { count: trades.length })}
          </button>

          {showJournalTab && (
            <button
              type="button"
              onClick={() => setActiveTab('journal')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                activeTab === 'journal'
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpenCheck className="w-3.5 h-3.5" />
              {getProLabels(language).journalTab}
            </button>
          )}
        </div>

        {activeTab === 'positions' && positions.length > 0 && (
          <div className="text-xs font-mono tabular-nums text-slate-600">
            {t('unrealizedPnl')}:{' '}
            <span
              className={`font-bold ${isUnrealizedUp ? 'text-emerald-600' : 'text-red-600'}`}
              dir="ltr"
            >
              {formatSignedInr(portfolioMetrics.unrealizedPnlInr)}
            </span>
          </div>
        )}
      </div>

      {/* Order History Filters (Status + Market) */}
      {activeTab === 'history' && trades.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'ALL', label: t('allStatuses') },
                { id: 'PENDING', label: t('statusPending') },
                { id: 'EXECUTED', label: t('statusExecuted') },
                { id: 'CANCELLED', label: t('statusCancelled') },
                { id: 'REJECTED', label: t('statusRejected') },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === s.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {(['all', 'india', 'us', 'forex', 'bitcoin', 'crypto'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMarketFilter(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  marketFilter === m
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {m === 'all' ? t('allMarkets') : translateMarketName(t, m)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* TAB 1: OPEN POSITIONS */}
      {activeTab === 'positions' && (
        <div className="space-y-4">
          <PortfolioAllocationCard
            positions={positions}
            positionMetrics={positionMetrics}
            availableCashInr={portfolioMetrics.cashBalanceInr}
            totalPortfolioInr={portfolioMetrics.totalPortfolioValueInr}
            totalPnlPercent={portfolioMetrics.totalPnlPercent}
            closedPositions={closedPositions}
          />
          {positions.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
              <TrendingUp className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-slate-900">{t('noOpenPositions')}</h2>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
              {t('noOpenPositionsSub', { cash: formatInr(portfolioMetrics.cashBalanceInr) })}
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('india')}
                className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition-colors"
              >
                {t('exploreIndianStocks')}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('bitcoin')}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50 transition-colors"
              >
                {t('exploreBitcoin')}
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            {positions.map((pos) => {
              const live = allAssetsMap.get(pos.assetId);
              const metric = positionMetrics[pos.assetId];
              const isLong = pos.positionSide === 'LONG';
              const isSimulatedIndex = pos.assetId.startsWith('india_INDEX_');
              const tradeAsset: MarketAsset = live || {
                assetId: pos.assetId,
                symbol: pos.symbol,
                name: pos.name,
                market: pos.market,
                exchange: pos.exchange,
                sectorOrCategory: isSimulatedIndex ? 'Simulated Index' : 'Portfolio Holding',
                nativeCurrency: pos.nativeCurrency,
                priceNative: pos.avgBuyPriceNative,
                priceInr: pos.avgBuyPriceInr,
                changeValue: 0,
                changePercent: 0,
                dayHigh: pos.avgBuyPriceNative,
                dayLow: pos.avgBuyPriceNative,
                prevClose: pos.avgBuyPriceNative,
                volumeLabel: 'Portfolio',
                marketCapLabel: pos.exchange,
                lotOrUnitLabel: isSimulatedIndex ? 'Index Units (Simulated)' : 'Units',
                dataSource: 'demo',
                quoteStatus: 'demo',
                isSimulatedIndex,
              };

              const currPriceInr = metric?.currentPriceInr ?? (live ? live.priceInr : pos.avgBuyPriceInr);
              const pnlInr =
                metric?.unrealizedPnlInr ??
                (isLong
                  ? (currPriceInr - pos.avgBuyPriceInr) * pos.quantity
                  : (pos.avgBuyPriceInr - currPriceInr) * pos.quantity);
              const pnlPct =
                metric?.unrealizedPnlPercent ??
                (pos.usedMarginInr > 0 ? (pnlInr / pos.usedMarginInr) * 100 : 0);
              const isUp = pnlInr >= 0;
              const badge = translateQuoteStatus(t, live?.quoteStatus, live?.dataSource);
              const reservedQty = getReservedSellQuantity(pos.assetId);
              const availableQty = getAvailableSellQuantity(pos.assetId);

              return (
                <div
                  key={pos.assetId}
                  className="p-4 hover:bg-slate-50/70 transition-colors space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectAsset(tradeAsset)}
                      className="text-start min-w-[200px] flex-1"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-xs font-extrabold px-2 py-0.5 rounded-md ${
                            isLong
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {isLong ? t('positionSideLong') : t('positionSideShort')}
                        </span>
                        <span className="text-base font-bold text-slate-900" dir="ltr">
                          {pos.symbol}
                        </span>
                        <span className="text-xs text-slate-600 truncate max-w-[180px]">
                          {pos.name}
                        </span>
                        <span className="text-xs text-slate-500">
                          · {translateMarketName(t, pos.market)} ({pos.exchange})
                        </span>
                        <span className={`text-[11px] font-bold ${badge.toneClass}`}>
                          · {badge.label}
                        </span>
                      </div>

                      {live?.lastUpdated && (
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-1">
                          {t('lastUpdated')}: <span dir="ltr">{formatQuoteTimestamp(live.lastUpdated)}</span>
                        </div>
                      )}
                    </button>

                    <div className="text-end font-mono tabular-nums" dir="ltr">
                      <div
                        className={`inline-flex items-center justify-end gap-0.5 text-base font-extrabold ${
                          isUp ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {isUp ? (
                          <ArrowUpRight className="w-4 h-4" />
                        ) : (
                          <ArrowDownRight className="w-4 h-4" />
                        )}
                        <LiveTickFlash value={pnlInr}>
                          {formatSignedInr(pnlInr)} ({formatSignedPercent(pnlPct)})
                        </LiveTickFlash>
                      </div>
                      <div className="text-[11px] text-slate-500 font-sans">
                        {t('unrealizedPnl')}
                      </div>
                    </div>
                  </div>

                  {/* Position Core Numbers Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs font-mono tabular-nums">
                    <div>
                      <div className="text-[11px] text-slate-500 font-sans">{t('qtyLabel')}</div>
                      <div className="font-bold text-slate-900 mt-0.5" dir="ltr">{pos.quantity}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 font-sans">{t('entryPriceLabel')}</div>
                      <div className="font-bold text-slate-900 mt-0.5" dir="ltr">{formatInr(pos.entryPriceInr)}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 font-sans">{t('avgPriceLabel')}</div>
                      <div className="font-bold text-slate-900 mt-0.5" dir="ltr">{formatInr(pos.avgBuyPriceInr)}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 font-sans">{t('currentPriceLabel')}</div>
                      <div className="font-bold text-blue-700 mt-0.5" dir="ltr">
                        <LiveTickFlash value={currPriceInr}>{formatInr(currPriceInr)}</LiveTickFlash>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 font-sans">{t('usedMarginLabel')}</div>
                      <div className="font-bold text-slate-900 mt-0.5" dir="ltr">{formatInr(pos.usedMarginInr)}</div>
                    </div>
                  </div>

                  {/* SL / TP & Reserved Qty Row + Action Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                      {pos.stopLossNative ? (
                        <span className="px-2 py-1 rounded-md bg-red-50 border border-red-200 text-red-700 font-semibold">
                          {t('stopLossLabel')}:{' '}
                          {formatNativeAssetPrice({
                            market: pos.market,
                            nativeCurrency: pos.nativeCurrency,
                            symbol: pos.symbol,
                            priceNative: pos.stopLossNative,
                          })}
                        </span>
                      ) : null}
                      {pos.takeProfitNative ? (
                        <span className="px-2 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold">
                          {t('takeProfitLabel')}:{' '}
                          {formatNativeAssetPrice({
                            market: pos.market,
                            nativeCurrency: pos.nativeCurrency,
                            symbol: pos.symbol,
                            priceNative: pos.takeProfitNative,
                          })}
                        </span>
                      ) : null}
                      {reservedQty > 0 && isLong && (
                        <span className="text-amber-700 font-semibold">
                          {t('availableToSell')}: {availableQty} · {t('reservedVirtualQty')}: {reservedQty}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSlTpTarget(pos)}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                      >
                        <ShieldAlert className="w-3.5 h-3.5 text-blue-600" />
                        {t('editSlTpBtn')}
                      </button>

                      <button
                        type="button"
                        onClick={() => setCloseTarget(pos)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors whitespace-nowrap"
                      >
                        {t('closePositionBtn')}
                      </button>

                      <button
                        type="button"
                        onClick={() => setTradeModalState({ asset: tradeAsset, side: 'BUY' })}
                        className="min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors whitespace-nowrap"
                      >
                        {t('demoBuy')}
                      </button>

                      <button
                        type="button"
                        onClick={() => setTradeModalState({ asset: tradeAsset, side: 'SELL' })}
                        className="min-h-[38px] px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors whitespace-nowrap"
                      >
                        {t('demoSell')}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        </div>
      )}

      {/* TAB 2: CLOSED POSITIONS */}
      {activeTab === 'closed' &&
        (closedPositions.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
              <Archive className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-slate-900">{t('noClosedPositions')}</h2>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
              {t('noClosedPositionsSub')}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            {closedPositions.map((cp) => renderClosedRow(cp))}
          </div>
        ))}

      {/* TAB 3: OPEN ORDERS (PENDING + CANCEL BUTTON) */}
      {activeTab === 'pending' &&
        (pendingOrders.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
              <Clock className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-slate-900">{t('noPendingOrders')}</h2>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
              {t('noPendingOrdersSub')}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            {pendingOrders.map((order) => renderOrderRow(order, true))}
          </div>
        ))}

      {/* TAB 4: CANCELLED ORDERS */}
      {activeTab === 'cancelled' &&
        (cancelledOrders.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
            <Ban className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">{t('cancelledOrdersTab', { count: 0 })}</p>
            <p className="text-xs text-slate-500">{t('noPendingOrdersSub')}</p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            {cancelledOrders.map((order) => renderOrderRow(order, false))}
          </div>
        ))}

      {/* TAB 5: FULL ORDER HISTORY */}
      {activeTab === 'history' &&
        (filteredTrades.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-800">{t('noTradesYet')}</p>
            <p className="text-xs text-slate-500">{t('noTradesYetSub')}</p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            {filteredTrades.map((trade) => renderOrderRow(trade, true))}
          </div>
        ))}

      {showJournalTab && activeTab === 'journal' && (
        <Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">Loading Journal…</div>}>
          <TradeJournalPanel closedPositions={closedPositions} />
        </Suspense>
      )}

      {/* Demo Trade Modal */}
      {tradeModalState && (
        <DemoTradeModal
          asset={tradeModalState.asset}
          initialSide={tradeModalState.side}
          onClose={() => setTradeModalState(null)}
        />
      )}

      {/* Close / Partial Close Position Modal */}
      {closeTarget && (
        <ClosePositionModal
          position={closeTarget}
          onClose={() => setCloseTarget(null)}
          onSuccess={(msg) => showToast(true, msg)}
        />
      )}

      {/* Stop Loss / Take Profit Editor Modal */}
      {slTpTarget && (
        <EditSlTpModal
          position={slTpTarget}
          onClose={() => setSlTpTarget(null)}
          onSuccess={(msg) => showToast(true, msg)}
        />
      )}

      {/* Cancel Pending Order Confirmation Dialog */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <Ban className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  {t('cancelPendingOrderTitle')}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {typeof cancelTarget.reservedInr === 'number' && cancelTarget.reservedInr > 0
                    ? t('confirmCancelBuyMsg', {
                        qty: cancelTarget.quantity,
                        symbol: cancelTarget.symbol,
                        amount: formatInr(cancelTarget.reservedInr),
                      })
                    : cancelTarget.side === 'BUY'
                      ? t('confirmCancelBuyMsg', {
                          qty: cancelTarget.quantity,
                          symbol: cancelTarget.symbol,
                          amount: formatInr(cancelTarget.totalInr),
                        })
                      : t('confirmCancelSellMsg', {
                          qty: cancelTarget.quantity,
                          symbol: cancelTarget.symbol,
                        })}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={Boolean(cancellingId)}
                onClick={() => setCancelTarget(null)}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                {t('keepOrderBtn')}
              </button>
              <button
                type="button"
                disabled={Boolean(cancellingId)}
                onClick={() => void handleConfirmCancelOrder()}
                className="min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold disabled:opacity-50"
              >
                {t('confirmCancelOrderBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
