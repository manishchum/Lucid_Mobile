/**
 * Roleplay session state machine (pure reducer, no React, no side effects).
 *
 * Replaces the ~10 independent booleans the session screen used to juggle
 * (isReadyPromptVisible / isStartingSession / isConnecting / isSessionActive /
 * isGeneratingAssessment / isUserSpeaking / isBotSpeaking / isEndModalVisible ...).
 * Anything that is not a legal transition is ignored, which also gives us
 * double-tap protection for free.
 *
 *   ready ──START_REQUESTED──▶ starting ──CONNECTED──▶ live ◀──────────────┐
 *     │                           │                      │                   │
 *     │                    START_FAILED             CONNECTION_LOST     CONNECTED
 *     ▼                           ▼                      ▼                   │
 *   done(cancelled)       ready / failed          reconnecting ────────────┘
 *                                                        │ RECONNECT_FAILED
 *                                                        ▼
 *                                                   disconnected
 *
 *   live | reconnecting | disconnected ──END_CONFIRMED / AUDIO_MISSING──▶ finalizing
 *   finalizing ──FINALIZE_SUCCEEDED──▶ done(report)
 *   finalizing ──FINALIZE_FAILED─────▶ finalize_failed ──RETRY_FINALIZE──▶ finalizing
 *                                                       └─DISCARD────────▶ done(discarded)
 */

export type Phase =
  | "ready"
  | "starting"
  | "live"
  | "reconnecting"
  | "disconnected"
  | "finalizing"
  | "finalize_failed"
  | "done"
  | "failed";

/** Who holds the floor while the call is live. */
export type Turn = "idle" | "user" | "bot";

/** Only one overlay can be open at a time. */
export type Overlay = "none" | "endConfirm";

export type FailReason =
  | "permission_denied"
  | "no_scenario"
  | "session_create_failed"
  | "connect_failed"
  | "audio_missing";

export type Outcome = "report" | "discarded" | "cancelled" | null;

/** Automatic reconnect schedule: delay before each attempt (ms). */
export const RECONNECT_DELAYS_MS = [400, 1200, 2500, 4500, 7000] as const;
export const MAX_RECONNECT_ATTEMPTS = RECONNECT_DELAYS_MS.length;

export interface SessionState {
  phase: Phase;
  turn: Turn;
  overlay: Overlay;
  sessionId: string | null;
  /** 1-based while reconnecting, otherwise 0. */
  reconnectAttempt: number;
  failReason: FailReason | null;
  outcome: Outcome;
}

export type SessionEvent =
  | { type: "START_REQUESTED" }
  | { type: "SESSION_CREATED"; sessionId: string }
  | { type: "CONNECTED" }
  | { type: "START_FAILED"; reason: FailReason }
  | { type: "CANCELLED" }
  | { type: "CONNECTION_LOST" }
  | { type: "RECONNECT_ATTEMPT"; attempt: number }
  | { type: "RECONNECT_FAILED" }
  | { type: "AUDIO_MISSING" }
  | { type: "USER_SPEECH_STARTED" }
  | { type: "USER_SPEECH_ENDED" }
  | { type: "BOT_SPEECH_STARTED" }
  | { type: "BOT_SPEECH_ENDED" }
  | { type: "END_REQUESTED" }
  | { type: "END_CANCELLED" }
  | { type: "END_CONFIRMED" }
  | { type: "FINALIZE_SUCCEEDED" }
  | { type: "FINALIZE_FAILED" }
  | { type: "RETRY_FINALIZE" }
  | { type: "DISCARD" };

export const initialSessionState: SessionState = {
  phase: "ready",
  turn: "idle",
  overlay: "none",
  sessionId: null,
  reconnectAttempt: 0,
  failReason: null,
  outcome: null,
};

/** Phases in which the call exists and the user can end it. */
const IN_CALL: ReadonlySet<Phase> = new Set(["live", "reconnecting", "disconnected"]);

