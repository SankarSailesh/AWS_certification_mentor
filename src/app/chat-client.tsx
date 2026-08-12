"use client";

import {
  SmartMarkdown,
  type SmartMarkdownProps,
} from "@zaby-ai/aiui-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";

import {
  useExternalChat,
  type ExternalChatController,
  type ExternalChatMessage,
  type ChatImageAttachment,
} from "../lib/aiui/use-external-chat";
import { createAudioRecorder, type AudioRecorder } from "../lib/stt/audio-recorder";
import { transcribeAudio } from "../lib/stt/transcribe-audio";

const SAFE_MARKDOWN_COMPONENTS: NonNullable<SmartMarkdownProps["components"]> = {
  img: ({ alt }) => {
    const description = alt?.trim();
    const label = description ? `Image omitted: ${description}` : "Image omitted";

    return (
      <span className="message-image-fallback" role="note" aria-label={label}>
        [{label}]
      </span>
    );
  },
};

type ChatClientProps = {
  title?: string;
  useController?: () => ExternalChatController;
  voice?: { createRecorder(): AudioRecorder; transcribe(blob: Blob): Promise<string> };
  allowImages?: boolean;
};

export function ChatClient({
  title = "AIUI chat",
  useController = useExternalChat,
  voice,
  allowImages = false,
}: ChatClientProps = {}) {
  const chat = useController();

  return (
    <div className="chat-surface">
      <header className="chat-header">
        <h1>{title}</h1>
        <ConnectionStatus isRunning={chat.isRunning} error={chat.error} />
      </header>
      <MessageTimeline messages={chat.messages} isRunning={chat.isRunning} />
      <ChatComposer
        isRunning={chat.isRunning}
        canRetry={chat.error !== null}
        onSend={chat.send}
        onStop={chat.stop}
        onRetry={chat.retry}
        voice={voice ?? { createRecorder: createAudioRecorder, transcribe: transcribeAudio }}
        allowImages={allowImages}
      />
    </div>
  );
}

type ConnectionStatusProps = {
  isRunning: boolean;
  error: string | null;
};

function ConnectionStatus({ isRunning, error }: ConnectionStatusProps) {
  const message = error
    ? `Error: ${error}`
    : isRunning
      ? "Assistant is responding"
      : "Ready";

  return (
    <div
      className={`connection-status${error ? " connection-status-error" : ""}`}
      role="status"
      aria-live={error ? "assertive" : "polite"}
      aria-atomic="true"
    >
      <span className="status-dot" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

type MessageTimelineProps = {
  messages: ExternalChatMessage[];
  isRunning: boolean;
};

function MessageTimeline({ messages, isRunning }: MessageTimelineProps) {
  const activeMessage = messages.findLast((message) =>
    message.role === "assistant" &&
    (message.status === "pending" || message.status === "streaming")
  );
  const activeMessageRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    const element = activeMessageRef.current;
    if (element && typeof element.scrollIntoView === "function") {
      element.scrollIntoView({ block: "nearest" });
    }
  }, [activeMessage?.content, activeMessage?.id]);

  return (
    <ol
      className="message-timeline"
      role="log"
      aria-label="Conversation"
      aria-live="polite"
      aria-relevant="additions text"
      aria-busy={isRunning}
    >
      {messages.length === 0 ? (
        <li className="empty-conversation">Start a conversation.</li>
      ) : messages.map((message) => (
        <MessageBubble
          key={message.id}
          message={message}
          ref={message.id === activeMessage?.id ? activeMessageRef : undefined}
        />
      ))}
    </ol>
  );
}

type MessageBubbleProps = {
  message: ExternalChatMessage;
  ref?: React.Ref<HTMLLIElement>;
};

function MessageBubble({ message, ref }: MessageBubbleProps) {
  const author = message.role === "user" ? "You" : "Assistant";
  const hasContent = message.content.length > 0;

  return (
    <li className={`message-row message-row-${message.role}`} ref={ref}>
      <article
        className={`message-bubble message-bubble-${message.role}`}
        aria-label={`${author} message`}
      >
        <span className="message-author" aria-hidden="true">{author}</span>
        {hasContent ? (
          <div className="message-content">
            <SmartMarkdown
              source={message.role}
              components={SAFE_MARKDOWN_COMPONENTS}
            >
              {message.content}
            </SmartMarkdown>
          </div>
        ) : <p>{emptyMessageContent(message.status)}</p>}
        {hasContent && message.status === "stopped" ? (
          <p
            className="message-terminal-status"
            role="status"
            aria-label="Assistant response status"
          >
            Response stopped.
          </p>
        ) : null}
      </article>
    </li>
  );
}

function emptyMessageContent(status: ExternalChatMessage["status"]) {
  if (status === "completed") return "No response content.";
  if (status === "stopped") return "Response stopped.";
  if (status === "error") return "Response failed.";
  return "Thinking…";
}

