"use client";

import {
  EventType,
  type AIUIEvent,
} from "@zaby-ai/aiui-core";
import {
  AbstractAgent,
  type RunAgentInput,
} from "@zaby-ai/aiui-react";
import { Observable } from "rxjs";

import { decodeExternalStream } from "./external-stream";

type PreparedRun = {
  prompt: string;
  requestId: string;
  assistantMessageId: string;
};

type ExternalGatewayAgentOptions = {
  fetch: typeof globalThis.fetch;
  threadId: string;
};

const SAFE_ERROR = "Chat request failed";

export class ExternalGatewayAgent extends AbstractAgent {
  private readonly fetchImplementation: typeof globalThis.fetch;
  private preparedRun: PreparedRun | null = null;
  private activeController: AbortController | null = null;

  constructor({ fetch, threadId }: ExternalGatewayAgentOptions) {
    super({ threadId });
    this.fetchImplementation = fetch.bind(globalThis);
  }

  prepareRun(run: PreparedRun): void {
    if (this.isRunning || this.preparedRun) {
      throw new Error("An external gateway run is already active");
    }
    this.preparedRun = run;
  }

  run(input: RunAgentInput): Observable<AIUIEvent> {
    const prepared = this.preparedRun;
    this.preparedRun = null;
    if (!prepared) {
      return new Observable((subscriber) => {
        subscriber.error(new Error("External gateway run was not prepared"));
      });
    }

    return new Observable((subscriber) => {
      const controller = new AbortController();
      this.activeController = controller;
      subscriber.next({
        type: EventType.RUN_STARTED,
        runId: input.runId,
        threadId: input.threadId,
        input: { requestId: prepared.requestId },
      });
      subscriber.next({
        type: EventType.TEXT_MESSAGE_START,
        messageId: prepared.assistantMessageId,
        role: "assistant",
      });

      void this.consumeGatewayRun(input, prepared, controller, {
        next: (event) => subscriber.next(event),
        complete: () => {
          subscriber.complete();
        },
        fail: () => subscriber.error(new Error(SAFE_ERROR)),
      });

      return () => {
        if (this.activeController === controller) this.activeController = null;
        controller.abort();
      };
    });
  }

  override abortRun(): void {
    this.preparedRun = null;
    this.activeController?.abort();
    this.activeController = null;
    super.abortRun();
  }

  private async consumeGatewayRun(
    input: RunAgentInput,
    prepared: PreparedRun,
    controller: AbortController,
    subscriber: {
      next(event: AIUIEvent): void;
      complete(): void;
      fail(): void;
    },
  ): Promise<void> {
    try {
      const response = await this.fetchImplementation("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: prepared.prompt,
          conversationId: input.threadId,
          requestId: prepared.requestId,
        }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) throw new Error(SAFE_ERROR);

      await decodeExternalStream(response.body, {
        onTextDelta: (event) => {
          if (event.requestId !== prepared.requestId || controller.signal.aborted) return;
          subscriber.next({
            type: EventType.TEXT_MESSAGE_CONTENT,
            messageId: prepared.assistantMessageId,
            delta: event.delta,
          });
        },
        onCompleted: (event) => {
          if (event.requestId !== prepared.requestId || controller.signal.aborted) return;
          subscriber.next({
            type: EventType.TEXT_MESSAGE_END,
            messageId: prepared.assistantMessageId,
          });
          subscriber.next({
            type: EventType.RUN_FINISHED,
            runId: input.runId,
            threadId: input.threadId,
            result: event.usage === undefined ? undefined : { usage: event.usage },
          });
          subscriber.complete();
        },
        onError: (event) => {
          if (event.requestId !== prepared.requestId || controller.signal.aborted) return;
          subscriber.next({
            type: EventType.RUN_ERROR,
            runId: input.runId,
            code: "EXTERNAL_CHAT_FAILED",
            message: SAFE_ERROR,
          });
          subscriber.complete();
        },
      }, { signal: controller.signal });

      if (!controller.signal.aborted) subscriber.fail();
    } catch {
      if (!controller.signal.aborted) subscriber.fail();
    }
  }
}
