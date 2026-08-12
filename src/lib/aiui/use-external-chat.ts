"use client";

import {
  AIUI_PROTOCOL_VERSION,
  EventType,
  type AIUIEvent,
  type AiuiEventEnvelope,
  type RunErrorEvent,
  type RunFinishedEvent,
  type RunIdentity,
  type RunStartedEvent,
  type RunStatus,
  type TextMessageContentEvent,
  type TextMessageEndEvent,
  type TextMessageStartEvent,
} from "@zaby-ai/aiui-core";
import {
  ThreadStore,
  type Message as AiuiReactStoreMessage,
  type UIMessage as AiuiReactMessage,
} from "@zaby-ai/aiui-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";

import { ExternalGatewayAgent } from "./external-gateway-agent";

type ExternalChatEventPayload =
  | RunStartedEvent
  | TextMessageStartEvent
  | TextMessageContentEvent
  | TextMessageEndEvent
  | RunFinishedEvent
  | RunErrorEvent;

export type ExternalChatEvent = AiuiEventEnvelope<ExternalChatEventPayload>;

export type ExternalChatRunIdentity = Pick<
  RunIdentity,
  "threadId" | "turnId" | "runId" | "requestId"
>;

export type ExternalChatRun = {
  identity: ExternalChatRunIdentity;
  status: Extract<RunStatus, "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED">;
  userMessageId: string;
  assistantMessageId: string;
  eventIds: string[];
  usage?: Record<string, unknown>;
};

export type ExternalChatMessage = Pick<AiuiReactMessage, "id"> & {
  role: Extract<AiuiReactMessage["role"], "user" | "assistant">;
  content: string;
  status: "pending" | "streaming" | "completed" | "stopped" | "error";
  isStreaming: boolean;
  runId: string;
  turnId: string;
};

export type ExternalChatController = {
  messages: ExternalChatMessage[];
  runs: ExternalChatRun[];
  events: ExternalChatEvent[];
  isRunning: boolean;
  error: string | null;
  send(message: string, image?: ChatImageAttachment): Promise<void>;
  stop(): void;
  retry(): Promise<void>;
};

export type ChatImageAttachment = {
  name: string;
  mediaType: "image/png" | "image/jpeg" | "image/webp";
  data: string;
};

export type ExternalChatIdKind =
  | "conversation"
  | "request"
  | "run"
  | "turn"
  | "user"
  | "assistant";

export type ExternalChatDependencies = {
  fetch?: typeof globalThis.fetch;
  createId?: (kind: ExternalChatIdKind) => string;
};

type ActiveRun = {
  identity: ExternalChatRunIdentity;
  userMessageId: string;
  assistantMessageId: string;
  prompt: string;
  eventIds: string[];
  eventOrdinal: number;
  allocateSequence(): number;
  terminal: boolean;
  stopped: boolean;
};

type FailedRun = Pick<
  ActiveRun,
  "userMessageId" | "assistantMessageId" | "prompt"
> & { turnId: string };

const EXTERNAL_GATEWAY_TENANT = "external-gateway";
const SAFE_ERROR = "Chat request failed";

