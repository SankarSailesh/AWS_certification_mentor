# AIUI External Chat Reference App

Date: 2026-08-12
Status: Approved for implementation

## Objective

Create a small, independent Next.js application that demonstrates a production-shaped chat path from a browser, through a same-origin Next.js backend, to a Zaby External App route on the Cloudflare gateway.

The reference app proves one focused workflow: a user sends a message to the `lesson_tutor` route and receives a streamed AIUI response. It intentionally excludes authentication, lesson selection, MCP tools, voice input, and the additional practice modes.

## Architecture

The application uses Next.js App Router, TypeScript, Bun, Tailwind CSS, `@zaby-ai/aiui-core`, and `@zaby-ai/aiui-react`.

```text
Browser chat UI
    -> POST /api/chat (same-origin)
    -> Zaby provisioning API (mint or rotate server-channel runtime token)
    -> Cloudflare External App /routes/lesson_tutor/run/aiui
    -> streamed AIUI events
    -> Next.js response proxy
    -> AIUI React chat state and renderer
```

The browser never receives the Zaby provisioning API key or customer runtime token. The Next.js server owns both token acquisition and gateway invocation. This removes browser CORS from the chat path and provides one backend boundary for authorization, rate limiting, and logging in future integrations.

## Components

### Chat page

A single responsive page contains:

- a compact connection indicator;
- a message timeline with user and assistant turns;
- an accessible composer with send and stop controls;
- distinct pending, streaming, completed, and error states.

The first version has no navigation, dashboard shell, settings, route picker, or decorative marketing surface.

### AIUI consumer adapter

A focused client adapter connects the server-proxied SSE response to AIUI React state. It preserves stable run, turn, message, and event identities. Text deltas update one assistant turn instead of creating duplicate messages. Completion and failure events terminate the active run deterministically.

### Next.js chat API

`POST /api/chat` accepts a bounded JSON payload containing the message, conversation ID, and request ID. The route:

1. validates the request;
2. obtains a server-channel runtime token from the provisioning API;
3. calls the configured canonical External App AIUI route;
4. passes the upstream event stream to the browser without buffering;
5. maps provisioning and gateway failures to safe, structured errors without leaking credentials.

Only the configured route name is allowed. Client-supplied gateway URLs, external-app IDs, and arbitrary route names are rejected by design.

### Server configuration

Server-only environment variables configure:

- provisioning base URL;
- provisioning API key;
- Cloudflare gateway URL;
- external-app UUID and public app key;
- external customer identity;
- route name, defaulting to `lesson_tutor`.

`.env.example` contains placeholders. `.env.local` is ignored by Git. No secret uses the `NEXT_PUBLIC_` prefix.

## Runtime-token behavior

The API requests a server-channel runtime token for the configured customer identity. Each chat request may mint a fresh short-lived token; the provisioning API remains authoritative for family rotation. The initial implementation favors correctness and isolation over token caching. A later optimization can cache until shortly before expiry inside the server process without changing the browser contract.

Authentication failures are not retried indefinitely. One controlled refresh-and-retry is permitted only when the gateway explicitly reports an expired or stale runtime token.

## Streaming contract

The upstream response must be `text/event-stream`. The server preserves event framing and cancellation. When the browser cancels, the upstream request receives the abort signal.

The adapter recognizes the current gateway lifecycle:

- `text_delta`: append text to the active assistant message;
- `completed`: finalize the run and retain usage metadata when present;
- `error`: finalize the run as failed and show a safe message.

Unknown events are ignored without corrupting the active conversation. Malformed frames fail the current run cleanly.

## Error handling

Configuration errors are reported as unavailable service errors without including secret values. Invalid browser input returns a client error. Provisioning failures and gateway failures preserve useful status classes while returning sanitized messages. The UI keeps the user's failed message visible and permits retry.

No request body, bearer token, provisioning key, or complete upstream response is written to application logs.

## Testing and verification

Implementation follows test-first development. Focused tests cover:

- request validation and route allowlisting;
- canonical gateway URL construction;
- server-only configuration enforcement;
- runtime-token minting and one controlled stale-token retry;
- SSE lifecycle translation and stable assistant-message identity;
- upstream stream cancellation;
- safe error mapping with no credential leakage.

The final gate includes unit tests, type checking, linting, a production build, and browser verification of sending a message, receiving streamed text, stopping a run, retrying an error, and responsive layout.

## Acceptance criteria

The implementation is complete when:

1. `bun run dev` starts the app locally.
2. A message sent from the page reaches the configured Cloudflare External App `lesson_tutor` route through the Next.js API.
3. The assistant response renders incrementally through AIUI React state.
4. Runtime and provisioning credentials are absent from client bundles, browser storage, URLs, and logs.
5. Cancellation and sanitized failure states work.
6. Tests, type checking, linting, and the production build pass.

## Explicitly deferred

- user login and session-derived customer identity;
- lesson and course selection;
- MCP authentication token forwarding;
- quiz, flashcards, matching, debate, ranking, and teach-back routes;
- persistent conversation history and layered memory controls;
- speech-to-text;
- production rate limiting, analytics, and distributed token caching.
