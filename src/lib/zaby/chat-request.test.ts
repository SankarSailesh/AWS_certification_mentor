import { describe, expect, it } from "vitest";

import { parseChatRequest } from "./chat-request";

describe("parseChatRequest", () => {
  it("normalizes valid browser chat input", () => {
    expect(
      parseChatRequest({
        message: "  Explain fractions  ",
        conversationId: "  conversation-123  ",
        requestId: "  request-123  ",
      }),
    ).toEqual({
      message: "Explain fractions",
      conversationId: "conversation-123",
      requestId: "request-123",
    });
  });

  it("rejects an empty message", () => {
    expect(() =>
      parseChatRequest({
        message: " \n ",
        conversationId: "conversation-123",
        requestId: "request-123",
      }),
    ).toThrow("Invalid chat request");
  });

  it("rejects a message longer than 8,000 characters", () => {
    expect(() =>
      parseChatRequest({
        message: "a".repeat(8_001),
        conversationId: "conversation-123",
        requestId: "request-123",
      }),
    ).toThrow("Invalid chat request");
  });

  it("rejects malformed stable identifiers", () => {
    expect(() =>
      parseChatRequest({
        message: "Explain fractions",
        conversationId: " ",
        requestId: "request-123",
      }),
    ).toThrow("Invalid chat request");

    expect(() =>
      parseChatRequest({
        message: "Explain fractions",
        conversationId: "conversation-123",
        requestId: "request-".repeat(100),
      }),
    ).toThrow("Invalid chat request");
  });

  it("rejects browser input that contains server routing or credential fields", () => {
    expect(() =>
      parseChatRequest({
        message: "Explain fractions",
        conversationId: "conversation-123",
        requestId: "request-123",
        route: "lesson_tutor",
      }),
    ).toThrow("Invalid chat request");

    expect(() =>
      parseChatRequest({
        message: "Explain fractions",
        conversationId: "conversation-123",
        requestId: "request-123",
        gatewayUrl: "https://gateway.example",
        externalAppId: "app-id",
        externalUserId: "user-id",
        apiKey: "credential",
      }),
    ).toThrow("Invalid chat request");
  });
});
