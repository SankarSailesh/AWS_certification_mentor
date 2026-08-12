import { describe, expect, it, vi } from "vitest";

import { decodeExternalStream } from "./external-stream";

describe("decodeExternalStream", () => {
  it("delivers gateway lifecycle events in order across arbitrary byte boundaries", async () => {
    const source = [
      "event: text_delta\n",
      'data: {"requestId":"run-1","delta":"Hel"}\n\n',
      "event: text_delta\n",
      'data: {"requestId":"run-1","delta":"lo 🌍"}\n\n',
      "event: completed\n",
      'data: {"requestId":"run-1","usage":{"outputTokens":1}}\n\n',
    ].join("");
    const events: unknown[] = [];

    await decodeExternalStream(streamInPieces(source, [1, 2, 7, 3, 11]), {
      onTextDelta: (event) => {
        events.push(["delta", event]);
      },
      onCompleted: (event) => {
        events.push(["completed", event]);
      },
      onError: (event) => {
        events.push(["error", event]);
      },
    });

    expect(events).toEqual([
      ["delta", { type: "text_delta", requestId: "run-1", delta: "Hel" }],
      ["delta", { type: "text_delta", requestId: "run-1", delta: "lo 🌍" }],
      ["completed", {
        type: "completed",
        requestId: "run-1",
        usage: { outputTokens: 1 },
      }],
    ]);
  });

  it("rejects malformed JSON instead of dispatching a partial event", async () => {
    const onTextDelta = vi.fn();

    await expect(decodeExternalStream(streamFromText(
      "event: text_delta\ndata: {not-json}\n\n",
    ), { onTextDelta })).rejects.toThrow("Malformed external stream event");
    expect(onTextDelta).not.toHaveBeenCalled();
  });

  it("delivers an explicit gateway error with its stable request ID", async () => {
    const onError = vi.fn();

    await decodeExternalStream(streamFromText([
      "event: error",
      'data: {"requestId":"run-1","message":"internal credential detail"}',
      "",
    ].join("\n")), { onError });

    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith({
      type: "error",
      requestId: "run-1",
      message: "Chat request failed",
    });
  });

  it("ignores unknown event names without corrupting later known events", async () => {
    const events: unknown[] = [];

    await decodeExternalStream(streamFromText([
      "event: progress",
      'data: {"requestId":"run-1","percent":50}',
      "",
      "event: text_delta",
      'data: {"requestId":"run-1","delta":"Ready"}',
      "",
    ].join("\n")), {
      onTextDelta: (event) => {
        events.push(event);
      },
    });

    expect(events).toEqual([{
      type: "text_delta",
      requestId: "run-1",
      delta: "Ready",
    }]);
  });

  it("flushes a final complete record when the stream has no trailing newline", async () => {
    const onCompleted = vi.fn();

    await decodeExternalStream(streamFromText(
      'event: completed\ndata: {"requestId":"run-1"}',
    ), { onCompleted });

    expect(onCompleted).toHaveBeenCalledWith({
      type: "completed",
      requestId: "run-1",
    });
  });

  it("parses CRLF records, comments, and multiline data fields", async () => {
    const onTextDelta = vi.fn();

    await decodeExternalStream(streamFromText([
      ": gateway heartbeat",
      "event: text_delta",
      'data: {"requestId":"run-1",',
      'data: "delta":"Hello"}',
      "",
      "",
    ].join("\r\n")), { onTextDelta });

    expect(onTextDelta).toHaveBeenCalledOnce();
    expect(onTextDelta).toHaveBeenCalledWith({
      type: "text_delta",
      requestId: "run-1",
      delta: "Hello",
    });
  });

  it("accepts lone carriage returns as SSE line endings", async () => {
    const onCompleted = vi.fn();

    await decodeExternalStream(streamFromText(
      'event: completed\rdata: {"requestId":"run-1"}\r\r',
    ), { onCompleted });

    expect(onCompleted).toHaveBeenCalledWith({
      type: "completed",
      requestId: "run-1",
    });
  });

  it("cancels an active reader when its abort signal fires", async () => {
    const stream = cancellableOpenStream();
    const controller = new AbortController();
    const decoding = decodeExternalStream(stream.value, {}, {
      signal: controller.signal,
    });

    controller.abort();

    await expect(decoding).rejects.toMatchObject({ name: "AbortError" });
    expect(stream.cancelled()).toBe(true);
  });
});

function streamFromText(value: string): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(value));
      controller.close();
    },
  });
}

function streamInPieces(value: string, sizes: number[]): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(value);

  return new ReadableStream({
    start(controller) {
      let offset = 0;
      let piece = 0;
      while (offset < bytes.length) {
        const size = sizes[piece % sizes.length] ?? 1;
        controller.enqueue(bytes.slice(offset, offset + size));
        offset += size;
        piece += 1;
      }
      controller.close();
    },
  });
}

function cancellableOpenStream(): {
  value: ReadableStream<Uint8Array>;
  cancelled(): boolean;
} {
  let wasCancelled = false;

  return {
    value: new ReadableStream({
      cancel() {
        wasCancelled = true;
      },
    }),
    cancelled: () => wasCancelled,
  };
}
