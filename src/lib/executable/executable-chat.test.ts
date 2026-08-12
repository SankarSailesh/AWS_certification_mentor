import { describe, expect, it } from "vitest";

import { parseExecutableChatResponse, parseExecutableRun } from "./executable-chat";

describe("parseExecutableRun", () => {
  it("returns the completed output and ordered deltas", () => {
    expect(parseExecutableRun({
      id: "run-1",
      status: "completed",
      output: "Hello there",
      events: [
        { type: "message.delta", payload: { delta: "Hello" } },
        { type: "message.delta", payload: { delta: " there" } },
        { type: "run.completed", payload: { output: "Hello there" } },
      ],
    })).toEqual({ output: "Hello there", deltas: ["Hello", " there"] });
  });

  it("rejects failed or malformed runs", () => {
    expect(() => parseExecutableRun({ status: "failed" })).toThrow("Executable agent failed");
    expect(() => parseExecutableRun({ status: "completed", output: 7 })).toThrow(
      "Executable agent failed",
    );
  });
});

describe("parseExecutableChatResponse", () => {
  it("accepts the normalized Next.js API payload", () => {
    expect(parseExecutableChatResponse({ output: "Hello", deltas: ["Hel", "lo"] }))
      .toEqual({ output: "Hello", deltas: ["Hel", "lo"] });
  });
});
