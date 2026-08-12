"use client";

import { useCallback, useRef, useState } from "react";

import type {
  ExternalChatController,
  ExternalChatMessage,
  ChatImageAttachment,
} from "../aiui/use-external-chat";
import { parseExecutableChatResponse } from "./executable-chat";

const SAFE_ERROR = "Chat request failed";

export function useExecutableChat(): ExternalChatController {
  const [messages, setMessages] = useState<ExternalChatMessage[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeController = useRef<AbortController | null>(null);
  const failedPrompt = useRef<string | null>(null);

  const send = useCallback(async (prompt: string, image?: ChatImageAttachment) => {
    if (activeController.current) throw new Error("A chat request is already active");
    const controller = new AbortController();
    activeController.current = controller;
    failedPrompt.current = null;
    setError(null);
    setIsRunning(true);
    const runId = crypto.randomUUID();
    const turnId = crypto.randomUUID();
    const assistantId = crypto.randomUUID();
    setMessages((current) => [...current,
      message(crypto.randomUUID(), "user", prompt, "completed", runId, turnId),
      message(assistantId, "assistant", "", "pending", runId, turnId),
    ]);

    try {
      const response = await fetch("/api/executable-chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: prompt, ...(image ? { image: { mediaType: image.mediaType, data: image.data } } : {}) }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(SAFE_ERROR);
      const result = parseExecutableChatResponse(await response.json());
      const content = result.deltas.join("") || result.output;
      setMessages((current) => current.map((item) => item.id === assistantId
        ? { ...item, content, status: "completed", isStreaming: false }
        : item));
    } catch {
      if (controller.signal.aborted) {
        setMessages((current) => current.map((item) => item.id === assistantId
          ? { ...item, status: "stopped", isStreaming: false }
          : item));
      } else {
        failedPrompt.current = prompt;
        setError(SAFE_ERROR);
        setMessages((current) => current.map((item) => item.id === assistantId
          ? { ...item, status: "error", isStreaming: false }
          : item));
      }
    } finally {
      if (activeController.current === controller) activeController.current = null;
      setIsRunning(false);
    }
  }, []);

  const stop = useCallback(() => activeController.current?.abort(), []);
  const retry = useCallback(async () => {
    const prompt = failedPrompt.current;
    if (!prompt) return;
    await send(prompt);
  }, [send]);

  return { messages, runs: [], events: [], isRunning, error, send, stop, retry };
}

function message(
  id: string,
  role: "user" | "assistant",
  content: string,
  status: ExternalChatMessage["status"],
  runId: string,
  turnId: string,
): ExternalChatMessage {
  return { id, role, content, status, isStreaming: status === "streaming", runId, turnId };
}
