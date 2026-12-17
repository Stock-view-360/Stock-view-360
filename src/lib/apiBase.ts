const DEFAULT_HOSTED_API_ORIGIN =
  'https://ais-pre-wa47j22azredpl7yunrf6g-1028843822888.asia-southeast1.run.app';

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function readViteApiBaseUrl(): string {
  try {
    const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
    const val = meta?.env?.VITE_API_BASE_URL;
    return typeof val === 'string' ? trimTrailingSlash(val.trim()) : '';
  } catch {
    return '';
  }
}

export function isNativeCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (typeof cap?.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return true;
  }
  const proto = window.location?.protocol || '';
  return proto === 'capacitor:' || proto === 'ionic:' || proto === 'file:';
}

export function hasConfiguredBackend(): boolean {
  if (!isNativeCapacitorRuntime()) {
    return true;
  }
  return Boolean(readViteApiBaseUrl());
}

export function getApiBaseUrl(): string {
  const configured = readViteApiBaseUrl();
  if (configured) {
    return configured;
  }
  if (isNativeCapacitorRuntime()) {
    return DEFAULT_HOSTED_API_ORIGIN;
  }
  return '';
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function wsMarketUrl(): string {
  const base = getApiBaseUrl();
  if (base) {
    try {
      const parsed = new URL(base);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws/market`;
    } catch {
      // Fallback below
    }
  }
  if (typeof window !== 'undefined') {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/market`;
  }
  return 'ws://localhost:3000/ws/market';
}
