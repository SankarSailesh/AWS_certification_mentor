# AIUI External Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a minimal Next.js chat that securely proxies streamed AIUI responses from the Zaby Cloudflare External App `lesson_tutor` route.

**Architecture:** The browser submits chat turns to a same-origin Next.js route. Server-only code validates input, mints a server-channel customer runtime token through the provisioning API, invokes the canonical Cloudflare AIUI route, and streams the response back; a small AIUI adapter projects gateway events into stable React message state.

**Tech Stack:** Bun, Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Vitest, Testing Library, `@zaby-ai/aiui-core`, `@zaby-ai/aiui-react`

## Global Constraints

- Create the repository at `/Users/bunny/Documents/dev/hackathon-app-1` on `main`.
- Keep every provisioning credential and customer runtime token in server-only code and memory.
- Do not use `NEXT_PUBLIC_` for secrets, store tokens in browser storage, or include tokens in URLs or logs.
- Allow only the configured External App and `lesson_tutor` route; never accept a gateway URL or arbitrary route from the client.
- Preserve upstream SSE framing and cancellation without buffering the completed response.
- Keep the first release limited to one chat page; defer login, MCP, lesson selection, voice, persistence, and practice routes.

---

## File Structure

- `src/app/page.tsx`: server page shell and configuration availability boundary.
- `src/app/chat-client.tsx`: composer, timeline, cancellation, retry, and accessible status UI.
- `src/app/globals.css`: responsive visual tokens and component styling.
- `src/app/api/chat/route.ts`: request boundary and streaming HTTP response.
- `src/lib/zaby/config.ts`: validated server-only environment configuration.
- `src/lib/zaby/chat-request.ts`: bounded browser payload validation.
- `src/lib/zaby/gateway.ts`: token minting, canonical URL construction, gateway invocation, and one stale-token retry.
- `src/lib/aiui/external-stream.ts`: gateway SSE decoder and canonical client event projection.
- `src/lib/aiui/use-external-chat.ts`: stable React run/turn/message state adapter.
- `src/**/*.test.ts(x)`: focused behavior tests adjacent to the relevant unit.
- `.env.example`: non-secret deployment contract.
- `README.md`: setup, architecture, security, and verification instructions.

---

### Task 1: Scaffold the Next.js Test Harness and Server Configuration

**Files:**
- Create: `package.json`
- Create: `bun.lock`
- Create: `tsconfig.json`
- Create: `next.config.ts`
- Create: `vitest.config.ts`
- Create: `src/test/setup.ts`
- Create: `.gitignore`
- Create: `.env.example`
- Test: `src/lib/zaby/config.test.ts`
- Create: `src/lib/zaby/config.ts`

**Interfaces:**
- Consumes: process environment variables.
- Produces: `getZabyConfig(env?: NodeJS.ProcessEnv): ZabyConfig` and `ZabyConfig`.

- [ ] **Step 1: Scaffold without feature code**

Run from `/Users/bunny/Documents/dev`:

```bash
bunx create-next-app@latest hackathon-app-1 --typescript --tailwind --eslint --app --src-dir --use-bun --import-alias '@/*' --yes
```

Because the repository already contains approved documentation, scaffold into a temporary directory and move only generated application files into the repository if `create-next-app` refuses a non-empty target. Preserve `.git` and `docs`.

- [ ] **Step 2: Add runtime and test dependencies**

```bash
bun add @zaby-ai/aiui-core @zaby-ai/aiui-react rxjs
bun add -d vitest jsdom @testing-library/react @testing-library/jest-dom
```

Add scripts `test: vitest run`, `check-types: tsc --noEmit`, and retain `dev`, `lint`, and `build`.

- [ ] **Step 3: Write the failing configuration tests**

Create tests that call:

