import "server-only";

import { type ChatRequest } from "./chat-request";
import { getZabyConfig, type ZabyConfig } from "./config";
import { ChatGatewayError } from "./gateway-error";
import {
  getRuntimeTokenLeaseManager,
  type RuntimeTokenLeaseManager,
} from "./runtime-token-manager";

export { ChatGatewayError } from "./gateway-error";

export function buildAiuiRouteUrl(config: ZabyConfig): string {
  return `${config.gatewayUrl}/runtime/apps/${encodeURIComponent(config.publicAppKey)}/routes/${config.routeName}/run/aiui`;
}

export async function streamExternalChat(
  input: ChatRequest & { signal: AbortSignal },
  dependencies: {
    fetch?: typeof globalThis.fetch;
    config?: ZabyConfig;
    tokenManager?: RuntimeTokenLeaseManager;
  } = {},
): Promise<Response> {
  const fetch = dependencies.fetch ?? globalThis.fetch;
  const config = dependencies.config ?? getZabyConfig();
  const tokenManager = dependencies.tokenManager ??
    getRuntimeTokenLeaseManager(fetch, config);

  try {
    const initialToken = await tokenManager.getToken();
    const initialResponse = await invokeGateway(fetch, config, input, initialToken);

    if (!await requiresRuntimeTokenRefresh(initialResponse)) {
      return finalizeGatewayResponse(initialResponse);
    }

    await cancelResponseBody(initialResponse);
    tokenManager.invalidate(initialToken);
    const replacementToken = await tokenManager.getToken();
    const retryResponse = await invokeGateway(fetch, config, input, replacementToken);

    return finalizeGatewayResponse(retryResponse);
  } catch (error) {
    if (error instanceof ChatGatewayError) throw error;
    throw new ChatGatewayError(502);
  }
}

async function invokeGateway(
  fetch: typeof globalThis.fetch,
  config: ZabyConfig,
  input: ChatRequest & { signal: AbortSignal },
  token: string,
): Promise<Response> {
  try {
    return await fetch(buildAiuiRouteUrl(config), {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        input: input.message,
        conversationId: input.conversationId,
        requestId: input.requestId,
      }),
      signal: input.signal,
    });
  } catch {
    throw new ChatGatewayError(502);
  }
}

async function requiresRuntimeTokenRefresh(response: Response): Promise<boolean> {
  if (
    (response.status !== 401 && response.status !== 409) ||
    mediaType(response.headers.get("content-type")) !== "application/json"
  ) {
    return false;
  }

  try {
    const payload: unknown = await response.clone().json();
    const code = isRecord(payload) ? payload.code : null;
    return response.status === 409
      ? code === "RUNTIME_V2_ROUTING_STALE"
      : code === "RUNTIME_TOKEN_V2_EXPIRED" ||
        code === "RUNTIME_V2_GRANT_MISMATCH" ||
        code === "RUNTIME_V2_FAMILY_INACTIVE";
  } catch {
    return false;
  }
}

async function finalizeGatewayResponse(response: Response): Promise<Response> {
  if (!response.ok) {
    await cancelResponseBody(response);
    return new Response(null, { status: response.status });
  }

  if (mediaType(response.headers.get("content-type")) !== "text/event-stream") {
    await cancelResponseBody(response);
    throw new ChatGatewayError(502);
  }

  return response;
}

async function cancelResponseBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

function mediaType(contentType: string | null): string | null {
  return contentType?.split(";", 1)[0]?.trim().toLowerCase() || null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
