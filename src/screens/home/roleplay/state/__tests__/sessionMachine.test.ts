import {
  initialSessionState,
  sessionReducer,
  isMicGateOpen,
  isLockedDown,
  SessionEvent,
  SessionState,
} from "../sessionMachine";

const run = (events: SessionEvent[], from: SessionState = initialSessionState) =>
  events.reduce(sessionReducer, from);

const live = () =>
  run([{ type: "START_REQUESTED" }, { type: "SESSION_CREATED", sessionId: "s1" }, { type: "CONNECTED" }]);

describe("starting a session", () => {
  it("goes ready -> starting -> live and remembers the session id", () => {
    const s = live();
    expect(s.phase).toBe("live");
    expect(s.sessionId).toBe("s1");
    expect(s.turn).toBe("idle");
  });

  it("ignores a second start request while starting (double tap)", () => {
    const starting = run([{ type: "START_REQUESTED" }]);
    expect(sessionReducer(starting, { type: "START_REQUESTED" })).toBe(starting);
  });

  it("returns to ready on a recoverable failure so the user can retry", () => {
    for (const reason of ["permission_denied", "connect_failed"] as const) {
      const s = run([{ type: "START_REQUESTED" }, { type: "START_FAILED", reason }]);
      expect(s.phase).toBe("ready");
      expect(s.failReason).toBe(reason);
    }
  });

  it("fails permanently when there is no scenario or the session cannot be created", () => {
    for (const reason of ["no_scenario", "session_create_failed"] as const) {
      const s = run([{ type: "START_REQUESTED" }, { type: "START_FAILED", reason }]);
      expect(s.phase).toBe("failed");
    }
  });

  it("treats a socket drop while starting as a failed connect, not a reconnect", () => {
    const s = run([{ type: "START_REQUESTED" }, { type: "CONNECTION_LOST" }]);
    expect(s.phase).toBe("ready");
    expect(s.failReason).toBe("connect_failed");
  });

  it("can be cancelled from the ready prompt only", () => {
    expect(run([{ type: "CANCELLED" }]).outcome).toBe("cancelled");
    expect(sessionReducer(live(), { type: "CANCELLED" }).phase).toBe("live");
  });
});

describe("turn taking", () => {
  it("tracks who has the floor while live", () => {
    const s = live();
    expect(sessionReducer(s, { type: "USER_SPEECH_STARTED" }).turn).toBe("user");
    expect(sessionReducer(s, { type: "BOT_SPEECH_STARTED" }).turn).toBe("bot");
  });

  it("lets the bot take the floor from the user, and the user barge in over the bot", () => {
    let s = run([{ type: "USER_SPEECH_STARTED" }], live());
    s = sessionReducer(s, { type: "BOT_SPEECH_STARTED" });
    expect(s.turn).toBe("bot");
    s = sessionReducer(s, { type: "USER_SPEECH_STARTED" });
    expect(s.turn).toBe("user");
  });

  it("does not let a stale 'ended' event clobber the other speaker", () => {
    const user = run([{ type: "USER_SPEECH_STARTED" }], live());
    expect(sessionReducer(user, { type: "BOT_SPEECH_ENDED" }).turn).toBe("user");
    const bot = run([{ type: "BOT_SPEECH_STARTED" }], live());
    expect(sessionReducer(bot, { type: "USER_SPEECH_ENDED" }).turn).toBe("bot");
  });

  it("ignores turn events outside the live phase", () => {
    expect(sessionReducer(initialSessionState, { type: "USER_SPEECH_STARTED" })).toBe(initialSessionState);
  });

  it("closes the mic gate only while the bot is talking", () => {
    expect(isMicGateOpen(live())).toBe(true);
    expect(isMicGateOpen(run([{ type: "BOT_SPEECH_STARTED" }], live()))).toBe(false);
    expect(isMicGateOpen(run([{ type: "CONNECTION_LOST" }], live()))).toBe(false);
  });
});

