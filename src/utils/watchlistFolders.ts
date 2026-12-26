export const WATCHLIST_FOLDERS_KEY = 'sv360_watchlist_folders_v1';

export interface WatchlistFolder {
  id: string;
  name: string;
  assetIds: string[];
}

export const DEFAULT_WATCHLIST_FOLDERS: WatchlistFolder[] = [
  { id: 'intraday', name: 'Intraday', assetIds: [] },
  { id: 'swing', name: 'Swing', assetIds: [] },
  { id: 'crypto', name: 'Crypto Watch', assetIds: [] },
];

export function loadWatchlistFolders(
  storage?: Pick<Storage, 'getItem'>
): WatchlistFolder[] {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  if (!target) return DEFAULT_WATCHLIST_FOLDERS;
  try {
    const raw = target.getItem(WATCHLIST_FOLDERS_KEY);
    if (!raw) return DEFAULT_WATCHLIST_FOLDERS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_WATCHLIST_FOLDERS;
    return parsed
      .filter(
        (f): f is WatchlistFolder =>
          Boolean(f) &&
          typeof f.id === 'string' &&
          typeof f.name === 'string' &&
          Array.isArray(f.assetIds)
      )
      .slice(0, 12);
  } catch {
    return DEFAULT_WATCHLIST_FOLDERS;
  }
}

export function saveWatchlistFolders(
  folders: WatchlistFolder[],
  storage?: Pick<Storage, 'setItem'>
): void {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  if (!target) return;
  try {
    target.setItem(WATCHLIST_FOLDERS_KEY, JSON.stringify(folders.slice(0, 12)));
  } catch {
    // Ignore storage errors
  }
}

export function toggleAssetInFolder(
  folders: WatchlistFolder[],
  folderId: string,
  assetId: string
): WatchlistFolder[] {
  return folders.map((f) => {
    if (f.id !== folderId) return f;
    const exists = f.assetIds.includes(assetId);
    return {
      ...f,
      assetIds: exists ? f.assetIds.filter((id) => id !== assetId) : [...f.assetIds, assetId],
    };
  });
}

export function createWatchlistFolder(
  folders: WatchlistFolder[],
  rawName: string
): WatchlistFolder[] {
  const clean = rawName.trim().slice(0, 24);
  if (!clean || folders.length >= 12) return folders;
  const slug = clean.toLowerCase().replace(/[^a-z0-9]+/g, '-') || `list-${Date.now()}`;
  if (folders.some((f) => f.name.toLowerCase() === clean.toLowerCase())) return folders;
  return [...folders, { id: `${slug}-${Date.now().toString(36).slice(-4)}`, name: clean, assetIds: [] }];
}
