import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import { useProSuite } from '../context/ProSuiteContext.tsx';
import { useAdMobOptional } from '../context/AdMobContext.tsx';
import { getProLabels } from '../utils/proLabels.ts';
import { estimateTradingCharges, getExecutionGuardrails } from '../utils/tradingCharges.ts';
import type { MarketAsset, OrderStatus, OrderType, PositionSide } from '../types/market.ts';
import type { ChartPrefillPayload } from '../types/chartTools.ts';
import { formatChartPriceInput } from '../utils/chartGeometry.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  formatQuoteTimestamp,
  formatSignedInr,
  formatSignedPercent,
  sanitizeFirestoreId,
  translateMarketName,
  translateQuoteStatus,
} from '../utils/formatters.ts';
import { LiveTickFlash } from './LiveTickValue.tsx';
import {
  addSimulatedStopOrder,
  calcLiquidationPrice,
  setTrailingStop,
} from '../lib/proTradingExtras.ts';
import { TradeGuardPanel } from './TradeGuardPanel.tsx';
import { recordAiAssistedTrade } from '../utils/aiTradeTracker.ts';

interface DemoTradeModalProps {
  asset: MarketAsset;
  initialSide?: 'BUY' | 'SELL';
  prefill?: ChartPrefillPayload;
  onClose: () => void;
}

function formatLimitDefault(asset: MarketAsset, factor: number): string {
  const val = asset.priceNative * factor;
  if (asset.market === 'forex') return val.toFixed(4);
  if (val >= 100) return val.toFixed(2);
  if (val >= 1) return val.toFixed(4);
  return val.toFixed(6);
}

