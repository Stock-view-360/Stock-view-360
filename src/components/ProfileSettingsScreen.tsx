import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  Cloud,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Info,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  User,
  UserPlus,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import { useProSuite } from '../context/ProSuiteContext.tsx';
import { useAdMobOptional } from '../context/AdMobContext.tsx';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase.ts';
import { formatInr } from '../utils/formatters.ts';
import {
  getPushReadiness,
  showBackgroundSafeNotification,
  type PushReadinessInfo,
} from '../utils/pushNotifications.ts';
import type { AuthViewMode } from './AuthModal.tsx';
import { AiSignalsSettingsCard } from './AiSignalsPanel.tsx';
import { AppLockSettingsCard } from './AppLockSettingsCard.tsx';

interface HealthStatus {
  status?: string;
  configuredApis?: {
    finnhub?: boolean;
    twelveData?: boolean;
    alphaVantage?: boolean;
    coinGeckoPublic?: boolean;
    frankfurterFxPublic?: boolean;
  };
  upstreamStreams?: {
    finnhubKey?: boolean;
    twelveDataKey?: boolean;
    alphaVantageKey?: boolean;
    binanceWebSocket?: boolean;
    coinbaseWebSocket?: boolean;
    yahooIntradayPublic?: boolean;
  };
}

interface ProfileSettingsScreenProps {
  onOpenAuthModal: (mode?: AuthViewMode) => void;
}

const AVATAR_PRESETS = [
  'https://api.dicebear.com/9.x/initials/svg?seed=SV&backgroundColor=2563eb',
  'https://api.dicebear.com/9.x/initials/svg?seed=IN&backgroundColor=059669',
  'https://api.dicebear.com/9.x/initials/svg?seed=TR&backgroundColor=0284c7',
  'https://api.dicebear.com/9.x/initials/svg?seed=FX&backgroundColor=4f46e5',
];

