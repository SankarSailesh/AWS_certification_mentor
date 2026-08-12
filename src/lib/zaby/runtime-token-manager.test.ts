import { describe, expect, it, vi } from "vitest";

import type { ZabyConfig } from "./config";
import { createRuntimeTokenLeaseManager } from "./runtime-token-manager";

const config: ZabyConfig = {
  apiKey: "provisioning-key-that-must-not-leak",
  provisioningBaseUrl: "https://provisioning.example/api/v1/provisioning",
  gatewayUrl: "https://gateway.example",
  externalAppId: "external-app-123",
  publicAppKey: "app_external-app-123",
  externalUserId: "demo-student",
  routeName: "lesson_tutor",
};
const NOW_MS = Date.parse("2026-08-12T12:00:00.000Z");

describe("runtime token lease manager", () => {
  it("shares one mint across parallel callers and reuses the active token", async () => {
    const mint = deferred<Response>();
    const fetch = vi.fn<typeof globalThis.fetch>(() => mint.promise);
    const manager = createRuntimeTokenLeaseManager({
      config,
      fetch,
      now: () => NOW_MS,
    });

    const first = manager.getToken();
    const second = manager.getToken();
    mint.resolve(tokenResponse("runtime-token-1", "2026-08-12T12:10:00.000Z"));

    await expect(Promise.all([first, second])).resolves.toEqual([
      "runtime-token-1",
      "runtime-token-1",
    ]);
    await expect(manager.getToken()).resolves.toBe("runtime-token-1");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("rotates at the conservative pre-expiry threshold", async () => {
    let nowMs = NOW_MS;
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(tokenResponse(
        "runtime-token-1",
        "2026-08-12T12:01:00.000Z",
        30,
      ))
      .mockResolvedValueOnce(tokenResponse(
        "runtime-token-2",
        "2026-08-12T12:02:00.000Z",
        30,
      ));
    const manager = createRuntimeTokenLeaseManager({
      config,
      fetch,
      now: () => nowMs,
      refreshSkewMs: 10_000,
    });

    await expect(manager.getToken()).resolves.toBe("runtime-token-1");
    nowMs += 19_999;
    await expect(manager.getToken()).resolves.toBe("runtime-token-1");
    nowMs += 1;
    await expect(manager.getToken()).resolves.toBe("runtime-token-2");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("invalidates only the rejected token and keeps a newer sibling lease", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(tokenResponse("runtime-token-1", "2026-08-12T12:10:00.000Z"))
      .mockResolvedValueOnce(tokenResponse("runtime-token-2", "2026-08-12T12:20:00.000Z"));
    const manager = createRuntimeTokenLeaseManager({
      config,
      fetch,
      now: () => NOW_MS,
    });

    const first = await manager.getToken();
    manager.invalidate(first);
    await expect(manager.getToken()).resolves.toBe("runtime-token-2");
    manager.invalidate(first);
    await expect(manager.getToken()).resolves.toBe("runtime-token-2");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("allows a later caller to recover after a failed mint", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new Error("private provisioning failure"))
      .mockResolvedValueOnce(tokenResponse(
        "runtime-token-2",
        "2026-08-12T12:20:00.000Z",
      ));
    const manager = createRuntimeTokenLeaseManager({
      config,
      fetch,
      now: () => NOW_MS,
    });

    await expect(manager.getToken()).rejects.toMatchObject({
      status: 503,
      message: "Chat service is unavailable",
    });
    await expect(manager.getToken()).resolves.toBe("runtime-token-2");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

function tokenResponse(
  token: string,
  expiresAt: string,
  rotateAfterSeconds = 540,
): Response {
  return Response.json({
    token,
    tokenType: "Bearer",
    expiresAt,
    familyId: "family-1",
    tokenFamilyId: "family-1",
    rotateAfterSeconds,
    channel: "SERVER",
    origin: null,
    oneTimeSecret: true,
  }, { status: 201 });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}
