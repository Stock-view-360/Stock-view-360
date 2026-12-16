import type {
  BackendPortfolioValuation,
  ClosePositionReason,
  ClosedPosition,
  DataSourceMode,
  DemoPosition,
  DemoTrade,
  EvaluatedPositionMetric,
  MarketAsset,
  MarketId,
  NativeCurrency,
  OrderType,
  PositionSide,
  TradeAction,
} from '../src/types/market.ts';

export const INITIAL_VIRTUAL_BALANCE_INR = 1_000_000;

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

export function round8(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e8) / 1e8;
}

export function sanitizeId(raw: string): string {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

export function normalizePosition(pos: DemoPosition): DemoPosition {
  const positionSide: PositionSide = pos.positionSide === 'SHORT' ? 'SHORT' : 'LONG';
  const quantity = Number(pos.quantity) || 0;
  const avgBuyPriceInr = Number(pos.avgBuyPriceInr) || 0;
  const avgBuyPriceNative = Number(pos.avgBuyPriceNative) || 0;
  const entryPriceInr =
    typeof pos.entryPriceInr === 'number' && pos.entryPriceInr > 0
      ? pos.entryPriceInr
      : avgBuyPriceInr;
  const entryPriceNative =
    typeof pos.entryPriceNative === 'number' && pos.entryPriceNative > 0
      ? pos.entryPriceNative
      : avgBuyPriceNative;
  const investedInr =
    typeof pos.investedInr === 'number' && pos.investedInr > 0
      ? pos.investedInr
      : round2(quantity * avgBuyPriceInr);
  const usedMarginInr =
    typeof pos.usedMarginInr === 'number' && pos.usedMarginInr >= 0
      ? pos.usedMarginInr
      : investedInr;
  const updatedAt = pos.updatedAt || new Date().toISOString();
  const openedAt = pos.openedAt || updatedAt;

  return {
    ...pos,
    id: sanitizeId(pos.id || pos.assetId),
    assetId: sanitizeId(pos.assetId),
    positionSide,
    quantity,
    entryPriceInr,
    entryPriceNative,
    avgBuyPriceInr,
    avgBuyPriceNative,
    investedInr,
    usedMarginInr,
    openedAt,
    updatedAt,
  };
}

export interface SlTpValidationResult {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  stopLossNative?: number;
  stopLossInr?: number;
  takeProfitNative?: number;
  takeProfitInr?: number;
}

export function validateAndConvertSlTp(
  positionSide: PositionSide,
  referencePriceNative: number,
  fxMultiplier: number,
  stopLossNativeInput?: number | null,
  takeProfitNativeInput?: number | null
): SlTpValidationResult {
  const sl =
    stopLossNativeInput !== undefined && stopLossNativeInput !== null && stopLossNativeInput !== 0
      ? Number(stopLossNativeInput)
      : undefined;
  const tp =
    takeProfitNativeInput !== undefined && takeProfitNativeInput !== null && takeProfitNativeInput !== 0
      ? Number(takeProfitNativeInput)
      : undefined;

  if (sl !== undefined && (!Number.isFinite(sl) || sl <= 0)) {
    return {
      ok: false,
      errorCode: 'ERR_INVALID_SL',
      errorMessage: 'Stop Loss must be a valid number greater than zero.',
    };
  }
  if (tp !== undefined && (!Number.isFinite(tp) || tp <= 0)) {
    return {
      ok: false,
      errorCode: 'ERR_INVALID_TP',
      errorMessage: 'Take Profit must be a valid number greater than zero.',
    };
  }

  if (positionSide === 'LONG') {
    if (sl !== undefined && sl >= referencePriceNative) {
      return {
        ok: false,
        errorCode: 'ERR_SL_LONG_RANGE',
        errorMessage: 'For a LONG position, Stop Loss must be below the current/entry price.',
      };
    }
    if (tp !== undefined && tp <= referencePriceNative) {
      return {
        ok: false,
        errorCode: 'ERR_TP_LONG_RANGE',
        errorMessage: 'For a LONG position, Take Profit must be above the current/entry price.',
      };
    }
  } else {
    if (sl !== undefined && sl <= referencePriceNative) {
      return {
        ok: false,
        errorCode: 'ERR_SL_SHORT_RANGE',
        errorMessage: 'For a SHORT position, Stop Loss must be above the current/entry price.',
      };
    }
    if (tp !== undefined && tp >= referencePriceNative) {
      return {
        ok: false,
        errorCode: 'ERR_TP_SHORT_RANGE',
        errorMessage: 'For a SHORT position, Take Profit must be below the current/entry price.',
      };
    }
  }

  return {
    ok: true,
    stopLossNative: sl,
    stopLossInr: sl !== undefined ? round4(sl * fxMultiplier) : undefined,
    takeProfitNative: tp,
    takeProfitInr: tp !== undefined ? round4(tp * fxMultiplier) : undefined,
  };
}

export interface QuoteInput {
  assetId: string;
  symbol: string;
  name: string;
  market: MarketId;
  exchange: string;
  nativeCurrency: NativeCurrency;
  priceNative: number;
  priceInr: number;
  changePercent?: number;
  dataSource: DataSourceMode;
}

export interface ExecuteOrderInput {
  uid: string;
  virtualBalanceInr: number;
  realizedPnlInr: number;
  positions: DemoPosition[];
  pendingOrders: DemoTrade[];
  quote: QuoteInput;
  side: 'BUY' | 'SELL';
  quantity: number;
  orderType: OrderType;
  limitPriceNative?: number;
  stopLossNative?: number | null;
  takeProfitNative?: number | null;
  nowIso?: string;
}

export interface PositionMutationResult {
  ok: boolean;
  errorCode?: string;
  message: string;
  status: 'PENDING' | 'EXECUTED' | 'CANCELLED' | 'REJECTED';
  orderId?: string;
  newBalanceInr: number;
  newRealizedPnlInr: number;
  upsertedPosition?: DemoPosition | null;
  deletedPositionAssetId?: string | null;
  closedPosition?: ClosedPosition | null;
  createdTrade?: DemoTrade | null;
  updatedTrade?: DemoTrade | null;
}

export function getFxMultiplier(quote: Pick<QuoteInput, 'nativeCurrency' | 'priceNative' | 'priceInr'>): number {
  if (quote.nativeCurrency === 'INR' || quote.priceNative <= 0) return 1;
  return quote.priceInr / quote.priceNative;
}

export function computeReservedSellQuantityMap(pendingOrders: DemoTrade[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const o of pendingOrders) {
    if (o.status === 'PENDING' && (!o.reservedInr || o.reservedInr === 0)) {
      const key = sanitizeId(o.assetId);
      map.set(key, round8((map.get(key) || 0) + o.quantity));
    }
  }
  return map;
}

function makeRejectedMutation(
  input: ExecuteOrderInput,
  orderPriceNative: number,
  orderPriceInr: number,
  orderTotalInr: number,
  errorCode: string,
  reason: string,
  nowIso: string
): PositionMutationResult {
  const safeAssetId = sanitizeId(input.quote.assetId);
  const tradeId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const rejectedTrade: DemoTrade = {
    id: tradeId,
    uid: input.uid,
    assetId: safeAssetId,
    symbol: input.quote.symbol.slice(0, 30),
    name: input.quote.name.slice(0, 120),
    market: input.quote.market,
    exchange: input.quote.exchange.slice(0, 30),
    side: input.side,
    orderType: input.orderType,
    status: 'REJECTED',
    quantity: input.quantity,
    priceNative: orderPriceNative,
    priceInr: orderPriceInr,
    limitPriceNative: input.orderType === 'LIMIT' ? input.limitPriceNative : undefined,
    limitPriceInr: input.orderType === 'LIMIT' ? orderPriceInr : undefined,
    totalInr: orderTotalInr > 0 ? orderTotalInr : 0.01,
    reservedInr: 0,
    realizedPnlInr: 0,
    dataSource: input.quote.dataSource,
    rejectionReason: reason.slice(0, 240),
    createdAt: nowIso,
    executedAt: nowIso,
  };

  return {
    ok: false,
    errorCode,
    message: reason,
    status: 'REJECTED',
    orderId: tradeId,
    newBalanceInr: input.virtualBalanceInr,
    newRealizedPnlInr: input.realizedPnlInr,
    createdTrade: rejectedTrade,
  };
}

export function calculateExecuteDemoOrder(input: ExecuteOrderInput): PositionMutationResult {
  const nowIso = input.nowIso || new Date().toISOString();
  const safeAssetId = sanitizeId(input.quote.assetId);
  const quantity = Number(input.quantity);

  if (!Number.isFinite(quantity) || quantity <= 0) {
    return {
      ok: false,
      errorCode: 'ERR_INVALID_QTY',
      message: 'Please enter a valid quantity greater than zero.',
      status: 'REJECTED',
      newBalanceInr: input.virtualBalanceInr,
      newRealizedPnlInr: input.realizedPnlInr,
    };
  }

  if (!Number.isFinite(input.quote.priceInr) || input.quote.priceInr <= 0 || !Number.isFinite(input.quote.priceNative) || input.quote.priceNative <= 0) {
    return {
      ok: false,
      errorCode: 'ERR_QUOTE_UNAVAILABLE',
      message: 'Real-time price quote is not available for this instrument.',
      status: 'REJECTED',
      newBalanceInr: input.virtualBalanceInr,
      newRealizedPnlInr: input.realizedPnlInr,
    };
  }

  const fxMultiplier = getFxMultiplier(input.quote);
  let orderPriceNative = input.quote.priceNative;
  let orderPriceInr = input.quote.priceInr;
  let limitPriceNative: number | undefined;
  let limitPriceInr: number | undefined;

  if (input.orderType === 'LIMIT') {
    const reqLimit = Number(input.limitPriceNative);
    if (!Number.isFinite(reqLimit) || reqLimit <= 0) {
      return {
        ok: false,
        errorCode: 'ERR_INVALID_LIMIT',
        message: 'Please enter a valid limit price greater than zero.',
        status: 'REJECTED',
        newBalanceInr: input.virtualBalanceInr,
        newRealizedPnlInr: input.realizedPnlInr,
      };
    }
    orderPriceNative = reqLimit;
    orderPriceInr = round4(reqLimit * fxMultiplier);
    limitPriceNative = reqLimit;
    limitPriceInr = orderPriceInr;
  }

  const orderTotalInr = round2(quantity * orderPriceInr);
  if (orderTotalInr <= 0) {
    return {
      ok: false,
      errorCode: 'ERR_INVALID_QTY',
      message: 'Order total must be greater than zero.',
      status: 'REJECTED',
      newBalanceInr: input.virtualBalanceInr,
      newRealizedPnlInr: input.realizedPnlInr,
    };
  }

  const rawPos = input.positions.find((p) => sanitizeId(p.assetId) === safeAssetId);
  const existingPos = rawPos ? normalizePosition(rawPos) : undefined;
  const tradeId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  // 1) LIMIT ORDER -> Place PENDING without touching Open Positions yet
  if (input.orderType === 'LIMIT') {
    const targetSideForSlTp: PositionSide = input.side === 'BUY' ? 'LONG' : 'SHORT';
    const slTp = validateAndConvertSlTp(
      targetSideForSlTp,
      orderPriceNative,
      fxMultiplier,
      input.stopLossNative,
      input.takeProfitNative
    );
    if (!slTp.ok) {
      return makeRejectedMutation(
        input,
        orderPriceNative,
        orderPriceInr,
        orderTotalInr,
        slTp.errorCode || 'ERR_INVALID_SL_TP',
        slTp.errorMessage || 'Invalid Stop Loss or Take Profit.',
        nowIso
      );
    }

    // Determine whether this limit order reduces an existing opposite position or requires margin reservation
    const reducesExistingOpposite =
      existingPos &&
      ((input.side === 'SELL' && existingPos.positionSide === 'LONG') ||
        (input.side === 'BUY' && existingPos.positionSide === 'SHORT'));

    const reservedCloseQtyMap = computeReservedSellQuantityMap(input.pendingOrders);
    const alreadyReservedCloseQty = reservedCloseQtyMap.get(safeAssetId) || 0;
    const unreservedPosQty = existingPos
      ? Math.max(0, round8(existingPos.quantity - alreadyReservedCloseQty))
      : 0;

    let reservedInr = orderTotalInr;
    if (reducesExistingOpposite) {
      if (quantity <= unreservedPosQty + 1e-8) {
        // Strictly closing/reducing existing opposite position -> reserve held quantity instead of extra cash
        reservedInr = 0;
      } else {
        // Closing existing opposite + opening reverse position for excess
        const excessQty = round8(quantity - unreservedPosQty);
        reservedInr = round2(excessQty * orderPriceInr);
      }
    }

    if (reservedInr > input.virtualBalanceInr + 1e-6) {
      return makeRejectedMutation(
        input,
        orderPriceNative,
        orderPriceInr,
        orderTotalInr,
        'ERR_INSUFFICIENT_BALANCE',
        `Insufficient demo balance. Required margin: ₹${reservedInr.toFixed(2)}, Available: ₹${input.virtualBalanceInr.toFixed(2)}.`,
        nowIso
      );
    }

    const newBalanceInr = round2(input.virtualBalanceInr - reservedInr);
    const pendingOrder: DemoTrade = {
      id: tradeId,
      uid: input.uid,
      assetId: safeAssetId,
      symbol: input.quote.symbol.slice(0, 30),
      name: input.quote.name.slice(0, 120),
      market: input.quote.market,
      exchange: input.quote.exchange.slice(0, 30),
      side: input.side,
      orderType: 'LIMIT',
      status: 'PENDING',
      positionSide: targetSideForSlTp,
      tradeAction: 'LIMIT_ORDER',
      quantity,
      priceNative: orderPriceNative,
      priceInr: orderPriceInr,
      limitPriceNative,
      limitPriceInr,
      stopLossNative: slTp.stopLossNative,
      stopLossInr: slTp.stopLossInr,
      takeProfitNative: slTp.takeProfitNative,
      takeProfitInr: slTp.takeProfitInr,
      totalInr: orderTotalInr,
      reservedInr,
      realizedPnlInr: 0,
      dataSource: input.quote.dataSource,
      createdAt: nowIso,
      executedAt: nowIso,
    };

    return {
      ok: true,
      status: 'PENDING',
      orderId: tradeId,
      message: `Pending Limit ${input.side} placed: ${quantity} ${input.quote.symbol}`,
      newBalanceInr,
      newRealizedPnlInr: input.realizedPnlInr,
      createdTrade: pendingOrder,
    };
  }

  // 2) MARKET ORDER -> Immediate Position Execution on Backend
  // Case 2A: BUY
  if (input.side === 'BUY') {
    if (!existingPos || existingPos.positionSide === 'LONG') {
      // Open LONG or Add to LONG with weighted average entry price
      if (orderTotalInr > input.virtualBalanceInr + 1e-6) {
        return makeRejectedMutation(
          input,
          orderPriceNative,
          orderPriceInr,
          orderTotalInr,
          'ERR_INSUFFICIENT_BALANCE',
          `Insufficient demo balance. Order requires ₹${orderTotalInr.toFixed(2)}, available is ₹${input.virtualBalanceInr.toFixed(2)}.`,
          nowIso
        );
      }

      const newQty = existingPos ? round8(existingPos.quantity + quantity) : quantity;
      const newAvgInr = existingPos
        ? (existingPos.avgBuyPriceInr * existingPos.quantity + orderPriceInr * quantity) / newQty
        : orderPriceInr;
      const newAvgNative = existingPos
        ? (existingPos.avgBuyPriceNative * existingPos.quantity + orderPriceNative * quantity) / newQty
        : orderPriceNative;
      const newUsedMarginInr = existingPos
        ? round2(existingPos.usedMarginInr + orderTotalInr)
        : orderTotalInr;

      const requestedSl =
        input.stopLossNative !== undefined ? input.stopLossNative : existingPos?.stopLossNative;
      const requestedTp =
        input.takeProfitNative !== undefined ? input.takeProfitNative : existingPos?.takeProfitNative;

      const slTp = validateAndConvertSlTp('LONG', orderPriceNative, fxMultiplier, requestedSl, requestedTp);
      if (!slTp.ok) {
        return makeRejectedMutation(
          input,
          orderPriceNative,
          orderPriceInr,
          orderTotalInr,
          slTp.errorCode || 'ERR_INVALID_SL_TP',
          slTp.errorMessage || 'Invalid Stop Loss or Take Profit for LONG position.',
          nowIso
        );
      }

      const updatedPos: DemoPosition = {
        id: safeAssetId,
        uid: input.uid,
        assetId: safeAssetId,
        symbol: input.quote.symbol.slice(0, 30),
        name: input.quote.name.slice(0, 120),
        market: input.quote.market,
        exchange: input.quote.exchange.slice(0, 30),
        nativeCurrency: input.quote.nativeCurrency,
        positionSide: 'LONG',
        quantity: newQty,
        entryPriceInr: existingPos ? existingPos.entryPriceInr : orderPriceInr,
        entryPriceNative: existingPos ? existingPos.entryPriceNative : orderPriceNative,
        avgBuyPriceInr: round4(newAvgInr),
        avgBuyPriceNative: round8(newAvgNative),
        investedInr: newUsedMarginInr,
        usedMarginInr: newUsedMarginInr,
        stopLossNative: slTp.stopLossNative,
        stopLossInr: slTp.stopLossInr,
        takeProfitNative: slTp.takeProfitNative,
        takeProfitInr: slTp.takeProfitInr,
        openedAt: existingPos ? existingPos.openedAt : nowIso,
        updatedAt: nowIso,
      };

      const newBalanceInr = round2(input.virtualBalanceInr - orderTotalInr);
      const tradeAction: TradeAction = existingPos ? 'ADD_LONG' : 'OPEN_LONG';
      const newTrade: DemoTrade = {
        id: tradeId,
        uid: input.uid,
        assetId: safeAssetId,
        symbol: input.quote.symbol.slice(0, 30),
        name: input.quote.name.slice(0, 120),
        market: input.quote.market,
        exchange: input.quote.exchange.slice(0, 30),
        side: 'BUY',
        orderType: 'MARKET',
        status: 'EXECUTED',
        positionSide: 'LONG',
        tradeAction,
        quantity,
        priceNative: orderPriceNative,
        priceInr: orderPriceInr,
        stopLossNative: slTp.stopLossNative,
        stopLossInr: slTp.stopLossInr,
        takeProfitNative: slTp.takeProfitNative,
        takeProfitInr: slTp.takeProfitInr,
        totalInr: orderTotalInr,
        reservedInr: 0,
        realizedPnlInr: 0,
        dataSource: input.quote.dataSource,
        createdAt: nowIso,
        executedAt: nowIso,
      };

      return {
        ok: true,
        status: 'EXECUTED',
        orderId: tradeId,
        message: existingPos
          ? `Added ${quantity} to LONG ${input.quote.symbol}`
          : `Opened LONG ${quantity} ${input.quote.symbol}`,
        newBalanceInr,
        newRealizedPnlInr: input.realizedPnlInr,
        upsertedPosition: updatedPos,
        createdTrade: newTrade,
      };
    }

    // Existing position is SHORT -> Buying covers / reduces / flips SHORT -> LONG
    const coverQty = Math.min(quantity, existingPos.quantity);
    const excessLongQty = round8(quantity - coverQty);
    const isFlip = excessLongQty > 1e-7;
    const isFullCover = isFlip || round8(existingPos.quantity - coverQty) <= 1e-7;

    const releasedMarginInr = isFullCover
      ? existingPos.usedMarginInr
      : round2((coverQty / existingPos.quantity) * existingPos.usedMarginInr);
    const realizedShortPnlInr = round2((existingPos.avgBuyPriceInr - orderPriceInr) * coverQty);
    const realizedShortPct =
      releasedMarginInr > 0 ? round2((realizedShortPnlInr / releasedMarginInr) * 100) : 0;

    const balanceAfterCover = round2(input.virtualBalanceInr + releasedMarginInr + realizedShortPnlInr);
    const excessCostInr = isFlip ? round2(excessLongQty * orderPriceInr) : 0;

    if (isFlip && excessCostInr > balanceAfterCover + 1e-6) {
      return makeRejectedMutation(
        input,
        orderPriceNative,
        orderPriceInr,
        orderTotalInr,
        'ERR_INSUFFICIENT_BALANCE',
        `Insufficient demo balance to flip from SHORT to LONG.`,
        nowIso
      );
    }

    let upsertedPosition: DemoPosition | null = null;
    let deletedPositionAssetId: string | null = null;

    if (isFlip) {
      const slTp = validateAndConvertSlTp(
        'LONG',
        orderPriceNative,
        fxMultiplier,
        input.stopLossNative,
        input.takeProfitNative
      );
      if (!slTp.ok) {
        return makeRejectedMutation(
          input,
          orderPriceNative,
          orderPriceInr,
          orderTotalInr,
          slTp.errorCode || 'ERR_INVALID_SL_TP',
          slTp.errorMessage || 'Invalid Stop Loss or Take Profit.',
          nowIso
        );
      }

      upsertedPosition = {
        id: safeAssetId,
        uid: input.uid,
        assetId: safeAssetId,
        symbol: input.quote.symbol.slice(0, 30),
        name: input.quote.name.slice(0, 120),
        market: input.quote.market,
        exchange: input.quote.exchange.slice(0, 30),
        nativeCurrency: input.quote.nativeCurrency,
        positionSide: 'LONG',
        quantity: excessLongQty,
        entryPriceInr: orderPriceInr,
        entryPriceNative: orderPriceNative,
        avgBuyPriceInr: orderPriceInr,
        avgBuyPriceNative: orderPriceNative,
        investedInr: excessCostInr,
        usedMarginInr: excessCostInr,
        stopLossNative: slTp.stopLossNative,
        stopLossInr: slTp.stopLossInr,
        takeProfitNative: slTp.takeProfitNative,
        takeProfitInr: slTp.takeProfitInr,
        openedAt: nowIso,
        updatedAt: nowIso,
      };
    } else if (isFullCover) {
      deletedPositionAssetId = safeAssetId;
    } else {
      const remainingQty = round8(existingPos.quantity - coverQty);
      const remainingMargin = round2(existingPos.usedMarginInr - releasedMarginInr);
      upsertedPosition = {
        ...existingPos,
        quantity: remainingQty,
        investedInr: round2(remainingQty * existingPos.avgBuyPriceInr),
        usedMarginInr: Math.max(0, remainingMargin),
        updatedAt: nowIso,
      };
    }

    const closedRecord: ClosedPosition = {
      id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      uid: input.uid,
      assetId: safeAssetId,
      symbol: existingPos.symbol,
      name: existingPos.name,
      market: existingPos.market,
      exchange: existingPos.exchange,
      nativeCurrency: existingPos.nativeCurrency,
      positionSide: 'SHORT',
      quantity: coverQty,
      entryPriceNative: existingPos.entryPriceNative,
      entryPriceInr: existingPos.entryPriceInr,
      avgEntryPriceNative: existingPos.avgBuyPriceNative,
      avgEntryPriceInr: existingPos.avgBuyPriceInr,
      exitPriceNative: orderPriceNative,
      exitPriceInr: orderPriceInr,
      usedMarginInr: releasedMarginInr,
      realizedPnlInr: realizedShortPnlInr,
      realizedPnlPercent: realizedShortPct,
      closeReason: isFlip ? 'REVERSE' : isFullCover ? 'MANUAL' : 'PARTIAL_CLOSE',
      openedAt: existingPos.openedAt,
      closedAt: nowIso,
    };

    const newBalanceInr = Math.max(0, round2(balanceAfterCover - excessCostInr));
    const newRealizedPnlInr = round2(input.realizedPnlInr + realizedShortPnlInr);
    const newTrade: DemoTrade = {
      id: tradeId,
      uid: input.uid,
      assetId: safeAssetId,
      symbol: input.quote.symbol.slice(0, 30),
      name: input.quote.name.slice(0, 120),
      market: input.quote.market,
      exchange: input.quote.exchange.slice(0, 30),
      side: 'BUY',
      orderType: 'MARKET',
      status: 'EXECUTED',
      positionSide: isFlip ? 'LONG' : 'SHORT',
      tradeAction: isFullCover && !isFlip ? 'CLOSE_SHORT' : isFlip ? 'OPEN_LONG' : 'PARTIAL_CLOSE',
      quantity,
      priceNative: orderPriceNative,
      priceInr: orderPriceInr,
      totalInr: orderTotalInr,
      reservedInr: 0,
      realizedPnlInr: realizedShortPnlInr,
      dataSource: input.quote.dataSource,
      createdAt: nowIso,
      executedAt: nowIso,
    };

    return {
      ok: true,
      status: 'EXECUTED',
      orderId: tradeId,
      message: isFlip
        ? `Closed SHORT ${coverQty} & Opened LONG ${excessLongQty} ${input.quote.symbol}`
        : `Bought ${coverQty} to ${isFullCover ? 'close' : 'partially close'} SHORT ${input.quote.symbol}`,
      newBalanceInr,
      newRealizedPnlInr,
      upsertedPosition,
      deletedPositionAssetId,
      closedPosition: closedRecord,
      createdTrade: newTrade,
    };
  }

  // Case 2B: SELL
  if (!existingPos || existingPos.positionSide === 'SHORT') {
    // Open SHORT or Add to SHORT with 1:1 margin collateral locked from Demo Balance
    if (orderTotalInr > input.virtualBalanceInr + 1e-6) {
      return makeRejectedMutation(
        input,
        orderPriceNative,
        orderPriceInr,
        orderTotalInr,
        'ERR_INSUFFICIENT_BALANCE',
        `Insufficient demo balance for SHORT margin. Required ₹${orderTotalInr.toFixed(2)}, available is ₹${input.virtualBalanceInr.toFixed(2)}.`,
        nowIso
      );
    }

    const newQty = existingPos ? round8(existingPos.quantity + quantity) : quantity;
    const newAvgInr = existingPos
      ? (existingPos.avgBuyPriceInr * existingPos.quantity + orderPriceInr * quantity) / newQty
      : orderPriceInr;
    const newAvgNative = existingPos
      ? (existingPos.avgBuyPriceNative * existingPos.quantity + orderPriceNative * quantity) / newQty
      : orderPriceNative;
    const newUsedMarginInr = existingPos
      ? round2(existingPos.usedMarginInr + orderTotalInr)
      : orderTotalInr;

    const requestedSl =
      input.stopLossNative !== undefined ? input.stopLossNative : existingPos?.stopLossNative;
    const requestedTp =
      input.takeProfitNative !== undefined ? input.takeProfitNative : existingPos?.takeProfitNative;

    const slTp = validateAndConvertSlTp('SHORT', orderPriceNative, fxMultiplier, requestedSl, requestedTp);
    if (!slTp.ok) {
      return makeRejectedMutation(
        input,
        orderPriceNative,
        orderPriceInr,
        orderTotalInr,
        slTp.errorCode || 'ERR_INVALID_SL_TP',
        slTp.errorMessage || 'Invalid Stop Loss or Take Profit for SHORT position.',
        nowIso
      );
    }

    const updatedPos: DemoPosition = {
      id: safeAssetId,
      uid: input.uid,
      assetId: safeAssetId,
      symbol: input.quote.symbol.slice(0, 30),
      name: input.quote.name.slice(0, 120),
      market: input.quote.market,
      exchange: input.quote.exchange.slice(0, 30),
      nativeCurrency: input.quote.nativeCurrency,
      positionSide: 'SHORT',
      quantity: newQty,
      entryPriceInr: existingPos ? existingPos.entryPriceInr : orderPriceInr,
      entryPriceNative: existingPos ? existingPos.entryPriceNative : orderPriceNative,
      avgBuyPriceInr: round4(newAvgInr),
      avgBuyPriceNative: round8(newAvgNative),
      investedInr: newUsedMarginInr,
      usedMarginInr: newUsedMarginInr,
      stopLossNative: slTp.stopLossNative,
      stopLossInr: slTp.stopLossInr,
      takeProfitNative: slTp.takeProfitNative,
      takeProfitInr: slTp.takeProfitInr,
      openedAt: existingPos ? existingPos.openedAt : nowIso,
      updatedAt: nowIso,
    };

    const newBalanceInr = round2(input.virtualBalanceInr - orderTotalInr);
    const tradeAction: TradeAction = existingPos ? 'ADD_SHORT' : 'OPEN_SHORT';
    const newTrade: DemoTrade = {
      id: tradeId,
      uid: input.uid,
      assetId: safeAssetId,
      symbol: input.quote.symbol.slice(0, 30),
      name: input.quote.name.slice(0, 120),
      market: input.quote.market,
      exchange: input.quote.exchange.slice(0, 30),
      side: 'SELL',
      orderType: 'MARKET',
      status: 'EXECUTED',
      positionSide: 'SHORT',
      tradeAction,
      quantity,
      priceNative: orderPriceNative,
      priceInr: orderPriceInr,
      stopLossNative: slTp.stopLossNative,
      stopLossInr: slTp.stopLossInr,
      takeProfitNative: slTp.takeProfitNative,
      takeProfitInr: slTp.takeProfitInr,
      totalInr: orderTotalInr,
      reservedInr: 0,
      realizedPnlInr: 0,
      dataSource: input.quote.dataSource,
      createdAt: nowIso,
      executedAt: nowIso,
    };

    return {
      ok: true,
      status: 'EXECUTED',
      orderId: tradeId,
      message: existingPos
        ? `Added ${quantity} to SHORT ${input.quote.symbol}`
        : `Opened SHORT ${quantity} ${input.quote.symbol}`,
      newBalanceInr,
      newRealizedPnlInr: input.realizedPnlInr,
      upsertedPosition: updatedPos,
      createdTrade: newTrade,
    };
  }

  // Existing position is LONG -> Selling closes/reduces LONG (and opens SHORT for any excess)
  const reservedSellMap = computeReservedSellQuantityMap(input.pendingOrders);
  const reservedSellQty = reservedSellMap.get(safeAssetId) || 0;
  const availableLongQty = Math.max(0, round8(existingPos.quantity - reservedSellQty));

  if (reservedSellQty > 0 && quantity > availableLongQty + 1e-8 && quantity <= existingPos.quantity + 1e-8) {
    return makeRejectedMutation(
      input,
      orderPriceNative,
      orderPriceInr,
      orderTotalInr,
      'ERR_RESERVED_IN_PENDING',
      `Part of ${input.quote.symbol} (${reservedSellQty}) is reserved in pending SELL limit orders. Available: ${availableLongQty}.`,
      nowIso
    );
  }

  const closeLongQty = Math.min(quantity, existingPos.quantity);
  const excessShortQty = round8(quantity - closeLongQty);
  const isFlip = excessShortQty > 1e-7;
  const isFullClose = isFlip || round8(existingPos.quantity - closeLongQty) <= 1e-7;

  const releasedMarginInr = isFullClose
    ? existingPos.usedMarginInr
    : round2((closeLongQty / existingPos.quantity) * existingPos.usedMarginInr);
  const realizedLongPnlInr = round2((orderPriceInr - existingPos.avgBuyPriceInr) * closeLongQty);
  const realizedLongPct =
    releasedMarginInr > 0 ? round2((realizedLongPnlInr / releasedMarginInr) * 100) : 0;

  const balanceAfterClose = round2(input.virtualBalanceInr + releasedMarginInr + realizedLongPnlInr);
  const excessMarginInr = isFlip ? round2(excessShortQty * orderPriceInr) : 0;

  if (isFlip && excessMarginInr > balanceAfterClose + 1e-6) {
    return makeRejectedMutation(
      input,
      orderPriceNative,
      orderPriceInr,
      orderTotalInr,
      'ERR_INSUFFICIENT_BALANCE',
      `Insufficient demo balance to reverse from LONG to SHORT.`,
      nowIso
    );
  }

  let upsertedPosition: DemoPosition | null = null;
  let deletedPositionAssetId: string | null = null;

  if (isFlip) {
    const slTp = validateAndConvertSlTp(
      'SHORT',
      orderPriceNative,
      fxMultiplier,
      input.stopLossNative,
      input.takeProfitNative
    );
    if (!slTp.ok) {
      return makeRejectedMutation(
        input,
        orderPriceNative,
        orderPriceInr,
        orderTotalInr,
        slTp.errorCode || 'ERR_INVALID_SL_TP',
        slTp.errorMessage || 'Invalid Stop Loss or Take Profit.',
        nowIso
      );
    }

    upsertedPosition = {
      id: safeAssetId,
      uid: input.uid,
      assetId: safeAssetId,
      symbol: input.quote.symbol.slice(0, 30),
      name: input.quote.name.slice(0, 120),
      market: input.quote.market,
      exchange: input.quote.exchange.slice(0, 30),
      nativeCurrency: input.quote.nativeCurrency,
      positionSide: 'SHORT',
      quantity: excessShortQty,
      entryPriceInr: orderPriceInr,
      entryPriceNative: orderPriceNative,
      avgBuyPriceInr: orderPriceInr,
      avgBuyPriceNative: orderPriceNative,
      investedInr: excessMarginInr,
      usedMarginInr: excessMarginInr,
      stopLossNative: slTp.stopLossNative,
      stopLossInr: slTp.stopLossInr,
      takeProfitNative: slTp.takeProfitNative,
      takeProfitInr: slTp.takeProfitInr,
      openedAt: nowIso,
      updatedAt: nowIso,
    };
  } else if (isFullClose) {
    deletedPositionAssetId = safeAssetId;
  } else {
    const remainingQty = round8(existingPos.quantity - closeLongQty);
    const remainingMargin = round2(existingPos.usedMarginInr - releasedMarginInr);
    upsertedPosition = {
      ...existingPos,
      quantity: remainingQty,
      investedInr: round2(remainingQty * existingPos.avgBuyPriceInr),
      usedMarginInr: Math.max(0, remainingMargin),
      updatedAt: nowIso,
    };
  }

  const closedRecord: ClosedPosition = {
    id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    uid: input.uid,
    assetId: safeAssetId,
    symbol: existingPos.symbol,
    name: existingPos.name,
    market: existingPos.market,
    exchange: existingPos.exchange,
    nativeCurrency: existingPos.nativeCurrency,
    positionSide: 'LONG',
    quantity: closeLongQty,
    entryPriceNative: existingPos.entryPriceNative,
    entryPriceInr: existingPos.entryPriceInr,
    avgEntryPriceNative: existingPos.avgBuyPriceNative,
    avgEntryPriceInr: existingPos.avgBuyPriceInr,
    exitPriceNative: orderPriceNative,
    exitPriceInr: orderPriceInr,
    usedMarginInr: releasedMarginInr,
    realizedPnlInr: realizedLongPnlInr,
    realizedPnlPercent: realizedLongPct,
    closeReason: isFlip ? 'REVERSE' : isFullClose ? 'MANUAL' : 'PARTIAL_CLOSE',
    openedAt: existingPos.openedAt,
    closedAt: nowIso,
  };

  const newBalanceInr = Math.max(0, round2(balanceAfterClose - excessMarginInr));
  const newRealizedPnlInr = round2(input.realizedPnlInr + realizedLongPnlInr);
  const newTrade: DemoTrade = {
    id: tradeId,
    uid: input.uid,
    assetId: safeAssetId,
    symbol: input.quote.symbol.slice(0, 30),
    name: input.quote.name.slice(0, 120),
    market: input.quote.market,
    exchange: input.quote.exchange.slice(0, 30),
    side: 'SELL',
    orderType: 'MARKET',
    status: 'EXECUTED',
    positionSide: isFlip ? 'SHORT' : 'LONG',
    tradeAction: isFullClose && !isFlip ? 'CLOSE_LONG' : isFlip ? 'OPEN_SHORT' : 'PARTIAL_CLOSE',
    quantity,
    priceNative: orderPriceNative,
    priceInr: orderPriceInr,
    totalInr: orderTotalInr,
    reservedInr: 0,
    realizedPnlInr: realizedLongPnlInr,
    dataSource: input.quote.dataSource,
    createdAt: nowIso,
    executedAt: nowIso,
  };

  return {
    ok: true,
    status: 'EXECUTED',
    orderId: tradeId,
    message: isFlip
      ? `Closed LONG ${closeLongQty} & Opened SHORT ${excessShortQty} ${input.quote.symbol}`
      : `Sold ${closeLongQty} to ${isFullClose ? 'close' : 'partially close'} LONG ${input.quote.symbol}`,
    newBalanceInr,
    newRealizedPnlInr,
    upsertedPosition,
    deletedPositionAssetId,
    closedPosition: closedRecord,
    createdTrade: newTrade,
  };
}

export interface ClosePositionInput {
  uid: string;
  virtualBalanceInr: number;
  realizedPnlInr: number;
  position: DemoPosition;
  exitPriceNative: number;
  exitPriceInr: number;
  closeQuantity?: number;
  reason?: ClosePositionReason;
  dataSource?: DataSourceMode;
  nowIso?: string;
}

export function calculateClosePosition(input: ClosePositionInput): PositionMutationResult {
  const nowIso = input.nowIso || new Date().toISOString();
  const pos = normalizePosition(input.position);
  const closeQty =
    input.closeQuantity !== undefined ? Number(input.closeQuantity) : pos.quantity;

  if (!Number.isFinite(closeQty) || closeQty <= 0) {
    return {
      ok: false,
      errorCode: 'ERR_INVALID_CLOSE_QTY',
      message: 'Close quantity must be greater than zero.',
      status: 'REJECTED',
      newBalanceInr: input.virtualBalanceInr,
      newRealizedPnlInr: input.realizedPnlInr,
    };
  }
  if (closeQty > pos.quantity + 1e-7) {
    return {
      ok: false,
      errorCode: 'ERR_EXCEEDS_OPEN_QTY',
      message: `Cannot close ${closeQty} ${pos.symbol}; open position quantity is ${pos.quantity}.`,
      status: 'REJECTED',
      newBalanceInr: input.virtualBalanceInr,
      newRealizedPnlInr: input.realizedPnlInr,
    };
  }
  if (!Number.isFinite(input.exitPriceInr) || input.exitPriceInr <= 0 || !Number.isFinite(input.exitPriceNative) || input.exitPriceNative <= 0) {
    return {
      ok: false,
      errorCode: 'ERR_QUOTE_UNAVAILABLE',
      message: 'Current market quote unavailable to close position.',
      status: 'REJECTED',
      newBalanceInr: input.virtualBalanceInr,
      newRealizedPnlInr: input.realizedPnlInr,
    };
  }

  const actualCloseQty = Math.min(closeQty, pos.quantity);
  const remainingQty = round8(pos.quantity - actualCloseQty);
  const isFullClose = remainingQty <= 1e-7;

  const releasedMarginInr = isFullClose
    ? pos.usedMarginInr
    : round2((actualCloseQty / pos.quantity) * pos.usedMarginInr);

  const realizedPnlDeltaInr =
    pos.positionSide === 'LONG'
      ? round2((input.exitPriceInr - pos.avgBuyPriceInr) * actualCloseQty)
      : round2((pos.avgBuyPriceInr - input.exitPriceInr) * actualCloseQty);

  const realizedPnlPercent =
    releasedMarginInr > 0 ? round2((realizedPnlDeltaInr / releasedMarginInr) * 100) : 0;

  const newBalanceInr = Math.max(
    0,
    round2(input.virtualBalanceInr + releasedMarginInr + realizedPnlDeltaInr)
  );
  const newRealizedPnlInr = round2(input.realizedPnlInr + realizedPnlDeltaInr);

  const resolvedReason: ClosePositionReason =
    input.reason || (isFullClose ? 'MANUAL' : 'PARTIAL_CLOSE');

  const closedRecord: ClosedPosition = {
    id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    uid: input.uid,
    assetId: pos.assetId,
    symbol: pos.symbol,
    name: pos.name,
    market: pos.market,
    exchange: pos.exchange,
    nativeCurrency: pos.nativeCurrency,
    positionSide: pos.positionSide,
    quantity: actualCloseQty,
    entryPriceNative: pos.entryPriceNative,
    entryPriceInr: pos.entryPriceInr,
    avgEntryPriceNative: pos.avgBuyPriceNative,
    avgEntryPriceInr: pos.avgBuyPriceInr,
    exitPriceNative: input.exitPriceNative,
    exitPriceInr: input.exitPriceInr,
    usedMarginInr: releasedMarginInr,
    realizedPnlInr: realizedPnlDeltaInr,
    realizedPnlPercent,
    closeReason: resolvedReason,
    openedAt: pos.openedAt,
    closedAt: nowIso,
  };

  let upsertedPosition: DemoPosition | null = null;
  let deletedPositionAssetId: string | null = null;

  if (isFullClose) {
    deletedPositionAssetId = pos.assetId;
  } else {
    const remainingMargin = Math.max(0, round2(pos.usedMarginInr - releasedMarginInr));
    upsertedPosition = {
      ...pos,
      quantity: remainingQty,
      investedInr: round2(remainingQty * pos.avgBuyPriceInr),
      usedMarginInr: remainingMargin,
      updatedAt: nowIso,
    };
  }

  const tradeId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const tradeAction: TradeAction =
    resolvedReason === 'STOP_LOSS'
      ? 'STOP_LOSS_CLOSE'
      : resolvedReason === 'TAKE_PROFIT'
        ? 'TAKE_PROFIT_CLOSE'
        : isFullClose
          ? pos.positionSide === 'LONG'
            ? 'CLOSE_LONG'
            : 'CLOSE_SHORT'
          : 'PARTIAL_CLOSE';

  const closeTrade: DemoTrade = {
    id: tradeId,
    uid: input.uid,
    assetId: pos.assetId,
    symbol: pos.symbol,
    name: pos.name,
    market: pos.market,
    exchange: pos.exchange,
    side: pos.positionSide === 'LONG' ? 'SELL' : 'BUY',
    orderType: 'MARKET',
    status: 'EXECUTED',
    positionSide: pos.positionSide,
    tradeAction,
    quantity: actualCloseQty,
    priceNative: input.exitPriceNative,
    priceInr: input.exitPriceInr,
    totalInr: Math.max(0.01, round2(actualCloseQty * input.exitPriceInr)),
    reservedInr: 0,
    realizedPnlInr: realizedPnlDeltaInr,
    dataSource: input.dataSource || 'live',
    createdAt: nowIso,
    executedAt: nowIso,
  };

  return {
    ok: true,
    status: 'EXECUTED',
    orderId: tradeId,
    message: isFullClose
      ? `Closed ${pos.positionSide} ${pos.symbol} (${actualCloseQty} units)`
      : `Partially closed ${actualCloseQty} of ${pos.quantity} ${pos.symbol} (${pos.positionSide})`,
    newBalanceInr,
    newRealizedPnlInr,
    upsertedPosition,
    deletedPositionAssetId,
    closedPosition: closedRecord,
    createdTrade: closeTrade,
  };
}

export function calculateUpdatePositionSlTp(input: {
  position: DemoPosition;
  currentPriceNative: number;
  currentPriceInr: number;
  stopLossNative?: number | null;
  takeProfitNative?: number | null;
  nowIso?: string;
}): { ok: boolean; errorCode?: string; message: string; updatedPosition?: DemoPosition } {
  const nowIso = input.nowIso || new Date().toISOString();
  const pos = normalizePosition(input.position);
  const refNative =
    Number.isFinite(input.currentPriceNative) && input.currentPriceNative > 0
      ? input.currentPriceNative
      : pos.avgBuyPriceNative;
  const fxMultiplier =
    pos.nativeCurrency === 'INR' || refNative <= 0
      ? 1
      : input.currentPriceInr > 0
        ? input.currentPriceInr / refNative
        : pos.avgBuyPriceInr / pos.avgBuyPriceNative;

  const res = validateAndConvertSlTp(
    pos.positionSide,
    refNative,
    fxMultiplier,
    input.stopLossNative,
    input.takeProfitNative
  );

  if (!res.ok) {
    return {
      ok: false,
      errorCode: res.errorCode,
      message: res.errorMessage || 'Invalid Stop Loss / Take Profit values.',
    };
  }

  return {
    ok: true,
    message: `Updated SL/TP for ${pos.symbol} (${pos.positionSide})`,
    updatedPosition: {
      ...pos,
      stopLossNative: res.stopLossNative,
      stopLossInr: res.stopLossInr,
      takeProfitNative: res.takeProfitNative,
      takeProfitInr: res.takeProfitInr,
      updatedAt: nowIso,
    },
  };
}

export function calculateCancelPendingOrder(input: {
  virtualBalanceInr: number;
  realizedPnlInr: number;
  order: DemoTrade;
  nowIso?: string;
}): PositionMutationResult {
  const nowIso = input.nowIso || new Date().toISOString();
  const target = input.order;
  if (!target) {
    return {
      ok: false,
      errorCode: 'ERR_ORDER_NOT_FOUND',
      message: 'Pending order not found.',
      status: 'REJECTED',
      newBalanceInr: input.virtualBalanceInr,
      newRealizedPnlInr: input.realizedPnlInr,
    };
  }

  if (target.status !== 'PENDING') {
    return {
      ok: false,
      errorCode: 'ERR_CANNOT_CANCEL_NON_PENDING',
      message: 'Executed or already closed orders cannot be cancelled. Use Close Position for open holdings.',
      status: target.status,
      newBalanceInr: input.virtualBalanceInr,
      newRealizedPnlInr: input.realizedPnlInr,
    };
  }

  const releaseAmount =
    typeof target.reservedInr === 'number' && target.reservedInr > 0
      ? target.reservedInr
      : target.side === 'BUY'
        ? target.totalInr
        : 0;
  const newBalanceInr = round2(input.virtualBalanceInr + releaseAmount);

  return {
    ok: true,
    status: 'CANCELLED',
    orderId: target.id,
    message:
      releaseAmount > 0
        ? `Order cancelled and ₹${releaseAmount.toFixed(2)} released to Available Demo Balance.`
        : `Pending order cancelled and ${target.quantity} ${target.symbol} restored.`,
    newBalanceInr,
    newRealizedPnlInr: input.realizedPnlInr,
    updatedTrade: {
      ...target,
      status: 'CANCELLED',
      reservedInr: 0,
      cancelledAt: nowIso,
    },
  };
}

export function evaluatePortfolioAndPositions(input: {
  virtualBalanceInr: number;
  realizedPnlInr: number;
  positions: DemoPosition[];
  pendingOrders: DemoTrade[];
  quotesByAssetId: Record<string, Pick<MarketAsset, 'priceNative' | 'priceInr' | 'changePercent'>>;
}): BackendPortfolioValuation {
  const availableBalanceInr = round2(input.virtualBalanceInr);
  const reservedInPendingInr = round2(
    input.pendingOrders
      .filter((o) => o.status === 'PENDING')
      .reduce((sum, o) => sum + (typeof o.reservedInr === 'number' ? o.reservedInr : o.side === 'BUY' ? o.totalInr : 0), 0)
  );
  const totalCashBalanceInr = round2(availableBalanceInr + reservedInPendingInr);

  let usedMarginInr = 0;
  let holdingsValueInr = 0;
  let unrealizedPnlInr = 0;
  let todayPnlInr = 0;

  const positionMetrics: Record<string, EvaluatedPositionMetric> = {};
  const triggeredCloses: BackendPortfolioValuation['triggeredCloses'] = [];

  for (const rawPos of input.positions) {
    const pos = normalizePosition(rawPos);
    const quote = input.quotesByAssetId[pos.assetId];
    const currentPriceNative =
      quote && Number.isFinite(quote.priceNative) && quote.priceNative > 0
        ? quote.priceNative
        : pos.avgBuyPriceNative;
    const currentPriceInr =
      quote && Number.isFinite(quote.priceInr) && quote.priceInr > 0
        ? quote.priceInr
        : pos.avgBuyPriceInr;

    const pnlInr =
      pos.positionSide === 'LONG'
        ? round2((currentPriceInr - pos.avgBuyPriceInr) * pos.quantity)
        : round2((pos.avgBuyPriceInr - currentPriceInr) * pos.quantity);

    const pnlPercent =
      pos.usedMarginInr > 0 ? round2((pnlInr / pos.usedMarginInr) * 100) : 0;
    const currentValueInr = round2(pos.usedMarginInr + pnlInr);

    usedMarginInr += pos.usedMarginInr;
    holdingsValueInr += currentValueInr;
    unrealizedPnlInr += pnlInr;

    if (quote && typeof quote.changePercent === 'number') {
      const sign = pos.positionSide === 'LONG' ? 1 : -1;
      todayPnlInr += sign * (pos.quantity * currentPriceInr) * (quote.changePercent / 100);
    }

    let triggeredRule: 'STOP_LOSS' | 'TAKE_PROFIT' | undefined;
    if (pos.positionSide === 'LONG') {
      if (typeof pos.stopLossNative === 'number' && pos.stopLossNative > 0 && currentPriceNative <= pos.stopLossNative) {
        triggeredRule = 'STOP_LOSS';
      } else if (typeof pos.takeProfitNative === 'number' && pos.takeProfitNative > 0 && currentPriceNative >= pos.takeProfitNative) {
        triggeredRule = 'TAKE_PROFIT';
      }
    } else {
      if (typeof pos.stopLossNative === 'number' && pos.stopLossNative > 0 && currentPriceNative >= pos.stopLossNative) {
        triggeredRule = 'STOP_LOSS';
      } else if (typeof pos.takeProfitNative === 'number' && pos.takeProfitNative > 0 && currentPriceNative <= pos.takeProfitNative) {
        triggeredRule = 'TAKE_PROFIT';
      }
    }

    if (triggeredRule) {
      triggeredCloses.push({
        assetId: pos.assetId,
        reason: triggeredRule,
        triggerPriceNative: currentPriceNative,
        triggerPriceInr: currentPriceInr,
      });
    }

    positionMetrics[pos.assetId] = {
      assetId: pos.assetId,
      symbol: pos.symbol,
      positionSide: pos.positionSide,
      quantity: pos.quantity,
      entryPriceNative: pos.entryPriceNative,
      entryPriceInr: pos.entryPriceInr,
      avgPriceNative: pos.avgBuyPriceNative,
      avgPriceInr: pos.avgBuyPriceInr,
      currentPriceNative,
      currentPriceInr,
      usedMarginInr: pos.usedMarginInr,
      currentValueInr,
      unrealizedPnlInr: pnlInr,
      unrealizedPnlPercent: pnlPercent,
      stopLossNative: pos.stopLossNative,
      stopLossInr: pos.stopLossInr,
      takeProfitNative: pos.takeProfitNative,
      takeProfitInr: pos.takeProfitInr,
      triggeredRule,
    };
  }

  usedMarginInr = round2(usedMarginInr);
  holdingsValueInr = round2(holdingsValueInr);
  unrealizedPnlInr = round2(unrealizedPnlInr);
  const realizedPnlInr = round2(input.realizedPnlInr);
  const totalPortfolioValueInr = round2(totalCashBalanceInr + holdingsValueInr);
  const totalPnlInr = round2(totalPortfolioValueInr - INITIAL_VIRTUAL_BALANCE_INR);
  const totalPnlPercent = round2((totalPnlInr / INITIAL_VIRTUAL_BALANCE_INR) * 100);

  return {
    availableBalanceInr,
    usedMarginInr,
    reservedInPendingInr,
    totalCashBalanceInr,
    investedInr: usedMarginInr,
    holdingsValueInr,
    unrealizedPnlInr,
    realizedPnlInr,
    totalPortfolioValueInr,
    totalPnlInr,
    totalPnlPercent,
    todayPnlInr: round2(todayPnlInr + realizedPnlInr),
    positionMetrics,
    triggeredCloses,
  };
}
