export type ChartOrientationMode = 'landscape' | 'portrait';

interface NativeOrientationBridge {
  setOrientation?: (mode: ChartOrientationMode) => void;
  isAvailable?: () => boolean;
}

declare global {
  interface Window {
    StockView360Orientation?: NativeOrientationBridge;
  }
}

export async function setAppOrientation(
  mode: ChartOrientationMode
): Promise<'native' | 'web' | 'none'> {
  const safeMode: ChartOrientationMode = mode === 'landscape' ? 'landscape' : 'portrait';

  try {
    const bridge = typeof window !== 'undefined' ? window.StockView360Orientation : undefined;
    if (bridge && typeof bridge.setOrientation === 'function') {
      bridge.setOrientation(safeMode);
      return 'native';
    }
  } catch {
    // Fall through to Web Screen Orientation API
  }

  try {
    const orientation =
      typeof screen !== 'undefined'
        ? (screen.orientation as ScreenOrientation & {
            lock?: (target: string) => Promise<void>;
          })
        : undefined;
    if (typeof orientation?.lock === 'function') {
      await orientation.lock(safeMode);
      return 'web';
    }
  } catch {
    // Browser/WebView rejected programmatic orientation lock
  }

  return 'none';
}