export const isInCall = (s: SessionState) => IN_CALL.has(s.phase);
/** Mic audio may flow to the server (the AI is not talking and the socket is up). */
export const isMicGateOpen = (s: SessionState) => s.phase === "live" && s.turn !== "bot";
/** Call screen is locked: the only way out is the End Call button. */
export const isLockedDown = (s: SessionState) => isInCall(s) || s.phase === "finalizing";

export function sessionReducer(state: SessionState, event: SessionEvent): SessionState {
  switch (event.type) {
    case "START_REQUESTED":
      if (state.phase !== "ready") return state;
      return { ...state, phase: "starting", failReason: null };

    case "SESSION_CREATED":
      if (state.phase !== "starting") return state;
      return { ...state, sessionId: event.sessionId };

    case "CONNECTED":
      if (state.phase === "starting" || state.phase === "reconnecting") {
        return { ...state, phase: "live", turn: "idle", reconnectAttempt: 0, failReason: null };
      }
      return state;

    case "START_FAILED":
      if (state.phase !== "starting") return state;
      return {
        ...state,
        turn: "idle",
        failReason: event.reason,
        phase:
          event.reason === "no_scenario" || event.reason === "session_create_failed"
            ? "failed"
            : "ready",
      };

    case "CANCELLED":
      if (state.phase !== "ready") return state;
      return { ...state, phase: "done", outcome: "cancelled" };

    case "CONNECTION_LOST":
      if (state.phase === "starting") {
        return { ...state, phase: "ready", turn: "idle", failReason: "connect_failed" };
      }
      if (state.phase === "live") {
        return { ...state, phase: "reconnecting", turn: "idle", reconnectAttempt: 1 };
      }
      return state;

    case "RECONNECT_ATTEMPT":
      if (state.phase !== "reconnecting") return state;
      return { ...state, reconnectAttempt: Math.max(1, event.attempt) };

    case "RECONNECT_FAILED":
      if (state.phase !== "reconnecting") return state;
      return { ...state, phase: "disconnected", turn: "idle" };

    case "AUDIO_MISSING":
      // The AI is not producing sound: tell the user and end the call automatically.
      if (state.phase !== "live") return state;
      return { ...state, phase: "finalizing", turn: "idle", overlay: "none", failReason: "audio_missing" };

    // ── Turn taking (only while the socket is up) ──────────────────────────
    case "USER_SPEECH_STARTED":
      return state.phase === "live" && state.turn !== "user" ? { ...state, turn: "user" } : state;
    case "USER_SPEECH_ENDED":
      return state.phase === "live" && state.turn === "user" ? { ...state, turn: "idle" } : state;
    case "BOT_SPEECH_STARTED":
      return state.phase === "live" && state.turn !== "bot" ? { ...state, turn: "bot" } : state;
    case "BOT_SPEECH_ENDED":
      return state.phase === "live" && state.turn === "bot" ? { ...state, turn: "idle" } : state;

    // ── Ending the call ────────────────────────────────────────────────────
    case "END_REQUESTED":
      if (!isInCall(state)) return state;
      return { ...state, overlay: "endConfirm" };
    case "END_CANCELLED":
      return state.phase !== "finalizing" && state.overlay === "endConfirm"
        ? { ...state, overlay: "none" }
        : state;
    case "END_CONFIRMED":
      if (!isInCall(state)) return state; // second tap while finalizing lands here: ignored
      return { ...state, phase: "finalizing", turn: "idle", overlay: "endConfirm", reconnectAttempt: 0 };

    // ── Finalizing ─────────────────────────────────────────────────────────
    case "FINALIZE_SUCCEEDED":
      if (state.phase !== "finalizing") return state;
      return { ...state, phase: "done", overlay: "none", outcome: "report" };
    case "FINALIZE_FAILED":
      if (state.phase !== "finalizing") return state;
      return { ...state, phase: "finalize_failed", overlay: "none" };
    case "RETRY_FINALIZE":
      if (state.phase !== "finalize_failed") return state;
      return { ...state, phase: "finalizing" };
    case "DISCARD":
      if (state.phase !== "finalize_failed") return state;
      return { ...state, phase: "done", outcome: "discarded" };

    default:
      return state;
  }
}
