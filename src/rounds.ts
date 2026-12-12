import { getJSON, setJSON } from "./storage";
import { shuffle } from "./util";

/**
 * Short rounds over a big content list.
 *
 * Each mode keeps one shuffled order of all its item indices plus a cursor,
 * saved on the device. A round takes the next `size` items from that order, so
 * you see everything once (in random order) before anything repeats, every
 * session is short enough to finish, and you resume where you left off.
 */
export const ROUND_SIZE = 10;

type Saved = { total: number; order: number[]; cursor: number };

const key = (mode: string) => `kt_round_${mode}`;

/** Indices for the next round of `mode` (a list of `total` items). */
export function nextRound(mode: string, total: number, size = ROUND_SIZE): number[] {
  if (total <= 0) return [];
  let s = getJSON<Saved | null>(key(mode), null);
  // New mode, or the content list changed size: start a fresh shuffled pass.
  if (!s || s.total !== total || !Array.isArray(s.order) || s.order.length !== total) {
    s = { total, order: shuffle([...Array(total).keys()]), cursor: 0 };
  }
  const n = Math.min(size, total);
  const out: number[] = [];
  while (out.length < n) {
    if (s.cursor >= s.order.length) {
      // Finished a full pass — reshuffle, avoiding an immediate repeat.
      let fresh = shuffle([...Array(total).keys()]);
      if (total > n) fresh = fresh.filter((i) => !out.includes(i)).concat(fresh.filter((i) => out.includes(i)));
      s = { total, order: fresh, cursor: 0 };
    }
    out.push(s.order[s.cursor++]);
  }
  setJSON(key(mode), s);
  return out;
}

/** How far through the current pass a mode is (for "123 / 1100 seen"). */
export function passProgress(mode: string, total: number): number {
  const s = getJSON<Saved | null>(key(mode), null);
  if (!s || s.total !== total) return 0;
  return Math.min(s.cursor, total);
}
