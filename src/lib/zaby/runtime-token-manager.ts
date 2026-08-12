import "server-only";

import {
  createRuntimeTokenManager as createAiuiRuntimeTokenManager,
  type RuntimeTokenManagerMintResponse,
} from "@zaby-ai/aiui-core";

import type { ZabyConfig } from "./config";
import { ChatGatewayError } from "./gateway-error";

export type RuntimeTokenLeaseManager = {
  getToken(): Promise<string>;
  invalidate(rejectedToken: string): void;
};

type RuntimeTokenLeaseDependencies = {
  fetch: typeof globalThis.fetch;
  config: ZabyConfig;
  now?: () => number;
  refreshSkewMs?: number;
};

const managersByFetch = new WeakMap<
  typeof globalThis.fetch,
  Map<string, RuntimeTokenLeaseManager>
>();

export function getRuntimeTokenLeaseManager(
  fetch: typeof globalThis.fetch,
  config: ZabyConfig,
): RuntimeTokenLeaseManager {
  let managers = managersByFetch.get(fetch);
  if (!managers) {
    managers = new Map();
    managersByFetch.set(fetch, managers);
  }

  const key = managerKey(config);
  let manager = managers.get(key);
  if (!manager) {
    manager = createRuntimeTokenLeaseManager({ fetch, config });
    managers.set(key, manager);
  }
  return manager;
}

export function createRuntimeTokenLeaseManager({
  fetch,
  config,
  now,
  refreshSkewMs = 30_000,
}: RuntimeTokenLeaseDependencies): RuntimeTokenLeaseManager {
  const manager = createAiuiRuntimeTokenManager({
    mint: () => mintRuntimeToken(fetch, config),
    now,
    refreshSkewMs,
  });

  return {
    async getToken() {
      try {
        return await manager.getToken();
      } catch (error) {
        if (error instanceof ChatGatewayError) throw error;
        throw new ChatGatewayError(503);
      }
    },
    invalidate(rejectedToken) {
      if (manager.getSnapshot()?.token === rejectedToken) manager.clear();
    },
  };
}

async function mintRuntimeToken(
  fetch: typeof globalThis.fetch,
  config: ZabyConfig,
): Promise<RuntimeTokenManagerMintResponse> {
  let response: Response;
  try {
    response = await fetch(
      `${config.provisioningBaseUrl}/managed-agents/external-apps/${encodeURIComponent(config.externalAppId)}/runtime-tokens`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-zaby-api-key": config.apiKey,
        },
        body: JSON.stringify({ externalUserId: config.externalUserId, channel: "server" }),
      },
    );
  } catch {
    throw new ChatGatewayError(503);
  }

  if (!response.ok) {
    await cancelResponseBody(response);
    throw new ChatGatewayError(503);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    await cancelResponseBody(response);
    throw new ChatGatewayError(503);
  }

  if (!isRecord(payload)) throw new ChatGatewayError(503);
  const token = payload.token;
  const expiresAt = payload.expiresAt;
  const rotateAfterSeconds = payload.rotateAfterSeconds;
  if (
    typeof token !== "string" || !token.trim() ||
    typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt)) ||
    typeof rotateAfterSeconds !== "number" || !Number.isFinite(rotateAfterSeconds) ||
    rotateAfterSeconds < 0
  ) {
    throw new ChatGatewayError(503);
  }

  return {
    token: token.trim(),
    expiresAt,
    rotateAfterSeconds,
    ...(typeof payload.tokenFamilyId === "string"
      ? { tokenFamilyId: payload.tokenFamilyId }
      : {}),
  };
}

async function cancelResponseBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

function managerKey(config: ZabyConfig): string {
  return JSON.stringify([
    config.provisioningBaseUrl,
    config.externalAppId,
    config.externalUserId,
    config.apiKey,
  ]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
