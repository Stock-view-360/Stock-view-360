import React, { useEffect, useState } from 'react';
import { Delete, Lock, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  saveAppLockConfig,
  verifyAppPin,
  type AppLockConfig,
} from '../utils/appLock.ts';

interface AppLockScreenProps {
  config: AppLockConfig;
  onUnlock: () => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'BACK'];
const LOCK_GUARD_KEY = 'sv360_app_lock_guard_v1';

interface LockGuardState {
  attempts: number;
  lockedUntil: number;
}

function readLockGuard(): LockGuardState {
  try {
    const raw = localStorage.getItem(LOCK_GUARD_KEY);
    if (!raw) return { attempts: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<LockGuardState>;
    return {
      attempts: Number.isFinite(parsed.attempts) && Number(parsed.attempts) > 0 ? Math.floor(Number(parsed.attempts)) : 0,
      lockedUntil: Number.isFinite(parsed.lockedUntil) && Number(parsed.lockedUntil) > 0 ? Number(parsed.lockedUntil) : 0,
    };
  } catch {
    return { attempts: 0, lockedUntil: 0 };
  }
}

function writeLockGuard(state: LockGuardState): void {
  try {
    if (state.attempts === 0 && state.lockedUntil === 0) {
      localStorage.removeItem(LOCK_GUARD_KEY);
    } else {
      localStorage.setItem(LOCK_GUARD_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage failures
  }
}

function getLockoutSeconds(attempts: number): number {
  if (attempts >= 11) return 300;
  if (attempts >= 8) return 120;
  if (attempts >= 5) return 30;
  return 0;
}

/**
 * Clean 4-digit local PIN lock screen protecting access to the app session,
 * with persistent progressive cooldown after repeated wrong attempts.
 */
export const AppLockScreen: React.FC<AppLockScreenProps> = ({ config, onUnlock }) => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(() => readLockGuard().attempts);
  const [lockedUntil, setLockedUntil] = useState(() => readLockGuard().lockedUntil);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [confirmReset, setConfirmReset] = useState(false);
  const [checking, setChecking] = useState(false);

  const remainingSec = lockedUntil > nowTs ? Math.ceil((lockedUntil - nowTs) / 1000) : 0;
  const isCoolingDown = remainingSec > 0;

  useEffect(() => {
    if (lockedUntil <= Date.now()) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowTs(current);
      if (current >= lockedUntil) {
        setLockedUntil(0);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [lockedUntil]);

  useEffect(() => {
    if (pin.length !== 4 || checking || isCoolingDown) return;
    let cancelled = false;
    setChecking(true);
    void verifyAppPin(pin, config).then((ok) => {
      if (cancelled) return;
      setChecking(false);
      if (ok) {
        setError(null);
        setAttempts(0);
        setLockedUntil(0);
        writeLockGuard({ attempts: 0, lockedUntil: 0 });
        setPin('');
        onUnlock();
      } else {
        const nextAttempts = attempts + 1;
        const lockSec = getLockoutSeconds(nextAttempts);
        const nextLockedUntil = lockSec > 0 ? Date.now() + lockSec * 1000 : 0;
        setAttempts(nextAttempts);
        setLockedUntil(nextLockedUntil);
        setNowTs(Date.now());
        writeLockGuard({ attempts: nextAttempts, lockedUntil: nextLockedUntil });
        setError(
          lockSec > 0
            ? isHindi
              ? `कई गलत प्रयास! कृपया ${lockSec} सेकंड प्रतीक्षा करें।`
              : `Too many wrong attempts. Please wait ${lockSec} seconds.`
            : isHindi
              ? 'गलत PIN, दोबारा प्रयास करें।'
              : 'Incorrect PIN. Try again.'
        );
        setPin('');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pin, config, checking, isCoolingDown, attempts, isHindi, onUnlock]);

  const handleKey = (key: string) => {
    if (checking || isCoolingDown) return;
    setError(null);
    if (key === 'C') {
      setPin('');
      return;
    }
    if (key === 'BACK') {
      setPin((p) => p.slice(0, -1));
      return;
    }
    if (pin.length < 4) {
      setPin((p) => p + key);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-[#070B14] text-white flex flex-col items-center justify-center p-6 select-none">
      <div className="w-full max-w-xs flex flex-col items-center">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-emerald-500 flex items-center justify-center shadow-xl mb-4">
          {pin.length === 4 && checking ? (
            <ShieldCheck className="w-7 h-7 animate-pulse" />
          ) : (
            <Lock className="w-7 h-7" />
          )}
        </div>

        <h1 className="text-xl font-extrabold tracking-tight font-display">
          {isHindi ? 'Stock View 360 लॉक है' : 'Stock View 360 Locked'}
        </h1>
        <p className="text-xs text-slate-400 mt-1 text-center">
          {isHindi ? 'आगे बढ़ने के लिए अपना 4-अंकों का PIN डालें' : 'Enter your 4-digit app PIN to unlock'}
        </p>

        {/* PIN Dots */}
        <div className="flex items-center gap-4 my-6" aria-label="PIN progress">
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < pin.length;
            return (
              <span
                key={idx}
                className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                  filled
                    ? 'bg-emerald-400 scale-110 shadow-[0_0_12px_rgba(52,211,153,0.65)]'
                    : error || isCoolingDown
                      ? 'bg-red-500/40 ring-1 ring-red-400'
                      : 'bg-white/15 ring-1 ring-white/25'
                }`}
              />
            );
          })}
        </div>

        {isCoolingDown ? (
          <div className="text-xs font-semibold text-amber-300 mb-3 text-center">
            {isHindi
              ? `सुरक्षा के लिए ${remainingSec} सेकंड के लिए लॉक है`
              : `Locked for ${remainingSec}s for your protection`}
          </div>
        ) : (
          error && (
            <div className="text-xs font-semibold text-red-300 mb-3 text-center">
              {error} {attempts >= 3 ? (isHindi ? `(${attempts} प्रयास)` : `(${attempts} attempts)`) : ''}
            </div>
          )
        )}

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-3 w-full">
          {KEYS.map((key) => {
            const isAction = key === 'C' || key === 'BACK';
            return (
              <button
                key={key}
                type="button"
                disabled={isCoolingDown}
                onClick={() => handleKey(key)}
                aria-label={key === 'BACK' ? 'Backspace' : key === 'C' ? 'Clear' : key}
                className={`h-14 rounded-2xl text-lg font-bold font-mono flex items-center justify-center transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed ${
                  isAction
                    ? 'bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-sans'
                    : 'bg-white/10 hover:bg-white/15 text-white border border-white/10'
                }`}
              >
                {key === 'BACK' ? (
                  <Delete className="w-5 h-5" />
                ) : key === 'C' ? (
                  isHindi ? 'साफ़' : 'Clear'
                ) : (
                  key
                )}
              </button>
            );
          })}
        </div>

        {/* Forgot PIN safe reset */}
        <div className="mt-6 text-center">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="text-[11px] font-semibold text-slate-400 hover:text-slate-200 underline"
            >
              {isHindi ? 'PIN भूल गए? लॉक रीसेट करें' : 'Forgot PIN? Reset app lock'}
            </button>
          ) : (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-2">
              <p className="text-[11px] text-amber-200 leading-snug">
                {isHindi
                  ? 'यह सिर्फ इस डिवाइस का लोकल ऐप लॉक हटाएगा (आपका अकाउंट डेटा सुरक्षित रहेगा)।'
                  : 'This removes the local PIN lock on this device only (your account data stays safe).'}
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    writeLockGuard({ attempts: 0, lockedUntil: 0 });
                    saveAppLockConfig(null);
                    onUnlock();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-bold"
                >
                  {isHindi ? 'लॉक हटाएँ' : 'Remove Lock'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-3 py-1.5 rounded-lg bg-white/10 text-white text-[11px] font-semibold"
                >
                  {isHindi ? 'रद्द करें' : 'Cancel'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