```ts
getZabyConfig({
  ZABY_API_KEY: "secret",
  ZABY_PROVISIONING_BASE_URL: "https://genapi.zaby.io/api/v1/provisioning",
  ZABY_GATEWAY_URL: "https://external-runtime.zaby.io",
  ZABY_EXTERNAL_APP_ID: "e7b59f1c-ea0d-4b68-85c1-b38d400ea733",
  ZABY_PUBLIC_APP_KEY: "app_e7b59f1c-ea0d-4b68-85c1-b38d400ea733",
  ZABY_EXTERNAL_USER_ID: "hackathon-demo-user",
  ZABY_ROUTE_NAME: "lesson_tutor",
});
```

Assert the normalized URLs and exact route name. Add separate assertions that a missing API key throws `Missing server configuration: ZABY_API_KEY` and that any route other than `lesson_tutor` throws `Unsupported Zaby route`.

- [ ] **Step 4: Run the test and verify RED**

```bash
bun run test src/lib/zaby/config.test.ts
```

Expected: FAIL because `getZabyConfig` does not exist.

- [ ] **Step 5: Implement minimal validated configuration**

Define:

```ts
export type ZabyConfig = {
  apiKey: string;
  provisioningBaseUrl: string;
  gatewayUrl: string;
  externalAppId: string;
  publicAppKey: string;
  externalUserId: string;
  routeName: "lesson_tutor";
};

export function getZabyConfig(env: NodeJS.ProcessEnv = process.env): ZabyConfig;
```

Trim trailing slashes from base URLs, require all seven values, and reject a noncanonical route.

- [ ] **Step 6: Verify GREEN and commit**

```bash
bun run test src/lib/zaby/config.test.ts
git add package.json bun.lock tsconfig.json next.config.ts vitest.config.ts src/test .gitignore .env.example src/lib/zaby
git commit -m "chore: scaffold secure AIUI chat app"
```

---

### Task 2: Implement the Server-Side Gateway Transport

**Files:**
- Test: `src/lib/zaby/chat-request.test.ts`
- Create: `src/lib/zaby/chat-request.ts`
- Test: `src/lib/zaby/gateway.test.ts`
- Create: `src/lib/zaby/gateway.ts`
- Test: `src/app/api/chat/route.test.ts`
- Create: `src/app/api/chat/route.ts`

**Interfaces:**
- Consumes: `ZabyConfig`, a browser JSON body, and injected `fetch` for tests.
- Produces: `parseChatRequest(value): ChatRequest`, `buildAiuiRouteUrl(config): string`, and `streamExternalChat(input, dependencies): Promise<Response>`.

- [ ] **Step 1: Write failing request-boundary tests**

Define the expected input:

```ts
type ChatRequest = {
  message: string;
  conversationId: string;
  requestId: string;
};
```

Test acceptance of trimmed values, rejection of empty text, rejection above 8,000 characters, and rejection of malformed IDs. Browser JSON must not contain route, gateway URL, app ID, external user ID, or credentials.

- [ ] **Step 2: Verify request tests RED, implement, and verify GREEN**

```bash
bun run test src/lib/zaby/chat-request.test.ts
```

Implement bounded validation with safe `Error` messages and rerun until passing.

- [ ] **Step 3: Write failing gateway tests**

With an injected fetch stub, assert:

1. token mint calls `${provisioningBaseUrl}/managed-agents/external-apps/${externalAppId}/runtime-tokens` with `X-Zaby-Api-Key` and `{ externalUserId, channel: "server" }`;
2. gateway invocation calls `${gatewayUrl}/runtime/apps/${publicAppKey}/routes/lesson_tutor/run/aiui` with `Authorization: Bearer <runtime token>`;
3. the gateway body carries only the message and stable conversation/request IDs expected by the live route;
4. a stale/expired 401 causes exactly one newly minted token and one retry;
5. a second 401 is returned without another retry;
6. aborting the downstream signal aborts the upstream invocation;
7. thrown errors never contain either credential.

- [ ] **Step 4: Verify gateway tests RED**

```bash
bun run test src/lib/zaby/gateway.test.ts
```

Expected: FAIL because the transport functions do not exist.

- [ ] **Step 5: Implement the minimal transport**

Use exported signatures:

