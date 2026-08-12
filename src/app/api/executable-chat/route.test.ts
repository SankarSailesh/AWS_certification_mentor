import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));

vi.stubEnv("ZABY_EXECUTABLE_API_KEY", "server-secret");
vi.stubEnv("ZABY_EXECUTABLE_AGENT_ID", "agent-1");
vi.stubEnv("ZABY_EXECUTABLE_BASE_URL", "https://genapi.zaby.io/api/v1");
vi.stubGlobal("fetch", fetchMock);

import { POST } from "./route";

beforeEach(() => fetchMock.mockReset());

describe("POST /api/executable-chat", () => {
  it("calls the executable agent with the server-only key", async () => {
    fetchMock.mockResolvedValue(Response.json({
      id: "run-1",
      status: "completed",
      output: "Hello",
      events: [{ type: "message.delta", payload: { delta: "Hello" } }],
    }));

    const response = await POST(new Request("http://localhost/api/executable-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Hi" }),
    }));

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://genapi.zaby.io/api/v1/executable-agents/agent-1/runs",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "x-zaby-api-key": "server-secret" }),
      }),
    );
    expect(await response.json()).toEqual({ output: "Hello", deltas: ["Hello"] });
  });

  it("rejects invalid input before calling upstream", async () => {
    const response = await POST(new Request("http://localhost/api/executable-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "" }),
    }));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes a base64 image as a multimodal executable-agent part", async () => {
    fetchMock.mockResolvedValue(Response.json({ id: "run-2", status: "completed", output: "A pixel" }));
    const response = await POST(new Request("http://localhost/api/executable-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Describe this", image: { mediaType: "image/png", data: "iVBORw0KGgo=" } }),
    }));
    expect(response.status).toBe(200);
    const upstream = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
    expect(upstream.messages[0].content).toEqual([
      { text: "Describe this", type: "text" },
      { type: "image", mediaType: "image/png", data: "iVBORw0KGgo=" },
    ]);
  });
});
