import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Calculator,
  Filter,
  Layers,
  LayoutGrid,
  Play,
  Plus,
  Search,
  Sigma,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import type { MarketAsset, MarketId } from '../types/market.ts';
import {
  evaluateAdvancedOrders,
  loadAdvancedDemoOrders,
  saveAdvancedDemoOrders,
  type AdvancedDemoOrder,
  type BasketOrderItem,
} from '../utils/advancedDemoOrders.ts';
import {
  buildOptionPayoffCurve,
  computeBlackScholesGreeks,
  type OptionType,
} from '../utils/optionGreeks.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  formatSignedPercent,
  translateMarketName,
} from '../utils/formatters.ts';
import { CalculatorsTab, LearnAcademyTab, QuadViewTab } from './ProToolsExtras.tsx';

export type ProToolsTab = 'screener' | 'orders' | 'greeks' | 'calculators' | 'quad' | 'learn';

interface ProToolsHubModalProps {
  initialTab?: ProToolsTab;
  onSelectAsset: (asset: MarketAsset) => void;
  onClose: () => void;
}

type ScreenerPreset = 'all' | 'gainers' | 'losers' | 'movers' | 'breakout' | 'breakdown';

export const ProToolsHubModal: React.FC<ProToolsHubModalProps> = ({
  initialTab = 'screener',
  onSelectAsset,
  onClose,
}) => {
  const { language, t } = useLanguage();
  const isHindi = language === 'hi';
  const { allAssetsMap, executeDemoOrder, isTradingUnlocked } = useTrading();
  const [tab, setTab] = useState<ProToolsTab>(initialTab);

  // Screener state
  const [scrMarket, setScrMarket] = useState<'all' | MarketId>('all');
  const [scrPreset, setScrPreset] = useState<ScreenerPreset>('gainers');
  const [scrSearch, setScrSearch] = useState('');

  // Advanced Orders (GTT / OCO) state
  const [orders, setOrders] = useState<AdvancedDemoOrder[]>(() => loadAdvancedDemoOrders());
  const [orderKind, setOrderKind] = useState<'GTT' | 'OCO'>('GTT');
  const [ordSymbol, setOrdSymbol] = useState('');
  const [ordSide, setOrdSide] = useState<'BUY' | 'SELL'>('BUY');
  const [ordQty, setOrdQty] = useState('1');
  const [ordTrigger, setOrdTrigger] = useState('');
  const [ordCond, setOrdCond] = useState<'ABOVE' | 'BELOW'>('ABOVE');
  const [ordTarget, setOrdTarget] = useState('');
  const [ordSl, setOrdSl] = useState('');
  const [ordMsg, setOrdMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Basket Order state
  const [basket, setBasket] = useState<BasketOrderItem[]>([]);
  const [basketRunning, setBasketRunning] = useState(false);

  // Option Greeks & Payoff state
  const [optType, setOptType] = useState<OptionType>('CE');
  const [optPos, setOptPos] = useState<'BUY' | 'SELL'>('BUY');
  const [optSpot, setOptSpot] = useState('24500');
  const [optStrike, setOptStrike] = useState('24500');
  const [optDays, setOptDays] = useState('15');
  const [optIv, setOptIv] = useState('16');
  const [optLotSize, setOptLotSize] = useState('50');
  const [optLots, setOptLots] = useState('1');

  const liveAssets = useMemo(
    () =>
      Array.from(allAssetsMap.values()).filter(
        (a) => !a.quotePending && Number.isFinite(a.priceNative) && a.priceNative > 0
      ),
    [allAssetsMap]
  );

  // Keep GTT / OCO rules updated against live quotes
  useEffect(() => {
    if (orders.length === 0) return;
    const { updated, newlyTriggered } = evaluateAdvancedOrders(orders, (assetId, market, symbol) => {
      const direct = allAssetsMap.get(assetId);
      if (direct && !direct.quotePending && direct.priceNative > 0) return direct.priceNative;
      const fallback = liveAssets.find(
        (a) => a.market === market && a.symbol.toUpperCase() === symbol.toUpperCase()
      );
      return fallback?.priceNative ?? null;
    });
    if (newlyTriggered.length > 0) {
      setOrders(updated);
      saveAdvancedDemoOrders(updated);
      const first = newlyTriggered[0];
      setOrdMsg({
        ok: true,
        text: isHindi
          ? `${first.symbol} का ${first.kind} (${first.triggeredLeg}) अलर्ट ट्रिगर हुआ @ ${first.triggeredAtPrice}`
          : `${first.symbol} ${first.kind} (${first.triggeredLeg}) triggered @ ${first.triggeredAtPrice}`,
      });
    }
  }, [allAssetsMap, liveAssets, orders, isHindi]);

  useEffect(() => {
    saveAdvancedDemoOrders(orders);
  }, [orders]);

  useEffect(() => {
    if (!ordSymbol && liveAssets.length > 0) {
      setOrdSymbol(liveAssets[0].symbol);
    }
  }, [ordSymbol, liveAssets]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const screenerRows = useMemo(() => {
    const q = scrSearch.trim().toLowerCase();
    const list = liveAssets.filter((a) => {
      if (scrMarket !== 'all' && a.market !== scrMarket) return false;
      if (
        q &&
        !a.symbol.toLowerCase().includes(q) &&
        !a.name.toLowerCase().includes(q) &&
        !a.sectorOrCategory.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (scrPreset === 'gainers') return a.changePercent > 0;
      if (scrPreset === 'losers') return a.changePercent < 0;
      if (scrPreset === 'movers') return Math.abs(a.changePercent) >= 1.5;
      if (scrPreset === 'breakout') {
        return a.dayHigh > a.dayLow && a.priceNative >= a.dayHigh * 0.99;
      }
      if (scrPreset === 'breakdown') {
        return a.dayHigh > a.dayLow && a.priceNative <= a.dayLow * 1.01;
      }
      return true;
    });

    if (scrPreset === 'losers' || scrPreset === 'breakdown') {
      list.sort((a, b) => a.changePercent - b.changePercent);
    } else if (scrPreset === 'movers') {
      list.sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent));
    } else {
      list.sort((a, b) => b.changePercent - a.changePercent);
    }
    return list.slice(0, 40);
  }, [liveAssets, scrMarket, scrPreset, scrSearch]);

  const selectedAsset = useMemo(
    () => liveAssets.find((a) => a.symbol.toUpperCase() === ordSymbol.toUpperCase()) ?? null,
    [liveAssets, ordSymbol]
  );

  const handleAddOrder = (e: React.FormEvent) => {
    e.preventDefault();
    setOrdMsg(null);
    if (!selectedAsset) {
      setOrdMsg({ ok: false, text: isHindi ? 'कृपया कोई एसेट चुनें।' : 'Please select an asset.' });
      return;
    }
    const qty = Number(ordQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setOrdMsg({ ok: false, text: isHindi ? 'सही मात्रा डालें।' : 'Enter a valid quantity.' });
      return;
    }

    if (orderKind === 'GTT') {
      const trig = Number(ordTrigger);
      if (!Number.isFinite(trig) || trig <= 0) {
        setOrdMsg({ ok: false, text: isHindi ? 'सही ट्रिगर भाव डालें।' : 'Enter a valid trigger price.' });
        return;
      }
      const rule: AdvancedDemoOrder = {
        id: `adv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'GTT',
        market: selectedAsset.market,
        assetId: selectedAsset.assetId,
        symbol: selectedAsset.symbol,
        side: ordSide,
        quantity: qty,
        triggerPrice: trig,
        triggerCondition: ordCond,
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
      };
      setOrders((prev) => [rule, ...prev]);
      setOrdTrigger('');
      setOrdMsg({
        ok: true,
        text: isHindi
          ? `${selectedAsset.symbol} पर GTT नियम सक्रिय हो गया।`
          : `GTT rule activated for ${selectedAsset.symbol}.`,
      });
      return;
    }

    const tgt = Number(ordTarget);
    const sl = Number(ordSl);
    if (!Number.isFinite(tgt) || tgt <= 0 || !Number.isFinite(sl) || sl <= 0) {
      setOrdMsg({
        ok: false,
        text: isHindi ? 'Target और Stop-Loss दोनों डालें।' : 'Enter both Target and Stop-Loss prices.',
      });
      return;
    }
    const rule: AdvancedDemoOrder = {
      id: `adv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'OCO',
      market: selectedAsset.market,
      assetId: selectedAsset.assetId,
      symbol: selectedAsset.symbol,
      side: ordSide,
      quantity: qty,
      targetPrice: tgt,
      stopLossPrice: sl,
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
    };
    setOrders((prev) => [rule, ...prev]);
    setOrdTarget('');
    setOrdSl('');
    setOrdMsg({
      ok: true,
      text: isHindi
        ? `${selectedAsset.symbol} पर OCO / Bracket नियम सक्रिय (एक लगते ही दूसरा कटेगा)।`
        : `OCO / Bracket rule active for ${selectedAsset.symbol} (one cancels the other).`,
    });
  };

  const handleAddToBasket = () => {
    if (!selectedAsset) return;
    const qty = Number(ordQty);
    if (!Number.isFinite(qty) || qty <= 0) return;
    setBasket((prev) => [
      ...prev,
      {
        id: `bsk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        assetId: selectedAsset.assetId,
        symbol: selectedAsset.symbol,
        market: selectedAsset.market,
        side: ordSide,
        quantity: qty,
      },
    ]);
  };

  const handleRunBasket = async () => {
    if (basket.length === 0) return;
    if (!isTradingUnlocked) {
      setOrdMsg({
        ok: false,
        text: isHindi
          ? 'बास्केट डेमो ऑर्डर लगाने के लिए पहले लॉगिन और ईमेल वेरिफ़ाई करें।'
          : 'Please log in and verify your email before placing basket demo orders.',
      });
      return;
    }
    setBasketRunning(true);
    let okCount = 0;
    let failCount = 0;
    for (const item of basket) {
      const asset =
        allAssetsMap.get(item.assetId) ??
        liveAssets.find((a) => a.market === item.market && a.symbol === item.symbol);
      if (!asset) {
        failCount += 1;
        continue;
      }
      const res = await executeDemoOrder(asset, item.side, item.quantity, { orderType: 'MARKET' });
      if (res.ok) okCount += 1;
      else failCount += 1;
    }
    setBasketRunning(false);
    setBasket([]);
    setOrdMsg({
      ok: failCount === 0,
      text: isHindi
        ? `बास्केट पूरा: ${okCount} सफल, ${failCount} असफल।`
        : `Basket complete: ${okCount} filled, ${failCount} failed.`,
    });
  };

  // Option Greeks computation
  const greeks = useMemo(
    () =>
      computeBlackScholesGreeks({
        type: optType,
        spot: Number(optSpot) || 100,
        strike: Number(optStrike) || 100,
        daysToExpiry: Math.max(1, Number(optDays) || 15),
        ivPercent: Math.max(1, Number(optIv) || 16),
      }),
    [optType, optSpot, optStrike, optDays, optIv]
  );

  const payoff = useMemo(
    () =>
      buildOptionPayoffCurve({
        type: optType,
        position: optPos,
        strike: Math.max(1, Number(optStrike) || 100),
        premium: Math.max(0.05, greeks.price),
        lotSize: Math.max(1, Number(optLotSize) || 1),
        lots: Math.max(1, Number(optLots) || 1),
      }),
    [optType, optPos, optStrike, greeks.price, optLotSize, optLots]
  );

  const payoffSvg = useMemo(() => {
    const pts = payoff.points;
    if (pts.length === 0) return null;
    const w = 420;
    const h = 130;
    const vals = pts.map((p) => p.pnl);
    const minV = Math.min(0, ...vals);
    const maxV = Math.max(0, ...vals);
    const span = Math.max(1, maxV - minV);
    const xOf = (i: number) => (i / Math.max(1, pts.length - 1)) * w;
    const yOf = (v: number) => h - 12 - ((v - minV) / span) * (h - 24);
    const lineD = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.pnl).toFixed(1)}`)
      .join(' ');
    const zeroY = yOf(0);
    return { w, h, lineD, zeroY };
  }, [payoff]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isHindi ? 'प्रो ट्रेडिंग टूल्स हब' : 'Pro Trading Tools Hub'}
      className="fixed inset-0 z-[80] bg-slate-950/60 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
    >
      <div className="w-full md:max-w-4xl max-h-[92vh] bg-white rounded-t-3xl md:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              {isHindi ? 'प्रो ट्रेडिंग टूल्स हब' : 'Pro Trading Tools Hub'}
            </h2>
            <p className="text-xs text-slate-500">
              {isHindi
                ? 'स्टॉक स्क्रीनर, GTT / OCO / Basket डेमो ऑर्डर और ऑप्शन ग्रीक्स व Payoff चार्ट'
                : 'Stock Screener, GTT / OCO / Basket demo orders, and Option Greeks & Payoff diagram'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="min-w-[40px] min-h-[40px] rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Strip */}
        <div className="px-5 pt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-slate-100 pb-3">
          {[
            { id: 'screener' as const, label: isHindi ? 'स्क्रीनर' : 'Screener', Icon: Filter },
            { id: 'orders' as const, label: 'GTT · OCO · Basket', Icon: Layers },
            { id: 'greeks' as const, label: isHindi ? 'ऑप्शन ग्रीक्स व Payoff' : 'Greeks & Payoff', Icon: Calculator },
            { id: 'calculators' as const, label: isHindi ? 'कैलकुलेटर व सारांश' : 'Calculators & Summary', Icon: Sigma },
            { id: 'quad' as const, label: isHindi ? 'क्वॉड 4x चार्ट' : 'Quad 4x', Icon: LayoutGrid },
            { id: 'learn' as const, label: isHindi ? 'सीखें व क्विज़' : 'Learn', Icon: BookOpen },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                tab === id
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {tab === 'screener' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={scrSearch}
                    onChange={(e) => setScrSearch(e.target.value)}
                    placeholder={isHindi ? 'शेयर या क्रिप्टो खोजें…' : 'Search symbol or sector…'}
                    className="w-full h-9 ps-9 pe-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                  />
                </div>
                <select
                  value={scrMarket}
                  onChange={(e) => setScrMarket(e.target.value as 'all' | MarketId)}
                  className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value="all">{isHindi ? 'सभी मार्केट' : 'All Markets'}</option>
                  <option value="india">India (NSE/BSE)</option>
                  <option value="us">US Stocks</option>
                  <option value="bitcoin">Bitcoin</option>
                  <option value="crypto">Crypto</option>
                  <option value="forex">Forex</option>
                </select>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'gainers' as const, label: isHindi ? 'टॉप गेनर' : 'Top Gainers' },
                  { id: 'losers' as const, label: isHindi ? 'टॉप लूज़र' : 'Top Losers' },
                  { id: 'movers' as const, label: isHindi ? 'तेज़ चाल ≥1.5%' : 'Big Movers ≥1.5%' },
                  { id: 'breakout' as const, label: isHindi ? 'डे-हाई ब्रेकआउट' : 'Day-High Breakout' },
                  { id: 'breakdown' as const, label: isHindi ? 'डे-लो ब्रेकडाउन' : 'Day-Low Breakdown' },
                  { id: 'all' as const, label: isHindi ? 'सभी' : 'All' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setScrPreset(p.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                      scrPreset === p.id
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
                {screenerRows.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500">
                    {isHindi
                      ? 'इस फ़िल्टर से अभी कोई लाइव एसेट नहीं मिला।'
                      : 'No live assets match this filter right now.'}
                  </p>
                ) : (
                  screenerRows.map((a) => {
                    const up = a.changePercent >= 0;
                    return (
                      <button
                        key={a.assetId}
                        type="button"
                        onClick={() => {
                          onSelectAsset(a);
                          onClose();
                        }}
                        className="w-full px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 text-start transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-slate-900">
                            <span dir="ltr">{a.symbol}</span>{' '}
                            <span className="font-normal text-slate-500">
                              · {translateMarketName(t, a.market)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">{a.name}</div>
                        </div>
                        <div className="text-end font-mono tabular-nums shrink-0" dir="ltr">
                          <div className="text-xs font-bold text-slate-900">
                            {formatNativeAssetPrice(a)}
                          </div>
                          <div
                            className={`text-[11px] font-bold inline-flex items-center gap-0.5 ${
                              up ? 'text-emerald-600' : 'text-red-600'
                            }`}
                          >
                            {up ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                            {formatSignedPercent(a.changePercent)}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {tab === 'orders' && (
            <div className="space-y-4">
              {ordMsg && (
                <div
                  className={`p-3 rounded-xl border text-xs font-semibold ${
                    ordMsg.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {ordMsg.text}
                </div>
              )}

              <form onSubmit={handleAddOrder} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(['GTT', 'OCO'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setOrderKind(k)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                        orderKind === k
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {k === 'GTT'
                        ? isHindi
                          ? 'GTT ट्रिगर ऑर्डर'
                          : 'GTT Trigger'
                        : isHindi
                          ? 'OCO / Bracket (Tgt + SL)'
                          : 'OCO / Bracket (Tgt + SL)'}
                    </button>
                  ))}
                  <span className="text-[11px] text-slate-500">
                    {isHindi
                      ? 'सिर्फ़ डेमो सिमुलेशन — लाइव भाव पर ऑटो-अलर्ट व स्टेटस अपडेट'
                      : 'Demo simulation — monitors live quotes & cancels opposite OCO leg'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <select
                    value={ordSymbol}
                    onChange={(e) => setOrdSymbol(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    {liveAssets.slice(0, 100).map((a) => (
                      <option key={a.assetId} value={a.symbol}>
                        {a.symbol} ({a.market})
                      </option>
                    ))}
                  </select>
                  <select
                    value={ordSide}
                    onChange={(e) => setOrdSide(e.target.value as 'BUY' | 'SELL')}
                    className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    <option value="BUY">BUY</option>
                    <option value="SELL">SELL</option>
                  </select>
                  <input
                    type="number"
                    min="0.0001"
                    step="any"
                    value={ordQty}
                    onChange={(e) => setOrdQty(e.target.value)}
                    placeholder={isHindi ? 'मात्रा' : 'Qty'}
                    className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono"
                  />
                  {orderKind === 'GTT' ? (
                    <select
                      value={ordCond}
                      onChange={(e) => setOrdCond(e.target.value as 'ABOVE' | 'BELOW')}
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="ABOVE">{isHindi ? 'भाव ≥ ऊपर' : 'Price ≥ Above'}</option>
                      <option value="BELOW">{isHindi ? 'भाव ≤ नीचे' : 'Price ≤ Below'}</option>
                    </select>
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={ordTarget}
                      onChange={(e) => setOrdTarget(e.target.value)}
                      placeholder={isHindi ? 'Target भाव' : 'Target Price'}
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  {orderKind === 'GTT' ? (
                    <input
                      type="number"
                      step="any"
                      value={ordTrigger}
                      onChange={(e) => setOrdTrigger(e.target.value)}
                      placeholder={isHindi ? 'ट्रिगर भाव' : 'Trigger Price'}
                      className="h-9 w-40 px-2.5 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={ordSl}
                      onChange={(e) => setOrdSl(e.target.value)}
                      placeholder={isHindi ? 'Stop-Loss भाव' : 'Stop-Loss Price'}
                      className="h-9 w-40 px-2.5 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  )}
                  <button
                    type="submit"
                    className="min-h-[36px] px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isHindi ? `${orderKind} नियम जोड़ें` : `Add ${orderKind} Rule`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddToBasket}
                    className="min-h-[36px] px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold inline-flex items-center gap-1"
                  >
                    <Layers className="w-3.5 h-3.5 text-indigo-600" />
                    <span>{isHindi ? 'Basket में जोड़ें' : 'Add to Basket'}</span>
                  </button>
                </div>
              </form>

              {/* Basket Orders Queue */}
              {basket.length > 0 && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-indigo-900">
                      {isHindi ? `बास्केट ऑर्डर (${basket.length})` : `Basket Order (${basket.length})`}
                    </span>
                    <button
                      type="button"
                      disabled={basketRunning}
                      onClick={() => void handleRunBasket()}
                      className="min-h-[32px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Play className="w-3 h-3" />
                      <span>
                        {basketRunning
                          ? isHindi
                            ? 'चल रहा है…'
                            : 'Executing…'
                          : isHindi
                            ? 'सभी डेमो ऑर्डर लगाएँ'
                            : 'Execute All Demo Orders'}
                      </span>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {basket.map((b) => (
                      <span
                        key={b.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-[11px] font-mono font-bold"
                      >
                        <span className={b.side === 'BUY' ? 'text-emerald-600' : 'text-red-600'}>
                          {b.side}
                        </span>
                        {b.quantity} {b.symbol}
                        <button
                          type="button"
                          onClick={() => setBasket((prev) => prev.filter((x) => x.id !== b.id))}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Saved GTT / OCO List */}
              <div className="space-y-2">
                {orders.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-4">
                    {isHindi
                      ? 'अभी कोई GTT या OCO डेमो नियम सेव नहीं है।'
                      : 'No GTT or OCO demo rules saved yet.'}
                  </p>
                ) : (
                  orders.map((ord) => (
                    <div
                      key={ord.id}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 font-bold">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono">
                            {ord.kind}
                          </span>
                          <span>{ord.symbol}</span>
                          <span className={ord.side === 'BUY' ? 'text-emerald-600' : 'text-red-600'}>
                            {ord.side} {ord.quantity}
                          </span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                              ord.status === 'ACTIVE'
                                ? 'bg-blue-50 text-blue-700'
                                : ord.status === 'TRIGGERED'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {ord.status}
                            {ord.triggeredLeg ? ` · ${ord.triggeredLeg}` : ''}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500" dir="ltr">
                          {ord.kind === 'GTT'
                            ? `Trigger ${ord.triggerCondition === 'BELOW' ? '≤' : '≥'} ${ord.triggerPrice}`
                            : `Target ${ord.targetPrice} · SL ${ord.stopLossPrice}`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOrders((prev) => prev.filter((x) => x.id !== ord.id))}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                        aria-label="Remove order"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'greeks' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-600">{isHindi ? 'ऑप्शन टाइप' : 'Type'}</label>
                  <div className="grid grid-cols-2 gap-1">
                    {(['CE', 'PE'] as const).map((tp) => (
                      <button
                        key={tp}
                        type="button"
                        onClick={() => setOptType(tp)}
                        className={`h-9 rounded-lg font-bold border ${
                          optType === tp ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200'
                        }`}
                      >
                        {tp === 'CE' ? 'CALL' : 'PUT'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-600">{isHindi ? 'पोज़ीशन' : 'Position'}</label>
                  <div className="grid grid-cols-2 gap-1">
                    {(['BUY', 'SELL'] as const).map((ps) => (
                      <button
                        key={ps}
                        type="button"
                        onClick={() => setOptPos(ps)}
                        className={`h-9 rounded-lg font-bold border ${
                          optPos === ps
                            ? ps === 'BUY'
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-red-600 border-red-600 text-white'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        {ps}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="space-y-1 block">
                  <span className="font-semibold text-slate-600">Spot</span>
                  <input
                    type="number"
                    value={optSpot}
                    onChange={(e) => setOptSpot(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold text-slate-600">Strike</span>
                  <input
                    type="number"
                    value={optStrike}
                    onChange={(e) => setOptStrike(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold text-slate-600">{isHindi ? 'एक्सपायरी दिन' : 'Days to Expiry'}</span>
                  <input
                    type="number"
                    min="1"
                    value={optDays}
                    onChange={(e) => setOptDays(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold text-slate-600">IV (%)</span>
                  <input
                    type="number"
                    min="1"
                    step="0.5"
                    value={optIv}
                    onChange={(e) => setOptIv(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold text-slate-600">{isHindi ? 'लॉट साइज़' : 'Lot Size'}</span>
                  <input
                    type="number"
                    min="1"
                    value={optLotSize}
                    onChange={(e) => setOptLotSize(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-semibold text-slate-600">{isHindi ? 'लॉट्स' : 'Lots'}</span>
                  <input
                    type="number"
                    min="1"
                    value={optLots}
                    onChange={(e) => setOptLots(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono tabular-nums" dir="ltr">
                {[
                  { label: isHindi ? 'थ्योर. प्रीमियम' : 'Fair Premium', val: `₹${greeks.price}` },
                  { label: 'Delta', val: greeks.delta.toFixed(3) },
                  { label: 'Gamma', val: greeks.gamma.toFixed(5) },
                  { label: 'Theta / day', val: greeks.theta.toFixed(2) },
                  { label: 'Vega / 1% IV', val: greeks.vega.toFixed(2) },
                ].map((k) => (
                  <div key={k.label} className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[10px] font-sans text-slate-500">{k.label}</div>
                    <div className="text-sm font-extrabold text-slate-900 mt-0.5">{k.val}</div>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-extrabold text-slate-900">
                    {isHindi ? 'एक्सपायरी Payoff ग्राफ़' : 'Expiry Payoff Diagram'}
                  </span>
                  <div className="flex flex-wrap gap-3 font-mono text-[11px]" dir="ltr">
                    <span>BE: <strong>{payoff.breakeven}</strong></span>
                    <span className="text-emerald-700">
                      Max Profit:{' '}
                      <strong>
                        {payoff.maxProfit === 'UNLIMITED' ? 'Unlimited' : formatInr(payoff.maxProfit, 0)}
                      </strong>
                    </span>
                    <span className="text-red-600">
                      Max Loss:{' '}
                      <strong>
                        {payoff.maxLoss === 'UNLIMITED' ? 'Unlimited' : formatInr(payoff.maxLoss, 0)}
                      </strong>
                    </span>
                  </div>
                </div>
                {payoffSvg && (
                  <svg viewBox={`0 0 ${payoffSvg.w} ${payoffSvg.h}`} className="w-full h-36 overflow-visible">
                    <line
                      x1={0}
                      y1={payoffSvg.zeroY}
                      x2={payoffSvg.w}
                      y2={payoffSvg.zeroY}
                      stroke="#94A3B8"
                      strokeDasharray="4 4"
                    />
                    <path d={payoffSvg.lineD} fill="none" stroke="#2563EB" strokeWidth={2.5} />
                  </svg>
                )}
              </div>
            </div>
          )}

          {tab === 'calculators' && <CalculatorsTab />}

          {tab === 'quad' && (
            <QuadViewTab onSelectAsset={onSelectAsset} onClose={onClose} />
          )}

          {tab === 'learn' && <LearnAcademyTab />}
        </div>
      </div>
    </div>
  );
};