export function useExternalChat(
  dependencies: ExternalChatDependencies = {},
): ExternalChatController {
  const [fetchImplementation] = useState(() => dependencies.fetch ?? globalThis.fetch);
  const [createId] = useState(() => dependencies.createId ?? defaultIdFactory);
  const [conversationId] = useState(() => createId("conversation"));
  const [agent] = useState(() => new ExternalGatewayAgent({
    fetch: fetchImplementation,
    threadId: conversationId,
  }));
  const [threadStore] = useState(() => new ThreadStore(conversationId));
  const [messageState, setMessageState] = useState<ExternalChatMessage[]>([]);
  const [runs, setRuns] = useState<ExternalChatRun[]>([]);
  const [events, setEvents] = useState<ExternalChatEvent[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRunRef = useRef<ActiveRun | null>(null);
  const failedRunRef = useRef<FailedRun | null>(null);
  const threadSequenceRef = useRef(0);

  const subscribeToMessages = useCallback((listener: () => void) => {
    const subscription = agent.messages$.subscribe(() => listener());
    return () => subscription.unsubscribe();
  }, [agent]);
  const getRuntimeMessages = useCallback(
    () => agent.messages$.getValue(),
    [agent],
  );
  const runtimeMessages = useSyncExternalStore(
    subscribeToMessages,
    getRuntimeMessages,
    getRuntimeMessages,
  );
  const messages = useMemo(
    () => projectRuntimeMessages(messageState, runtimeMessages),
    [messageState, runtimeMessages],
  );

  const run = useCallback(async (prompt: string, retrying?: FailedRun): Promise<void> => {
    if (activeRunRef.current) throw new Error("A chat request is already active");

    const requestId = createId("request");
    const active: ActiveRun = {
      identity: {
        threadId: conversationId,
        turnId: retrying?.turnId ?? createId("turn"),
        runId: createId("run"),
        requestId,
      },
      userMessageId: retrying?.userMessageId ?? createId("user"),
      assistantMessageId: retrying?.assistantMessageId ?? createId("assistant"),
      prompt,
      eventIds: [],
      eventOrdinal: 0,
      allocateSequence: () => {
        threadSequenceRef.current += 1;
        return threadSequenceRef.current;
      },
      terminal: false,
      stopped: false,
    };

    const startedEvents = createCanonicalEvents(active, [
      {
        type: EventType.RUN_STARTED,
        runId: active.identity.runId,
        threadId: active.identity.threadId,
        input: {
          requestId,
          turnId: active.identity.turnId,
          userMessageId: active.userMessageId,
        },
      },
      {
        type: EventType.TEXT_MESSAGE_START,
        messageId: active.assistantMessageId,
        role: "assistant",
      },
    ]);
    applyToThreadStore(threadStore, startedEvents);

    activeRunRef.current = active;
    failedRunRef.current = null;
    setError(null);
    setIsRunning(true);
    setEvents((current) => [...current, ...startedEvents]);
    setRuns((current) => [...current, snapshotRun(active, "RUNNING")]);

    if (retrying) {
      agent.setMessages(agent.messages.map((message) =>
        message.id === active.assistantMessageId
          ? { ...message, content: "" }
          : message
      ));
      setMessageState((current) => current.map((message) => {
        if (message.id === active.userMessageId) {
          return {
            ...message,
            runId: active.identity.runId,
            turnId: active.identity.turnId,
          };
        }
        if (message.id === active.assistantMessageId) {
          return {
            ...message,
            content: "",
            status: "pending",
            isStreaming: false,
            runId: active.identity.runId,
            turnId: active.identity.turnId,
          };
        }
        return message;
      }));
    } else {
      agent.addMessage({
        id: active.userMessageId,
        role: "user",
        content: prompt,
      });
      setMessageState((current) => [
        ...current,
        {
          id: active.userMessageId,
          role: "user",
          content: prompt,
          status: "completed",
          isStreaming: false,
          runId: active.identity.runId,
          turnId: active.identity.turnId,
        },
        {
          id: active.assistantMessageId,
          role: "assistant",
          content: "",
          status: "pending",
          isStreaming: false,
          runId: active.identity.runId,
          turnId: active.identity.turnId,
        },
      ]);
    }

    agent.prepareRun({
      prompt,
      requestId,
      assistantMessageId: active.assistantMessageId,
    });

    try {
      await agent.runAgent({ runId: active.identity.runId }, {
        onEvent: (event) => {
          if (activeRunRef.current !== active || active.terminal || active.stopped) return;
          handleRuntimeEvent(
            event,
            active,
            threadStore,
            activeRunRef,
            failedRunRef,
            setMessageState,
            setRuns,
            setEvents,
            setIsRunning,
            setError,
          );
        },
      });

      if (!active.terminal && !active.stopped && activeRunRef.current === active) {
        finishFailed(
          active,
          threadStore,
          activeRunRef,
          failedRunRef,
          setMessageState,
          setRuns,
          setEvents,
          setIsRunning,
          setError,
        );
      }
    } catch {
      if (!active.terminal && !active.stopped && activeRunRef.current === active) {
        finishFailed(
          active,
          threadStore,
          activeRunRef,
          failedRunRef,
          setMessageState,
          setRuns,
          setEvents,
          setIsRunning,
          setError,
        );
      }
    }
  }, [agent, conversationId, createId, threadStore]);

  const send = useCallback(async (message: string): Promise<void> => {
    const prompt = message.trim();
    if (!prompt) throw new Error("Message is required");
    await run(prompt);
  }, [run]);

  const stop = useCallback((): void => {
    const active = activeRunRef.current;
    if (!active || active.terminal) return;

    active.stopped = true;
    active.terminal = true;
    activeRunRef.current = null;
    failedRunRef.current = null;
    recordEvents(active, threadStore, [{
      type: EventType.RUN_ERROR,
      runId: active.identity.runId,
      code: "CANCELLED",
      message: "Chat request stopped",
    }], setEvents, setRuns);
    updateRun(setRuns, active, { status: "CANCELLED" });
    updateMessage(setMessageState, active.assistantMessageId, () => ({
      status: "stopped",
      isStreaming: false,
    }));
    setIsRunning(false);
    setError(null);
    agent.abortRun();
  }, [agent, threadStore]);

  const retry = useCallback(async (): Promise<void> => {
    if (activeRunRef.current) throw new Error("A chat request is already active");

    const failed = failedRunRef.current;
    if (!failed) throw new Error("There is no failed chat request to retry");
    await run(failed.prompt, failed);
  }, [run]);

  useEffect(() => () => {
    const active = activeRunRef.current;
    if (!active) return;

    active.stopped = true;
    active.terminal = true;
    activeRunRef.current = null;
    agent.abortRun();
  }, [agent]);

  return { messages, runs, events, isRunning, error, send, stop, retry };
}

function handleRuntimeEvent(
  event: AIUIEvent,
  active: ActiveRun,
  threadStore: ThreadStore,
  activeRunRef: MutableRefObject<ActiveRun | null>,
  failedRunRef: MutableRefObject<FailedRun | null>,
  setMessages: Dispatch<SetStateAction<ExternalChatMessage[]>>,
  setRuns: Dispatch<SetStateAction<ExternalChatRun[]>>,
  setEvents: Dispatch<SetStateAction<ExternalChatEvent[]>>,
  setIsRunning: Dispatch<SetStateAction<boolean>>,
  setError: Dispatch<SetStateAction<string | null>>,
): void {
  if (
    event.type === EventType.TEXT_MESSAGE_CONTENT &&
    event.messageId === active.assistantMessageId
  ) {
    recordEvents(active, threadStore, [{
      type: EventType.TEXT_MESSAGE_CONTENT,
      messageId: active.assistantMessageId,
      delta: event.delta,
    }], setEvents, setRuns);
    updateMessage(setMessages, active.assistantMessageId, () => ({
      status: "streaming",
      isStreaming: true,
    }));
    return;
  }

  if (event.type === EventType.RUN_FINISHED && event.runId === active.identity.runId) {
    finishCompleted(
      active,
      usageFromResult(event.result),
      threadStore,
      activeRunRef,
      failedRunRef,
      setMessages,
      setRuns,
      setEvents,
      setIsRunning,
      setError,
    );
    return;
  }

  if (event.type === EventType.RUN_ERROR && event.runId === active.identity.runId) {
    finishFailed(
      active,
      threadStore,
      activeRunRef,
      failedRunRef,
      setMessages,
      setRuns,
      setEvents,
      setIsRunning,
      setError,
    );
  }
}

function finishCompleted(
  active: ActiveRun,
  usage: Record<string, unknown> | undefined,
  threadStore: ThreadStore,
  activeRunRef: MutableRefObject<ActiveRun | null>,
  failedRunRef: MutableRefObject<FailedRun | null>,
  setMessages: Dispatch<SetStateAction<ExternalChatMessage[]>>,
  setRuns: Dispatch<SetStateAction<ExternalChatRun[]>>,
  setEvents: Dispatch<SetStateAction<ExternalChatEvent[]>>,
  setIsRunning: Dispatch<SetStateAction<boolean>>,
  setError: Dispatch<SetStateAction<string | null>>,
): void {
  active.terminal = true;
  activeRunRef.current = null;
  failedRunRef.current = null;
  recordEvents(active, threadStore, [
    {
      type: EventType.TEXT_MESSAGE_END,
      messageId: active.assistantMessageId,
    },
    {
      type: EventType.RUN_FINISHED,
      runId: active.identity.runId,
      threadId: active.identity.threadId,
      result: usage === undefined ? undefined : { usage },
    },
  ], setEvents, setRuns);
  updateRun(setRuns, active, {
    status: "COMPLETED",
    ...(usage === undefined ? {} : { usage }),
  });
  updateMessage(setMessages, active.assistantMessageId, () => ({
    status: "completed",
    isStreaming: false,
  }));
  setIsRunning(false);
  setError(null);
}

function finishFailed(
  active: ActiveRun,
  threadStore: ThreadStore,
  activeRunRef: MutableRefObject<ActiveRun | null>,
  failedRunRef: MutableRefObject<FailedRun | null>,
  setMessages: Dispatch<SetStateAction<ExternalChatMessage[]>>,
  setRuns: Dispatch<SetStateAction<ExternalChatRun[]>>,
  setEvents: Dispatch<SetStateAction<ExternalChatEvent[]>>,
  setIsRunning: Dispatch<SetStateAction<boolean>>,
  setError: Dispatch<SetStateAction<string | null>>,
): void {
  active.terminal = true;
  activeRunRef.current = null;
  failedRunRef.current = {
    userMessageId: active.userMessageId,
    assistantMessageId: active.assistantMessageId,
    prompt: active.prompt,
    turnId: active.identity.turnId,
  };
  recordEvents(active, threadStore, [{
    type: EventType.RUN_ERROR,
    runId: active.identity.runId,
    code: "EXTERNAL_CHAT_FAILED",
    message: SAFE_ERROR,
  }], setEvents, setRuns);
  updateRun(setRuns, active, { status: "FAILED" });
  updateMessage(setMessages, active.assistantMessageId, () => ({
    status: "error",
    isStreaming: false,
  }));
  setIsRunning(false);
  setError(SAFE_ERROR);
}

function createCanonicalEvents(
  active: ActiveRun,
  payloads: ExternalChatEventPayload[],
): ExternalChatEvent[] {
  return payloads.map((payload) => {
    active.eventOrdinal += 1;
    const eventId = `${active.identity.requestId}:event:${active.eventOrdinal}`;
    active.eventIds.push(eventId);

    return {
      eventId,
      sequence: active.allocateSequence(),
      protocolVersion: AIUI_PROTOCOL_VERSION,
      timestamp: Date.now(),
      tenantId: EXTERNAL_GATEWAY_TENANT,
      threadId: active.identity.threadId,
      runId: active.identity.runId,
      turnId: active.identity.turnId,
      ...(isTextMessagePayload(payload) ? { itemId: active.assistantMessageId } : {}),
      payload,
    };
  });
}

function recordEvents(
  active: ActiveRun,
  threadStore: ThreadStore,
  payloads: ExternalChatEventPayload[],
  setEvents: Dispatch<SetStateAction<ExternalChatEvent[]>>,
  setRuns: Dispatch<SetStateAction<ExternalChatRun[]>>,
): void {
  const nextEvents = createCanonicalEvents(active, payloads);
  applyToThreadStore(threadStore, nextEvents);
  setEvents((current) => [...current, ...nextEvents]);
  updateRun(setRuns, active, { eventIds: [...active.eventIds] });
}

function applyToThreadStore(
  threadStore: ThreadStore,
  events: ExternalChatEvent[],
): void {
  for (const event of events) {
    if (threadStore.applyEvent(event) !== "applied") {
      throw new Error("AIUI thread event sequence was rejected");
    }
  }
}

function projectRuntimeMessages(
  messageState: ExternalChatMessage[],
  runtimeMessages: AiuiReactStoreMessage[],
): ExternalChatMessage[] {
  const runtimeById = new Map(runtimeMessages.map((message) => [message.id, message]));
  return messageState.map((message) => ({
    ...message,
    content: runtimeById.get(message.id)?.content ?? message.content,
  }));
}

function snapshotRun(
  active: ActiveRun,
  status: ExternalChatRun["status"],
): ExternalChatRun {
  return {
    identity: active.identity,
    status,
    userMessageId: active.userMessageId,
    assistantMessageId: active.assistantMessageId,
    eventIds: [...active.eventIds],
  };
}

function updateRun(
  setRuns: Dispatch<SetStateAction<ExternalChatRun[]>>,
  active: ActiveRun,
  update: Partial<ExternalChatRun>,
): void {
  setRuns((current) => current.map((run) =>
    run.identity.runId === active.identity.runId ? { ...run, ...update } : run
  ));
}

function updateMessage(
  setMessages: Dispatch<SetStateAction<ExternalChatMessage[]>>,
  id: string,
  update: (message: ExternalChatMessage) => Partial<ExternalChatMessage>,
): void {
  setMessages((current) => current.map((message) =>
    message.id === id ? { ...message, ...update(message) } : message
  ));
}

function usageFromResult(result: unknown): Record<string, unknown> | undefined {
  if (!isRecord(result) || !isRecord(result.usage)) return undefined;
  return result.usage;
}

function defaultIdFactory(): string {
  return crypto.randomUUID();
}

function isTextMessagePayload(payload: ExternalChatEventPayload): boolean {
  return payload.type === EventType.TEXT_MESSAGE_START ||
    payload.type === EventType.TEXT_MESSAGE_CONTENT ||
    payload.type === EventType.TEXT_MESSAGE_END;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