```ts
export function buildAiuiRouteUrl(config: ZabyConfig): string;

export async function streamExternalChat(
  input: ChatRequest & { signal: AbortSignal },
  dependencies?: { fetch?: typeof globalThis.fetch; config?: ZabyConfig },
): Promise<Response>;
```

Require a successful JSON token response containing a nonempty runtime token. Require gateway content type `text/event-stream` on success. Return the upstream `ReadableStream` directly.

- [ ] **Step 6: Write the failing API route test**

Assert `POST` returns 400 for invalid JSON, returns sanitized 502/503 responses for upstream failures, and returns a streaming response with `Cache-Control: no-store` and `X-Accel-Buffering: no` for a valid upstream stream.

- [ ] **Step 7: Verify RED, implement route, and verify GREEN**

```bash
bun run test src/app/api/chat/route.test.ts
```

Implement `POST(request: Request): Promise<Response>` using the validator and transport. Never log bodies or authentication headers. Rerun all focused tests.

- [ ] **Step 8: Commit**

```bash
git add src/lib/zaby src/app/api/chat
git commit -m "feat: proxy external AIUI chat securely"
```

---

### Task 3: Project Gateway SSE Into Stable AIUI Chat State

**Files:**
- Test: `src/lib/aiui/external-stream.test.ts`
- Create: `src/lib/aiui/external-stream.ts`
- Test: `src/lib/aiui/use-external-chat.test.tsx`
- Create: `src/lib/aiui/use-external-chat.ts`

**Interfaces:**
- Consumes: gateway `text/event-stream` frames and a same-origin `/api/chat` fetch response.
- Produces: `decodeExternalStream(stream, handlers): Promise<void>` and `useExternalChat(): ExternalChatController`.

- [ ] **Step 1: Write failing SSE decoder tests**

Feed a stream with chunks split across arbitrary byte boundaries:

```text
event: text_delta
data: {"requestId":"run-1","delta":"Hel"}

event: text_delta
data: {"requestId":"run-1","delta":"lo"}

event: completed
data: {"requestId":"run-1","usage":{"outputTokens":1}}

```

Assert ordered callbacks for delta `Hel`, delta `lo`, and completion. Add malformed JSON, explicit `error`, unknown-event, and missing-final-newline cases.

- [ ] **Step 2: Verify decoder RED, implement, and verify GREEN**

```bash
bun run test src/lib/aiui/external-stream.test.ts
```

Implement incremental `TextDecoder` buffering. Dispatch complete SSE records only and flush the final record at EOF.

- [ ] **Step 3: Write failing hook tests**

Using Testing Library, assert:

- sending creates one user turn and one pending assistant turn immediately;
- multiple deltas update the same assistant message ID;
- completion changes status from `streaming` to `completed`;
- failure preserves the user turn and exposes retry;
- `stop()` aborts the active fetch and marks the assistant turn stopped;
- a second send while active is rejected.

Use stable IDs supplied by the hook's injectable ID factory in tests.

- [ ] **Step 4: Verify hook RED**

```bash
bun run test src/lib/aiui/use-external-chat.test.tsx
```

Expected: FAIL because the hook does not exist.

- [ ] **Step 5: Implement minimal AIUI-aware state projection**

Expose:

```ts
export type ExternalChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: "pending" | "streaming" | "completed" | "stopped" | "error";
};

export type ExternalChatController = {
  messages: ExternalChatMessage[];
  isRunning: boolean;
  error: string | null;
  send(message: string): Promise<void>;
  stop(): void;
  retry(): Promise<void>;
};
```

Use the installed AIUI package's exported event/message types where compatible, while keeping the external gateway adapter at the protocol boundary. Preserve one assistant message identity for the entire run.

- [ ] **Step 6: Verify all AIUI tests and commit**

```bash
bun run test src/lib/aiui
git add src/lib/aiui
git commit -m "feat: project external stream into AIUI chat state"
```

---

### Task 4: Build the Minimal Accessible Chat Surface

**Files:**
- Test: `src/app/chat-client.test.tsx`
- Create: `src/app/chat-client.tsx`
- Modify: `src/app/page.tsx`
- Modify: `src/app/layout.tsx`
- Modify: `src/app/globals.css`