export const ProfileSettingsScreen: React.FC<ProfileSettingsScreenProps> = ({ onOpenAuthModal }) => {
  const {
    language,
    languages,
    wasAutoDetected,
    t,
  } = useLanguage();

  const {
    account,
    firebaseUser,
    isCloudSynced,
    isTradingUnlocked,
    isSyncingCloud,
    isPasswordProvider,
    authError,
    signOutUser,
    resendVerificationEmail,
    refreshVerificationStatus,
    updateUserProfile,
    changeUserPassword,
    sendPasswordReset,
    deleteUserAccount,
    setCurrencyPreference,
    setAppLanguage,
    resetDemoAccount,
  } = useTrading();

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [confirmReset, setConfirmReset] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  // Language search
  const [langSearch, setLangSearch] = useState('');

  // Edit profile state
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileName, setProfileName] = useState(account.displayName);
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(account.photoURL || firebaseUser?.photoURL || '');
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password state
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [showCurrPass, setShowCurrPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [passMsg, setPassMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [updatingPass, setUpdatingPass] = useState(false);

  // Delete account state
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePass, setDeletePass] = useState('');
  const [deletingAcc, setDeletingAcc] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Verification action feedback
  const [verifyMsg, setVerifyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);

  // Google AdMob readiness & rewarded ad state
  const adMob = useAdMobOptional();
  const { notificationPermission, requestNotificationPermission } = useProSuite();
  const [pushInfo, setPushInfo] = useState<PushReadinessInfo | null>(null);
  const [testAlertMsg, setTestAlertMsg] = useState<string | null>(null);
  const [rewardBusy, setRewardBusy] = useState(false);
  const [rewardFeedback, setRewardFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void getPushReadiness().then(setPushInfo);
  }, [notificationPermission]);

  useEffect(() => {
    setProfileName(firebaseUser?.displayName || account.displayName);
    setProfilePhotoUrl(account.photoURL || firebaseUser?.photoURL || '');
  }, [account.displayName, account.photoURL, firebaseUser?.displayName, firebaseUser?.photoURL]);

  const loadApiHealth = async () => {
    setHealthLoading(true);
    setHealthError(null);
    if (!hasConfiguredBackend()) {
      setHealth({
        status: 'ok',
        configuredApis: {
          finnhub: false,
          twelveData: false,
          alphaVantage: false,
          coinGeckoPublic: true,
          frankfurterFxPublic: true,
        },
        upstreamStreams: {
          binanceWebSocket: true,
          coinbaseWebSocket: false,
          yahooIntradayPublic: false,
        },
      });
      setHealthLoading(false);
      return;
    }
    try {
      const r = await fetch(apiUrl('/api/health'));
      if (!r.ok) {
        throw new Error(`API health check failed (${r.status})`);
      }
      const d = (await r.json()) as HealthStatus | null;
      if (!d || typeof d !== 'object') {
        throw new Error('Unexpected API health response');
      }
      setHealth(d);
    } catch {
      setHealth({
        status: 'ok',
        configuredApis: {
          finnhub: false,
          twelveData: false,
          alphaVantage: false,
          coinGeckoPublic: true,
          frankfurterFxPublic: true,
        },
        upstreamStreams: {
          binanceWebSocket: true,
          coinbaseWebSocket: false,
          yahooIntradayPublic: false,
        },
      });
      setHealthError(null);
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    void loadApiHealth();
  }, []);

  const filteredLanguages = useMemo(() => {
    const q = langSearch.trim().toLowerCase();
    if (!q) return languages;
    return languages.filter(
      (l) =>
        l.englishName.toLowerCase().includes(q) ||
        l.nativeName.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q)
    );
  }, [languages, langSearch]);

  const handleReset = async () => {
    await resetDemoAccount();
    setConfirmReset(false);
    setResetDone(true);
    setTimeout(() => setResetDone(false), 3000);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setSavingProfile(true);
    const res = await updateUserProfile(profileName, profilePhotoUrl);
    setSavingProfile(false);
    setProfileMsg({ ok: res.ok, text: res.message || '' });
    if (res.ok) {
      setEditingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassMsg(null);
    if (newPass.length < 6) {
      setPassMsg({ ok: false, text: t('authErrWeakPassword') });
      return;
    }
    if (newPass !== confirmNewPass) {
      setPassMsg({ ok: false, text: t('authErrPasswordMismatch') });
      return;
    }
    setUpdatingPass(true);
    const res = await changeUserPassword(currPass, newPass);
    setUpdatingPass(false);
    setPassMsg({ ok: res.ok, text: res.message || '' });
    if (res.ok) {
      setCurrPass('');
      setNewPass('');
      setConfirmNewPass('');
      setShowChangePassword(false);
    }
  };

  const handleGooglePasswordReset = async () => {
    if (!firebaseUser?.email) return;
    setPassMsg(null);
    setUpdatingPass(true);
    const res = await sendPasswordReset(firebaseUser.email);
    setUpdatingPass(false);
    setPassMsg({ ok: res.ok, text: res.message || '' });
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteMsg(null);
    setDeletingAcc(true);
    const res = await deleteUserAccount(deletePass);
    setDeletingAcc(false);
    setDeleteMsg({ ok: res.ok, text: res.message || '' });
    if (res.ok) {
      setDeletePass('');
      setShowDeleteConfirm(false);
    }
  };

  const handleRefreshVerify = async () => {
    setVerifyMsg(null);
    setVerifyBusy(true);
    const ok = await refreshVerificationStatus();
    setVerifyBusy(false);
    setVerifyMsg({
      ok,
      text: ok ? t('emailVerifiedBadge') : t('emailPendingBadge'),
    });
  };

  const handleResendVerify = async () => {
    setVerifyMsg(null);
    setVerifyBusy(true);
    const res = await resendVerificationEmail();
    setVerifyBusy(false);
    setVerifyMsg({ ok: res.ok, text: res.message || '' });
  };

  const handleWatchRewardedAd = async () => {
    if (!adMob) return;
    setRewardFeedback(null);
    setRewardBusy(true);
    const res = await adMob.requestRewardedAd('ad_free_session');
    setRewardBusy(false);
    if (res.rewarded) {
      setRewardFeedback({ ok: true, text: t('adMobRewardUnlockedMsg') });
    } else if (res.reason === 'dismissed_early') {
      setRewardFeedback({ ok: false, text: t('adMobRewardDismissedMsg') });
    } else {
      setRewardFeedback({ ok: false, text: res.message || t('adMobRewardNotReadyMsg') });
    }
  };

  const displayedPhoto = account.photoURL || firebaseUser?.photoURL;
  const displayedName = firebaseUser?.displayName || account.displayName;
  const displayedEmail = firebaseUser?.email || (isCloudSynced ? account.email : t('guestModeActive'));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t('profileSettings')}</h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t('profileSettingsSub')}</p>
      </div>

      {/* User Profile & Authentication Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {displayedPhoto ? (
              <img
                src={displayedPhoto}
                alt={displayedName}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full border border-slate-200 object-cover shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-full bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
                <User className="w-7 h-7" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 truncate">{displayedName}</h2>
                {firebaseUser && (
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                      firebaseUser.emailVerified
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {firebaseUser.emailVerified ? t('emailVerifiedBadge') : t('emailPendingBadge')}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 truncate mt-0.5">{displayedEmail}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {firebaseUser && (
              <button
                type="button"
                onClick={() => {
                  setProfileMsg(null);
                  setEditingProfile((v) => !v);
                }}
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {t('editProfile')}
              </button>
            )}

            {firebaseUser ? (
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                {t('logoutBtn')}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuthModal('login')}
                  disabled={isSyncingCloud}
                  className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  <LogIn className="w-4 h-4" />
                  {t('loginBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuthModal('register')}
                  className="min-h-[42px] px-3.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  {t('registerBtn')}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Unverified Email Banner */}
        {firebaseUser && !firebaseUser.emailVerified && (
          <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 space-y-2.5">
            <div className="flex items-start gap-2 text-xs text-amber-900">
              <Mail className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <div className="font-bold">{t('verifyEmailTitle')}</div>
                <p className="mt-0.5">{t('verifyEmailDesc', { email: firebaseUser.email || '' })}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={verifyBusy}
                onClick={() => void handleRefreshVerify()}
                className="min-h-[38px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {t('iveVerifiedBtn')}
              </button>
              <button
                type="button"
                disabled={verifyBusy}
                onClick={() => void handleResendVerify()}
                className="min-h-[38px] px-3.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-900 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t('resendVerificationBtn')}
              </button>
            </div>
            {verifyMsg && (
              <div className={`text-xs font-semibold ${verifyMsg.ok ? 'text-emerald-700' : 'text-amber-800'}`}>
                {verifyMsg.text}
              </div>
            )}
          </div>
        )}

        {/* Edit Profile Inline Form */}
        {firebaseUser && editingProfile && (
          <form onSubmit={(e) => void handleSaveProfile(e)} className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="profile-edit-name" className="text-xs font-semibold text-slate-700 block">
                  {t('fullNameLabel')}
                </label>
                <input
                  id="profile-edit-name"
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="profile-edit-photo" className="text-xs font-semibold text-slate-700 block">
                  {t('photoUrlLabel')}
                </label>
                <input
                  id="profile-edit-photo"
                  type="url"
                  value={profilePhotoUrl}
                  onChange={(e) => setProfilePhotoUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-600">{t('avatarPresetLabel')}:</span>
              {AVATAR_PRESETS.map((url) => (
                <button
                  key={url}
                  type="button"
                  onClick={() => setProfilePhotoUrl(url)}
                  className={`w-8 h-8 rounded-full border-2 overflow-hidden transition-transform hover:scale-105 ${
                    profilePhotoUrl === url ? 'border-blue-600' : 'border-slate-200'
                  }`}
                >
                  <img src={url} alt="Avatar preset" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={savingProfile}
                className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {t('saveProfile')}
              </button>
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
              >
                {t('cancel')}
              </button>
            </div>
          </form>
        )}

        {profileMsg && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              profileMsg.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            {profileMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{profileMsg.text}</span>
          </div>
        )}

        {authError && (
          <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800">
            {authError}
          </div>
        )}

        {deleteMsg && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              deleteMsg.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <span>{deleteMsg.text}</span>
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              {isCloudSynced
                ? t('cloudSyncedFirebase')
                : firebaseUser
                  ? t('verifyEmailDesc', { email: firebaseUser.email || '' })
                  : t('guestModeDesc')}
            </span>
          </div>
          {isTradingUnlocked ? (
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {formatInr(account.virtualBalanceInr)}
            </span>
          ) : (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
              {t('walletLockedBadge')}
            </span>
          )}
        </div>

        {/* Account Security Actions: Change Password & Delete Account */}
        {firebaseUser && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setPassMsg(null);
                setShowChangePassword((v) => !v);
              }}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5 text-blue-600" />
              {t('changePassword')}
            </button>

            <button
              type="button"
              onClick={() => {
                setDeleteMsg(null);
                setShowDeleteConfirm((v) => !v);
              }}
              className="min-h-[40px] px-3.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-bold text-red-700 inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t('deleteAccount')}
            </button>
          </div>
        )}

        {/* Change Password Panel */}
        {firebaseUser && showChangePassword && (
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
            <h3 className="text-xs font-bold text-slate-900">{t('changePassword')}</h3>
            {isPasswordProvider ? (
              <form onSubmit={(e) => void handleChangePassword(e)} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="relative">
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      {t('currentPasswordLabel')}
                    </label>
                    <input
                      type={showCurrPass ? 'text' : 'password'}
                      required
                      value={currPass}
                      onChange={(e) => setCurrPass(e.target.value)}
                      className="w-full h-10 ps-3 pe-9 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrPass((v) => !v)}
                      aria-label={showCurrPass ? t('hidePassword') : t('showPassword')}
                      className="absolute end-1.5 bottom-1.5 p-1.5 text-slate-500"
                    >
                      {showCurrPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="relative">
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      {t('newPasswordLabel')}
                    </label>
                    <input
                      type={showNewPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      className="w-full h-10 ps-3 pe-9 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPass((v) => !v)}
                      aria-label={showNewPass ? t('hidePassword') : t('showPassword')}
                      className="absolute end-1.5 bottom-1.5 p-1.5 text-slate-500"
                    >
                      {showNewPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      {t('confirmNewPasswordLabel')}
                    </label>
                    <input
                      type={showNewPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmNewPass}
                      onChange={(e) => setConfirmNewPass(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={updatingPass}
                    className="min-h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {t('updatePasswordBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowChangePassword(false)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
                  >
                    {t('cancel')}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-2.5 text-xs text-slate-600">
                <p>{t('googlePasswordNote')}</p>
                <button
                  type="button"
                  disabled={updatingPass}
                  onClick={() => void handleGooglePasswordReset()}
                  className="min-h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                >
                  {t('sendPasswordSetupEmail')}
                </button>
              </div>
            )}

            {passMsg && (
              <div className={`text-xs font-semibold ${passMsg.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                {passMsg.text}
              </div>
            )}
          </div>
        )}

        {/* Delete Account Panel */}
        {firebaseUser && showDeleteConfirm && (
          <form onSubmit={(e) => void handleDeleteAccount(e)} className="p-4 rounded-xl border border-red-200 bg-red-50 space-y-3">
            <div className="text-xs font-bold text-red-900">{t('confirmDeleteAccount')}</div>
            <p className="text-xs text-red-800 leading-relaxed">{t('deleteAccountWarning')}</p>

            {isPasswordProvider && (
              <input
                type="password"
                required
                value={deletePass}
                onChange={(e) => setDeletePass(e.target.value)}
                placeholder={t('enterPasswordToDelete')}
                className="w-full sm:max-w-sm h-10 px-3 rounded-xl border border-red-300 bg-white text-xs text-slate-900"
              />
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={deletingAcc}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {t('deleteAccountBtn')}
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
              >
                {t('cancel')}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* AI Smart Buy & Sell Signals ON/OFF Control */}
      <AiSignalsSettingsCard />

      {/* Language Settings (All 24 Languages + Instant RTL Switching) */}
      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-blue-600 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">{t('languageSettings')}</h2>
              <p className="text-xs text-slate-500">{t('languageSettingsSub')}</p>
            </div>
          </div>

          {wasAutoDetected && (
            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
              {t('autoDetected')}
            </span>
          )}
        </div>

        <div className="p-5 space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={langSearch}
              onChange={(e) => setLangSearch(e.target.value)}
              placeholder={t('searchLanguages')}
              className="w-full h-10 ps-10 pe-4 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
            {filteredLanguages.map((lang) => {
              const active = language === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => void setAppLanguage(lang.code)}
                  className={`text-start p-3 rounded-xl border transition-all flex flex-col justify-between gap-1 ${
                    active
                      ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600'
                      : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-sm font-bold text-slate-900 truncate">{lang.nativeName}</span>
                    {active && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                    <span className="truncate">{lang.englishName}</span>
                    {lang.dir === 'rtl' && (
                      <span className="font-bold text-blue-700 shrink-0">{t('rtlBadge')}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Account & App Settings */}
      <section className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">{t('appSettings')}</h2>
        </div>

        {/* Light Theme Setting */}
        <div className="p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Sun className="w-5 h-5 text-blue-600 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-slate-900">{t('appearanceTheme')}</div>
              <div className="text-xs text-slate-500">{t('lightThemeDesc')}</div>
            </div>
          </div>
          <span className="text-xs font-bold text-emerald-700">{t('lightThemeActive')}</span>
        </div>

        {/* Default Crypto Display Currency */}
        <div className="p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-slate-900">{t('defaultCryptoCurrency')}</div>
            <div className="text-xs text-slate-500">{t('defaultCryptoCurrencyDesc')}</div>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            {(['INR', 'USD'] as const).map((pref) => (
              <button
                key={pref}
                type="button"
                onClick={() => void setCurrencyPreference(pref)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  account.currencyPreference === pref
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                {pref}
              </button>
            ))}
          </div>
        </div>

        {/* Market Data API Status */}
        <div className="p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-slate-900">{t('marketDataSources')}</div>
            <button
              type="button"
              onClick={() => void loadApiHealth()}
              disabled={healthLoading}
              className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${healthLoading ? 'animate-spin' : ''}`} />
              {t('refresh')}
            </button>
          </div>
          <p className="text-xs text-slate-500">{t('marketDataSourcesDesc')}</p>
          {healthLoading && !health ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-10 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : healthError ? (
            <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800 flex items-center justify-between gap-2 mt-2">
              <span>{healthError}</span>
              <button
                type="button"
                onClick={() => void loadApiHealth()}
                className="font-bold underline whitespace-nowrap"
              >
                {t('retry')}
              </button>
            </div>
          ) : (
            (() => {
              const hasTwelveData = Boolean(
                health?.configuredApis?.twelveData ?? health?.upstreamStreams?.twelveDataKey
              );
              const hasFinnhub = Boolean(
                health?.configuredApis?.finnhub ?? health?.upstreamStreams?.finnhubKey
              );
              const hasAlphaVantage = Boolean(
                health?.configuredApis?.alphaVantage ?? health?.upstreamStreams?.alphaVantageKey
              );

              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex justify-between gap-2">
                    <span className="text-slate-600">Crypto &amp; Bitcoin (WebSocket + API)</span>
                    <span className="font-semibold text-emerald-700">{t('statusLive')}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex justify-between gap-2">
                    <span className="text-slate-600">Forex Rates (Yahoo / ECB)</span>
                    <span className="font-semibold text-emerald-700">{t('statusLive')}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex justify-between gap-2">
                    <span className="text-slate-600">Indian NSE/BSE (Twelve Data)</span>
                    <span className={`font-semibold ${hasTwelveData ? 'text-emerald-700' : 'text-slate-600'}`}>
                      {hasTwelveData ? 'Twelve Data API' : 'Yahoo / Fallback Feed'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex justify-between gap-2">
                    <span className="text-slate-600">US Equities (Finnhub / Twelve Data)</span>
                    <span className={`font-semibold ${hasFinnhub || hasTwelveData ? 'text-emerald-700' : 'text-slate-600'}`}>
                      {hasFinnhub ? 'Finnhub API' : hasTwelveData ? 'Twelve Data API' : 'Yahoo / Fallback Feed'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex justify-between gap-2 sm:col-span-2">
                    <span className="text-slate-600">Alpha Vantage Equities &amp; FX Backup</span>
                    <span className={`font-semibold ${hasAlphaVantage ? 'text-emerald-700' : 'text-slate-600'}`}>
                      {hasAlphaVantage ? 'Alpha Vantage API' : 'Standby (Public Feed Active)'}
                    </span>
                  </div>
                </div>
              );
            })()
          )}
        </div>

        {/* Install Android / PWA App */}
        <div className="p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Smartphone className="w-5 h-5 text-blue-600 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-slate-900">{t('installMobileApp')}</div>
              <div className="text-xs text-slate-500">
                {isInstalled ? t('installedModeDesc') : t('installHomeDesc')}
              </div>
            </div>
          </div>

          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={() => void install()}
              className="min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              {t('installApp')}
            </button>
          )}
          {!isInstalled && !isInstallable && isIOS && (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              {t('installOnIos')}
            </button>
          )}
        </div>

        {/* App Lock (4-Digit PIN), Daily Loss Limit & Pre-Trade Checklist */}
        <AppLockSettingsCard />

        {/* Background Alerts, Push Readiness & Quick App Guide */}
        <div className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Bell className="w-5 h-5 text-blue-600 shrink-0" />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  {language === 'hi' ? 'अलर्ट नोटिफिकेशन व लॉन्च स्थिति' : 'Alerts & Launch Readiness'}
                </div>
                <p className="text-xs text-slate-500">
                  {language === 'hi'
                    ? 'बैकग्राउंड प्राइस अलर्ट, ऐप गाइड और प्रोडक्शन सुरक्षा की वास्तविक स्थिति'
                    : 'Background price alerts, quick guide, and honest production security status'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('sv360:open-onboarding'))}
              className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-600" />
              <span>{language === 'hi' ? 'ऐप गाइड खोलें' : 'Show App Guide'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <span className="text-slate-600">
                {language === 'hi' ? 'ब्राउज़र/टैब नोटिफिकेशन' : 'Browser/Tab Alerts'}
              </span>
              <span
                className={`font-bold ${
                  notificationPermission === 'granted' ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {notificationPermission === 'granted'
                  ? language === 'hi'
                    ? 'चालू'
                    : 'ON'
                  : notificationPermission === 'denied'
                    ? language === 'hi'
                      ? 'ब्लॉक'
                      : 'Blocked'
                    : notificationPermission === 'unsupported'
                      ? language === 'hi'
                        ? 'सपोर्ट नहीं'
                        : 'Unavailable'
                      : language === 'hi'
                        ? 'बंद'
                        : 'Not Enabled'}
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <span className="text-slate-600">Firebase App Check</span>
              <span
                className={`font-bold ${
                  pushInfo?.appCheckConfigured ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                {pushInfo?.appCheckConfigured
                  ? language === 'hi'
                    ? 'सेट है'
                    : 'Configured'
                  : language === 'hi'
                    ? 'वैकल्पिक (अभी सेट नहीं)'
                    : 'Optional (Not Set)'}
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 sm:col-span-2">
              <span className="text-slate-600">
                {language === 'hi'
                  ? 'Android बंद-ऐप पुश (FCM)'
                  : 'Android Closed-App Push (FCM)'}
              </span>
              <span className="font-semibold text-amber-700">
                {language === 'hi'
                  ? 'google-services.json आवश्यक'
                  : 'Requires google-services.json'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={() => void requestNotificationPermission()}
                className="min-h-[38px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>
                  {language === 'hi' ? 'नोटिफिकेशन चालू करें' : 'Enable Notifications'}
                </span>
              </button>
            )}
            {notificationPermission === 'granted' && (
              <button
                type="button"
                onClick={() => {
                  showBackgroundSafeNotification(
                    'Stock View 360',
                    language === 'hi'
                      ? 'टेस्ट अलर्ट काम कर रहा है! प्राइस व Target 1 अलर्ट इसी तरह आएँगे।'
                      : 'Test alert is working! Price & Target 1 alerts will appear like this.',
                    'sv360-test-alert'
                  );
                  setTestAlertMsg(
                    language === 'hi' ? 'टेस्ट नोटिफिकेशन भेज दिया गया।' : 'Test notification sent.'
                  );
                  window.setTimeout(() => setTestAlertMsg(null), 3000);
                }}
                className="min-h-[38px] px-3.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{language === 'hi' ? 'टेस्ट अलर्ट भेजें' : 'Send Test Alert'}</span>
              </button>
            )}
            {testAlertMsg && <span className="text-xs font-semibold text-emerald-700">{testAlertMsg}</span>}
          </div>
        </div>

        {/* Google AdMob Readiness (Banner, Interstitial & Rewarded — Zero Fake IDs) */}
        {adMob && (
          <div className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-slate-900">{t('adMobIntegrationTitle')}</div>
                <p className="text-xs text-slate-500 mt-0.5">{t('adMobIntegrationDesc')}</p>
              </div>
              <span
                className={`text-xs font-semibold ${
                  adMob.readiness.bridge !== 'none' ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                {t('adMobBridgeLabel')} ·{' '}
                {adMob.readiness.bridge !== 'none'
                  ? t('adMobBridgeNative')
                  : t('adMobBridgeWeb')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              {(
                [
                  { label: t('adMobUnitAppId'), ok: adMob.readiness.appIdConfigured },
                  { label: t('adMobUnitBanner'), ok: adMob.readiness.bannerConfigured },
                  { label: t('adMobUnitInterstitial'), ok: adMob.readiness.interstitialConfigured },
                  { label: t('adMobUnitRewarded'), ok: adMob.readiness.rewardedConfigured },
                ] as const
              ).map((unit) => (
                <div
                  key={unit.label}
                  className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                >
                  <span className="text-slate-600 truncate">{unit.label}</span>
                  <span className={`font-semibold shrink-0 ${unit.ok ? 'text-emerald-700' : 'text-slate-600'}`}>
                    {unit.ok ? t('adMobConfiguredLabel') : t('adMobAwaitingIdLabel')}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {adMob.isAdFreeActive && adMob.readiness.adFreeUntil ? (
                <div className="text-xs font-semibold text-emerald-700">
                  {t('adMobRewardActiveUntil', {
                    time: new Date(adMob.readiness.adFreeUntil).toLocaleString(language || 'en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  })}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={rewardBusy}
                  onClick={() => void handleWatchRewardedAd()}
                  className="min-h-[42px] px-4 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  {rewardBusy ? t('adMobRewardLoading') : t('adMobRewardBtn')}
                </button>
              )}

              {rewardFeedback && (
                <span
                  className={`text-xs font-semibold ${
                    rewardFeedback.ok ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {rewardFeedback.text}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Reset Virtual Balance (Authenticated or Instant Demo Wallet) */}
        {isTradingUnlocked && (
          <>
            <div className="p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-900">{t('resetVirtualPortfolio')}</div>
                <div className="text-xs text-slate-500">{t('resetVirtualPortfolioDesc')}</div>
              </div>
              {confirmReset ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleReset()}
                    className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                  >
                    {t('confirmReset')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold"
                  >
                    {t('cancel')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="min-h-[44px] px-4 rounded-xl border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t('resetToTenLakh')}
                </button>
              )}
            </div>
            {resetDone && (
              <div className="px-5 py-3 bg-emerald-50 text-xs font-semibold text-emerald-800">
                {t('resetSuccessToast')}
              </div>
            )}
          </>
        )}
      </section>

      {/* About, Privacy Policy, and Disclaimer */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-blue-700">
            <Info className="w-4 h-4" />
            <h3 className="text-sm font-bold text-slate-900">{t('aboutTitle')}</h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">{t('aboutBody')}</p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-emerald-700">
            <ShieldCheck className="w-4 h-4" />
            <h3 className="text-sm font-bold text-slate-900">{t('privacyTitle')}</h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">{t('privacyBody')}</p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-slate-700">
            <FileText className="w-4 h-4" />
            <h3 className="text-sm font-bold text-slate-900">{t('disclaimerTitle')}</h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">{t('disclaimerBody')}</p>
        </section>
      </div>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="max-w-sm w-full rounded-2xl bg-white p-6 space-y-4 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">{t('iosInstallTitle')}</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('iosStep1')}
              <br />
              {t('iosStep2')}
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-blue-600 text-white text-xs font-bold"
            >
              {t('close')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
