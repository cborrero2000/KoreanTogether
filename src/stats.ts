import { getJSON, setJSON } from "./storage";
import { localDateStr } from "./util";

/**
 * Progress tracking: daily streak + per-mode session/accuracy totals.
 * Recorded once per completed activity via recordSession() (called from DoneCard).
 */

export type ModeStats = { label: string; sessions: number; correct: number; total: number };

export type StatsData = {
  streak: number;
  lastActiveDate: string | null; // YYYY-MM-DD
  totalSessions: number;
  byMode: Record<string, ModeStats>;
};

const KEY = "kt_stats_v1";

// Days are counted in the device's local time zone, so evening practice
// counts for the day it actually happened (UTC dates flipped at 7–8 pm in
// North America and could break or double-count a streak).
function todayStr(): string {
  return localDateStr();
}

function yesterdayStr(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1); // calendar-aware (DST-safe)
  return localDateStr(d);
}

export function getStats(): StatsData {
  // Fresh object every time so callers can't mutate a shared default.
  return getJSON<StatsData>(KEY, { streak: 0, lastActiveDate: null, totalSessions: 0, byMode: {} });
}

/** The streak as it stands today: 0 if the last practice was before yesterday. */
export function currentStreak(data: StatsData): number {
  const d = data.lastActiveDate;
  return d === todayStr() || d === yesterdayStr() ? data.streak : 0;
}

/** Record one finished activity (a DoneCard view). Safe to call once per completion. */
export function recordSession(mode: string, label: string, correct: number, total: number): StatsData {
  const data = getStats();
  const today = todayStr();

  if (data.lastActiveDate !== today) {
    data.streak = data.lastActiveDate === yesterdayStr() ? data.streak + 1 : 1;
    data.lastActiveDate = today;
  }

  data.totalSessions += 1;

  const m = data.byMode[mode] ?? { label, sessions: 0, correct: 0, total: 0 };
  m.label = label;
  m.sessions += 1;
  m.correct += correct;
  m.total += total;
  data.byMode[mode] = m;

  setJSON(KEY, data);
  return data;
}

/** Whether today's activity has already extended the streak (for display). */
export function isStreakActiveToday(data: StatsData): boolean {
  return data.lastActiveDate === todayStr();
}
