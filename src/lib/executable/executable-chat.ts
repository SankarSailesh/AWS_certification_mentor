export type ExecutableRunResult = {
  output: string;
  deltas: string[];
};

export function parseExecutableRun(value: unknown): ExecutableRunResult {
  if (!isRecord(value) || value.status !== "completed" || typeof value.output !== "string") {
    throw new Error("Executable agent failed");
  }

  const deltas = Array.isArray(value.events)
    ? value.events.flatMap((event) => {
      if (!isRecord(event) || event.type !== "message.delta" || !isRecord(event.payload)) return [];
      return typeof event.payload.delta === "string" ? [event.payload.delta] : [];
    })
    : [];

  return { output: value.output, deltas };
}

export function parseExecutableChatResponse(value: unknown): ExecutableRunResult {
  if (!isRecord(value) || typeof value.output !== "string" || !Array.isArray(value.deltas) ||
    value.deltas.some((delta) => typeof delta !== "string")) {
    throw new Error("Executable agent failed");
  }
  return { output: value.output, deltas: value.deltas as string[] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
