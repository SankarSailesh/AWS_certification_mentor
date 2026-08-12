import "server-only";

const MAX_REQUEST_BYTES = 35 * 1024 * 1024;

export async function POST(request: Request): Promise<Response> {
  try {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) return error("Audio is too large", 413);
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_REQUEST_BYTES) return error("Audio is too large", 413);
    const value = JSON.parse(text) as unknown;
    if (!isRecord(value) || typeof value.audio !== "string" || !value.audio ||
      (value.task !== undefined && value.task !== "transcribe" && value.task !== "translate") ||
      (value.vadFilter !== undefined && typeof value.vadFilter !== "boolean")) return error("Invalid audio recording", 400);

    const apiKey = process.env.ZABY_STT_API_KEY?.trim() || process.env.ZABY_API_KEY?.trim();
    const baseUrl = (process.env.ZABY_STT_BASE_URL?.trim() || process.env.ZABY_PROVISIONING_BASE_URL?.trim())?.replace(/\/+$/u, "");
    if (!apiKey || !baseUrl) return error("Speech transcription is unavailable", 503);
    const upstream = await fetch(`${baseUrl}/stt/transcriptions`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-zaby-api-key": apiKey },
      body: JSON.stringify({ audio: value.audio, task: value.task ?? "transcribe", vadFilter: value.vadFilter ?? true }),
      signal: request.signal,
    });
    const payload = await upstream.json().catch(() => null) as { text?: unknown } | null;
    if (!upstream.ok) return error(upstream.status === 422 ? "No speech was detected" : "Unable to transcribe the recording", upstream.status === 422 ? 422 : 502);
    const transcript = typeof payload?.text === "string" ? payload.text.trim() : "";
    return transcript ? Response.json({ text: transcript }, { headers: { "Cache-Control": "no-store" } }) : error("No speech was detected", 422);
  } catch {
    return error("Unable to transcribe the recording", 502);
  }
}

function error(message: string, status: number) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
