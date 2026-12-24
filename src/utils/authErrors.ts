import type { TranslationKey } from '../i18n/index.ts';

export function mapFirebaseAuthErrorKey(err: unknown): { key: TranslationKey; fallback?: string } {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');

  if (code.includes('invalid-email')) return { key: 'authErrInvalidEmail' };
  if (
    code.includes('invalid-credential') ||
    code.includes('wrong-password') ||
    code.includes('user-not-found') ||
    code.includes('invalid-login-credentials')
  ) {
    return { key: 'authErrInvalidCreds' };
  }
  if (code.includes('email-already-in-use')) return { key: 'authErrEmailInUse' };
  if (code.includes('weak-password')) return { key: 'authErrWeakPassword' };
  if (code.includes('too-many-requests')) return { key: 'authErrTooMany' };
  if (code.includes('popup-blocked')) {
    return {
      key: 'authErrPopupClosed',
      fallback: 'Google sign-in popup was blocked by the browser or preview frame. Allow popups or open the app in a new browser tab.',
    };
  }
  if (code.includes('unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return {
      key: 'authErrPopupClosed',
      fallback: `This domain${host ? ` (${host})` : ''} is not authorized in Firebase Auth. Open the preview URL directly or add this domain in Firebase Console.`,
    };
  }
  if (code.includes('operation-not-supported-in-this-environment')) {
    return {
      key: 'authErrPopupClosed',
      fallback: 'Google sign-in popup is not supported inside this embedded frame. Please open the app in a new browser tab.',
    };
  }
  if (code.includes('network-request-failed')) {
    return {
      key: 'authErrGeneric',
      fallback: 'Network error while contacting Google Sign-In. Check your internet connection or try opening the app in a new tab.',
    };
  }
  if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
    return { key: 'authErrPopupClosed' };
  }
  if (code.includes('operation-not-allowed')) return { key: 'authErrOperationNotAllowed' };
  if (code.includes('requires-recent-login')) return { key: 'authErrRecentLogin' };

  return { key: 'authErrGeneric', fallback: msg || code || undefined };
}
