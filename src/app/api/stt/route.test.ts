import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));
vi.stubEnv("ZABY_STT_API_KEY", "stt-secret");
vi.stubEnv("ZABY_STT_BASE_URL", "https://genapi.zaby.io/api/v1/provisioning");
vi.stubGlobal("fetch", fetchMock);

import { POST } from "./route";

beforeEach(() => fetchMock.mockReset());

describe("POST /api/stt", () => {
  it("proxies valid audio with the server-only API key", async () => {
    fetchMock.mockResolvedValue(Response.json({ model: "whisper", text: "Hello tutor" }));

    const response = await POST(new Request("http://localhost/api/stt", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ audio: "AQID", task: "transcribe", vadFilter: true }),
    }));

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://genapi.zaby.io/api/v1/provisioning/stt/transcriptions",
      expect.objectContaining({ headers: expect.objectContaining({ "x-zaby-api-key": "stt-secret" }) }),
    );
    expect(await response.json()).toEqual({ text: "Hello tutor" });
  });

  it("rejects invalid input before calling upstream", async () => {
    const response = await POST(new Request("http://localhost/api/stt", {
      method: "POST",
      body: JSON.stringify({ audio: "" }),
    }));
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
