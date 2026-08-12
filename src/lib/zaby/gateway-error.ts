export class ChatGatewayError extends Error {
  constructor(readonly status: 502 | 503) {
    super("Chat service is unavailable");
    this.name = "ChatGatewayError";
  }
}
