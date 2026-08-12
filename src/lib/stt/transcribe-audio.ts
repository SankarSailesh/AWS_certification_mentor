const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export async function transcribeAudio(
  blob: Blob,
  fetchImplementation: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<string> {
  if (blob.size === 0) throw new Error("No audio was recorded.");
  if (blob.size > MAX_AUDIO_BYTES) throw new Error("The recording is too large. Keep it under 25 MB.");

  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const response = await fetchImplementation("/api/stt", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ audio: btoa(binary), task: "transcribe", vadFilter: true }),
  });
  const payload = await response.json().catch(() => null) as { text?: unknown; message?: unknown } | null;
  if (!response.ok) throw new Error(typeof payload?.message === "string" ? payload.message : "Unable to transcribe the recording.");
  const text = typeof payload?.text === "string" ? payload.text.trim() : "";
  if (!text) throw new Error("No speech was detected. Please try again.");
  return text;
}
