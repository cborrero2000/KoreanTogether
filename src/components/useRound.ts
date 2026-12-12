import { useState } from "react";
import { nextRound, passProgress } from "../rounds";

/**
 * Round state for an activity screen: which item is current, moving forward,
 * and starting the next round. See rounds.ts for how items are picked.
 */
export function useRound(mode: string, total: number) {
  const [round, setRound] = useState<number[]>(() => nextRound(mode, total));
  const [pos, setPos] = useState(0);
  const [done, setDone] = useState(false);

  const isLast = pos + 1 >= round.length;

  return {
    /** Index into the content list for the current item. */
    index: round[pos] ?? 0,
    /** 0-based position inside this round (for the header's step counter). */
    pos,
    size: round.length,
    /** Changes every round — use as an effect/memo dependency. */
    round,
    done,
    isLast,
    advance() {
      if (isLast) setDone(true);
      else setPos((p) => p + 1);
    },
    newRound() {
      setRound(nextRound(mode, total));
      setPos(0);
      setDone(false);
    },
    /** e.g. "You've covered 30 of 1100 so far." */
    note(): string {
      const seen = passProgress(mode, total);
      return `${seen} of ${total} covered in this pass.`;
    },
  };
}