describe("reconnecting", () => {
  it("moves live -> reconnecting -> live without losing the session", () => {
    let s = run([{ type: "BOT_SPEECH_STARTED" }, { type: "CONNECTION_LOST" }], live());
    expect(s.phase).toBe("reconnecting");
    expect(s.reconnectAttempt).toBe(1);
    expect(s.turn).toBe("idle");
    s = run([{ type: "RECONNECT_ATTEMPT", attempt: 3 }], s);
    expect(s.reconnectAttempt).toBe(3);
    s = run([{ type: "CONNECTED" }], s);
    expect(s.phase).toBe("live");
    expect(s.sessionId).toBe("s1");
    expect(s.reconnectAttempt).toBe(0);
  });

  it("gives up into 'disconnected' after the attempts run out", () => {
    const s = run([{ type: "CONNECTION_LOST" }, { type: "RECONNECT_FAILED" }], live());
    expect(s.phase).toBe("disconnected");
  });

  it("does not start a second reconnect while one is running", () => {
    const rec = run([{ type: "CONNECTION_LOST" }], live());
    expect(sessionReducer(rec, { type: "CONNECTION_LOST" })).toBe(rec);
  });
});

describe("ending the call (lockdown)", () => {
  it("is locked down during the call and while finalizing", () => {
    expect(isLockedDown(live())).toBe(true);
    expect(isLockedDown(run([{ type: "CONNECTION_LOST" }], live()))).toBe(true);
    expect(isLockedDown(initialSessionState)).toBe(false);
  });

  it("asks for confirmation, and cancelling returns to the call", () => {
    let s = run([{ type: "END_REQUESTED" }], live());
    expect(s.overlay).toBe("endConfirm");
    s = run([{ type: "END_CANCELLED" }], s);
    expect(s.overlay).toBe("none");
    expect(s.phase).toBe("live");
  });

  it("can end from every in-call phase", () => {
    const states = [
      live(),
      run([{ type: "CONNECTION_LOST" }], live()),
      run([{ type: "CONNECTION_LOST" }, { type: "RECONNECT_FAILED" }], live()),
    ];
    for (const s of states) {
      expect(sessionReducer(s, { type: "END_CONFIRMED" }).phase).toBe("finalizing");
    }
  });

  it("ignores a second END_CONFIRMED while finalizing (double tap)", () => {
    const fin = run([{ type: "END_CONFIRMED" }], live());
    expect(sessionReducer(fin, { type: "END_CONFIRMED" })).toBe(fin);
  });

  it("cannot dismiss the end modal while finalizing", () => {
    const fin = run([{ type: "END_CONFIRMED" }], live());
    expect(sessionReducer(fin, { type: "END_CANCELLED" })).toBe(fin);
  });
});

describe("finalizing", () => {
  const finalizing = () => run([{ type: "END_CONFIRMED" }], live());

  it("succeeds into done(report)", () => {
    const s = run([{ type: "FINALIZE_SUCCEEDED" }], finalizing());
    expect(s.phase).toBe("done");
    expect(s.outcome).toBe("report");
    expect(s.overlay).toBe("none");
  });

  it("failure keeps the session so the user can retry or discard", () => {
    const failed = run([{ type: "FINALIZE_FAILED" }], finalizing());
    expect(failed.phase).toBe("finalize_failed");
    expect(failed.sessionId).toBe("s1");
    expect(run([{ type: "RETRY_FINALIZE" }], failed).phase).toBe("finalizing");
    const discarded = run([{ type: "DISCARD" }], failed);
    expect(discarded.phase).toBe("done");
    expect(discarded.outcome).toBe("discarded");
  });

  it("only retries from the failed state", () => {
    expect(sessionReducer(live(), { type: "RETRY_FINALIZE" }).phase).toBe("live");
  });
});

describe("missing AI audio", () => {
  it("ends the call automatically and records the reason", () => {
    const s = sessionReducer(live(), { type: "AUDIO_MISSING" });
    expect(s.phase).toBe("finalizing");
    expect(s.failReason).toBe("audio_missing");
  });

  it("is ignored when the call is not live", () => {
    expect(sessionReducer(initialSessionState, { type: "AUDIO_MISSING" })).toBe(initialSessionState);
  });
});
