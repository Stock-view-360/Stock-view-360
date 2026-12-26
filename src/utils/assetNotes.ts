export const ASSET_NOTES_STORAGE_KEY = 'sv360_asset_notes_v1';
const MAX_NOTE_LEN = 500;
const MAX_ASSETS = 120;

export type AssetNotesMap = Record<string, { note: string; updatedAt: string }>;

export function loadAssetNotes(storage?: Pick<Storage, 'getItem'>): AssetNotesMap {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  if (!target) return {};
  try {
    const raw = target.getItem(ASSET_NOTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as AssetNotesMap;
  } catch {
    return {};
  }
}

export function saveAssetNote(
  assetId: string,
  rawNote: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): AssetNotesMap {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  const current = loadAssetNotes(target ?? undefined);
  const clean = rawNote.trim().slice(0, MAX_NOTE_LEN);
  const next: AssetNotesMap = { ...current };

  if (!clean) {
    delete next[assetId];
  } else {
    next[assetId] = { note: clean, updatedAt: new Date().toISOString() };
  }

  const entries = Object.entries(next)
    .sort((a, b) => (b[1]?.updatedAt || '').localeCompare(a[1]?.updatedAt || ''))
    .slice(0, MAX_ASSETS);
  const trimmed = Object.fromEntries(entries);

  if (target) {
    try {
      target.setItem(ASSET_NOTES_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors
    }
  }
  return trimmed;
}