type ChatComposerProps = {
  isRunning: boolean;
  canRetry: boolean;
  onSend(message: string, image?: ChatImageAttachment): Promise<void>;
  onStop(): void;
  onRetry(): Promise<void>;
  voice: { createRecorder(): AudioRecorder; transcribe(blob: Blob): Promise<string> };
  allowImages: boolean;
};

function ChatComposer({
  isRunning,
  canRetry,
  onSend,
  onStop,
  onRetry,
  voice,
  allowImages,
}: ChatComposerProps) {
  const [draft, setDraft] = useState("");
  const draftRevision = useRef(0);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const [voiceState, setVoiceState] = useState<"idle" | "recording" | "transcribing">("idle");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [image, setImage] = useState<ChatImageAttachment | undefined>();
  const [imageError, setImageError] = useState<string | null>(null);
  const canSend = !isRunning && (draft.trim().length > 0 || Boolean(image));

  useEffect(() => () => recorderRef.current?.dispose(), []);

  async function toggleRecording() {
    setVoiceError(null);
    if (voiceState === "recording") {
      const recorder = recorderRef.current;
      if (!recorder) return;
      setVoiceState("transcribing");
      try {
        const transcript = await voice.transcribe(await recorder.stop());
        draftRevision.current += 1;
        setDraft((current) => current.trim() ? `${current.trimEnd()} ${transcript}` : transcript);
      } catch (error) {
        setVoiceError(error instanceof Error ? error.message : "Unable to transcribe the recording.");
      } finally {
        recorderRef.current = null;
        setVoiceState("idle");
      }
      return;
    }
    const recorder = voice.createRecorder();
    recorderRef.current = recorder;
    try {
      await recorder.start();
      setVoiceState("recording");
    } catch (error) {
      recorder.dispose();
      recorderRef.current = null;
      setVoiceError(error instanceof Error ? error.message : "Microphone access failed.");
    }
  }

  async function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setImageError(null);
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setImageError("Choose a PNG, JPEG, or WebP image up to 10 MB.");
      return;
    }
    setImage({ name: file.name, mediaType: file.type as ChatImageAttachment["mediaType"], data: arrayBufferToBase64(await file.arrayBuffer()) });
  }

  function submitMessage() {
    if (!canSend) return;

    const submittedDraft = draft;
    const submittedRevision = draftRevision.current;
    const message = submittedDraft.trim();
    const submittedImage = image;
    setDraft("");
    setImage(undefined);
    const sending = submittedImage ? onSend(message, submittedImage) : onSend(message);
    void sending.catch(() => {
      if (draftRevision.current === submittedRevision) {
        setDraft(submittedDraft);
        setImage(submittedImage);
      }
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitMessage();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;

    event.preventDefault();
    submitMessage();
  }

  return (
    <form className="chat-composer" aria-label="Chat composer" onSubmit={handleSubmit}>
      <label className="sr-only" htmlFor="chat-message">Message</label>
      <textarea
        id="chat-message"
        name="message"
        rows={2}
        value={draft}
        aria-describedby="chat-composer-hint"
        onChange={(event) => {
          draftRevision.current += 1;
          setDraft(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        placeholder="Message the assistant"
      />
      <div className="composer-footer">
        <p className="composer-hint" id="chat-composer-hint">
          {imageError ?? voiceError ?? (image ? `Attached: ${image.name}` : voiceState === "recording" ? "Recording…" : voiceState === "transcribing" ? "Transcribing…" : "Enter to send · Shift+Enter for a new line")}
        </p>
        <div className="composer-actions">
          {allowImages ? <label className="button button-secondary">
            {image ? "Replace image" : "Image"}
            <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void selectImage(event)} disabled={isRunning} />
          </label> : null}
          {image ? <button className="button button-secondary" type="button" onClick={() => setImage(undefined)}>Remove image</button> : null}
          <button
            className={`button button-secondary${voiceState === "recording" ? " button-stop" : ""}`}
            type="button"
            onClick={() => void toggleRecording()}
            disabled={voiceState === "transcribing" || isRunning}
            aria-label={voiceState === "recording" ? "Stop recording" : "Mic"}
          >
            {voiceState === "recording" ? "Stop mic" : voiceState === "transcribing" ? "Transcribing" : "Mic"}
          </button>
          {canRetry ? (
            <button
              className="button button-secondary"
              type="button"
              onClick={() => void onRetry().catch(() => undefined)}
            >
              Retry
            </button>
          ) : null}
          {isRunning ? (
            <button className="button button-stop" type="button" onClick={onStop}>
              Stop
            </button>
          ) : (
            <button className="button button-primary" type="submit" disabled={!canSend}>
              Send
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}