export const DemoTradeModal: React.FC<DemoTradeModalProps> = ({
  asset,
  initialSide = 'BUY',
  prefill,
  onClose,
}) => {
  const { t, language } = useLanguage();
  const L = getProLabels(language);
  const { enabled: proSuiteOn, chargesEnabled, setFeatureEnabled } = useProSuite();
  const {
    authReady,
    firebaseUser,
    isTradingUnlocked,
    isSyncingCloud,
    account,
    positions,
    closedPositions,
    reservedBuyInr,
    getReservedSellQuantity,
    getAvailableSellQuantity,
    allAssetsMap,
    positionMetrics,
    executeDemoOrder,
    refreshHeldPositionQuotes,
    signInWithEmail,
    registerWithEmail,
    signInWithGoogle,
    sendPasswordReset,
    resendVerificationEmail,
    refreshVerificationStatus,
  } = useTrading();
  const adMob = useAdMobOptional();

  React.useEffect(() => {
    adMob?.setSuppression('demo_trade_modal', true);
    return () => {
      adMob?.setSuppression('demo_trade_modal', false);
    };
  }, [adMob]);

  const safeId = sanitizeFirestoreId(asset.assetId);
  const liveAsset = useMemo(() => {
    const mapped = allAssetsMap.get(safeId);
    return mapped && !mapped.quotePending && mapped.priceInr > 0 ? mapped : asset;
  }, [allAssetsMap, safeId, asset]);

  const [side, setSide] = useState<'BUY' | 'SELL'>(initialSide);
  const [orderMode, setOrderMode] = useState<'MARKET' | 'LIMIT' | 'STOP'>(
    prefill?.orderType || 'MARKET'
  );
  const orderType: OrderType = orderMode === 'LIMIT' ? 'LIMIT' : 'MARKET';
  const [leverage, setLeverage] = useState<number>(1);
  const [trailingPctInput, setTrailingPctInput] = useState<string>('');
  const [limitPriceInput, setLimitPriceInput] = useState<string>(() =>
    prefill?.limitPriceNative && prefill.limitPriceNative > 0
      ? formatChartPriceInput(prefill.limitPriceNative, liveAsset.market)
      : formatLimitDefault(liveAsset, initialSide === 'BUY' ? 0.98 : 1.02)
  );
  const [qtyInput, setQtyInput] = useState<string>(() =>
    prefill?.quantity && prefill.quantity > 0
      ? String(prefill.quantity)
      : liveAsset.market === 'bitcoin' || liveAsset.market === 'crypto'
        ? '0.05'
        : '1'
  );
  const [investInput, setInvestInput] = useState<string>('');
  const [qtySource, setQtySource] = useState<'qty' | 'invest'>('qty');
  const [showSlTp, setShowSlTp] = useState(
    Boolean(
      (prefill?.stopLossNative && prefill.stopLossNative > 0) ||
        (prefill?.takeProfitNative && prefill.takeProfitNative > 0)
    )
  );
  const [stopLossInput, setStopLossInput] = useState(() =>
    prefill?.stopLossNative && prefill.stopLossNative > 0
      ? formatChartPriceInput(prefill.stopLossNative, liveAsset.market)
      : ''
  );
  const [takeProfitInput, setTakeProfitInput] = useState(() =>
    prefill?.takeProfitNative && prefill.takeProfitNative > 0
      ? formatChartPriceInput(prefill.takeProfitNative, liveAsset.market)
      : ''
  );
  const [step, setStep] = useState<'entry' | 'confirm' | 'cancelled_preview' | 'done'>('entry');
  const [submitting, setSubmitting] = useState(false);
  const [slideProgress, setSlideProgress] = useState(0);

  useEffect(() => {
    if (step !== 'confirm') setSlideProgress(0);
  }, [step]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);
  const [lastOrderStatus, setLastOrderStatus] = useState<OrderStatus>('EXECUTED');
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Embedded Auth Gate state when user is not logged in or not email-verified
  const [authTab, setAuthTab] = useState<'login' | 'register' | 'forgot'>('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authConfirmPass, setAuthConfirmPass] = useState('');
  const [showAuthPass, setShowAuthPass] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authAlert, setAuthAlert] = useState<{ ok: boolean; message: string } | null>(null);

  const handleEmbeddedLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthAlert(null);
    if (!authEmail.trim()) {
      setAuthAlert({ ok: false, message: t('authErrInvalidEmail') });
      return;
    }
    if (!authPass) {
      setAuthAlert({ ok: false, message: t('authErrInvalidCreds') });
      return;
    }
    setAuthBusy(true);
    const res = await signInWithEmail(authEmail, authPass);
    setAuthBusy(false);
    if (!res.ok) {
      setAuthAlert({ ok: false, message: res.message || t('authErrGeneric') });
    }
  };

  const handleEmbeddedRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthAlert(null);
    if (!authName.trim()) {
      setAuthAlert({ ok: false, message: t('authErrNameRequired') });
      return;
    }
    if (!authEmail.trim()) {
      setAuthAlert({ ok: false, message: t('authErrInvalidEmail') });
      return;
    }
    if (authPass.length < 6) {
      setAuthAlert({ ok: false, message: t('authErrWeakPassword') });
      return;
    }
    if (authPass !== authConfirmPass) {
      setAuthAlert({ ok: false, message: t('authErrPasswordMismatch') });
      return;
    }
    setAuthBusy(true);
    const res = await registerWithEmail(authName, authEmail, authPass);
    setAuthBusy(false);
    if (!res.ok) {
      setAuthAlert({ ok: false, message: res.message || t('authErrGeneric') });
    }
  };

  const handleEmbeddedGoogle = async () => {
    setAuthAlert(null);
    setAuthBusy(true);
    const res = await signInWithGoogle();
    setAuthBusy(false);
    if (!res.ok) {
      setAuthAlert({ ok: false, message: res.message || t('authErrGeneric') });
    }
  };

  const handleEmbeddedForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthAlert(null);
    if (!authEmail.trim()) {
      setAuthAlert({ ok: false, message: t('authErrInvalidEmail') });
      return;
    }
    setAuthBusy(true);
    const res = await sendPasswordReset(authEmail);
    setAuthBusy(false);
    setAuthAlert({
      ok: res.ok,
      message: res.ok
        ? res.message || t('resetEmailSent', { email: authEmail.trim() })
        : res.message || t('authErrGeneric'),
    });
  };

  const handleEmbeddedRefreshVerify = async () => {
    setAuthAlert(null);
    setAuthBusy(true);
    const verified = await refreshVerificationStatus();
    setAuthBusy(false);
    if (!verified) {
      setAuthAlert({ ok: false, message: t('emailPendingBadge') });
    }
  };

  const handleEmbeddedResendVerify = async () => {
    setAuthAlert(null);
    setAuthBusy(true);
    const res = await resendVerificationEmail();
    setAuthBusy(false);
    setAuthAlert({
      ok: res.ok,
      message: res.ok ? res.message || t('verificationResent') : res.message || t('authErrGeneric'),
    });
  };

  const openPos = positions.find((p) => p.assetId === safeId);
  const reservedSellQty = getReservedSellQuantity(safeId);
  const availableLongQty =
    openPos?.positionSide === 'LONG' ? getAvailableSellQuantity(safeId) : 0;
  const totalHeldQty = openPos ? openPos.quantity : 0;

  const fxMultiplier = useMemo(() => {
    if (liveAsset.nativeCurrency === 'INR' || liveAsset.priceNative <= 0) return 1;
    return liveAsset.priceInr / liveAsset.priceNative;
  }, [liveAsset.nativeCurrency, liveAsset.priceInr, liveAsset.priceNative]);

  const parsedLimitNative = Number(limitPriceInput);
  const isPriceMode = orderMode === 'LIMIT' || orderMode === 'STOP';
  const isValidLimit =
    orderMode === 'MARKET' || (Number.isFinite(parsedLimitNative) && parsedLimitNative > 0);

  const effectiveUnitPriceNative =
    isPriceMode && Number.isFinite(parsedLimitNative) && parsedLimitNative > 0
      ? parsedLimitNative
      : liveAsset.priceNative;

  const effectiveUnitPriceInr =
    isPriceMode && Number.isFinite(parsedLimitNative) && parsedLimitNative > 0
      ? Number((parsedLimitNative * fxMultiplier).toFixed(4))
      : liveAsset.priceInr;

  const maxCashAffordQty =
    effectiveUnitPriceInr > 0 ? account.virtualBalanceInr / effectiveUnitPriceInr : 0;

  const parsedQty = Number(qtyInput);
  const isValidQty = Number.isFinite(parsedQty) && parsedQty > 0;
  const orderTotalInr =
    isValidQty && effectiveUnitPriceInr > 0
      ? Number((parsedQty * effectiveUnitPriceInr).toFixed(2))
      : 0;
  const estimatedFeeInr = Number((orderTotalInr * 0.0005).toFixed(2));
  const simMarginInr = leverage > 0 ? Number((orderTotalInr / leverage).toFixed(2)) : orderTotalInr;
  const requiredBalanceInr = Number((orderTotalInr + estimatedFeeInr).toFixed(2));
  const quoteBadge = translateQuoteStatus(t, liveAsset.quoteStatus, liveAsset.dataSource);

  const parsedSlNative = stopLossInput.trim() ? Number(stopLossInput.trim()) : null;
  const parsedTpNative = takeProfitInput.trim() ? Number(takeProfitInput.trim()) : null;
  const parsedTrailPct = trailingPctInput.trim() ? Number(trailingPctInput.trim()) : 0;
  const validTrailPct = Number.isFinite(parsedTrailPct) && parsedTrailPct > 0 && parsedTrailPct <= 50 ? parsedTrailPct : 0;
  const simLiquidationNative = useMemo(
    () => calcLiquidationPrice(side, effectiveUnitPriceNative, leverage),
    [side, effectiveUnitPriceNative, leverage]
  );
  const simLiqDistancePct =
    simLiquidationNative && effectiveUnitPriceNative > 0
      ? (Math.abs(effectiveUnitPriceNative - simLiquidationNative) / effectiveUnitPriceNative) * 100
      : null;
  const estimatedSlRiskInr = useMemo(() => {
    if (!parsedSlNative || !Number.isFinite(parsedSlNative) || !isValidQty || effectiveUnitPriceNative <= 0) {
      return null;
    }
    const diffNative = Math.abs(effectiveUnitPriceNative - parsedSlNative);
    return Number((diffNative * parsedQty * fxMultiplier).toFixed(2));
  }, [parsedSlNative, isValidQty, effectiveUnitPriceNative, parsedQty, fxMultiplier]);
  const estimatedSlRiskPct =
    estimatedSlRiskInr !== null && account.virtualBalanceInr > 0
      ? (estimatedSlRiskInr / account.virtualBalanceInr) * 100
      : null;

  // Determine exact position lifecycle action & resultant side
  const positionIntent = useMemo((): {
    label: string;
    resultSide: PositionSide;
    opensMarginShort: boolean;
    closesLong: boolean;
    coversShort: boolean;
  } => {
    const qty = isValidQty ? parsedQty : 1;
    if (side === 'BUY') {
      if (!openPos) {
        return {
          label: t('actionOpenLong'),
          resultSide: 'LONG',
          opensMarginShort: false,
          closesLong: false,
          coversShort: false,
        };
      }
      if (openPos.positionSide === 'LONG') {
        return {
          label: t('actionAddLong'),
          resultSide: 'LONG',
          opensMarginShort: false,
          closesLong: false,
          coversShort: false,
        };
      }
      if (qty > openPos.quantity + 1e-7) {
        return {
          label: t('actionFlipLong'),
          resultSide: 'LONG',
          opensMarginShort: false,
          closesLong: false,
          coversShort: true,
        };
      }
      return {
        label: t('actionCloseShort'),
        resultSide: 'SHORT',
        opensMarginShort: false,
        closesLong: false,
        coversShort: true,
      };
    }

    // side === 'SELL'
    if (!openPos) {
      return {
        label: t('actionOpenShort'),
        resultSide: 'SHORT',
        opensMarginShort: true,
        closesLong: false,
        coversShort: false,
      };
    }
    if (openPos.positionSide === 'SHORT') {
      return {
        label: t('actionAddShort'),
        resultSide: 'SHORT',
        opensMarginShort: true,
        closesLong: false,
        coversShort: false,
      };
    }
    if (qty > openPos.quantity + 1e-7) {
      return {
        label: t('actionFlipShort'),
        resultSide: 'SHORT',
        opensMarginShort: true,
        closesLong: true,
        coversShort: false,
      };
    }
    return {
      label: t('actionCloseLong'),
      resultSide: 'LONG',
      opensMarginShort: false,
      closesLong: true,
      coversShort: false,
    };
  }, [side, openPos, isValidQty, parsedQty, t]);

  const estimatedPostBalance = useMemo(() => {
    if (!isValidQty) return account.virtualBalanceInr;

    if (side === 'BUY') {
      if (openPos?.positionSide === 'SHORT' && orderType === 'MARKET') {
        const coverQty = Math.min(parsedQty, openPos.quantity);
        const isFull = parsedQty >= openPos.quantity - 1e-7;
        const releasedMargin = isFull
          ? openPos.usedMarginInr
          : (coverQty / openPos.quantity) * openPos.usedMarginInr;
        const pnl = (openPos.avgBuyPriceInr - effectiveUnitPriceInr) * coverQty;
        const excessCost = Math.max(0, parsedQty - coverQty) * effectiveUnitPriceInr;
        return Number((account.virtualBalanceInr + releasedMargin + pnl - excessCost).toFixed(2));
      }
      return Number((account.virtualBalanceInr - orderTotalInr).toFixed(2));
    }

    // SELL
    if (!openPos || openPos.positionSide === 'SHORT') {
      // Opening or adding to SHORT locks 1:1 margin (Market or Limit Pending)
      return Number((account.virtualBalanceInr - orderTotalInr).toFixed(2));
    }

    // Closing LONG
    if (orderType === 'LIMIT') {
      return account.virtualBalanceInr;
    }
    const closeQty = Math.min(parsedQty, openPos.quantity);
    const isFull = parsedQty >= openPos.quantity - 1e-7;
    const releasedMargin = isFull
      ? openPos.usedMarginInr
      : (closeQty / openPos.quantity) * openPos.usedMarginInr;
    const pnl = (effectiveUnitPriceInr - openPos.avgBuyPriceInr) * closeQty;
    const excessShortMargin = Math.max(0, parsedQty - closeQty) * effectiveUnitPriceInr;
    return Number((account.virtualBalanceInr + releasedMargin + pnl - excessShortMargin).toFixed(2));
  }, [
    account.virtualBalanceInr,
    isValidQty,
    parsedQty,
    orderTotalInr,
    side,
    orderType,
    openPos,
    effectiveUnitPriceInr,
  ]);

  const handleSideChange = (nextSide: 'BUY' | 'SELL') => {
    setSide(nextSide);
    setFeedback(null);
    if (orderMode === 'LIMIT') {
      setLimitPriceInput(formatLimitDefault(liveAsset, nextSide === 'BUY' ? 0.98 : 1.02));
    } else if (orderMode === 'STOP') {
      setLimitPriceInput(formatLimitDefault(liveAsset, nextSide === 'BUY' ? 1.02 : 0.98));
    }
  };

  const handleOrderModeChange = (nextMode: 'MARKET' | 'LIMIT' | 'STOP') => {
    setOrderMode(nextMode);
    setFeedback(null);
    if (nextMode === 'LIMIT') {
      setLimitPriceInput(formatLimitDefault(liveAsset, side === 'BUY' ? 0.98 : 1.02));
    } else if (nextMode === 'STOP') {
      setLimitPriceInput(formatLimitDefault(liveAsset, side === 'BUY' ? 1.02 : 0.98));
    }
  };

  const isClosingLongOnly = side === 'SELL' && openPos?.positionSide === 'LONG';

  const applyAllocation = (fraction: number) => {
    if (isClosingLongOnly) {
      const raw = availableLongQty * fraction;
      if (liveAsset.market === 'bitcoin' || liveAsset.market === 'crypto') {
        setQtyInput(Number(raw.toFixed(6)).toString());
      } else {
        setQtyInput(Number(raw.toFixed(2)).toString());
      }
    } else {
      const raw = maxCashAffordQty * fraction;
      if (liveAsset.market === 'bitcoin' || liveAsset.market === 'crypto') {
        setQtyInput(Math.max(0.0001, Number(raw.toFixed(4))).toString());
      } else {
        setQtyInput(Math.max(1, Math.floor(raw)).toString());
      }
    }
    setFeedback(null);
  };

  const handleReviewOrder = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!isValidQty) {
      setFeedback({ ok: false, message: t('errInvalidQty') });
      return;
    }
    if (!isValidLimit) {
      setFeedback({ ok: false, message: t('errInvalidLimitPrice') });
      return;
    }
    const isOpeningOrAdding =
      (side === 'BUY' && (!openPos || openPos.positionSide === 'LONG')) ||
      (side === 'SELL' && (!openPos || openPos.positionSide === 'SHORT'));
    if (isOpeningOrAdding && orderMode !== 'STOP' && requiredBalanceInr > account.virtualBalanceInr + 0.01) {
      setFeedback({
        ok: false,
        message: `Insufficient virtual balance. Required ${formatInr(requiredBalanceInr)} (incl. est. fee ${formatInr(estimatedFeeInr)}), available ${formatInr(account.virtualBalanceInr)}.`,
      });
      return;
    }

    if (parsedSlNative !== null) {
      if (!Number.isFinite(parsedSlNative) || parsedSlNative <= 0) {
        setFeedback({ ok: false, message: t('errInvalidLimitPrice') });
        return;
      }
      if (positionIntent.resultSide === 'LONG' && parsedSlNative >= effectiveUnitPriceNative) {
        setFeedback({ ok: false, message: t('errSlLongRange') });
        return;
      }
      if (positionIntent.resultSide === 'SHORT' && parsedSlNative <= effectiveUnitPriceNative) {
        setFeedback({ ok: false, message: t('errSlShortRange') });
        return;
      }
    }

    if (parsedTpNative !== null) {
      if (!Number.isFinite(parsedTpNative) || parsedTpNative <= 0) {
        setFeedback({ ok: false, message: t('errInvalidLimitPrice') });
        return;
      }
      if (positionIntent.resultSide === 'LONG' && parsedTpNative <= effectiveUnitPriceNative) {
        setFeedback({ ok: false, message: t('errTpLongRange') });
        return;
      }
      if (positionIntent.resultSide === 'SHORT' && parsedTpNative >= effectiveUnitPriceNative) {
        setFeedback({ ok: false, message: t('errTpShortRange') });
        return;
      }
    }

    setStep('confirm');
  };

  const handleCancelBeforeExecution = () => {
    setFeedback(null);
    setStep('cancelled_preview');
  };

  const handleConfirmExecute = async () => {
    if (!isValidQty || !isValidLimit) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      if (orderMode === 'STOP') {
        const stopCurrency: 'INR' | 'USD' | 'FX' =
          liveAsset.market === 'forex'
            ? 'FX'
            : liveAsset.nativeCurrency === 'USD'
              ? 'USD'
              : 'INR';
        addSimulatedStopOrder({
          market: liveAsset.market,
          assetId: safeId,
          symbol: liveAsset.symbol,
          name: liveAsset.name,
          side,
          quantity: parsedQty,
          triggerPrice: parsedLimitNative,
          leverage,
          currency: stopCurrency,
          trailingPercent: validTrailPct > 0 ? validTrailPct : null,
        });
        setLastOrderStatus('PENDING');
        setFeedback({
          ok: true,
          message: `Demo STOP ${side} placed: ${parsedQty} ${liveAsset.symbol} triggers @ ${formatNativeAssetPrice({ ...liveAsset, priceNative: parsedLimitNative })} (${leverage}x simulated). View under History → Stop Orders.`,
        });
        setStep('done');
        return;
      }

      const result = await executeDemoOrder(liveAsset, side, parsedQty, {
        orderType,
        limitPriceNative: orderType === 'LIMIT' ? parsedLimitNative : undefined,
        stopLossNative: parsedSlNative,
        takeProfitNative: parsedTpNative,
      });
      if (result.ok) {
        if (prefill?.sourceTag === 'AI_SIGNAL') {
          recordAiAssistedTrade({
            assetId: safeId,
            symbol: liveAsset.symbol,
            market: liveAsset.market,
            side,
            timeframe: prefill.aiMeta?.timeframe || '15m',
            confidence: prefill.aiMeta?.confidence || 0,
          });
        }
        if (validTrailPct > 0 && orderMode === 'MARKET') {
          setTrailingStop(
            safeId,
            liveAsset.market,
            liveAsset.symbol,
            positionIntent.resultSide,
            effectiveUnitPriceNative,
            validTrailPct
          );
        }
        const resultingStatus: OrderStatus =
          result.status || (orderType === 'LIMIT' ? 'PENDING' : 'EXECUTED');
        setLastOrderStatus(resultingStatus);
        setFeedback({
          ok: true,
          message:
            (result.message ||
              (resultingStatus === 'PENDING'
                ? t('pendingOrderSuccessMsg', {
                    side: side === 'BUY' ? t('demoBuy') : t('demoSell'),
                    qty: parsedQty,
                    symbol: liveAsset.symbol,
                    price: formatInr(effectiveUnitPriceInr),
                  })
                : t('orderSuccessMsg', {
                    side: side === 'BUY' ? t('demoBuy') : t('demoSell'),
                    qty: parsedQty,
                    symbol: liveAsset.symbol,
                    price: formatInr(effectiveUnitPriceInr),
                  }))) +
            (validTrailPct > 0 && orderMode === 'MARKET'
              ? ` · Trailing SL ${validTrailPct}% armed.`
              : ''),
        });
        setStep('done');
        void refreshHeldPositionQuotes();
      } else {
        setFeedback(result);
        setStep('entry');
      }
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : t('errQuoteUnavailable'),
      });
      setStep('entry');
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadgeText =
    orderMode === 'STOP'
      ? 'STOP PENDING (SIM)'
      : orderMode === 'LIMIT'
        ? t('statusPending')
        : t('statusExecuted');

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4">
      <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="md:hidden w-10 h-1.5 bg-slate-200 rounded-full mx-auto mt-3" />
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {step === 'confirm'
                ? t('confirmDemoOrder', {
                    side: side === 'BUY' ? t('demoBuy') : t('demoSell'),
                    symbol: liveAsset.symbol,
                  })
                : step === 'cancelled_preview'
                  ? t('statusCancelled')
                  : step === 'done'
                    ? lastOrderStatus === 'PENDING'
                      ? t('pendingOrderPlaced')
                      : t('orderExecuted', { symbol: liveAsset.symbol })
                    : t('demoOrder', { symbol: liveAsset.symbol })}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {liveAsset.name} · {translateMarketName(t, liveAsset.market)} ({liveAsset.exchange})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {!authReady || (firebaseUser && firebaseUser.emailVerified && isSyncingCloud) ? (
            <div className="py-10 text-center space-y-3">
              <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs font-semibold text-slate-600">{t('syncingWalletMsg')}</p>
            </div>
          ) : !isTradingUnlocked && !firebaseUser ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/70 flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-900">{t('loginRequiredTradeTitle')}</div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {t('loginRequiredTradeDesc')}
                  </p>
                </div>
              </div>

              {authTab !== 'forgot' && (
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('login');
                      setAuthAlert(null);
                    }}
                    className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                      authTab === 'login'
                        ? 'bg-white text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('loginBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('register');
                      setAuthAlert(null);
                    }}
                    className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                      authTab === 'register'
                        ? 'bg-white text-emerald-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('registerBtn')}
                  </button>
                </div>
              )}

              {authAlert && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    authAlert.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-800'
                  }`}
                >
                  {authAlert.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  )}
                  <span>{authAlert.message}</span>
                </div>
              )}

              {authTab === 'login' && (
                <form onSubmit={(e) => void handleEmbeddedLogin(e)} className="space-y-3">
                  <div>
                    <label htmlFor="trade-auth-email" className="text-xs font-semibold text-slate-700 block mb-1">
                      {t('emailLabel')}
                    </label>
                    <input
                      id="trade-auth-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      placeholder="name@example.com"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="trade-auth-pass" className="text-xs font-semibold text-slate-700">
                        {t('passwordLabel')}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthTab('forgot');
                          setAuthAlert(null);
                        }}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                      >
                        {t('forgotPasswordLink')}
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="trade-auth-pass"
                        type={showAuthPass ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={authPass}
                        onChange={(e) => setAuthPass(e.target.value)}
                        className="w-full h-10 ps-3.5 pe-10 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        placeholder="••••••••"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAuthPass((v) => !v)}
                        aria-label={showAuthPass ? t('hidePassword') : t('showPassword')}
                        className="absolute end-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500"
                      >
                        {showAuthPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <LogIn className="w-4 h-4" />
                    {t('signInEmailBtn')}
                  </button>

                  <div className="relative flex items-center py-0.5">
                    <div className="flex-grow border-t border-slate-200" />
                    <span className="shrink mx-3 text-[11px] font-bold text-slate-400">{t('orDivider')}</span>
                    <div className="flex-grow border-t border-slate-200" />
                  </div>

                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleEmbeddedGoogle()}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-bold inline-flex items-center justify-center gap-2.5 disabled:opacity-50"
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
                </form>
              )}

              {authTab === 'register' && (
                <form onSubmit={(e) => void handleEmbeddedRegister(e)} className="space-y-3">
                  <div>
                    <label htmlFor="trade-reg-name" className="text-xs font-semibold text-slate-700 block mb-1">
                      {t('fullNameLabel')}
                    </label>
                    <input
                      id="trade-reg-name"
                      type="text"
                      autoComplete="name"
                      required
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      placeholder="Aarav Sharma"
                    />
                  </div>

                  <div>
                    <label htmlFor="trade-reg-email" className="text-xs font-semibold text-slate-700 block mb-1">
                      {t('emailLabel')}
                    </label>
                    <input
                      id="trade-reg-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      placeholder="name@example.com"
                    />
                  </div>

                  <div>
                    <label htmlFor="trade-reg-pass" className="text-xs font-semibold text-slate-700 block mb-1">
                      {t('passwordLabel')}
                    </label>
                    <div className="relative">
                      <input
                        id="trade-reg-pass"
                        type={showAuthPass ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={6}
                        value={authPass}
                        onChange={(e) => setAuthPass(e.target.value)}
                        className="w-full h-10 ps-3.5 pe-10 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        placeholder="••••••••"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAuthPass((v) => !v)}
                        aria-label={showAuthPass ? t('hidePassword') : t('showPassword')}
                        className="absolute end-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500"
                      >
                        {showAuthPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="trade-reg-confirm" className="text-xs font-semibold text-slate-700 block mb-1">
                      {t('confirmPasswordLabel')}
                    </label>
                    <input
                      id="trade-reg-confirm"
                      type={showAuthPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={authConfirmPass}
                      onChange={(e) => setAuthConfirmPass(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      placeholder="••••••••"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <UserPlus className="w-4 h-4" />
                    {t('createAccountBtn')}
                  </button>
                </form>
              )}

              {authTab === 'forgot' && (
                <form onSubmit={(e) => void handleEmbeddedForgot(e)} className="space-y-3">
                  <div>
                    <label htmlFor="trade-forgot-email" className="text-xs font-semibold text-slate-700 block mb-1">
                      {t('emailLabel')}
                    </label>
                    <input
                      id="trade-forgot-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      placeholder="name@example.com"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <KeyRound className="w-4 h-4" />
                    {t('sendResetEmail')}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('login');
                      setAuthAlert(null);
                    }}
                    className="w-full min-h-[40px] rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                    {t('backToLogin')}
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[38px] text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                {t('browseMarketsViewOnly')}
              </button>
            </div>
          ) : !isTradingUnlocked ? (
            <div className="space-y-4 text-center py-2">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
                <Mail className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h4 className="text-base font-bold text-slate-900">{t('verifyEmailTitle')}</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {t('verifyRequiredTradeDesc', { email: firebaseUser?.email || '' })}
                </p>
              </div>

              {authAlert && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 text-start ${
                    authAlert.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-800'
                  }`}
                >
                  <span>{authAlert.message}</span>
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleEmbeddedRefreshVerify()}
                  className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {t('iveVerifiedBtn')}
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleEmbeddedResendVerify()}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('resendVerificationBtn')}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full min-h-[38px] text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  {t('browseMarketsViewOnly')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {liveAsset.isSimulatedIndex && (
                <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-start gap-2">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-700" />
                  <div>
                    <strong>{t('simulatedIndexTrading')}</strong>{' '}
                    {t('simulatedIndexTradingDesc', { symbol: liveAsset.symbol })}
                  </div>
                </div>
              )}

              {step === 'entry' && (
            <form onSubmit={handleReviewOrder} className="space-y-4">
              {/* LONG / SHORT Switch */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => handleSideChange('BUY')}
                  className={`min-h-[44px] rounded-lg text-sm font-bold transition-colors ${
                    side === 'BUY'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  LONG (Buy)
                </button>
                <button
                  type="button"
                  onClick={() => handleSideChange('SELL')}
                  className={`min-h-[44px] rounded-lg text-sm font-bold transition-colors ${
                    side === 'SELL'
                      ? 'bg-red-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  SHORT (Sell)
                </button>
              </div>

              {/* Position Action Intent Pill */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs">
                <span className="font-semibold text-slate-700">{positionIntent.label}</span>
                <span
                  className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md ${
                    positionIntent.resultSide === 'LONG'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-red-50 text-red-700 border border-red-200'
                  }`}
                >
                  {positionIntent.resultSide === 'LONG'
                    ? t('positionSideLong')
                    : t('positionSideShort')}
                </span>
              </div>

              {/* Order Type Selector: Market / Limit / Stop */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700">{t('orderTypeLabel')}</div>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => handleOrderModeChange('MARKET')}
                    className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                      orderMode === 'MARKET'
                        ? 'bg-white text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('marketOrderLabel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOrderModeChange('LIMIT')}
                    className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                      orderMode === 'LIMIT'
                        ? 'bg-white text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('limitOrderLabel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOrderModeChange('STOP')}
                    className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                      orderMode === 'STOP'
                        ? 'bg-white text-amber-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Stop
                  </button>
                </div>
              </div>

              {/* Live Price & Available Balance / Position Box */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                    <span className={`font-bold ${quoteBadge.toneClass}`}>{quoteBadge.label}</span>
                    {liveAsset.lastUpdated && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatQuoteTimestamp(liveAsset.lastUpdated)}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5" dir="ltr">
                    {liveAsset.isSimulatedIndex
                      ? `${liveAsset.priceNative.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} pts`
                      : formatNativeAssetPrice(liveAsset)}
                  </div>
                  {(liveAsset.nativeCurrency !== 'INR' || liveAsset.isSimulatedIndex) && (
                    <div className="text-xs text-slate-500 font-mono tabular-nums" dir="ltr">
                      1 unit = {formatInr(liveAsset.priceInr)}
                    </div>
                  )}
                </div>
                <div className="text-end">
                  <div className="text-xs text-slate-500">
                    {isClosingLongOnly ? t('availableToSell') : t('availableDemoBalanceLabel')}
                  </div>
                  <div className="text-sm font-bold font-mono tabular-nums text-blue-700 mt-0.5" dir="ltr">
                    {isClosingLongOnly
                      ? `${availableLongQty} ${liveAsset.symbol}`
                      : formatInr(account.virtualBalanceInr)}
                  </div>
                  {!isClosingLongOnly && reservedBuyInr > 0 && (
                    <div className="text-[11px] text-amber-700 font-mono tabular-nums">
                      {t('reservedVirtualCash')}: {formatInr(reservedBuyInr)}
                    </div>
                  )}
                  {isClosingLongOnly && reservedSellQty > 0 && (
                    <div className="text-[11px] text-amber-700 font-mono tabular-nums">
                      {t('reservedVirtualQty')}: {reservedSellQty} / {totalHeldQty}
                    </div>
                  )}
                </div>
              </div>

              {/* Limit / Stop Trigger Price Input */}
              {isPriceMode && (
                <div
                  className={`space-y-2 rounded-xl border p-3.5 ${
                    orderMode === 'STOP'
                      ? 'border-amber-200 bg-amber-50/50'
                      : 'border-blue-200 bg-blue-50/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="demo-limit-price" className="text-xs font-semibold text-slate-800">
                      {orderMode === 'STOP'
                        ? `Stop Trigger Price (${liveAsset.nativeCurrency})`
                        : t('limitPriceLabel', { currency: liveAsset.nativeCurrency })}
                    </label>
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        orderMode === 'STOP' ? 'text-amber-700' : 'text-blue-700'
                      }`}
                      dir="ltr"
                    >
                      ≈ {formatInr(effectiveUnitPriceInr)}
                    </span>
                  </div>
                  <input
                    id="demo-limit-price"
                    type="number"
                    step="any"
                    min="0"
                    value={limitPriceInput}
                    onChange={(e) => {
                      setLimitPriceInput(e.target.value);
                      setFeedback(null);
                    }}
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <div className="grid grid-cols-4 gap-1.5">
                    {(orderMode === 'STOP'
                      ? side === 'BUY'
                        ? [
                            { label: 'LTP', f: 1 },
                            { label: '+1%', f: 1.01 },
                            { label: '+2%', f: 1.02 },
                            { label: '+5%', f: 1.05 },
                          ]
                        : [
                            { label: '-5%', f: 0.95 },
                            { label: '-2%', f: 0.98 },
                            { label: '-1%', f: 0.99 },
                            { label: 'LTP', f: 1 },
                          ]
                      : side === 'BUY'
                        ? [
                            { label: '-5%', f: 0.95 },
                            { label: '-2%', f: 0.98 },
                            { label: '-1%', f: 0.99 },
                            { label: 'LTP', f: 1 },
                          ]
                        : [
                            { label: 'LTP', f: 1 },
                            { label: '+1%', f: 1.01 },
                            { label: '+2%', f: 1.02 },
                            { label: '+5%', f: 1.05 },
                          ]
                    ).map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setLimitPriceInput(formatLimitDefault(liveAsset, preset.f))}
                        className="py-1.5 rounded-lg border border-blue-200 bg-white text-[11px] font-bold text-blue-700 hover:bg-blue-50"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-700 leading-relaxed">
                    {orderMode === 'STOP'
                      ? side === 'BUY'
                        ? 'Simulated Stop-Buy triggers when live price rises to or above this level (demo only).'
                        : 'Simulated Stop-Sell triggers when live price drops to or below this level (demo only).'
                      : side === 'BUY'
                        ? t('limitPriceHintBuy')
                        : t('limitPriceHintSell')}
                  </p>
                </div>
              )}

              {/* Synced Investment Amount (₹) & Order Quantity Inputs */}
              <div className="space-y-2">
                {!isClosingLongOnly && effectiveUnitPriceInr > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="demo-invest-inr" className="text-xs font-semibold text-slate-700">
                        Investment Amount (₹)
                      </label>
                      <span className="text-[10.5px] text-slate-500 font-mono">
                        Avail: {formatInr(account.virtualBalanceInr)}
                      </span>
                    </div>
                    <input
                      id="demo-invest-inr"
                      type="number"
                      step="any"
                      min="0"
                      value={qtySource === 'invest' ? investInput : orderTotalInr > 0 ? String(orderTotalInr) : ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setQtySource('invest');
                        setInvestInput(val);
                        const num = Number(val);
                        if (Number.isFinite(num) && num > 0 && effectiveUnitPriceInr > 0) {
                          const rawQty = num / effectiveUnitPriceInr;
                          const isCryptoLike =
                            liveAsset.market === 'bitcoin' || liveAsset.market === 'crypto';
                          setQtyInput(
                            isCryptoLike
                              ? Number(rawQty.toFixed(6)).toString()
                              : Number(rawQty.toFixed(4)).toString()
                          );
                        } else if (!val) {
                          setQtyInput('');
                        }
                        setFeedback(null);
                      }}
                      className="w-full h-11 px-4 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                      placeholder="Enter virtual ₹ to invest"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <label htmlFor="demo-order-qty" className="text-xs font-semibold text-slate-700">
                    {t('quantity', { unit: liveAsset.lotOrUnitLabel })}
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {isClosingLongOnly
                      ? t('available', { qty: availableLongQty })
                      : t('maxAfford', {
                          qty:
                            liveAsset.market === 'bitcoin' || liveAsset.market === 'crypto'
                              ? maxCashAffordQty.toFixed(4)
                              : Math.floor(maxCashAffordQty),
                        })}
                  </span>
                </div>
                <input
                  id="demo-order-qty"
                  type="number"
                  step="any"
                  min="0"
                  value={qtyInput}
                  onChange={(e) => {
                    setQtySource('qty');
                    setQtyInput(e.target.value);
                    setFeedback(null);
                  }}
                  className="w-full h-12 px-4 rounded-xl border border-slate-300 bg-white text-base font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  placeholder={t('enterQuantity')}
                />
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { label: '10%', f: 0.1 },
                    { label: '25%', f: 0.25 },
                    { label: '50%', f: 0.5 },
                    { label: 'Max', f: 0.99 },
                  ].map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      onClick={() => applyAllocation(btn.f)}
                      disabled={isClosingLongOnly && availableLongQty <= 0}
                      className="py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
                {/* Groww-style quick INR amount chips */}
                {!isClosingLongOnly && effectiveUnitPriceInr > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                    <span className="text-[10px] font-semibold text-slate-500 shrink-0">Quick ₹:</span>
                    {[5000, 10000, 25000, 50000, 100000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => {
                          const capped = Math.min(amt, account.virtualBalanceInr);
                          const rawQty = capped / effectiveUnitPriceInr;
                          const isCryptoLike =
                            liveAsset.market === 'bitcoin' || liveAsset.market === 'crypto';
                          const formatted = isCryptoLike
                            ? rawQty.toFixed(4)
                            : String(Math.max(1, Math.floor(rawQty)));
                          setQtyInput(formatted);
                          setFeedback(null);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-emerald-800 whitespace-nowrap shrink-0 transition-colors"
                      >
                        ₹{amt >= 100000 ? `${amt / 100000}L` : `${amt / 1000}K`}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Stop Loss & Take Profit Collapsible Section */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowSlTp((prev) => !prev)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700 hover:bg-slate-100/70 transition-colors"
                >
                  <span>{t('slTpOptionalLabel')}</span>
                  {showSlTp ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>
                {showSlTp && (
                  <div className="p-3.5 pt-2 border-t border-slate-200 space-y-3 bg-white">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="order-sl-input" className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {t('stopLossLabel')} ({liveAsset.nativeCurrency})
                        </label>
                        <input
                          id="order-sl-input"
                          type="number"
                          step="any"
                          min="0"
                          value={stopLossInput}
                          onChange={(e) => {
                            setStopLossInput(e.target.value);
                            setFeedback(null);
                          }}
                          placeholder={formatLimitDefault(
                            liveAsset,
                            positionIntent.resultSide === 'LONG' ? 0.95 : 1.05
                          )}
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label htmlFor="order-tp-input" className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {t('takeProfitLabel')} ({liveAsset.nativeCurrency})
                        </label>
                        <input
                          id="order-tp-input"
                          type="number"
                          step="any"
                          min="0"
                          value={takeProfitInput}
                          onChange={(e) => {
                            setTakeProfitInput(e.target.value);
                            setFeedback(null);
                          }}
                          placeholder={formatLimitDefault(
                            liveAsset,
                            positionIntent.resultSide === 'LONG' ? 1.08 : 0.92
                          )}
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>
                    {/* Delta-style 1-tap SL % & TP % presets */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[10px] font-semibold text-red-600 me-0.5">SL:</span>
                        {[1, 2, 5].map((pct) => {
                          const factor =
                            positionIntent.resultSide === 'LONG' ? 1 - pct / 100 : 1 + pct / 100;
                          return (
                            <button
                              key={`sl-${pct}`}
                              type="button"
                              onClick={() => {
                                const target = effectiveUnitPriceNative * factor;
                                setStopLossInput(formatChartPriceInput(target, liveAsset.market));
                                setFeedback(null);
                              }}
                              className="px-2 py-0.5 rounded bg-red-50 hover:bg-red-100 border border-red-200 text-[10px] font-bold text-red-700"
                            >
                              {positionIntent.resultSide === 'LONG' ? `-${pct}%` : `+${pct}%`}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[10px] font-semibold text-emerald-700 me-0.5">TP:</span>
                        {[2, 5, 10].map((pct) => {
                          const factor =
                            positionIntent.resultSide === 'LONG' ? 1 + pct / 100 : 1 - pct / 100;
                          return (
                            <button
                              key={`tp-${pct}`}
                              type="button"
                              onClick={() => {
                                const target = effectiveUnitPriceNative * factor;
                                setTakeProfitInput(formatChartPriceInput(target, liveAsset.market));
                                setFeedback(null);
                              }}
                              className="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[10px] font-bold text-emerald-700"
                            >
                              {positionIntent.resultSide === 'LONG' ? `+${pct}%` : `-${pct}%`}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    {parsedSlNative &&
                      parsedTpNative &&
                      parsedSlNative > 0 &&
                      parsedTpNative > 0 &&
                      Math.abs(effectiveUnitPriceNative - parsedSlNative) > 0 && (
                        <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-[11px] font-mono">
                          <span className="text-slate-600 font-sans font-semibold">Risk : Reward</span>
                          <span className="font-extrabold text-blue-700">
                            1 :{' '}
                            {(
                              Math.abs(parsedTpNative - effectiveUnitPriceNative) /
                              Math.abs(effectiveUnitPriceNative - parsedSlNative)
                            ).toFixed(2)}
                          </span>
                        </div>
                      )}
                    {/* Trailing Stop Loss % (Simulated) */}
                    <div className="pt-2 border-t border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="order-trail-input" className="text-[11px] font-semibold text-slate-700">
                          Trailing Stop Loss (%)
                        </label>
                        {validTrailPct > 0 && (
                          <span className="text-[10px] font-mono font-bold text-amber-700">
                            Init SL ≈{' '}
                            {formatNativeAssetPrice({
                              ...liveAsset,
                              priceNative:
                                positionIntent.resultSide === 'LONG'
                                  ? effectiveUnitPriceNative * (1 - validTrailPct / 100)
                                  : effectiveUnitPriceNative * (1 + validTrailPct / 100),
                            })}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {[0, 0.5, 1, 2, 5].map((pct) => {
                          const isActive = (pct === 0 && !trailingPctInput) || Number(trailingPctInput) === pct;
                          return (
                            <button
                              key={`trail-${pct}`}
                              type="button"
                              onClick={() => setTrailingPctInput(pct === 0 ? '' : String(pct))}
                              className={`px-2 py-1 rounded-md border text-[10.5px] font-bold transition-colors ${
                                isActive
                                  ? 'bg-amber-500 text-white border-amber-500'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {pct === 0 ? 'Off' : `${pct}%`}
                            </button>
                          );
                        })}
                        <input
                          id="order-trail-input"
                          type="number"
                          step="0.1"
                          min="0"
                          max="50"
                          value={trailingPctInput}
                          onChange={(e) => setTrailingPctInput(e.target.value)}
                          placeholder="Custom"
                          className="w-20 h-7 px-2 rounded-md border border-slate-300 bg-white text-[11px] font-mono text-slate-900"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500">
                      {positionIntent.resultSide === 'LONG' ? t('slLongHint') : t('slShortHint')}
                    </p>
                  </div>
                )}
              </div>

              {/* Demo Leverage & Risk Management Simulator */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    Demo Leverage &amp; Risk Simulator
                  </span>
                  <span className="text-[11px] font-mono font-extrabold text-blue-700">
                    {leverage}x
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {[1, 2, 5, 10, 20, 50, 100].map((lev) => (
                    <button
                      key={lev}
                      type="button"
                      onClick={() => setLeverage(lev)}
                      className={`py-1.5 rounded-lg text-[10.5px] font-mono font-bold transition-colors border ${
                        leverage === lev
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {lev}x
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                  <div className="p-2 rounded-lg bg-white border border-slate-200">
                    <div className="text-[10px] text-slate-500">Sim. Margin ({leverage}x)</div>
                    <div className="font-mono font-bold text-slate-900 mt-0.5" dir="ltr">
                      {formatInr(simMarginInr)}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-white border border-slate-200">
                    <div className="text-[10px] text-slate-500">Est. Liquidation</div>
                    <div className="font-mono font-bold text-red-600 mt-0.5" dir="ltr">
                      {simLiquidationNative
                        ? `${formatNativeAssetPrice({ ...liveAsset, priceNative: simLiquidationNative })}`
                        : 'None (1x)'}
                    </div>
                    {simLiqDistancePct !== null && (
                      <div className="text-[9.5px] text-slate-500 font-mono">
                        {simLiqDistancePct.toFixed(2)}% away
                      </div>
                    )}
                  </div>
                </div>
                {estimatedSlRiskInr !== null && estimatedSlRiskPct !== null && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-red-50/70 border border-red-200 flex items-center justify-between text-[11px]">
                    <span className="text-red-800 font-semibold">Risk at SL</span>
                    <span className="font-mono font-bold text-red-700" dir="ltr">
                      -{formatInr(estimatedSlRiskInr)} ({estimatedSlRiskPct.toFixed(2)}% of wallet)
                    </span>
                  </div>
                )}
              </div>

              {/* Daily Loss Guard, Position Size Calculator & Pre-Trade Checklist */}
              <TradeGuardPanel
                market={liveAsset.market}
                entryNative={effectiveUnitPriceNative}
                stopLossNative={parsedSlNative && Number.isFinite(parsedSlNative) && parsedSlNative > 0 ? parsedSlNative : null}
                fxMultiplier={fxMultiplier}
                closedPositions={closedPositions}
                onApplyQty={(q) => {
                  setQtyInput(String(q));
                  setQtySource('qty');
                  setFeedback(null);
                }}
              />

              {positionIntent.opensMarginShort && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                  {t('shortMarginNote')}
                </div>
              )}

              {/* Order Cost Summary */}
              <div className="border-t border-b border-slate-200 py-3 space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">
                    {positionIntent.opensMarginShort
                      ? t('usedMarginLabel')
                      : t('estimatedOrderValue')}
                  </span>
                  <span className="font-bold font-mono tabular-nums text-slate-900" dir="ltr">
                    {formatInr(orderTotalInr)}
                  </span>
                </div>
                {(() => {
                  const chargeInfo = estimateTradingCharges(liveAsset.market, side, orderTotalInr);
                  const guard = getExecutionGuardrails(liveAsset.market, liveAsset.symbol);
                  const showDetailedCharges = proSuiteOn && chargesEnabled;
                  const marketClosed = liveAsset.quoteStatus === 'closed';
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 inline-flex items-center gap-1.5">
                          {L.estChargesTitle}
                          {proSuiteOn && (
                            <button
                              type="button"
                              onClick={() => setFeatureEnabled('charges', !chargesEnabled)}
                              className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 hover:bg-slate-200"
                            >
                              {chargesEnabled ? L.estChargesToggleOn : L.estChargesToggleOff}
                            </button>
                          )}
                        </span>
                        <span className="font-mono tabular-nums text-amber-700 font-semibold" dir="ltr">
                          {formatInr(showDetailedCharges ? chargeInfo.totalChargesInr : estimatedFeeInr)}
                        </span>
                      </div>
                      {showDetailedCharges && orderTotalInr > 0 && (
                        <div className="rounded-lg bg-slate-50 border border-slate-200 p-2 text-[10.5px] text-slate-600 space-y-1 font-mono tabular-nums">
                          <div className="flex justify-between">
                            <span className="font-sans">{L.brokerage}</span>
                            <span>{formatInr(chargeInfo.brokerageInr)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans">{L.taxesAndFees}</span>
                            <span>
                              {formatInr(
                                chargeInfo.sttOrRegulatoryInr +
                                  chargeInfo.exchangeAndSebiInr +
                                  chargeInfo.stampDutyInr +
                                  chargeInfo.gstInr
                              )}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans">{L.estSpread} ({guard.spreadBps} bps)</span>
                            <span>{formatInr(chargeInfo.estimatedSpreadInr)}</span>
                          </div>
                          <div className="text-[9.5px] font-sans text-slate-500 pt-0.5 border-t border-slate-200">
                            {chargeInfo.noteLabel} ({chargeInfo.effectivePct.toFixed(3)}%)
                          </div>
                        </div>
                      )}
                      {guard.lotSizeHint && (
                        <div className="text-[10.5px] text-slate-500 flex items-center justify-between">
                          <span>{L.lotHint}</span>
                          <span className="font-mono font-bold text-slate-700">
                            1 lot = {guard.lotSizeHint} qty
                          </span>
                        </div>
                      )}
                      {marketClosed && guard.amoWhenClosed && (
                        <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[10.5px] text-amber-900">
                          {L.amoHint}
                        </div>
                      )}
                    </div>
                  );
                })()}
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 font-semibold">Required Balance</span>
                  <span
                    className={`font-mono tabular-nums font-bold ${
                      !isClosingLongOnly && requiredBalanceInr > account.virtualBalanceInr
                        ? 'text-red-600'
                        : 'text-slate-900'
                    }`}
                    dir="ltr"
                  >
                    {formatInr(requiredBalanceInr)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">{t('estPostTradeCash')}</span>
                  <span
                    dir="ltr"
                    className={`font-mono tabular-nums font-semibold ${
                      estimatedPostBalance < 0 ? 'text-red-600' : 'text-slate-800'
                    }`}
                  >
                    {formatInr(estimatedPostBalance)}
                  </span>
                </div>
              </div>

              {feedback && (
                <div className="p-3 rounded-xl border bg-red-50 border-red-200 text-red-800 text-xs font-medium flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{feedback.message}</span>
                </div>
              )}

              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <ShieldAlert className="w-4 h-4 shrink-0 text-blue-600" />
                <span>{t('demoOnlyWarning')}</span>
              </div>

              <button
                type="submit"
                disabled={!isValidQty || !isValidLimit}
                className={`w-full min-h-[48px] rounded-xl text-sm font-bold text-white shadow-sm transition-colors disabled:opacity-50 ${
                  orderMode === 'STOP'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : side === 'BUY'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {orderMode === 'STOP'
                  ? `Review Stop ${side} (${formatInr(orderTotalInr)})`
                  : orderMode === 'LIMIT'
                    ? side === 'BUY'
                      ? t('placeLimitBuy', { total: formatInr(orderTotalInr) })
                      : t('placeLimitSell', { total: formatInr(orderTotalInr) })
                    : side === 'BUY'
                      ? t('reviewDemoBuy', { total: formatInr(orderTotalInr) })
                      : t('reviewDemoSell', { total: formatInr(orderTotalInr) })}
              </button>
            </form>
          )}

          {/* ORDER CONFIRMATION SCREEN (WITH CANCEL ORDER BEFORE EXECUTION) */}
          {step === 'confirm' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('orderSide')}</span>
                  <span className={`font-bold ${side === 'BUY' ? 'text-emerald-700' : 'text-red-700'}`}>
                    {side === 'BUY' ? t('demoBuy') : t('demoSell')} ({positionIntent.label})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('orderTypeLabel')}</span>
                  <span className="font-bold text-slate-900">
                    {orderMode === 'STOP'
                      ? `STOP (${leverage}x sim)`
                      : orderMode === 'LIMIT'
                        ? `${t('limitOrderLabel')} (${leverage}x sim)`
                        : `${t('marketOrderLabel')} (${leverage}x sim)`}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('instrument')}</span>
                  <span className="font-bold text-slate-900">
                    {liveAsset.symbol} ({liveAsset.exchange})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('qtyLabel')}</span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {parsedQty} {liveAsset.lotOrUnitLabel}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">
                    {orderType === 'LIMIT'
                      ? `${t('limitPriceShort')} (${quoteBadge.label})`
                      : `${t('executionPrice')} (${quoteBadge.label})`}
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-900" dir="ltr">
                    {formatInr(effectiveUnitPriceInr)}
                    {liveAsset.nativeCurrency !== 'INR' && (
                      <span className="text-xs font-normal text-slate-500 ms-1">
                        ({formatNativeAssetPrice({ ...liveAsset, priceNative: effectiveUnitPriceNative })})
                      </span>
                    )}
                  </span>
                </div>
                {(parsedSlNative !== null || parsedTpNative !== null) && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">SL / TP</span>
                    <span className="font-mono tabular-nums font-bold text-slate-800" dir="ltr">
                      {parsedSlNative !== null
                        ? `${t('stopLossLabel')}: ${formatNativeAssetPrice({ ...liveAsset, priceNative: parsedSlNative })}`
                        : ''}
                      {parsedSlNative !== null && parsedTpNative !== null ? ' · ' : ''}
                      {parsedTpNative !== null
                        ? `${t('takeProfitLabel')}: ${formatNativeAssetPrice({ ...liveAsset, priceNative: parsedTpNative })}`
                        : ''}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('orderStatusLabel')}</span>
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-md ${
                      orderType === 'LIMIT'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    }`}
                  >
                    {statusBadgeText}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                  <span className="text-xs text-slate-500">Est. Trading Fee (0.05% sim.)</span>
                  <span className="text-xs font-bold font-mono tabular-nums text-amber-700" dir="ltr">
                    {formatInr(estimatedFeeInr)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">Required Balance (incl. fee)</span>
                  <span className="text-base font-extrabold font-mono tabular-nums text-slate-900" dir="ltr">
                    {formatInr(requiredBalanceInr)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">{t('remainingVirtualCash')}</span>
                  <span className="font-mono tabular-nums font-semibold text-blue-700" dir="ltr">
                    {formatInr(estimatedPostBalance)}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                {/* Slide-to-Confirm Order Guard */}
                <div
                  className={`relative h-12 rounded-xl border px-3 flex items-center overflow-hidden ${
                    side === 'BUY'
                      ? 'bg-emerald-50 border-emerald-200'
                      : 'bg-red-50 border-red-200'
                  }`}
                >
                  <div
                    className={`pointer-events-none absolute inset-y-0 start-0 transition-all ${
                      side === 'BUY' ? 'bg-emerald-200/70' : 'bg-red-200/70'
                    }`}
                    style={{ width: `${slideProgress}%` }}
                  />
                  <span className="pointer-events-none relative z-10 w-full text-center text-[11px] font-extrabold text-slate-700">
                    {submitting
                      ? t('executing')
                      : side === 'BUY'
                        ? '⟶ Slide to Confirm BUY'
                        : '⟶ Slide to Confirm SELL'}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    disabled={submitting}
                    aria-label={side === 'BUY' ? 'Slide to confirm buy' : 'Slide to confirm sell'}
                    value={slideProgress}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setSlideProgress(val);
                      if (val >= 96 && !submitting) {
                        setSlideProgress(100);
                        void handleConfirmExecute();
                      }
                    }}
                    onMouseUp={() => {
                      if (slideProgress < 96) setSlideProgress(0);
                    }}
                    onTouchEnd={() => {
                      if (slideProgress < 96) setSlideProgress(0);
                    }}
                    className="absolute inset-0 z-20 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmExecute()}
                  className={`w-full min-h-[48px] rounded-xl text-sm font-bold text-white shadow-sm transition-colors disabled:opacity-50 ${
                    side === 'BUY'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {submitting
                    ? t('executing')
                    : side === 'BUY'
                      ? t('confirmBuy')
                      : t('confirmSell')}
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setStep('entry')}
                    className="min-h-[44px] rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50"
                  >
                    {t('editOrder')}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleCancelBeforeExecution}
                    className="min-h-[44px] rounded-xl border border-red-200 bg-red-50 text-xs sm:text-sm font-bold text-red-700 hover:bg-red-100 inline-flex items-center justify-center gap-1.5"
                  >
                    <Ban className="w-4 h-4" />
                    {t('cancelOrderBtn')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* CANCELLED BEFORE EXECUTION FEEDBACK */}
          {step === 'cancelled_preview' && (
            <div className="space-y-4 text-center py-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
                <Ban className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-slate-900">{t('statusCancelled')}</h4>
                <p className="text-xs text-slate-600">
                  {liveAsset.symbol} · {side === 'BUY' ? t('demoBuy') : t('demoSell')} ({parsedQty}{' '}
                  {liveAsset.lotOrUnitLabel})
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setStep('entry')}
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  {t('placeAnotherOrder')}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                >
                  {t('done')}
                </button>
              </div>
            </div>
          )}

          {/* ORDER EXECUTED OR PENDING PLACED */}
          {step === 'done' && feedback?.ok && (
            <div className="space-y-4 text-center py-2">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                  lastOrderStatus === 'PENDING'
                    ? 'bg-amber-50 text-amber-600'
                    : 'bg-emerald-50 text-emerald-600'
                }`}
              >
                {lastOrderStatus === 'PENDING' ? (
                  <Clock className="w-7 h-7" />
                ) : (
                  <CheckCircle2 className="w-7 h-7" />
                )}
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-slate-900">
                  {lastOrderStatus === 'PENDING'
                    ? t('pendingOrderPlaced')
                    : t('virtualOrderExecuted')}
                </h4>
                <p className="text-xs text-slate-600">{feedback.message}</p>
              </div>

              {openPos && (() => {
                const metric = positionMetrics[openPos.assetId];
                const isLongPos = openPos.positionSide === 'LONG';
                const liveCurrInr =
                  metric?.currentPriceInr ??
                  (liveAsset.priceInr > 0 ? liveAsset.priceInr : openPos.avgBuyPriceInr);
                const livePnlInr =
                  metric?.unrealizedPnlInr ??
                  (isLongPos
                    ? (liveCurrInr - openPos.avgBuyPriceInr) * openPos.quantity
                    : (openPos.avgBuyPriceInr - liveCurrInr) * openPos.quantity);
                const livePnlPct =
                  metric?.unrealizedPnlPercent ??
                  (openPos.usedMarginInr > 0 ? (livePnlInr / openPos.usedMarginInr) * 100 : 0);
                const isPnlUp = livePnlInr >= 0;
                const isFeedLive =
                  liveAsset.market === 'bitcoin' ||
                  liveAsset.market === 'crypto' ||
                  liveAsset.quoteStatus === 'live';

                return (
                  <div
                    className={`rounded-xl border p-3.5 text-start space-y-2 ${
                      isPnlUp
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : 'border-red-200 bg-red-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isFeedLive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                          }`}
                        />
                        {isFeedLive ? 'LIVE P&L' : 'P&L'} · {isLongPos ? t('positionSideLong') : t('positionSideShort')}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-600" dir="ltr">
                        <LiveTickFlash value={liveCurrInr}>{formatInr(liveCurrInr)}</LiveTickFlash>
                      </span>
                    </div>
                    <div
                      dir="ltr"
                      className={`text-xl font-extrabold font-mono tabular-nums ${
                        isPnlUp ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      <LiveTickFlash value={livePnlInr}>
                        {formatSignedInr(livePnlInr)} ({formatSignedPercent(livePnlPct)})
                      </LiveTickFlash>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono tabular-nums">
                      <span>Avg: {formatInr(openPos.avgBuyPriceInr)}</span>
                      <span>
                        Qty: {openPos.quantity} {liveAsset.symbol}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('updatedVirtualBalance')}</span>
                  <span className="font-mono tabular-nums font-bold text-blue-700" dir="ltr">
                    {formatInr(account.virtualBalanceInr)}
                  </span>
                </div>
                {reservedBuyInr > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">{t('reservedVirtualCash')}</span>
                    <span className="font-mono tabular-nums font-bold text-amber-700" dir="ltr">
                      {formatInr(reservedBuyInr)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('openHolding', { symbol: liveAsset.symbol })}</span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {totalHeldQty} {t('units')}
                    {openPos && (
                      <span className="ms-1 text-blue-700">({openPos.positionSide})</span>
                    )}
                    {reservedSellQty > 0 && (
                      <span className="text-amber-700 ms-1">
                        ({t('reservedVirtualQty')}: {reservedSellQty})
                      </span>
                    )}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setStep('entry');
                    setFeedback(null);
                  }}
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  {t('placeAnotherOrder')}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                >
                  {t('done')}
                </button>
              </div>
            </div>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
