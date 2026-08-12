"use client";

import { ChatClient } from "../chat-client";
import { useExecutableChat } from "../../lib/executable/use-executable-chat";

export function ExecutableChatClient() {
  return <ChatClient title="Executable agent chat" useController={useExecutableChat} allowImages />;
}
