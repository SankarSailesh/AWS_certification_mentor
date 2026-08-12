export type ExternalTextDeltaEvent = {
  type: "text_delta";
  requestId: string;
  delta: string;
};

export type ExternalCompletedEvent = {
  type: "completed";
  requestId: string;
  usage?: Record<string, unknown>;
};

export type ExternalErrorEvent = {
  type: "error";
  requestId: string;
  message: string;
};

export type ExternalGatewayEvent =
  | ExternalTextDeltaEvent
  | ExternalCompletedEvent
  | ExternalErrorEvent;

type ExternalStreamHandler<T> = (event: T) => void | Promise<void>;

export type ExternalStreamHandlers = {
  onTextDelta?: ExternalStreamHandler<ExternalTextDeltaEvent>;
  onCompleted?: ExternalStreamHandler<ExternalCompletedEvent>;
  onError?: ExternalStreamHandler<ExternalErrorEvent>;
};

export type ExternalStreamOptions = {
  signal?: AbortSignal;
};

export async function decodeExternalStream(
  stream: ReadableStream<Uint8Array>,
  handlers: ExternalStreamHandlers,
  options: ExternalStreamOptions = {},
): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const signal = options.signal;
  let buffer = "";
  let cancellation: Promise<void> | null = null;
  const cancelReader = (): Promise<void> => {
    cancellation ??= reader.cancel(signal?.reason).then(
      () => undefined,
      () => undefined,
    );
    return cancellation;
  };
  const onAbort = (): void => {
    void cancelReader();
  };

  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    if (signal?.aborted) {
      await cancelReader();
      throw abortError();
    }

    while (true) {
      const { done, value } = await reader.read();
      throwIfAborted(signal);
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      buffer = await dispatchCompleteRecords(buffer, handlers, signal);
    }

    buffer += decoder.decode();
    throwIfAborted(signal);
    if (buffer.trim()) await dispatchRecord(buffer, handlers);
  } finally {
    signal?.removeEventListener("abort", onAbort);
    if (signal?.aborted) await cancelReader();
    reader.releaseLock();
  }
}

async function dispatchCompleteRecords(
  input: string,
  handlers: ExternalStreamHandlers,
  signal?: AbortSignal,
): Promise<string> {
  let buffer = input;

  while (true) {
    throwIfAborted(signal);
    const boundary = /\r\n\r\n|\r\n\r(?!\n)|\r\n\n|\r\r\n|\r\r|\n\r\n|\n\r(?!\n)|\n\n/.exec(buffer);
    if (!boundary || boundary.index === undefined) return buffer;

    const record = buffer.slice(0, boundary.index);
    buffer = buffer.slice(boundary.index + boundary[0].length);
    if (record.trim()) await dispatchRecord(record, handlers);
    throwIfAborted(signal);
  }
}

async function dispatchRecord(
  record: string,
  handlers: ExternalStreamHandlers,
): Promise<void> {
  let eventName = "message";
  const dataLines: string[] = [];

  for (const line of record.split(/\r\n|\r|\n/)) {
    if (!line || line.startsWith(":")) continue;

    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    let value = separator === -1 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);

    if (field === "event") eventName = value;
    if (field === "data") dataLines.push(value);
  }

  if (!isKnownEvent(eventName)) return;

  let payload: unknown;
  try {
    payload = JSON.parse(dataLines.join("\n"));
  } catch {
    throw malformedEvent();
  }

  if (!isRecord(payload) || !isNonemptyString(payload.requestId)) {
    throw malformedEvent();
  }

  if (eventName === "text_delta") {
    if (typeof payload.delta !== "string") throw malformedEvent();
    await handlers.onTextDelta?.({
      type: "text_delta",
      requestId: payload.requestId,
      delta: payload.delta,
    });
    return;
  }

  if (eventName === "completed") {
    if (payload.usage !== undefined && !isRecord(payload.usage)) throw malformedEvent();
    await handlers.onCompleted?.({
      type: "completed",
      requestId: payload.requestId,
      ...(payload.usage === undefined ? {} : { usage: payload.usage }),
    });
    return;
  }

  await handlers.onError?.({
    type: "error",
    requestId: payload.requestId,
    message: "Chat request failed",
  });
}

function isKnownEvent(value: string): value is "text_delta" | "completed" | "error" {
  return value === "text_delta" || value === "completed" || value === "error";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonemptyString(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}

function malformedEvent(): Error {
  return new Error("Malformed external stream event");
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

function abortError(): DOMException {
  return new DOMException("The operation was aborted", "AbortError");
}
