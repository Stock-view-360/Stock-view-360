import React, { useState } from 'react';
import { CheckCircle2, Lock, ShieldAlert, Unlock } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  loadAppLockConfig,
  loadTradeGuardPrefs,
  saveAppLockConfig,
  saveTradeGuardPrefs,
  setNewAppPin,
  type AppLockConfig,
  type TradeGuardPrefs,
} from '../utils/appLock.ts';

/**
 * Settings card managing local 4-digit PIN App Lock, Lock-on-return,
 * Daily Practice Loss Limit (₹), and Pre-Trade Discipline Checklist.
 */
export const AppLockSettingsCard: React.FC = () => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const [lockCfg, setLockCfg] = useState<AppLockConfig | null>(() => loadAppLockConfig());
  const [guardPrefs, setGuardPrefs] = useState<TradeGuardPrefs>(() => loadTradeGuardPrefs());
  const [showPinForm, setShowPinForm] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);
  const [limitInput, setLimitInput] = useState(
    guardPrefs.dailyLossLimitInr > 0 ? String(guardPrefs.dailyLossLimitInr) : ''
  );

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!/^\d{4}$/.test(newPin)) {
      setNotice({
        ok: false,
        msg: isHindi ? 'कृपया ठीक 4 अंकों का नंबर डालें।' : 'Please enter exactly 4 digits.',
      });
      return;
    }
    if (newPin !== confirmPin) {
      setNotice({
        ok: false,
        msg: isHindi ? 'दोनों PIN मेल नहीं खा रहे हैं।' : 'PIN confirmation does not match.',
      });
      return;
    }
    const saved = await setNewAppPin(newPin, lockCfg?.lockOnReturn ?? true);
    setLockCfg(saved);
    setNewPin('');
    setConfirmPin('');
    setShowPinForm(false);
    setNotice({
      ok: true,
      msg: isHindi ? '4-अंकों का ऐप लॉक चालू हो गया।' : '4-digit app PIN lock enabled.',
    });
  };

  const handleDisableLock = () => {
    saveAppLockConfig(null);
    setLockCfg(null);
    setShowPinForm(false);
    setNotice({
      ok: true,
      msg: isHindi ? 'ऐप लॉक हटा दिया गया।' : 'App lock disabled.',
    });
  };

  const handleToggleLockOnReturn = () => {
    if (!lockCfg) return;
    const updated: AppLockConfig = { ...lockCfg, lockOnReturn: !lockCfg.lockOnReturn };
    saveAppLockConfig(updated);
    setLockCfg(updated);
  };

  const handleSaveGuardPrefs = (next: TradeGuardPrefs) => {
    saveTradeGuardPrefs(next);
    setGuardPrefs(next);
    setNotice({
      ok: true,
      msg: isHindi ? 'ट्रेड सुरक्षा नियम सेव हो गए।' : 'Trade guard settings saved.',
    });
  };

  return (
    <div className="p-5 space-y-5">
      {/* 1. Local 4-Digit App PIN Lock */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-slate-900 text-emerald-400 inline-flex items-center justify-center shrink-0 mt-0.5">
              {lockCfg?.enabled ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isHindi ? 'ऐप लॉक (4-अंकों का PIN)' : 'App Lock (4-Digit PIN)'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {isHindi
                  ? 'लोकल सुरक्षा लॉक — PIN हैश होकर सिर्फ इसी डिवाइस में सेव रहता है।'
                  : 'Local convenience lock — PIN is hashed and stored on this device only.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowPinForm((v) => !v);
                setNotice(null);
              }}
              className="min-h-[36px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
            >
              {lockCfg?.enabled
                ? isHindi
                  ? 'PIN बदलें'
                  : 'Change PIN'
                : isHindi
                  ? 'PIN सेट करें'
                  : 'Set PIN'}
            </button>
            {lockCfg?.enabled && (
              <button
                type="button"
                onClick={handleDisableLock}
                className="min-h-[36px] px-3 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-bold"
              >
                {isHindi ? 'बंद करें' : 'Disable'}
              </button>
            )}
          </div>
        </div>

        {lockCfg?.enabled && (
          <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
            <span>
              {isHindi
                ? 'ऐप बैकग्राउंड से वापस खोलने पर दोबारा लॉक करें'
                : 'Lock again when returning to app from background'}
            </span>
            <input
              type="checkbox"
              checked={lockCfg.lockOnReturn}
              onChange={handleToggleLockOnReturn}
              className="w-4 h-4 accent-blue-600"
            />
          </label>
        )}

        {showPinForm && (
          <form onSubmit={(e) => void handleSavePin(e)} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder={isHindi ? 'नया 4-अंक PIN' : 'New 4-digit PIN'}
                className="h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono text-slate-900"
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder={isHindi ? 'PIN दोबारा डालें' : 'Confirm 4-digit PIN'}
                className="h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono text-slate-900"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="min-h-[36px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                {isHindi ? 'PIN सेव करें' : 'Save PIN'}
              </button>
              <button
                type="button"
                onClick={() => setShowPinForm(false)}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
              >
                {isHindi ? 'रद्द करें' : 'Cancel'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 2. Daily Loss Limit & Pre-Trade Checklist */}
      <div className="pt-4 border-t border-slate-100 space-y-3">
        <div className="flex items-start gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 inline-flex items-center justify-center shrink-0 mt-0.5">
            <ShieldAlert className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {isHindi ? 'डेमो ट्रेड सुरक्षा गार्ड' : 'Practice Trade Guardrails'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isHindi
                ? 'डेली लॉस लिमिट अलर्ट और प्री-ट्रेड अनुशासन चेकलिस्ट।'
                : 'Daily practice loss warning limit and pre-trade discipline checklist.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            min="0"
            step="500"
            value={limitInput}
            onChange={(e) => setLimitInput(e.target.value)}
            placeholder={isHindi ? 'उदा. 5000 (₹) — 0 = बंद' : 'e.g. 5000 (₹) — 0 = off'}
            className="h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs font-mono text-slate-900 w-52"
          />
          <button
            type="button"
            onClick={() =>
              handleSaveGuardPrefs({
                ...guardPrefs,
                dailyLossLimitInr: Math.max(0, Number(limitInput) || 0),
              })
            }
            className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
          >
            {isHindi ? 'लिमिट सेव करें' : 'Save Limit'}
          </button>
          {[0, 2000, 5000, 10000].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setLimitInput(preset > 0 ? String(preset) : '');
                handleSaveGuardPrefs({ ...guardPrefs, dailyLossLimitInr: preset });
              }}
              className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-bold font-mono ${
                guardPrefs.dailyLossLimitInr === preset
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {preset === 0 ? (isHindi ? 'बंद' : 'Off') : `₹${preset}`}
            </button>
          ))}
        </div>

        <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
          <span>
            {isHindi
              ? 'ट्रेड बॉक्स में प्री-ट्रेड चेकलिस्ट दिखाएँ (3 नियम)'
              : 'Show 3-point Pre-Trade Checklist in trade modal'}
          </span>
          <input
            type="checkbox"
            checked={guardPrefs.checklistEnabled}
            onChange={() =>
              handleSaveGuardPrefs({
                ...guardPrefs,
                checklistEnabled: !guardPrefs.checklistEnabled,
              })
            }
            className="w-4 h-4 accent-blue-600"
          />
        </label>
      </div>

      {notice && (
        <div
          className={`rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-2 ${
            notice.ok
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
              : 'bg-red-50 border border-red-200 text-red-800'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{notice.msg}</span>
        </div>
      )}
    </div>
  );
};
