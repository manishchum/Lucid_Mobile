import {
  TranscriptEntry,
  applyAssistantChunk,
  applyAssistantFinal,
  applyAssistantFull,
  applyUserTranscription,
  freezeAll,
  joinChunk,
  toApiTranscript,
} from "../transcript";

describe("joinChunk", () => {
  it("adds a space between words that arrive glued together", () => {
    expect(joinChunk("Hello", "there")).toBe("Hello there");
    expect(joinChunk("Hello.", "Next")).toBe("Hello. Next");
  });
  it("does not double spaces or split a word's own punctuation", () => {
    expect(joinChunk("Hello ", "there")).toBe("Hello there");
    expect(joinChunk("Hello", " there")).toBe("Hello there");
    expect(joinChunk("Hello", ",")).toBe("Hello,");
  });
});

describe("AI captions", () => {
  it("grows one live line from streamed deltas", () => {
    let t: TranscriptEntry[] = [];
    t = applyAssistantChunk(t, "Good");
    t = applyAssistantChunk(t, "morning");
    expect(t).toEqual([{ role: "assistant", text: "Good morning", live: true }]);
  });

  it("replaces the live line with the final text and does not duplicate", () => {
    let t = applyAssistantChunk([], "Good morn");
    t = applyAssistantFinal(t, "Good morning, how can I help?");
    expect(t).toEqual([{ role: "assistant", text: "Good morning, how can I help?" }]);
    expect(applyAssistantFinal(t, "Good morning, how can I help?")).toEqual(t);
  });

  it("ignores empty final text", () => {
    const t = applyAssistantChunk([], "Hi");
    expect(applyAssistantFinal(t, "   ")).toBe(t);
  });

  it("freezes the user's live line when the AI starts talking", () => {
    const t = applyAssistantChunk(applyUserTranscription([], "I want a refund"), "Sure");
    expect(t[0]).toEqual({ role: "user", text: "I want a refund", live: false });
    expect(t[1].live).toBe(true);
  });
});

describe("user captions", () => {
  it("updates one line in place as Gemini sends the growing turn", () => {
    let t: TranscriptEntry[] = [];
    t = applyUserTranscription(t, "Hello");
    t = applyUserTranscription(t, "Hello how");
    t = applyUserTranscription(t, "Hello how are you");
    expect(t).toEqual([{ role: "user", text: "Hello how are you", live: true }]);
  });

  it("never shrinks a line when an older partial arrives late", () => {
    let t = applyUserTranscription([], "Hello how are you");
    const same = applyUserTranscription(t, "Hello how");
    expect(same).toBe(t);
  });

  it("starts a new turn when the text does not continue the previous one", () => {
    let t = applyUserTranscription([], "Hello there");
    t = applyUserTranscription(t, "I have a question");
    expect(t).toEqual([
      { role: "user", text: "Hello there", live: false },
      { role: "user", text: "I have a question", live: true },
    ]);
  });

  it("freezes an interrupted AI line when the user speaks", () => {
    const t = applyUserTranscription(applyAssistantChunk([], "Let me explain the pol"), "Wait");
    expect(t[0]).toEqual({ role: "assistant", text: "Let me explain the pol", live: false });
    expect(t[1]).toEqual({ role: "user", text: "Wait", live: true });
  });

  it("ignores blank text", () => {
    expect(applyUserTranscription([], "  ")).toEqual([]);
  });
});

describe("misc", () => {
  it("applyAssistantFull skips duplicates", () => {
    const t = applyAssistantFull([], "Hi");
    expect(applyAssistantFull(t, "Hi")).toBe(t);
  });

  it("freezeAll clears every live flag", () => {
    const t = freezeAll([
      { role: "user", text: "a", live: true },
      { role: "assistant", text: "b", live: true },
    ]);
    expect(t.every((m) => !m.live)).toBe(true);
  });

  it("toApiTranscript strips UI fields and empty lines", () => {
    expect(
      toApiTranscript([
        { role: "user", text: "hi", live: true },
        { role: "assistant", text: "  " },
        { role: "assistant", text: "hello" },
      ])
    ).toEqual([
      { role: "user", text: "hi" },
      { role: "assistant", text: "hello" },
    ]);
  });
});
