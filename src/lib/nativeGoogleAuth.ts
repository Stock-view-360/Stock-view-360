import { isNativeCapacitorRuntime } from './apiBase.ts';

export interface NativeGoogleSignInResult {
  idToken: string;
  email?: string;
  displayName?: string;
}

interface NativeGoogleAuthPluginInterface {
  signIn(options: { webClientId: string }): Promise<NativeGoogleSignInResult>;
  signOut(options: { webClientId?: string }): Promise<void>;
}

function getNativeGoogleAuthPlugin(): NativeGoogleAuthPluginInterface | null {
  if (typeof window === 'undefined' || !isNativeCapacitorRuntime()) {
    return null;
  }
  const cap = (
    window as unknown as {
      Capacitor?: {
        Plugins?: {
          NativeGoogleAuth?: NativeGoogleAuthPluginInterface;
        };
      };
    }
  ).Capacitor;
  const plugin = cap?.Plugins?.NativeGoogleAuth;
  if (plugin && typeof plugin.signIn === 'function') {
    return plugin;
  }
  return null;
}

export function hasNativeGoogleAuthPlugin(): boolean {
  return getNativeGoogleAuthPlugin() !== null;
}

export async function signInWithNativeGoogle(webClientId: string): Promise<NativeGoogleSignInResult> {
  const plugin = getNativeGoogleAuthPlugin();
  if (!plugin) {
    throw new Error('NativeGoogleAuth plugin is not available.');
  }
  return plugin.signIn({ webClientId });
}

export async function signOutNativeGoogle(webClientId?: string): Promise<void> {
  const plugin = getNativeGoogleAuthPlugin();
  if (!plugin || typeof plugin.signOut !== 'function') {
    return;
  }
  try {
    await plugin.signOut({ webClientId });
  } catch {
    // Ignore native sign-out cleanup failures
  }
}
