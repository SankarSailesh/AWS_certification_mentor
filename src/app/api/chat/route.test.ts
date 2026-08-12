import { beforeEach, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => ({ streamExternalChat: vi.fn() }));

vi.mock("../../../lib/zaby/gateway", () => transport);

import { POST } from "./route";

const MAX_CHAT_REQUEST_BYTES = 64 * 1024;

describe("POST /api/chat", () => {
  beforeEach(() => {
    transport.streamExternalChat.mockReset();
  });

  it("returns 400 for invalid JSON without invoking the transport", async () => {
    const response = await POST(new Request("https://app.example/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid chat request" });
    expect(transport.streamExternalChat).not.toHaveBeenCalled();
  });

  it("returns a sanitized 502 when the gateway transport fails", async () => {
    transport.streamExternalChat.mockRejectedValue(
      new Error("provisioning-key-that-must-not-leak"),
    );

    const response = await POST(validRequest());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "Chat service is unavailable" });
  });

  it("returns a sanitized 503 when provisioning is unavailable", async () => {
    transport.streamExternalChat.mockRejectedValue(Object.assign(new Error("unavailable"), {
      status: 503,
    }));

    const response = await POST(validRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Chat service is unavailable" });
  });

  it("streams a valid upstream response without proxy buffering", async () => {
    transport.streamExternalChat.mockResolvedValue(new Response("data: {}\n\n", {
      headers: { "content-type": "text/event-stream; charset=utf-8" },
    }));

    const response = await POST(validRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    expect(await response.text()).toBe("data: {}\n\n");
  });

  it("rejects an oversized declared body before parsing or invoking transport", async () => {
    const cancelled = vi.fn();
    const response = await POST(streamingRequest(
      [JSON.stringify(validBody())],
      cancelled,
      { "content-length": String(MAX_CHAT_REQUEST_BYTES + 1) },
    ));

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "Chat request is too large" });
    expect(cancelled).toHaveBeenCalledOnce();
    expect(transport.streamExternalChat).not.toHaveBeenCalled();
  });

  it("rejects a missing-content-length stream when chunks cross the byte cap", async () => {
    const cancelled = vi.fn();
    const response = await POST(streamingRequest(
      ["x".repeat(MAX_CHAT_REQUEST_BYTES), "y"],
      cancelled,
    ));

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "Chat request is too large" });
    expect(cancelled).toHaveBeenCalledOnce();
    expect(transport.streamExternalChat).not.toHaveBeenCalled();
  });

  it("rejects a chunked body that lies about its smaller content length", async () => {
    const cancelled = vi.fn();
    const response = await POST(streamingRequest(
      ["x".repeat(MAX_CHAT_REQUEST_BYTES + 1)],
      cancelled,
      { "content-length": "128" },
    ));

    expect(response.status).toBe(413);
    expect(cancelled).toHaveBeenCalledOnce();
    expect(transport.streamExternalChat).not.toHaveBeenCalled();
  });

  it("accepts a field-valid maximum message even when JSON escaping expands it", async () => {
    transport.streamExternalChat.mockResolvedValue(new Response("data: {}\n\n", {
      headers: { "content-type": "text/event-stream" },
    }));
    const message = "\ud800".repeat(8_000);
    const response = await POST(new Request("https://app.example/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message,
        conversationId: "conversation-123",
        requestId: "request-123",
      }),
    }));

    expect(response.status).toBe(200);
    expect(transport.streamExternalChat).toHaveBeenCalledWith(expect.objectContaining({
      message,
    }));
  });
});

function validRequest(): Request {
  return new Request("https://app.example/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(validBody()),
  });
}

function validBody() {
  return {
    message: "Explain fractions",
    conversationId: "conversation-123",
    requestId: "request-123",
  };
}

function streamingRequest(
  chunks: string[],
  cancelled: () => void,
  headers: Record<string, string> = {},
): Request {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
    },
    cancel() {
      cancelled();
    },
  });

  return {
    headers: new Headers({ "content-type": "application/json", ...headers }),
    body,
    signal: new AbortController().signal,
    json: async () => validBody(),
  } as unknown as Request;
}
