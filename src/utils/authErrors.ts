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
  if (
    code.includes('popup-closed-by-user') ||
    code.includes('cancelled-popup-request') ||
    code.includes('popup-blocked') ||
    code.includes('unauthorized-domain') ||
    code.includes('operation-not-supported-in-this-environment')
  ) {
    return { key: 'authErrPopupClosed' };
  }
  if (code.includes('operation-not-allowed')) return { key: 'authErrOperationNotAllowed' };
  if (code.includes('requires-recent-login')) return { key: 'authErrRecentLogin' };

  return { key: 'authErrGeneric', fallback: msg };
}
