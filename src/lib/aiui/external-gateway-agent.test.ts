import { AbstractAgent } from "@zaby-ai/aiui-react";
import { describe, expect, it } from "vitest";

import { ExternalGatewayAgent } from "./external-gateway-agent";

describe("ExternalGatewayAgent", () => {
  it("projects gateway deltas into the installed AIUI React agent message store", async () => {
    const fetch: typeof globalThis.fetch = async () => new Response(
      sse("text_delta", { requestId: "request-1", delta: "Equivalent " }) +
        sse("text_delta", { requestId: "request-1", delta: "fractions" }) +
        sse("completed", { requestId: "request-1" }),
      { headers: { "content-type": "text/event-stream" } },
    );
    const agent = new ExternalGatewayAgent({
      fetch,
      threadId: "conversation-1",
    });
    agent.addMessage({
      id: "user-message-1",
      role: "user",
      content: "Explain fractions",
    });
    agent.prepareRun({
      prompt: "Explain fractions",
      requestId: "request-1",
      assistantMessageId: "assistant-message-1",
    });

    await agent.runAgent({ runId: "run-1" });

    expect(agent).toBeInstanceOf(AbstractAgent);
    expect(agent.messages$.getValue()).toEqual([
      {
        id: "user-message-1",
        role: "user",
        content: "Explain fractions",
      },
      {
        id: "assistant-message-1",
        role: "assistant",
        content: "Equivalent fractions",
        name: undefined,
      },
    ]);
  });
});

function sse(event: string, data: Record<string, unknown>): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}
