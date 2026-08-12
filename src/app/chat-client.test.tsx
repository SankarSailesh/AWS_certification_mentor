import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ExternalChatController,
  ExternalChatMessage,
} from "../lib/aiui/use-external-chat";
import { ChatClient } from "./chat-client";

const { useExternalChatMock } = vi.hoisted(() => ({
  useExternalChatMock: vi.fn(),
}));

vi.mock("../lib/aiui/use-external-chat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/aiui/use-external-chat")>();

  return { ...actual, useExternalChat: useExternalChatMock };
});

let controller: ExternalChatController;
const originalScrollIntoView = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollIntoView",
);

beforeEach(() => {
  controller = createController();
  useExternalChatMock.mockReset();
  useExternalChatMock.mockImplementation(() => controller);
});

afterEach(() => {
  cleanup();
  if (originalScrollIntoView) {
    Object.defineProperty(
      HTMLElement.prototype,
      "scrollIntoView",
      originalScrollIntoView,
    );
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
});

describe("ChatClient", () => {
  it("records and inserts a transcript into the editable draft without sending", async () => {
    const start = vi.fn().mockResolvedValue(undefined);
    const stop = vi.fn().mockResolvedValue(new Blob(["audio"]));
    const dispose = vi.fn();
    const transcribe = vi.fn().mockResolvedValue("Hello tutor");

    render(<ChatClient voice={{ createRecorder: () => ({ start, stop, dispose }), transcribe }} />);
    fireEvent.click(screen.getByRole("button", { name: "Mic" }));
    await screen.findByRole("button", { name: "Stop recording" });
    fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));

    expect(await screen.findByRole("textbox", { name: "Message" })).toHaveValue("Hello tutor");
    expect(controller.send).not.toHaveBeenCalled();
  });

  it("reuses the chat surface with an injected controller and title", () => {
    const useController = vi.fn(() => controller);

    render(<ChatClient title="Executable agent chat" useController={useController} />);

    expect(useController).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { name: "Executable agent chat" })).toBeInTheDocument();
  });

  it("exposes labelled conversation and composer regions and blocks empty messages", () => {
    render(<ChatClient />);

    expect(screen.getByRole("log", { name: "Conversation" })).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Chat composer" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Message" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();

    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
      target: { value: "   " },
    });

    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("associates the keyboard instructions with the message field", () => {
    render(<ChatClient />);

    expect(screen.getByRole("textbox", { name: "Message" })).toHaveAccessibleDescription(
      "Enter to send · Shift+Enter for a new line",
    );
  });

  it("sends trimmed text with Enter and leaves Shift+Enter available for a newline", () => {
    render(<ChatClient />);
    const textbox = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" });

    fireEvent.change(textbox, { target: { value: "  Explain fractions  " } });
    fireEvent.keyDown(textbox, { key: "Enter" });

    expect(controller.send).toHaveBeenCalledWith("Explain fractions");
    expect(textbox).toHaveValue("");

    fireEvent.change(textbox, { target: { value: "First line" } });
    const shiftEnter = createEvent.keyDown(textbox, { key: "Enter", shiftKey: true });
    fireEvent(textbox, shiftEnter);

    expect(shiftEnter.defaultPrevented).toBe(false);
    expect(controller.send).toHaveBeenCalledOnce();

    fireEvent.input(textbox, { target: { value: "First line\n" } });
    expect(textbox).toHaveValue("First line\n");
  });

  it("offers Stop while streaming and announces the active response", () => {
    controller = createController({
      isRunning: true,
      messages: [userMessage(), assistantMessage({
        content: "Fractions represent",
        status: "streaming",
        isStreaming: true,
      })],
    });
    render(<ChatClient />);

    expect(screen.getByRole("status")).toHaveTextContent("Assistant is responding");
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(controller.stop).toHaveBeenCalledOnce();
  });

  it("offers Retry after failure and announces the safe error", () => {
    controller = createController({
      error: "Chat request failed",
      messages: [userMessage(), assistantMessage({ status: "error" })],
    });
    render(<ChatClient />);

    expect(screen.getByRole("status")).toHaveTextContent("Error: Chat request failed");
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "assertive");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(controller.retry).toHaveBeenCalledOnce();
  });

  it("renders an empty stopped assistant response as stopped", () => {
    controller = createController({
      messages: [userMessage(), assistantMessage({ status: "stopped" })],
    });
    render(<ChatClient />);

    const assistant = screen.getByRole("article", { name: "Assistant message" });
    expect(assistant).toHaveTextContent("Response stopped.");
    expect(assistant).not.toHaveTextContent("Thinking…");
  });

  it("keeps partial stopped text and announces that the response was stopped", () => {
    controller = createController({
      messages: [userMessage(), assistantMessage({
        content: "A fraction is part of",
        status: "stopped",
      })],
    });
    render(<ChatClient />);

    const assistant = screen.getByRole("article", { name: "Assistant message" });
    expect(assistant).toHaveTextContent("A fraction is part of");
    expect(screen.getByRole("status", { name: "Assistant response status" }))
      .toHaveTextContent("Response stopped.");
  });

  it("renders assistant content through the AIUI React markdown renderer", () => {
    controller = createController({
      messages: [userMessage(), assistantMessage({
        content: "**Equivalent fractions** have the same value.",
        status: "completed",
      })],
    });
    render(<ChatClient />);

    expect(screen.getByRole("strong")).toHaveTextContent("Equivalent fractions");
  });

  it("blocks model-controlled markdown images without breaking safe links", () => {
    controller = createController({
      messages: [userMessage(), assistantMessage({
        content: [
          "![Tracking pixel](https://attacker.example/pixel?thread=secret)",
          "![Embedded payload](data:image/svg+xml;base64,PHN2Zy8+)",
          "![Script payload](javascript:alert(1))",
          "![Local file](file:///etc/passwd)",
          '<img src="https://attacker.example/raw" alt="Raw tracking pixel">',
          "[Safe documentation](https://example.com/docs)",
        ].join("\n\n"),
        status: "completed",
      })],
    });
    const { container } = render(<ChatClient />);

    expect(container.querySelector(
      "img, picture, source, iframe, object, embed, video, audio",
    )).toBeNull();
    expect(screen.getByRole("note", { name: "Image omitted: Tracking pixel" }))
      .toBeInTheDocument();
    expect(screen.getByRole("note", { name: "Image omitted: Embedded payload" }))
      .toBeInTheDocument();
    expect(screen.getByRole("note", { name: "Image omitted: Script payload" }))
      .toBeInTheDocument();
    expect(screen.getByRole("note", { name: "Image omitted: Local file" }))
      .toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Safe documentation" }))
      .toHaveAttribute("href", "https://example.com/docs");
  });

  it("renders an empty completed assistant response as terminal", () => {
    controller = createController({
      messages: [userMessage(), assistantMessage({ status: "completed" })],
    });
    render(<ChatClient />);

    const assistant = screen.getByRole("article", { name: "Assistant message" });
    expect(assistant).toHaveTextContent("No response content.");
    expect(assistant).not.toHaveTextContent("Thinking…");
  });

  it("restores the exact submitted draft when send rejects", async () => {
    const sending = deferred<void>();
    controller = createController({ send: vi.fn(() => sending.promise) });
    render(<ChatClient />);
    const textbox = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" });

    fireEvent.change(textbox, { target: { value: "  Keep my spacing  " } });
    fireEvent.keyDown(textbox, { key: "Enter" });
    expect(textbox).toHaveValue("");

    await act(async () => sending.reject(new Error("send rejected")));

    expect(textbox).toHaveValue("  Keep my spacing  ");
  });

  it("does not overwrite a newer draft when an earlier send rejects", async () => {
    const sending = deferred<void>();
    controller = createController({ send: vi.fn(() => sending.promise) });
    render(<ChatClient />);
    const textbox = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" });

    fireEvent.change(textbox, { target: { value: "First draft" } });
    fireEvent.keyDown(textbox, { key: "Enter" });
    fireEvent.change(textbox, { target: { value: "Newer draft" } });

    await act(async () => sending.reject(new Error("send rejected")));

    expect(textbox).toHaveValue("Newer draft");
  });

  it("scrolls an active answer into view without taking focus from the composer", () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });
    const { rerender } = render(<ChatClient />);
    const textbox = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" });

    textbox.focus();
    fireEvent.change(textbox, { target: { value: "Explain fractions" } });
    fireEvent.keyDown(textbox, { key: "Enter" });

    controller = createController({
      isRunning: true,
      messages: [userMessage(), assistantMessage({
        content: "A fraction describes part of a whole.",
        status: "streaming",
        isStreaming: true,
      })],
    });
    rerender(<ChatClient />);

    expect(scrollIntoView).toHaveBeenCalled();
    expect(textbox).toHaveFocus();

    controller = createController({
      messages: [userMessage(), assistantMessage({
        content: "A fraction describes part of a whole.",
        status: "completed",
      })],
    });
    rerender(<ChatClient />);
    fireEvent.change(textbox, { target: { value: "Give me an example" } });

    expect(textbox).toBeEnabled();
    expect(textbox).toHaveFocus();
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
  });
});

function createController(
  overrides: Partial<ExternalChatController> = {},
): ExternalChatController {
  return {
    messages: [],
    runs: [],
    events: [],
    isRunning: false,
    error: null,
    send: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn(),
    retry: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function userMessage(
  overrides: Partial<ExternalChatMessage> = {},
): ExternalChatMessage {
  return {
    id: "user-message-1",
    role: "user",
    content: "Explain fractions",
    status: "completed",
    isStreaming: false,
    runId: "run-1",
    turnId: "turn-1",
    ...overrides,
  };
}

function assistantMessage(
  overrides: Partial<ExternalChatMessage> = {},
): ExternalChatMessage {
  return {
    id: "assistant-message-1",
    role: "assistant",
    content: "",
    status: "pending",
    isStreaming: false,
    runId: "run-1",
    turnId: "turn-1",
    ...overrides,
  };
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
