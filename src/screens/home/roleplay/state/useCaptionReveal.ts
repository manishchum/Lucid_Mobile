import { useEffect, useRef, useState } from "react";

const TICK_MS = 50;

/**
 * Reveals caption text word by word instead of in whole-sentence jumps.
 *
 * - `wordsPerSec` set: paced at roughly speaking speed (used while the AI is talking, so
 *   words appear as they are heard, speeding up only when the text is far ahead).
 * - `wordsPerSec` null: fast catch-up (user speech, or the AI after it stopped talking).
 *
 * `resetKey` changes when a new turn starts, which restarts the reveal from zero.
 */
export function useCaptionReveal(full: string, resetKey: string, wordsPerSec: number | null): string {
  const tokensRef = useRef<string[]>([]);
  const paceRef = useRef<number | null>(wordsPerSec);
  const keyRef = useRef(resetKey);
  const countRef = useRef(0);
  const accRef = useRef(0);
  const [count, setCount] = useState(0);

  tokensRef.current = full.match(/\S+\s*/g) ?? [];
  paceRef.current = wordsPerSec;

  if (keyRef.current !== resetKey) {
    keyRef.current = resetKey;
    countRef.current = 0;
    accRef.current = 0;
  }

  useEffect(() => {
    const id = setInterval(() => {
      const total = tokensRef.current.length;
      let next = countRef.current;
      if (next > total) next = total;
      const backlog = total - next;
      if (backlog > 0) {
        const pace = paceRef.current;
        if (pace) {
          accRef.current += (TICK_MS / 1000) * pace * (backlog > 10 ? 1.8 : 1);
          const whole = Math.floor(accRef.current);
          if (whole > 0) {
            accRef.current -= whole;
            next = Math.min(total, next + whole);
          }
        } else {
          next = Math.min(total, next + Math.max(1, Math.ceil(backlog / 5)));
        }
      }
      if (next !== countRef.current) {
        countRef.current = next;
        setCount(next);
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, []);

  const shown = Math.min(countRef.current, tokensRef.current.length);
  return tokensRef.current.slice(0, shown).join("").trimEnd();
}
