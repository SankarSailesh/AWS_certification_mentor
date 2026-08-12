import { describe, expect, it, vi } from "vitest";

import { transcribeAudio } from "./transcribe-audio";

describe("transcribeAudio", () => {
  it("sends base64 audio to the same-origin STT route", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ text: "Hello tutor" }));

    await expect(transcribeAudio(new Blob([new Uint8Array([1, 2, 3])]), fetchMock))
      .resolves.toBe("Hello tutor");
    expect(fetchMock).toHaveBeenCalledWith("/api/stt", expect.objectContaining({ method: "POST" }));
  });

  it("rejects empty and oversized recordings", async () => {
    await expect(transcribeAudio(new Blob([]))).rejects.toThrow("No audio was recorded");
    await expect(transcribeAudio(new Blob([new Uint8Array(25 * 1024 * 1024 + 1)])))
      .rejects.toThrow("recording is too large");
  });
});
