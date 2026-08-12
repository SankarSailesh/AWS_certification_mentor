import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { getZabyConfig } from "./config";

const validEnvironment: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  ZABY_API_KEY: "secret",
  ZABY_PROVISIONING_BASE_URL: "https://genapi.zaby.io/api/v1/provisioning///",
  ZABY_GATEWAY_URL: "https://external-runtime.zaby.io///",
  ZABY_EXTERNAL_APP_ID: "e7b59f1c-ea0d-4b68-85c1-b38d400ea733",
  ZABY_PUBLIC_APP_KEY: "app_e7b59f1c-ea0d-4b68-85c1-b38d400ea733",
  ZABY_EXTERNAL_USER_ID: "hackathon-demo-user",
  ZABY_ROUTE_NAME: "lesson_tutor",
};

describe("getZabyConfig", () => {
  it("declares a Next.js server-only boundary", () => {
    const source = readFileSync(resolve("src/lib/zaby/config.ts"), "utf8");

    expect(source).toMatch(/^import "server-only";$/m);
  });

  it("returns the required configuration with normalized service URLs", () => {
    expect(getZabyConfig(validEnvironment)).toEqual({
      apiKey: "secret",
      provisioningBaseUrl: "https://genapi.zaby.io/api/v1/provisioning",
      gatewayUrl: "https://external-runtime.zaby.io",
      externalAppId: "e7b59f1c-ea0d-4b68-85c1-b38d400ea733",
      publicAppKey: "app_e7b59f1c-ea0d-4b68-85c1-b38d400ea733",
      externalUserId: "hackathon-demo-user",
      routeName: "lesson_tutor",
    });
  });

  it("rejects an environment without an API key", () => {
    const environmentWithoutApiKey = { ...validEnvironment };
    delete environmentWithoutApiKey.ZABY_API_KEY;

    expect(() => getZabyConfig(environmentWithoutApiKey)).toThrow(
      "Missing server configuration: ZABY_API_KEY",
    );
  });

  it("rejects a noncanonical route", () => {
    expect(() =>
      getZabyConfig({ ...validEnvironment, ZABY_ROUTE_NAME: "another_route" }),
    ).toThrow("Unsupported Zaby route");
  });
});
