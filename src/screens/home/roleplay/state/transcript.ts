/**
 * Pure transcript rules for the live roleplay call.
 *
 * Each entry is `{ role, text, live? }`. `live` means the turn is still being
 * transcribed: the caption grows in place instead of adding a new line per update.
 *
 *   user      : live (growing)  ──next AI line / AI audio / end──▶ frozen
 *   assistant : live (growing)  ──final text / user barge-in / end──▶ final
 */

export type TranscriptEntry = { role: string; text: string; live?: boolean };

const isUserLive = (m: TranscriptEntry) => m.role === "user" && m.live;
const isAssistantLive = (m: TranscriptEntry) => m.role === "assistant" && m.live;

/** Join streamed AI text deltas, keeping word boundaries (same rule as the web client). */
export const joinChunk = (prev: string, next: string): string => {
  if (prev && next && !/\s$/.test(prev) && !/^\s/.test(next)) {
    if (/[.,!?;:]$/.test(prev) || /^[a-zA-Z0-9]/.test(next)) return `${prev} ${next}`;
  }
  return prev + next;
};

const freezeWhere = (
  list: TranscriptEntry[],
  pred: (m: TranscriptEntry) => boolean | undefined
): TranscriptEntry[] =>
  list.some((m) => pred(m)) ? list.map((m) => (pred(m) ? { ...m, live: false } : m)) : list;

/** A user turn is finished: stop updating its caption in place. */
export const freezeUserTurn = (list: TranscriptEntry[]) => freezeWhere(list, isUserLive);

/** An AI turn is finished or was cut off (barge-in): keep the words heard so far. */
export const freezeAssistantTurn = (list: TranscriptEntry[]) => freezeWhere(list, isAssistantLive);

/** Freeze everything (barge-in, end of call). */
export const freezeAll = (list: TranscriptEntry[]) =>
  freezeAssistantTurn(freezeUserTurn(list));

/** AI caption delta: grow one live line instead of waiting for the full turn. */
export function applyAssistantChunk(list: TranscriptEntry[], delta: string): TranscriptEntry[] {
  if (!delta) return list;
  const last = list[list.length - 1];
  if (last && isAssistantLive(last)) {
    return [...list.slice(0, -1), { ...last, text: joinChunk(last.text, delta) }];
  }
  return [...freezeUserTurn(list), { role: "assistant", text: delta, live: true }];
}

/** Final AI text for a turn: replaces the live line (and avoids exact duplicates). */
export function applyAssistantFinal(list: TranscriptEntry[], rawText: string): TranscriptEntry[] {
  const text = (rawText || "").trim();
  if (!text) return list;
  const filtered = freezeUserTurn(list).filter((m) => !isAssistantLive(m));
  const exists = filtered.some((m) => m.role === "assistant" && m.text.trim() === text);
  return exists ? filtered : [...filtered, { role: "assistant", text }];
}

/**
 * User speech transcription. Gemini sends the whole turn so far on every update,
 * OpenAI sends it once: extend the live line when the new text continues it,
 * otherwise start a new user turn.
 */
export function applyUserTranscription(list: TranscriptEntry[], rawText: string): TranscriptEntry[] {
  const text = (rawText || "").trim();
  if (!text) return list;
  const last = list[list.length - 1];
  if (last && isUserLive(last)) {
    const prevText = last.text.trim();
    if (text.startsWith(prevText) || prevText.startsWith(text)) {
      if (text.length <= prevText.length) return list;
      return [...list.slice(0, -1), { ...last, text }];
    }
  }
  return [...freezeAll(list), { role: "user", text, live: true }];
}

/** Rarely used non-streaming AI transcript event. */
export function applyAssistantFull(list: TranscriptEntry[], rawText: string): TranscriptEntry[] {
  const text = (rawText || "").trim();
  if (!text) return list;
  const exists = list.some((m) => m.role === "assistant" && m.text.trim() === text);
  return exists ? list : [...freezeUserTurn(list), { role: "assistant", text }];
}

/** Strip UI-only fields (and empty lines) before sending the transcript to the API. */
export const toApiTranscript = (list: TranscriptEntry[]): Array<{ role: string; text: string }> =>
  list.filter((m) => m.text?.trim()).map(({ role, text }) => ({ role, text }));

/**
 * Transcript the client sends when it reconnects, so the server can re-seed the AI.
 * Only finished lines plus any live text (that is still what was said).
 */
export const toResumeTranscript = toApiTranscript;