**Interfaces:**
- Consumes: `useExternalChat()`.
- Produces: a responsive, keyboard-accessible chat workflow.

- [ ] **Step 1: Write failing interaction tests**

Assert that the page:

- labels the timeline and composer accessibly;
- sends trimmed text with Enter and inserts a newline with Shift+Enter;
- disables empty submissions;
- shows Stop while streaming and Retry after failure;
- announces streaming and error state through an `aria-live` region;
- keeps the composer usable after completion.

- [ ] **Step 2: Verify UI tests RED**

```bash
bun run test src/app/chat-client.test.tsx
```

Expected: FAIL because `ChatClient` does not exist.

- [ ] **Step 3: Implement the functional UI**

Compose focused internal components for `ConnectionStatus`, `MessageTimeline`, `MessageBubble`, and `ChatComposer`. Keep controls native and keyboard accessible. Scroll the active assistant message into view without stealing input focus.

- [ ] **Step 4: Apply the approved restrained visual system**

Use an off-black text palette, cool neutral page background, white conversation surface, one blue-violet accent, subtle borders, 16px control text, 12-16px radii, and no gradients, marketing hero, dashboard navigation, or decorative illustration. The desktop surface is centered with a readable maximum width; mobile uses the full viewport and a sticky composer.

- [ ] **Step 5: Verify UI tests, type checking, and lint**

```bash
bun run test src/app/chat-client.test.tsx
bun run check-types
bun run lint
```

- [ ] **Step 6: Commit**

```bash
git add src/app
git commit -m "feat: add accessible AIUI chat interface"
```

---

### Task 5: Configure Live Demo, Document, and Verify End to End

**Files:**
- Create locally only: `.env.local`
- Create: `README.md`
- Modify if required by verified package exports: `package.json`, `bun.lock`

**Interfaces:**
- Consumes: live provisioning API, configured customer policy, and Cloudflare gateway.
- Produces: a reproducible local reference app and verification record.

- [ ] **Step 1: Configure local secrets without committing them**

Populate `.env.local` with the supplied provisioning key and live identifiers. Confirm `.gitignore` excludes `.env.local` before writing the file. Use the policy-backed external customer identity configured for this demonstration.

- [ ] **Step 2: Write the README**

Document install, environment variables, `bun run dev`, the browser-to-Next-to-Cloudflare flow, token rotation behavior, security boundaries, test commands, and the explicitly deferred features. Use placeholders rather than live credentials.

- [ ] **Step 3: Run the complete automated gate**

```bash
bun run test
bun run check-types
bun run lint
bun run build
```

Expected: all commands exit zero with no credential output.

- [ ] **Step 4: Verify the live core workflow in a browser**

Start the app, send a deterministic short tutor prompt, verify visible incremental output, press Stop during a second run, and verify retry behavior using a temporary invalid non-secret route configuration. Check desktop and mobile widths and confirm no runtime token appears in browser storage, page URLs, or client-visible configuration.

- [ ] **Step 5: Inspect production artifacts for secret leakage**

```bash
rg --hidden --glob '!node_modules/**' --glob '!.git/**' 'zaby_pk_|Authorization: Bearer|ZABY_API_KEY=' .next src README.md .env.example
```

Expected: no secret value and no server credential embedded in client artifacts.

- [ ] **Step 6: Commit documentation and verified adjustments**

```bash
git add README.md .env.example package.json bun.lock
git commit -m "docs: complete AIUI chat reference setup"
```

Do not add `.env.local`.

---

## Final Verification Checklist

- [ ] `bun run test` passes.
- [ ] `bun run check-types` passes.
- [ ] `bun run lint` passes.
- [ ] `bun run build` passes.
- [ ] Live `lesson_tutor` response streams through `/api/chat`.
- [ ] Stop and retry work without duplicate assistant messages.
- [ ] Desktop and mobile layouts remain usable.
- [ ] Provisioning key and runtime token are absent from client code, browser storage, URLs, logs, Git, and `.next` client assets.
- [ ] `git status --short` contains no accidental generated files or secrets.
