import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import type { ChartDrawing } from '../types/chartTools.ts';
import { sanitizeFirestoreId } from './formatters.ts';

/** Max serialized byte/char cap — kept in exact sync with firestore.rules & firebase-blueprint.json */
export const MAX_DRAWINGS_JSON_CHARS = 48000;

export function makeChartCloudKey(marketId: string, symbol: string): string {
  return sanitizeFirestoreId(`${marketId}_${symbol.toUpperCase()}`).slice(0, 80);
}

/**
 * Serializes drawings safely within the Firestore document character limit.
 * Drops oldest drawings cleanly if the payload would exceed MAX_DRAWINGS_JSON_CHARS.
 */
export function truncateDrawingsJson(drawings: ChartDrawing[]): string {
  let list = drawings;
  while (list.length > 0) {
    const json = JSON.stringify(list);
    if (json.length <= MAX_DRAWINGS_JSON_CHARS) return json;
    list = list.slice(1);
  }
  return '[]';
}

export async function loadChartDrawingsFromCloud(
  marketId: string,
  symbol: string
): Promise<ChartDrawing[] | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  const chartKey = makeChartCloudKey(marketId, symbol);
  const path = `users/${user.uid}/chartDrawings/${chartKey}`;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid, 'chartDrawings', chartKey));
    if (!snap.exists()) return null;
    const raw = snap.data()?.drawingsJson;
    if (typeof raw !== 'string') return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChartDrawing[]) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveChartDrawingsToCloud(
  marketId: string,
  symbol: string,
  drawings: ChartDrawing[]
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const chartKey = makeChartCloudKey(marketId, symbol);
  const path = `users/${user.uid}/chartDrawings/${chartKey}`;
  const drawingsJson = truncateDrawingsJson(drawings);
  try {
    await setDoc(
      doc(db, 'users', user.uid, 'chartDrawings', chartKey),
      {
        uid: user.uid,
        chartKey,
        drawingsJson,
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
