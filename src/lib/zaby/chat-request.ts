export type ChatRequest = {
  message: string;
  conversationId: string;
  requestId: string;
};

const MAX_MESSAGE_LENGTH = 8_000;
const MAX_IDENTIFIER_LENGTH = 512;
const ALLOWED_FIELDS = new Set(["message", "conversationId", "requestId"]);

export function parseChatRequest(value: unknown): ChatRequest {
  if (!isRecord(value) || Object.keys(value).some((key) => !ALLOWED_FIELDS.has(key))) {
    throw new Error("Invalid chat request");
  }

  const message = normalized(value.message, MAX_MESSAGE_LENGTH);
  const conversationId = normalized(value.conversationId, MAX_IDENTIFIER_LENGTH);
  const requestId = normalized(value.requestId, MAX_IDENTIFIER_LENGTH);

  if (!message || !conversationId || !requestId) {
    throw new Error("Invalid chat request");
  }

  return { message, conversationId, requestId };
}

function normalized(value: unknown, maximumLength: number): string | null {
  if (typeof value !== "string") return null;

  const trimmed = value.trim();
  return trimmed && trimmed.length <= maximumLength ? trimmed : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
