import { act, renderHook, waitFor } from "@testing-library/react";
import { EventType, isAiuiEventEnvelope } from "@zaby-ai/aiui-core";
import { ThreadStore } from "@zaby-ai/aiui-react";
import { describe, expect, it } from "vitest";

import { useExternalChat, type ExternalChatIdKind } from "./use-external-chat";

describe("useExternalChat", () => {
  it("invokes browser fetch with its Window receiver through AbstractAgent.runAgent", async () => {
    const requests: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const fetch = function(
      this: typeof globalThis,
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> {
      if (this !== globalThis) {
        throw new TypeError("Illegal invocation");
      }
      requests.push({ input, init });
      return Promise.resolve(responseFromText(
        sse("text_delta", { requestId: "request-1", delta: "4" }) +
          sse("completed", { requestId: "request-1" }),
      ));
    } as typeof globalThis.fetch;
    const { result } = renderHook(() => useExternalChat({
      fetch,
      createId: fixedIds(),
    }));

    await act(async () => result.current.send("What is 2 + 2?"));

    expect(requests).toHaveLength(1);
    expect(requests[0]?.input).toBe("/api/chat");
    expect(result.current.error).toBeNull();
    expect(result.current.messages[1]).toMatchObject({
      content: "4",
      status: "completed",
    });
  });

  it("creates one completed user turn and one pending assistant turn immediately", async () => {
    const pendingFetch = abortablePendingFetch();
    const { result } = renderHook(() => useExternalChat({
      fetch: pendingFetch.fetch,
      createId: fixedIds(),
    }));
    let sending!: Promise<void>;

    act(() => {
      sending = result.current.send("Explain fractions");
    });

    expect(result.current.messages).toEqual([
      {
        id: "user-message-1",
        role: "user",
        content: "Explain fractions",
        status: "completed",
        runId: "run-1",
        turnId: "turn-1",
        isStreaming: false,
      },
      {
        id: "assistant-message-1",
        role: "assistant",
        content: "",
        status: "pending",
        runId: "run-1",
        turnId: "turn-1",
        isStreaming: false,
      },
    ]);
    expect(result.current.isRunning).toBe(true);
    expect(result.current.runs).toEqual([{
      identity: {
        threadId: "conversation-1",
        turnId: "turn-1",
        runId: "run-1",
        requestId: "request-1",
      },
      status: "RUNNING",
      userMessageId: "user-message-1",
      assistantMessageId: "assistant-message-1",
      eventIds: ["request-1:event:1", "request-1:event:2"],
    }]);
    expect(result.current.events.map((event) => event.payload.type)).toEqual([
      EventType.RUN_STARTED,
      EventType.TEXT_MESSAGE_START,
    ]);
    expect(result.current.events.every(isAiuiEventEnvelope)).toBe(true);
    expect(result.current.events[0]?.itemId).toBeUndefined();
    expect(result.current.events[1]?.itemId).toBe("assistant-message-1");

    act(() => result.current.stop());
    await act(async () => sending);
  });

  it("appends multiple deltas to the same assistant message identity", async () => {
    const response = controlledSseResponse();
    const { result } = renderHook(() => useExternalChat({
      fetch: async () => response.value,
      createId: fixedIds(),
    }));
    let sending!: Promise<void>;

    act(() => {
      sending = result.current.send("Explain fractions");
    });
    act(() => {
      response.enqueue(sse("text_delta", { requestId: "request-1", delta: "Hel" }));
      response.enqueue(sse("text_delta", { requestId: "request-1", delta: "lo" }));
    });

    await waitFor(() => {
      expect(result.current.messages[1]).toEqual({
        id: "assistant-message-1",
        role: "assistant",
        content: "Hello",
        status: "streaming",
        runId: "run-1",
        turnId: "turn-1",
        isStreaming: true,
      });
    });

    act(() => {
      response.enqueue(sse("completed", { requestId: "request-1" }));
      response.close();
    });
    await act(async () => sending);
  });

  it("changes the active assistant from streaming to completed", async () => {
    const response = controlledSseResponse();
    const { result } = renderHook(() => useExternalChat({
      fetch: async () => response.value,
      createId: fixedIds(),
    }));
    let sending!: Promise<void>;

    act(() => {
      sending = result.current.send("Explain fractions");
    });
    act(() => response.enqueue(sse("text_delta", {
      requestId: "request-1",
      delta: "Equivalent fractions",
    })));
    await waitFor(() => expect(result.current.messages[1]?.status).toBe("streaming"));

    act(() => {
      response.enqueue(sse("completed", {
        requestId: "request-1",
        usage: { outputTokens: 2 },
      }));
      response.close();
    });
    await act(async () => sending);

    expect(result.current.messages[1]).toMatchObject({
      id: "assistant-message-1",
      content: "Equivalent fractions",
      status: "completed",
    });
    expect(result.current.isRunning).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("treats completed as immediate terminal state without waiting for EOF", async () => {
    const first = controlledSseResponse();
    const second = abortablePendingFetch();
    let attempt = 0;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      attempt += 1;
      return attempt === 1 ? first.value : second.fetch(input, init);
    };
    const { result } = renderHook(() => useExternalChat({
      fetch,
      createId: fixedIds({
        request: ["request-1", "request-2"],
        run: ["run-1", "run-2"],
        turn: ["turn-1", "turn-2"],
        user: ["user-message-1", "user-message-2"],
        assistant: ["assistant-message-1", "assistant-message-2"],
      }),
    }));
    let firstSend!: Promise<void>;

    act(() => {
      firstSend = result.current.send("First message");
    });
    act(() => first.enqueue(sse("completed", {
      requestId: "request-1",
      usage: { outputTokens: 1 },
    })));

    try {
      await waitFor(() => expect(result.current.isRunning).toBe(false));
      await act(async () => firstSend);
      expect(first.cancelled()).toBe(true);
      expect(result.current.messages[1]?.status).toBe("completed");
      expect(result.current.runs[0]).toMatchObject({
        status: "COMPLETED",
        usage: { outputTokens: 1 },
      });

      act(() => result.current.stop());
      expect(result.current.messages[1]?.status).toBe("completed");

      let secondSend!: Promise<void>;
      act(() => {
        secondSend = result.current.send("Second message");
      });
      expect(result.current.isRunning).toBe(true);
      expect(result.current.messages).toHaveLength(4);
      act(() => result.current.stop());
      await act(async () => secondSend);
    } finally {
      first.close();
    }
  });

  it("treats error as immediate terminal state and enables retry without EOF", async () => {
    const failed = controlledSseResponse();
    const retried = controlledSseResponse();
    let attempt = 0;
    const fetch: typeof globalThis.fetch = async () => {
      attempt += 1;
      return attempt === 1 ? failed.value : retried.value;
    };
    const { result } = renderHook(() => useExternalChat({
      fetch,
      createId: fixedIds({
        request: ["request-1", "request-2"],
        run: ["run-1", "run-2"],
        turn: ["turn-1", "turn-2"],
      }),
    }));
    let sending!: Promise<void>;

    act(() => {
      sending = result.current.send("Explain fractions");
    });
    act(() => failed.enqueue(sse("error", {
      requestId: "request-1",
      message: "private gateway detail",
    })));

    try {
      await waitFor(() => expect(result.current.isRunning).toBe(false));
      await act(async () => sending);
      expect(failed.cancelled()).toBe(true);
      expect(result.current.messages[1]?.status).toBe("error");
      expect(result.current.runs[0]?.status).toBe("FAILED");

      let retrying!: Promise<void>;
      act(() => {
        retrying = result.current.retry();
      });
      act(() => retried.enqueue(sse("completed", { requestId: "request-2" })));
      await waitFor(() => expect(result.current.isRunning).toBe(false));
      await act(async () => retrying);
      expect(result.current.messages[1]).toMatchObject({
        id: "assistant-message-1",
        status: "completed",
      });
    } finally {
      failed.close();
      retried.close();
    }
  });

  it("ignores malformed and late input after a completed event in the same chunk", async () => {
    const response = controlledSseResponse();
    const { result } = renderHook(() => useExternalChat({
      fetch: async () => response.value,
      createId: fixedIds(),
    }));
    let sending!: Promise<void>;

    act(() => {
      sending = result.current.send("Explain fractions");
    });
    act(() => response.enqueue(
      sse("completed", { requestId: "request-1" }) +
      "event: text_delta\ndata: {not-json}\n\n",
    ));

    try {
      await waitFor(() => expect(result.current.isRunning).toBe(false));
      await act(async () => sending);
      expect(result.current.messages[1]?.status).toBe("completed");
      expect(result.current.error).toBeNull();
    } finally {
      response.close();
    }
  });

  it("fails a run that reaches EOF without a terminal event", async () => {
    const response = controlledSseResponse();
    const { result } = renderHook(() => useExternalChat({
      fetch: async () => response.value,
      createId: fixedIds(),
    }));
    let sending!: Promise<void>;

    act(() => {
      sending = result.current.send("Explain fractions");
    });
    act(() => {
      response.enqueue(sse("text_delta", {
        requestId: "request-1",
        delta: "Partial",
      }));
      response.close();
    });
    await act(async () => sending);

    expect(result.current.messages[1]).toMatchObject({
      content: "Partial",
      status: "error",
    });
    expect(result.current.runs[0]?.status).toBe("FAILED");
    expect(result.current.events.at(-1)?.payload).toMatchObject({
      type: EventType.RUN_ERROR,
      runId: "run-1",
      message: "Chat request failed",
    });
  });

  it("ignores stale request IDs while accepting the active run terminal event", async () => {
    const response = controlledSseResponse();
    const { result } = renderHook(() => useExternalChat({
      fetch: async () => response.value,
      createId: fixedIds(),
    }));
    let sending!: Promise<void>;

    act(() => {
      sending = result.current.send("Explain fractions");
    });
    act(() => response.enqueue(
      sse("text_delta", { requestId: "stale-request", delta: "Wrong run" }) +
      sse("completed", { requestId: "request-1" }),
    ));

    try {
      await waitFor(() => expect(result.current.isRunning).toBe(false));
      await act(async () => sending);
      expect(result.current.messages[1]).toMatchObject({
        content: "",
        status: "completed",
      });
      expect(result.current.events.some((event) =>
        event.payload.type === EventType.TEXT_MESSAGE_CONTENT
      )).toBe(false);
    } finally {
      response.close();
    }
  });

  it("keeps the failed user turn and retries without duplicating message identities", async () => {
    const retryResponse = controlledSseResponse();
    let attempt = 0;
    const requestBodies: unknown[] = [];
    const fetch: typeof globalThis.fetch = async (_input, init) => {
      attempt += 1;
      requestBodies.push(JSON.parse(String(init?.body)));
      return attempt === 1
        ? responseFromText(sse("error", {
            requestId: "request-1",
            message: "internal credential detail",
          }))
        : retryResponse.value;
    };
    const { result } = renderHook(() => useExternalChat({
      fetch,
      createId: fixedIds({
        request: ["request-1", "request-2"],
        run: ["run-1", "run-2"],
        turn: ["turn-1", "turn-2"],
      }),
    }));

    await act(async () => result.current.send("Explain fractions"));

    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[0]).toMatchObject({
      id: "user-message-1",
      content: "Explain fractions",
      status: "completed",
    });
    expect(result.current.messages[1]).toMatchObject({
      id: "assistant-message-1",
      status: "error",
    });
    expect(result.current.error).toBe("Chat request failed");

    let retrying!: Promise<void>;
    act(() => {
      retrying = result.current.retry();
    });
    expect(requestBodies).toEqual([
      {
        message: "Explain fractions",
        conversationId: "conversation-1",
        requestId: "request-1",
      },
      {
        message: "Explain fractions",
        conversationId: "conversation-1",
        requestId: "request-2",
      },
    ]);
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[1]).toEqual({
      id: "assistant-message-1",
      role: "assistant",
      content: "",
      status: "pending",
      runId: "run-2",
      turnId: "turn-1",
      isStreaming: false,
    });

    act(() => {
      retryResponse.enqueue(sse("text_delta", {
        requestId: "request-2",
        delta: "Try again",
      }));
      retryResponse.enqueue(sse("completed", { requestId: "request-2" }));
      retryResponse.close();
    });
    await act(async () => retrying);

    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[1]).toMatchObject({
      id: "assistant-message-1",
      content: "Try again",
      status: "completed",
    });
    expect(result.current.error).toBeNull();
  });

  it("aborts the active request and marks its assistant turn stopped", async () => {
    const pendingFetch = abortablePendingFetch();
    const { result } = renderHook(() => useExternalChat({
      fetch: pendingFetch.fetch,
      createId: fixedIds(),
    }));
    let sending!: Promise<void>;

    act(() => {
      sending = result.current.send("Explain fractions");
    });
    act(() => result.current.stop());
    await act(async () => sending);

    expect(pendingFetch.signal?.aborted).toBe(true);
    expect(result.current.messages[1]).toMatchObject({
      id: "assistant-message-1",
      status: "stopped",
    });
    expect(result.current.isRunning).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("cancels the active SSE reader when stopped after streaming begins", async () => {
    const response = controlledSseResponse();
    const { result } = renderHook(() => useExternalChat({
      fetch: async () => response.value,
      createId: fixedIds(),
    }));
    let sending!: Promise<void>;

    act(() => {
      sending = result.current.send("Explain fractions");
    });
    act(() => response.enqueue(sse("text_delta", {
      requestId: "request-1",
      delta: "Partial",
    })));
    await waitFor(() => expect(result.current.messages[1]?.status).toBe("streaming"));

    act(() => result.current.stop());

    try {
      await waitFor(() => expect(response.cancelled()).toBe(true));
      await act(async () => sending);
      expect(result.current.messages[1]?.status).toBe("stopped");
      expect(result.current.runs[0]?.status).toBe("CANCELLED");
    } finally {
      response.close();
    }
  });

  it("rejects a second send while a request is active", async () => {
    const pendingFetch = abortablePendingFetch();
    const { result } = renderHook(() => useExternalChat({
      fetch: pendingFetch.fetch,
      createId: fixedIds(),
    }));
    let first!: Promise<void>;

    act(() => {
      first = result.current.send("First message");
    });
    await expect(result.current.send("Second message")).rejects.toThrow(
      "A chat request is already active",
    );
    expect(result.current.messages).toHaveLength(2);

    act(() => result.current.stop());
    await act(async () => first);
  });

  it("allocates thread-monotonic sequences across separate sends", async () => {
    const responses = [
      responseFromText(sse("completed", { requestId: "request-1" })),
      responseFromText(sse("completed", { requestId: "request-2" })),
    ];
    const { result } = renderHook(() => useExternalChat({
      fetch: async () => responses.shift()!,
      createId: fixedIds({
        request: ["request-1", "request-2"],
        run: ["run-1", "run-2"],
        turn: ["turn-1", "turn-2"],
        user: ["user-message-1", "user-message-2"],
        assistant: ["assistant-message-1", "assistant-message-2"],
      }),
    }));

    await act(async () => result.current.send("First"));
    await act(async () => result.current.send("Second"));

    expect(result.current.events.map((event) => event.sequence)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    const store = new ThreadStore("conversation-1");
    expect(result.current.events.map((event) => store.applyEvent(event))).toEqual([
      "applied", "applied", "applied", "applied",
      "applied", "applied", "applied", "applied",
    ]);
    expect(store.getState().lastSequence).toBe(8);
  });

  it("keeps retry event identity run-local while advancing the thread cursor", async () => {
    const responses = [
      responseFromText(sse("error", {
        requestId: "request-1",
        message: "private detail",
      })),
      responseFromText(sse("completed", { requestId: "request-2" })),
    ];
    const { result } = renderHook(() => useExternalChat({
      fetch: async () => responses.shift()!,
      createId: fixedIds({
        request: ["request-1", "request-2"],
        run: ["run-1", "run-2"],
        turn: ["turn-1"],
      }),
    }));

    await act(async () => result.current.send("Retry me"));
    await act(async () => result.current.retry());

    expect(result.current.events.map((event) => event.sequence)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(result.current.events.map((event) => event.eventId)).toEqual([
      "request-1:event:1",
      "request-1:event:2",
      "request-1:event:3",
      "request-2:event:1",
      "request-2:event:2",
      "request-2:event:3",
      "request-2:event:4",
    ]);
    const store = new ThreadStore("conversation-1");
    expect(result.current.events.every((event) => store.applyEvent(event) === "applied"))
      .toBe(true);
    expect(result.current.messages.map((message) => message.id)).toEqual([
      "user-message-1",
      "assistant-message-1",
    ]);
  });

  it("aborts the request and cancels its reader when the hook unmounts", async () => {
    const response = controlledSseResponse();
    const request: { signal?: AbortSignal } = {};
    const fetch: typeof globalThis.fetch = async (_input, init) => {
      request.signal = init?.signal ?? undefined;
      return response.value;
    };
    const { result, unmount } = renderHook(() => useExternalChat({
      fetch,
      createId: fixedIds(),
    }));

    act(() => {
      void result.current.send("Explain fractions");
    });
    act(() => response.enqueue(sse("text_delta", {
      requestId: "request-1",
      delta: "Partial",
    })));
    await waitFor(() => expect(result.current.messages[1]?.status).toBe("streaming"));

    unmount();

    try {
      await waitFor(() => expect(response.cancelled()).toBe(true));
      expect(request.signal?.aborted).toBe(true);
    } finally {
      response.close();
    }
  });
});

function fixedIds(overrides: Partial<Record<ExternalChatIdKind, string[]>> = {}) {
  const values: Record<ExternalChatIdKind, string[]> = {
    conversation: ["conversation-1"],
    request: ["request-1"],
    run: ["run-1"],
    turn: ["turn-1"],
    user: ["user-message-1"],
    assistant: ["assistant-message-1"],
    ...overrides,
  };

  return (kind: ExternalChatIdKind): string => {
    const value = values[kind].shift();
    if (!value) throw new Error(`Missing test ID for ${kind}`);
    return value;
  };
}

function abortablePendingFetch(): {
  fetch: typeof globalThis.fetch;
  readonly signal: AbortSignal | undefined;
} {
  let signal: AbortSignal | undefined;

  return {
    fetch: async (_input, init) => {
      signal = init?.signal ?? undefined;
      return await new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        }, { once: true });
      });
    },
    get signal() {
      return signal;
    },
  };
}

function controlledSseResponse(): {
  value: Response;
  enqueue(value: string): void;
  close(): void;
  cancelled(): boolean;
} {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let wasCancelled = false;
  const value = new Response(new ReadableStream({
    start(streamController) {
      controller = streamController;
    },
    cancel() {
      wasCancelled = true;
    },
  }), { headers: { "content-type": "text/event-stream" } });

  return {
    value,
    enqueue(chunk) {
      controller.enqueue(new TextEncoder().encode(chunk));
    },
    close() {
      try {
        controller.close();
      } catch {
        // A terminal event or abort already cancelled the stream.
      }
    },
    cancelled: () => wasCancelled,
  };
}

function responseFromText(value: string): Response {
  return new Response(value, {
    headers: { "content-type": "text/event-stream" },
  });
}

function sse(event: string, data: Record<string, unknown>): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}
