import { describe, expect, it, vi } from "vitest";

import type { ZabyConfig } from "./config";
import { buildAiuiRouteUrl, streamExternalChat } from "./gateway";

const config: ZabyConfig = {
  apiKey: "provisioning-key-that-must-not-leak",
  provisioningBaseUrl: "https://provisioning.example/api/v1/provisioning",
  gatewayUrl: "https://gateway.example",
  externalAppId: "external-app-123",
  publicAppKey: "app_external-app-123",
  externalUserId: "demo-student",
  routeName: "lesson_tutor",
};

const input = {
  message: "Explain equivalent fractions",
  conversationId: "conversation-123",
  requestId: "request-123",
  signal: new AbortController().signal,
};

describe("buildAiuiRouteUrl", () => {
  it("uses the app-addressed AIUI gateway route", () => {
    expect(buildAiuiRouteUrl(config)).toBe(
      "https://gateway.example/runtime/apps/app_external-app-123/routes/lesson_tutor/run/aiui",
    );
  });
});

describe("streamExternalChat", () => {
  it("mints a server runtime token then starts an AIUI stream", async () => {
    const stream = new ReadableStream<Uint8Array>();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-1" }))
      .mockResolvedValueOnce(new Response(stream, {
        headers: { "content-type": "text/event-stream; charset=utf-8" },
      }));

    const response = await streamExternalChat(input, { config, fetch });

    expect(response.body).toBe(stream);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      "https://provisioning.example/api/v1/provisioning/managed-agents/external-apps/external-app-123/runtime-tokens",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "content-type": "application/json",
          "x-zaby-api-key": "provisioning-key-that-must-not-leak",
        }),
        body: JSON.stringify({ externalUserId: "demo-student", channel: "server" }),
      }),
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      "https://gateway.example/runtime/apps/app_external-app-123/routes/lesson_tutor/run/aiui",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          authorization: "Bearer runtime-token-1",
          "content-type": "application/json",
        }),
        body: JSON.stringify({
          input: "Explain equivalent fractions",
          conversationId: "conversation-123",
          requestId: "request-123",
        }),
      }),
    );
  });

  it("mints one replacement token after the gateway reports an expired runtime token", async () => {
    const { response: expired, cancel } = cancellableGatewayError("RUNTIME_TOKEN_V2_EXPIRED");
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-1" }))
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-2" }))
      .mockResolvedValueOnce(sseResponse());

    const response = await streamExternalChat(input, { config, fetch });

    expect(response.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[3]?.[1]).toMatchObject({
      headers: expect.objectContaining({ authorization: "Bearer runtime-token-2" }),
    });
  });

  it("returns an unrelated unauthorized response without minting a replacement token", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-1" }))
      .mockResolvedValueOnce(gatewayError("RUNTIME_V2_TOKEN_REQUIRED"));

    const response = await streamExternalChat(input, { config, fetch });

    expect(response.status).toBe(401);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await response.text()).toBe("");
  });

  it("mints one replacement token when the gateway reports a stale grant", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-1" }))
      .mockResolvedValueOnce(gatewayError("RUNTIME_V2_GRANT_MISMATCH"))
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-2" }))
      .mockResolvedValueOnce(sseResponse());

    const response = await streamExternalChat(input, { config, fetch });

    expect(response.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("mints one replacement token for the exact routing-stale response", async () => {
    const { response: stale, cancel } = cancellableGatewayError(
      "RUNTIME_V2_ROUTING_STALE",
      409,
    );
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(jsonResponse({
        token: "runtime-token-1",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        rotateAfterSeconds: 540,
      }))
      .mockResolvedValueOnce(stale)
      .mockResolvedValueOnce(jsonResponse({
        token: "runtime-token-2",
        expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
        rotateAfterSeconds: 540,
      }))
      .mockResolvedValueOnce(sseResponse());

    const response = await streamExternalChat(input, { config, fetch });

    expect(response.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[3]?.[1]).toMatchObject({
      headers: expect.objectContaining({ authorization: "Bearer runtime-token-2" }),
    });
  });

  it("returns an unrelated conflict without minting a replacement token", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-1" }))
      .mockResolvedValueOnce(gatewayError("RUNTIME_V2_POLICY_UNAVAILABLE", 409));

    const response = await streamExternalChat(input, { config, fetch });

    expect(response.status).toBe(409);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await response.text()).toBe("");
  });

  it("returns the second unauthorized response without another retry", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-1" }))
      .mockResolvedValueOnce(gatewayError("RUNTIME_TOKEN_V2_EXPIRED"))
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-2" }))
      .mockResolvedValueOnce(gatewayError("RUNTIME_TOKEN_V2_EXPIRED"));

    const response = await streamExternalChat(input, { config, fetch });

    expect(response.status).toBe(401);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("rejects a successful response whose media type is not exactly text/event-stream", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-1" }))
      .mockResolvedValueOnce(new Response("not an AIUI stream", {
        headers: { "content-type": "text/event-streaming; charset=utf-8" },
      }));

    await expect(streamExternalChat(input, { config, fetch })).rejects.toMatchObject({
      status: 502,
      message: "Chat service is unavailable",
    });
  });

  it("passes downstream aborts to the gateway invocation", async () => {
    const controller = new AbortController();
    let gatewaySignal: AbortSignal | undefined;
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(jsonResponse({ token: "runtime-token-1" }))
      .mockImplementationOnce(async (_url, init) => {
        gatewaySignal = init?.signal ?? undefined;
        controller.abort();
        return sseResponse();
      });

    await streamExternalChat({ ...input, signal: controller.signal }, { config, fetch });

    expect(gatewaySignal).toBe(controller.signal);
    expect(gatewaySignal?.aborted).toBe(true);
  });

  it("never includes credentials when a dependency throws", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(
      new Error("provisioning-key-that-must-not-leak failed"),
    );

    await expect(streamExternalChat(input, { config, fetch })).rejects.toThrow(
      "Chat service is unavailable",
    );
    await expect(streamExternalChat(input, { config, fetch })).rejects.not.toThrow(
      "provisioning-key-that-must-not-leak",
    );
  });

  it("cancels a rejected provisioning response before throwing", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers({ "content-type": "application/json" }),
      body: { cancel },
    } as unknown as Response);

    await expect(streamExternalChat(input, { config, fetch })).rejects.toMatchObject({
      status: 503,
      message: "Chat service is unavailable",
    });
    expect(cancel).toHaveBeenCalledOnce();
  });
});

function jsonResponse(body: unknown): Response {
  return Response.json(
    isTokenBody(body)
      ? {
          expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
          rotateAfterSeconds: 540,
          ...body,
        }
      : body,
    { status: 201 },
  );
}

function isTokenBody(body: unknown): body is Record<string, unknown> {
  return body !== null && typeof body === "object" && "token" in body;
}

function sseResponse(): Response {
  return new Response("data: {}\n\n", {
    headers: { "content-type": "text/event-stream" },
  });
}

function gatewayError(code: string, status = 401): Response {
  return Response.json({ success: false, error: "gateway detail must not be forwarded", code }, {
    status,
  });
}

function cancellableGatewayError(
  code: string,
  status = 401,
): { response: Response; cancel: ReturnType<typeof vi.fn> } {
  const cancel = vi.fn().mockResolvedValue(undefined);
  return {
    response: {
      status,
      headers: new Headers({ "content-type": "application/json" }),
      body: { cancel },
      clone: () => gatewayError(code, status),
    } as unknown as Response,
    cancel,
  };
}
