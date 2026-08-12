import "server-only";

export type ZabyConfig = {
  apiKey: string;
  provisioningBaseUrl: string;
  gatewayUrl: string;
  externalAppId: string;
  publicAppKey: string;
  externalUserId: string;
  routeName: "lesson_tutor";
};

function requiredValue(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];

  if (!value) {
    throw new Error(`Missing server configuration: ${name}`);
  }

  return value;
}

function withoutTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

export function getZabyConfig(env: NodeJS.ProcessEnv = process.env): ZabyConfig {
  const routeName = requiredValue(env, "ZABY_ROUTE_NAME");

  if (routeName !== "lesson_tutor") {
    throw new Error("Unsupported Zaby route");
  }

  return {
    apiKey: requiredValue(env, "ZABY_API_KEY"),
    provisioningBaseUrl: withoutTrailingSlashes(
      requiredValue(env, "ZABY_PROVISIONING_BASE_URL"),
    ),
    gatewayUrl: withoutTrailingSlashes(requiredValue(env, "ZABY_GATEWAY_URL")),
    externalAppId: requiredValue(env, "ZABY_EXTERNAL_APP_ID"),
    publicAppKey: requiredValue(env, "ZABY_PUBLIC_APP_KEY"),
    externalUserId: requiredValue(env, "ZABY_EXTERNAL_USER_ID"),
    routeName,
  };
}
