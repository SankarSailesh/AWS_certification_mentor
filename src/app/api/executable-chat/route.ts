import "server-only";

import { parseExecutableRun } from "../../../lib/executable/executable-chat";

const MAX_BODY_BYTES = 14 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request): Promise<Response> {
  try {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return tooLarge();
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return tooLarge();
    const body = JSON.parse(text) as unknown;
    if (!isRecord(body) || typeof body.message !== "string") return invalid();
    const message = body.message.trim();
    const image = parseImage(body.image);
    if ((!message && !image) || message.length > 8_000 || Object.keys(body).some((key) => key !== "message" && key !== "image") || (body.image !== undefined && !image)) {
      return invalid();
    }

    const apiKey = process.env.ZABY_EXECUTABLE_API_KEY?.trim();
    const agentId = process.env.ZABY_EXECUTABLE_AGENT_ID?.trim();
    const baseUrl = process.env.ZABY_EXECUTABLE_BASE_URL?.trim().replace(/\/+$/u, "");
    if (!apiKey || !agentId || !baseUrl) return unavailable(503);

    const upstream = await fetch(`${baseUrl}/executable-agents/${encodeURIComponent(agentId)}/runs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-zaby-api-key": apiKey,
      },
      body: JSON.stringify({
        messages: [{ content: [
          { text: message || "Describe this image.", type: "text" },
          ...(image ? [{ type: "image", mediaType: image.mediaType, data: image.data }] : []),
        ], role: "user" }],
        mode: "sync",
        responseFormat: { type: "text" },
      }),
      signal: request.signal,
    });
    if (!upstream.ok) {
      await upstream.body?.cancel().catch(() => undefined);
      return unavailable(502);
    }

    const result = parseExecutableRun(await upstream.json());
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return unavailable(502);
  }
}

function parseImage(value: unknown) {
  if (value === undefined) return undefined;
  if (!isRecord(value) || typeof value.data !== "string" || typeof value.mediaType !== "string") return null;
  if (!["image/png", "image/jpeg", "image/webp"].includes(value.mediaType)) return null;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value.data)) return null;
  const bytes = Buffer.from(value.data, "base64");
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES || bytes.toString("base64") !== value.data) return null;
  return { mediaType: value.mediaType as "image/png" | "image/jpeg" | "image/webp", data: value.data };
}

function invalid() {
  return Response.json({ error: "Invalid chat request" }, { status: 400 });
}

function tooLarge() {
  return Response.json({ error: "Chat request is too large" }, { status: 413 });
}

function unavailable(status: 502 | 503) {
  return Response.json({ error: "Chat service is unavailable" }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
