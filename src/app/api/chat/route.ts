import { parseChatRequest } from "../../../lib/zaby/chat-request";
import { streamExternalChat } from "../../../lib/zaby/gateway";

export const MAX_CHAT_REQUEST_BYTES = 64 * 1024;

class RequestTooLargeError extends Error {}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;

  try {
    body = await readBoundedJson(request);
  } catch (error) {
    if (error instanceof RequestTooLargeError) return requestTooLarge();
    return invalidRequest();
  }

  let chatRequest;
  try {
    chatRequest = parseChatRequest(body);
  } catch {
    return invalidRequest();
  }

  try {
    const upstream = await streamExternalChat({ ...chatRequest, signal: request.signal });
    if (!upstream.ok) return unavailable(upstream.status === 503 ? 503 : 502);

    const headers = new Headers(upstream.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("X-Accel-Buffering", "no");

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  } catch (error) {
    return unavailable(statusFromError(error));
  }
}

function invalidRequest(): Response {
  return Response.json({ error: "Invalid chat request" }, { status: 400 });
}

function requestTooLarge(): Response {
  return Response.json(
    { error: "Chat request is too large" },
    { status: 413, headers: { "Cache-Control": "no-store" } },
  );
}

function unavailable(status: 502 | 503): Response {
  return Response.json(
    { error: "Chat service is unavailable" },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function statusFromError(error: unknown): 502 | 503 {
  return isRecord(error) && error.status === 503 ? 503 : 502;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

async function readBoundedJson(request: Request): Promise<unknown> {
  const declaredLength = declaredContentLength(request.headers.get("content-length"));
  if (declaredLength !== null && declaredLength > MAX_CHAT_REQUEST_BYTES) {
    await request.body?.cancel().catch(() => undefined);
    throw new RequestTooLargeError();
  }
  if (!request.body) throw new SyntaxError("Request body is required");

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let byteLength = 0;
  let json = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_CHAT_REQUEST_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new RequestTooLargeError();
      }
      json += decoder.decode(value, { stream: true });
    }
    json += decoder.decode();
  } finally {
    reader.releaseLock();
  }

  return JSON.parse(json);
}

function declaredContentLength(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}
