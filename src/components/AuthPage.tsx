import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import type { AuthViewMode } from './AuthModal.tsx';

interface AuthPageProps {
  initialMode: 'login' | 'register';
  onSwitchMode: (mode: 'login' | 'register') => void;
  onComplete: () => void;
  onContinueGuest: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode,
  onSwitchMode,
  onComplete,
  onContinueGuest,
}) => {
  const { t } = useLanguage();
  const {
    firebaseUser,
    activateLocalDemoMode,
    signInWithEmail,
    registerWithEmail,
    signInWithGoogle,
    sendPasswordReset,
    resendVerificationEmail,
    refreshVerificationStatus,
  } = useTrading();

  const [mode, setMode] = useState<AuthViewMode>(
    firebaseUser && !firebaseUser.emailVerified ? 'verify' : initialMode
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(firebaseUser?.email || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (firebaseUser && !firebaseUser.emailVerified) {
      setMode('verify');
      if (firebaseUser.email) setEmail(firebaseUser.email);
    } else {
      setMode(initialMode);
      setErrorMsg(null);
      setSuccessMsg(null);
    }
  }, [initialMode, firebaseUser]);

  const clearAlerts = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleTabChange = (next: 'login' | 'register') => {
    clearAlerts();
    setMode(next);
    onSwitchMode(next);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    if (!email.trim()) {
      setErrorMsg(t('authErrInvalidEmail'));
      return;
    }
    if (!password) {
      setErrorMsg(t('authErrInvalidCreds'));
      return;
    }
    setBusy(true);
    const res = await signInWithEmail(email, password);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.message || t('authErrGeneric'));
      return;
    }
    if (res.needsVerification) {
      setMode('verify');
    } else {
      onComplete();
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    if (!fullName.trim()) {
      setErrorMsg(t('authErrNameRequired'));
      return;
    }
    if (!email.trim()) {
      setErrorMsg(t('authErrInvalidEmail'));
      return;
    }
    if (password.length < 6) {
      setErrorMsg(t('authErrWeakPassword'));
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg(t('authErrPasswordMismatch'));
      return;
    }
    setBusy(true);
    const res = await registerWithEmail(fullName, email, password);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.message || t('authErrGeneric'));
      return;
    }
    if (res.needsVerification) {
      setMode('verify');
    } else {
      onComplete();
    }
  };

  const handleGoogleSignIn = async () => {
    clearAlerts();
    setBusy(true);
    const res = await signInWithGoogle();
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.message || t('authErrGeneric'));
    } else {
      onComplete();
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    if (!email.trim()) {
      setErrorMsg(t('authErrInvalidEmail'));
      return;
    }
    setBusy(true);
    const res = await sendPasswordReset(email);
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.message || t('authErrGeneric'));
    } else {
      setSuccessMsg(res.message || t('resetEmailSent', { email: email.trim() }));
    }
  };

  const handleCheckVerified = async () => {
    clearAlerts();
    setBusy(true);
    const verified = await refreshVerificationStatus();
    setBusy(false);
    if (verified) {
      onComplete();
    } else {
      setErrorMsg(t('emailPendingBadge'));
    }
  };

  const handleResendVerification = async () => {
    clearAlerts();
    setBusy(true);
    const res = await resendVerificationEmail();
    setBusy(false);
    if (res.ok) {
      setSuccessMsg(res.message || t('verificationResent'));
    } else {
      setErrorMsg(res.message || t('authErrGeneric'));
    }
  };

  return (
    <div className="max-w-md mx-auto py-2 sm:py-6 space-y-4">
      <button
        type="button"
        onClick={onContinueGuest}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors"
      >
        <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
        {t('backToDashboard')}
      </button>

      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Card Brand Header */}
        <div className="px-6 py-5 border-b border-slate-200 bg-slate-50/70 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-[#030A26] shadow-xs">
              <img
                src="/assets/aistudio/9f0a77620676a186173903654163057ef2f3f079e72f14a457459957f20805c9_ade450b1.png"
                alt={t('appName')}
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold text-slate-900 truncate">
                {mode === 'login' && t('loginTitle')}
                {mode === 'register' && t('registerTitle')}
                {mode === 'forgot' && t('forgotPasswordTitle')}
                {mode === 'verify' && t('verifyEmailTitle')}
              </h1>
              <p className="text-xs text-slate-500">
                {mode === 'login' && t('loginSubtitle')}
                {mode === 'register' && t('registerSubtitle')}
                {mode === 'forgot' && t('forgotPasswordSubtitle')}
                {mode === 'verify' && (firebaseUser?.email || email)}
              </p>
            </div>
          </div>

          {(mode === 'login' || mode === 'register') && (
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-200/70 rounded-xl">
              <button
                type="button"
                onClick={() => handleTabChange('login')}
                className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('loginBtn')}
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('register')}
                className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors ${
                  mode === 'register'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('registerBtn')}
              </button>
            </div>
          )}
        </div>

        <div className="p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* LOGIN VIEW */}
          {mode === 'login' && (
            <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="page-login-email" className="text-xs font-semibold text-slate-700 block">
                  {t('emailLabel')}
                </label>
                <input
                  id="page-login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  placeholder="name@example.com"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="page-login-password" className="text-xs font-semibold text-slate-700">
                    {t('passwordLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      clearAlerts();
                      setMode('forgot');
                    }}
                    className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                  >
                    {t('forgotPasswordLink')}
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="page-login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-11 ps-3.5 pe-11 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                    className="absolute end-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <LogIn className="w-4 h-4" />
                {t('signInEmailBtn')}
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-3 text-[11px] font-bold text-slate-400">{t('orDivider')}</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleSignIn()}
                className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-bold inline-flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50"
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

              <div className="pt-1 flex flex-col gap-2 text-center">
                <button
                  type="button"
                  onClick={() => {
                    activateLocalDemoMode();
                    onComplete();
                  }}
                  className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors shadow-xs"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Start Instant Demo (₹10,00,000)
                </button>
                <button
                  type="button"
                  onClick={() => handleTabChange('register')}
                  className="min-h-[42px] rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  {t('createNewAccount')}
                </button>
                <button
                  type="button"
                  onClick={onContinueGuest}
                  className="min-h-[40px] text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  {t('continueGuestMode')}
                </button>
              </div>
            </form>
          )}

          {/* REGISTRATION VIEW */}
          {mode === 'register' && (
            <form onSubmit={(e) => void handleRegister(e)} className="space-y-3.5">
              <div className="space-y-1.5">
                <label htmlFor="page-reg-name" className="text-xs font-semibold text-slate-700 block">
                  {t('fullNameLabel')}
                </label>
                <input
                  id="page-reg-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  placeholder="Aarav Sharma"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="page-reg-email" className="text-xs font-semibold text-slate-700 block">
                  {t('emailLabel')}
                </label>
                <input
                  id="page-reg-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  placeholder="name@example.com"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="page-reg-pass" className="text-xs font-semibold text-slate-700 block">
                  {t('passwordLabel')}
                </label>
                <div className="relative">
                  <input
                    id="page-reg-pass"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-11 ps-3.5 pe-11 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                    className="absolute end-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="page-reg-confirm" className="text-xs font-semibold text-slate-700 block">
                  {t('confirmPasswordLabel')}
                </label>
                <div className="relative">
                  <input
                    id="page-reg-confirm"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full h-11 ps-3.5 pe-11 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? t('hidePassword') : t('showPassword')}
                    className="absolute end-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                {t('createAccountBtn')}
              </button>

              <div className="pt-1 flex flex-col gap-2 text-center">
                <button
                  type="button"
                  onClick={() => handleTabChange('login')}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                >
                  {t('alreadyHaveAccount')}
                </button>
                <button
                  type="button"
                  onClick={onContinueGuest}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  {t('continueGuestMode')}
                </button>
              </div>
            </form>
          )}

          {/* FORGOT PASSWORD VIEW */}
          {mode === 'forgot' && (
            <form onSubmit={(e) => void handleForgotPassword(e)} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="page-forgot-email" className="text-xs font-semibold text-slate-700 block">
                  {t('emailLabel')}
                </label>
                <input
                  id="page-forgot-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  placeholder="name@example.com"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <KeyRound className="w-4 h-4" />
                {t('sendResetEmail')}
              </button>

              <button
                type="button"
                onClick={() => handleTabChange('login')}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                {t('backToLogin')}
              </button>
            </form>
          )}

          {/* EMAIL VERIFICATION VIEW */}
          {mode === 'verify' && (
            <div className="space-y-4 text-center py-2">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                <Mail className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-slate-900">{t('verifyEmailTitle')}</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {t('verifyEmailDesc', { email: firebaseUser?.email || email })}
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCheckVerified()}
                  className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {t('iveVerifiedBtn')}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleResendVerification()}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('resendVerificationBtn')}
                </button>

                <button
                  type="button"
                  onClick={onContinueGuest}
                  className="w-full min-h-[40px] text-xs font-semibold text-blue-600 hover:text-blue-800"
                >
                  {t('continueGuestMode')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
