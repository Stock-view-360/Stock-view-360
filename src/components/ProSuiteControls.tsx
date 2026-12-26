import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  BookOpenCheck,
  Cloud,
  Columns2,
  HardDrive,
  Play,
  Power,
  ReceiptIndianRupee,
  SlidersHorizontal,
  Trash2,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  useProSuite,
  type AlertCondition,
} from '../context/ProSuiteContext.tsx';
import type { MarketId } from '../types/market.ts';
import { getProLabels } from '../utils/proLabels.ts';

interface ProSuiteToggleButtonProps {
  surface?: 'light' | 'dark';
  compact?: boolean;
}

export const ProSuiteToggleButton: React.FC<ProSuiteToggleButtonProps> = ({
  surface = 'light',
  compact = false,
}) => {
  const { enabled, toggleEnabled, setSuiteDrawerOpen, activeAlertCount } = useProSuite();
  const { language } = useLanguage();
  const L = getProLabels(language);
  const isDark = surface === 'dark';

  return (
    <div className="inline-flex items-center shrink-0">
      <button
        type="button"
        onClick={toggleEnabled}
        aria-pressed={enabled}
        title={L.masterSwitchDesc}
        className={`min-h-[36px] ${compact ? 'px-2' : 'px-2.5'} rounded-s-xl border text-[11px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
          enabled
            ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
            : isDark
              ? 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
              : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
        }`}
      >
        <Power className="w-3.5 h-3.5 shrink-0" />
        <span>{enabled ? L.proOn : L.proOff}</span>
        {enabled && activeAlertCount > 0 && (
          <span className="ms-0.5 px-1 rounded bg-white/25 text-[10px] font-mono tabular-nums">
            {activeAlertCount}
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={() => setSuiteDrawerOpen(true)}
        title={L.proSuiteTitle}
        aria-label={L.proSuiteTitle}
        className={`min-h-[36px] px-1.5 rounded-e-xl border border-s-0 inline-flex items-center justify-center transition-colors ${
          enabled
            ? 'bg-emerald-700 border-emerald-700 text-white hover:bg-emerald-800'
            : isDark
              ? 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
              : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export const ProSuiteDrawer: React.FC = () => {
  const {
    enabled,
    replayEnabled,
    splitChartEnabled,
    alertsEnabled,
    journalEnabled,
    chargesEnabled,
    cloudSyncStatus,
    notificationPermission,
    requestNotificationPermission,
    setEnabled,
    setFeatureEnabled,
    suiteDrawerOpen,
    setSuiteDrawerOpen,
    openAlertsModal,
    activeAlertCount,
  } = useProSuite();
  const { language } = useLanguage();
  const L = getProLabels(language);

  if (!suiteDrawerOpen) return null;

  const isHi = language === 'hi';
  const rows: Array<{
    key: 'replay' | 'split' | 'alerts' | 'journal' | 'charges';
    title: string;
    desc: string;
    checked: boolean;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      key: 'replay',
      title: isHi ? 'मार्केट रिप्ले प्रैक्टिस' : 'Market Replay Practice',
      desc: isHi
        ? 'पुराने असली कैंडल को धीरे-धीरे चलाकर अलग से Buy/Sell प्रैक्टिस करें।'
        : 'Step through real historical candles with isolated practice Buy/Sell P&L.',
      checked: replayEnabled,
      icon: Play,
    },
    {
      key: 'split',
      title: isHi ? 'स्प्लिट 2x मल्टी-चार्ट' : 'Split 2x Multi-Chart',
      desc: isHi
        ? 'दो चार्ट आमने-सामने देखें (जैसे NIFTY 50 + SENSEX या BTC 1m + 15m)।'
        : 'Compare two charts side by side (e.g., NIFTY 50 + SENSEX or BTC 1m + 15m).',
      checked: splitChartEnabled,
      icon: Columns2,
    },
    {
      key: 'alerts',
      title: isHi ? 'स्मार्ट प्राइस व % अलर्ट' : 'Smart Price & % Alerts',
      desc: isHi
        ? 'लक्ष्य कीमत या % बदलाव आते ही ऐप में बैनर, साउंड और ब्राउज़र नोटिफिकेशन।'
        : 'In-app banner, soft chime, and browser/OS notification when target hits.',
      checked: alertsEnabled,
      icon: BellRing,
    },
    {
      key: 'journal',
      title: isHi ? 'ट्रेड जर्नल व रिपोर्ट' : 'Trade Journal & Report',
      desc: isHi
        ? 'विन-रेट, प्रॉफिट फैक्टर, R:R, ड्रॉडाउन, इक्विटी कर्व और ट्रेड नोट्स।'
        : 'Win rate, profit factor, R:R, max drawdown, equity curve & trade notes.',
      checked: journalEnabled,
      icon: BookOpenCheck,
    },
    {
      key: 'charges',
      title: isHi ? 'अनुमानित चार्ज, STT व स्प्रेड' : 'Est. Brokerage, Tax & Spread',
      desc: isHi
        ? 'ऑर्डर बॉक्स व जर्नल में असली जैसा ब्रोकरेज, STT, GST, स्टैम्प और स्प्रेड दिखाएँ।'
        : 'Show realistic brokerage, STT/GST/stamp & spread in trade modal & journal.',
      checked: chargesEnabled,
      icon: ReceiptIndianRupee,
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3">
      <div className="w-full max-w-md max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Zap className="w-4 h-4 text-emerald-600 shrink-0" />
            <h2 className="text-sm font-extrabold truncate">{L.proSuiteTitle}</h2>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`text-[10px] font-bold inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border ${
                cloudSyncStatus === 'synced'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}
            >
              {cloudSyncStatus === 'synced' ? <Cloud className="w-3 h-3" /> : <HardDrive className="w-3 h-3" />}
              {cloudSyncStatus === 'synced'
                ? L.cloudSynced
                : cloudSyncStatus === 'syncing'
                  ? '…'
                  : L.localOnly}
            </span>
            <button
              type="button"
              onClick={() => setSuiteDrawerOpen(false)}
              aria-label={L.close}
              className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* Master Switch */}
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-emerald-200 bg-emerald-50/70">
            <div>
              <div className="text-xs font-extrabold text-emerald-950">{L.masterSwitchTitle}</div>
              <div className="text-[11px] text-emerald-800">{L.masterSwitchDesc}</div>
            </div>
            <button
              type="button"
              onClick={() => setEnabled(!enabled)}
              className={`min-h-[36px] px-3.5 rounded-xl text-xs font-extrabold transition-colors shrink-0 ${
                enabled
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-800 hover:bg-slate-900 text-white'
              }`}
            >
              {enabled ? L.on : L.off}
            </button>
          </div>

          <div className={`space-y-2 transition-opacity ${enabled ? 'opacity-100' : 'opacity-45 pointer-events-none'}`}>
            {rows.map((row) => {
              const Icon = row.icon;
              return (
                <div
                  key={row.key}
                  className="flex items-start justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-white"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900">{row.title}</div>
                      <div className="text-[11px] text-slate-500 leading-snug">{row.desc}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFeatureEnabled(row.key, !row.checked)}
                    className={`shrink-0 min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold border transition-colors ${
                      row.checked
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-slate-100 border-slate-300 text-slate-600'
                    }`}
                  >
                    {row.checked ? L.on : L.off}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Browser/OS Notification Permission */}
          {enabled && alertsEnabled && notificationPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void requestNotificationPermission()}
              disabled={notificationPermission === 'granted' || notificationPermission === 'denied'}
              className={`w-full min-h-[38px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 border ${
                notificationPermission === 'granted'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : notificationPermission === 'denied'
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              {notificationPermission === 'granted'
                ? L.osAlertsActive
                : notificationPermission === 'denied'
                  ? L.osAlertsBlocked
                  : L.enableOsAlerts}
            </button>
          )}

          {enabled && alertsEnabled && (
            <button
              type="button"
              onClick={() => {
                setSuiteDrawerOpen(false);
                openAlertsModal();
              }}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-2"
            >
              <Bell className="w-3.5 h-3.5" />
              {L.manageAlerts} ({activeAlertCount})
            </button>
          )}

          <p className="text-[10.5px] text-slate-500 leading-relaxed pt-1 border-t border-slate-100">
            {isHi
              ? 'लॉगिन होने पर आपके अलर्ट, जर्नल नोट्स और स्विच क्लाउड से सिंक रहते हैं। असली मिलीसेकंड NSE/BSE वेबसॉकेट टिक और बंद ऐप में पुश अलर्ट के लिए पेड एक्सचेंज API / FCM सर्वर की आवश्यकता होती है।'
              : 'When signed in, your alerts, journal notes & switches sync to your cloud account. Millisecond NSE/BSE WebSocket ticks & killed-app push require paid exchange API / FCM server keys.'}
          </p>
        </div>
      </div>
    </div>
  );
};

export const ProAlertsModal: React.FC = () => {
  const {
    enabled,
    alertsEnabled,
    alertsModalOpen,
    alertsPrefill,
    closeAlertsModal,
    alerts,
    triggeredAlerts,
    addAlert,
    toggleAlertRule,
    removeAlert,
    clearTriggeredAlerts,
    notificationPermission,
    requestNotificationPermission,
  } = useProSuite();
  const { language } = useLanguage();
  const L = getProLabels(language);
  const isHi = language === 'hi';

  const condLabels: Record<AlertCondition, string> = {
    PRICE_ABOVE: isHi ? 'कीमत ≥ ऊपर' : 'Price ≥ Above',
    PRICE_BELOW: isHi ? 'कीमत ≤ नीचे' : 'Price ≤ Below',
    PCT_GAIN_ABOVE: isHi ? 'बढ़त ≥ %' : 'Day Gain ≥ %',
    PCT_DROP_BELOW: isHi ? 'गिरावट ≤ -%' : 'Day Drop ≤ -%',
  };

  const [market, setMarket] = useState<MarketId>('india');
  const [symbol, setSymbol] = useState('NIFTY50');
  const [currency, setCurrency] = useState<'INR' | 'USD' | 'FX'>('INR');
  const [condition, setCondition] = useState<AlertCondition>('PRICE_ABOVE');
  const [target, setTarget] = useState('');
  const [sound, setSound] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!alertsModalOpen) return;
    if (alertsPrefill) {
      setMarket(alertsPrefill.market);
      setSymbol(alertsPrefill.symbol);
      setCurrency(alertsPrefill.currency);
      if (typeof alertsPrefill.currentPrice === 'number' && alertsPrefill.currentPrice > 0) {
        const suggested = alertsPrefill.currentPrice * 1.01;
        setTarget(alertsPrefill.currency === 'FX' ? suggested.toFixed(4) : suggested.toFixed(2));
      } else {
        setTarget('');
      }
    }
    setError('');
  }, [alertsModalOpen, alertsPrefill]);

  if (!enabled || !alertsEnabled || !alertsModalOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSym = symbol.trim().toUpperCase();
    const num = Number(target);
    if (!cleanSym) {
      setError(isHi ? 'कृपया सही सिंबल दर्ज करें।' : 'Please enter a valid symbol.');
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setError(isHi ? 'लक्ष्य मान 0 से अधिक होना चाहिए।' : 'Target value must be greater than 0.');
      return;
    }
    addAlert({
      market,
      symbol: cleanSym,
      name: alertsPrefill?.symbol.toUpperCase() === cleanSym ? alertsPrefill.name : cleanSym,
      currency,
      condition,
      targetValue: num,
      sound,
    });
    setError('');
    setTarget('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2">
            <BellRing className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-extrabold">{L.alertsTitle}</h2>
          </div>
          <button
            type="button"
            onClick={closeAlertsModal}
            aria-label={L.close}
            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {notificationPermission === 'default' && (
            <button
              type="button"
              onClick={() => void requestNotificationPermission()}
              className="w-full min-h-[36px] rounded-xl bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 text-xs font-bold inline-flex items-center justify-center gap-2"
            >
              <BellRing className="w-3.5 h-3.5" />
              {L.enableOsAlerts}
            </button>
          )}

          <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] font-semibold text-slate-600 space-y-1">
                <span>{isHi ? 'मार्केट' : 'Market'}</span>
                <select
                  value={market}
                  onChange={(e) => {
                    const nextM = e.target.value as MarketId;
                    setMarket(nextM);
                    setCurrency(nextM === 'india' ? 'INR' : nextM === 'forex' ? 'FX' : 'USD');
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
                >
                  <option value="india">{isHi ? 'इंडिया (NSE/BSE)' : 'India (NSE/BSE)'}</option>
                  <option value="us">{isHi ? 'US मार्केट' : 'US Market'}</option>
                  <option value="bitcoin">{isHi ? 'बिटकॉइन' : 'Bitcoin'}</option>
                  <option value="crypto">{isHi ? 'क्रिप्टो' : 'Crypto'}</option>
                  <option value="forex">{isHi ? 'फॉरेक्स' : 'Forex'}</option>
                </select>
              </label>

              <label className="text-[11px] font-semibold text-slate-600 space-y-1">
                <span>{isHi ? 'सिंबल' : 'Symbol'}</span>
                <input
                  type="text"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                  placeholder="NIFTY50 / BTC"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 font-mono"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] font-semibold text-slate-600 space-y-1">
                <span>{isHi ? 'शर्त' : 'Condition'}</span>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as AlertCondition)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
                >
                  {Object.entries(condLabels).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-[11px] font-semibold text-slate-600 space-y-1">
                <span>{isHi ? 'लक्ष्य' : 'Target'} ({condition.startsWith('PCT_') ? '%' : currency})</span>
                <input
                  type="number"
                  step="any"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder="0.00"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 font-mono tabular-nums"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSound((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                {sound ? <Volume2 className="w-3.5 h-3.5 text-emerald-600" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
                {sound ? L.chimeOn : L.muted}
              </button>

              <button
                type="submit"
                className="min-h-[36px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
              >
                {L.addAlert}
              </button>
            </div>
            {error && <p className="text-[11px] font-semibold text-red-600">{error}</p>}
          </form>

          <div className="space-y-2">
            <div className="text-xs font-extrabold text-slate-700">{L.savedAlerts} ({alerts.length})</div>
            {alerts.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                {isHi ? 'अभी कोई अलर्ट नहीं है। ऊपर से नया अलर्ट जोड़ें।' : 'No alerts yet. Add a price or % move alert above.'}
              </div>
            ) : (
              alerts.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-white"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 font-mono" dir="ltr">
                      {r.symbol}{' '}
                      <span className="text-[10px] font-sans font-semibold text-slate-500 uppercase">
                        · {r.market}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                      {condLabels[r.condition]} {r.targetValue}
                      {r.triggeredAt && (
                        <span className="ms-1.5 text-emerald-600 font-sans font-bold">
                          · {isHi ? 'ट्रिगर हुआ' : 'Triggered'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleAlertRule(r.id)}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border ${
                        r.active
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-slate-100 border-slate-200 text-slate-600'
                      }`}
                    >
                      {r.active ? L.on : r.triggeredAt ? (isHi ? 'रीसेट' : 'Reset') : L.off}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAlert(r.id)}
                      aria-label="Delete alert"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {triggeredAlerts.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-700">{L.recentTriggers}</span>
                <button
                  type="button"
                  onClick={clearTriggeredAlerts}
                  className="text-[11px] font-semibold text-slate-500 hover:text-red-600"
                >
                  {L.clear}
                </button>
              </div>
              {triggeredAlerts.slice(0, 8).map((ev) => (
                <div
                  key={ev.id}
                  className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-[11px] text-emerald-900"
                >
                  <div className="font-bold">{ev.message}</div>
                  <div className="text-[10px] opacity-75 font-mono">
                    {new Date(ev.triggeredAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const ProAlertsBanner: React.FC = () => {
  const { enabled, alertsEnabled, latestBanner, dismissBanner } = useProSuite();
  if (!enabled || !alertsEnabled || !latestBanner) return null;

  return (
    <div className="fixed top-16 end-3 z-50 max-w-sm flex items-center gap-2.5 rounded-xl border border-blue-200 bg-blue-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-2xl">
      <BellRing className="w-4 h-4 shrink-0 animate-bounce" />
      <span className="flex-1">{latestBanner.message}</span>
      <button
        type="button"
        onClick={dismissBanner}
        aria-label="Dismiss alert"
        className="opacity-80 hover:opacity-100"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
