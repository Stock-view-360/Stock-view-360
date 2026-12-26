export interface PushReadinessInfo {
  webSupported: boolean;
  permission: 'default' | 'granted' | 'denied' | 'unsupported';
  serviceWorkerReady: boolean;
  isNativeCapacitor: boolean;
  appCheckConfigured: boolean;
}

export async function getPushReadiness(): Promise<PushReadinessInfo> {
  const webSupported = typeof window !== 'undefined' && 'Notification' in window;
  const permission: PushReadinessInfo['permission'] = webSupported
    ? Notification.permission
    : 'unsupported';

  let serviceWorkerReady = false;
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      serviceWorkerReady = Boolean(reg && (reg.active || reg.waiting || reg.installing));
    } catch {
      serviceWorkerReady = false;
    }
  }

  let isNativeCapacitor = false;
  if (typeof window !== 'undefined') {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    isNativeCapacitor = Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  }

  const appCheckConfigured = Boolean(
    typeof import.meta !== 'undefined' &&
      import.meta.env &&
      String(import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY || '').trim().length > 0
  );

  return {
    webSupported,
    permission,
    serviceWorkerReady,
    isNativeCapacitor,
    appCheckConfigured,
  };
}

/**
 * Fires an OS/browser notification using the active Service Worker registration
 * when available (works cleanly for backgrounded PWA/mobile tabs), with a safe
 * fallback to the standard Notification constructor.
 */
export function showBackgroundSafeNotification(title: string, body: string, tag?: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: tag || `sv360-${Date.now()}`,
  };

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    void navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (reg && typeof reg.showNotification === 'function') {
          return reg.showNotification(title, options);
        }
        try {
          new Notification(title, options);
        } catch {
          // Ignore unsupported direct Notification constructor in WebViews
        }
        return undefined;
      })
      .catch(() => {
        try {
          new Notification(title, options);
        } catch {
          // Ignore fallback errors
        }
      });
    return;
  }

  try {
    new Notification(title, options);
  } catch {
    // Ignore unsupported Notification constructors inside WebViews
  }
}
