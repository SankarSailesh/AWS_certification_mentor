"use client";

import { useExecutableChat } from "../lib/executable/use-executable-chat";
import { ChatClient } from "./chat-client";

type ChatWidgetProps = {
  onClose: () => void;
};

export function ChatWidget({ onClose }: ChatWidgetProps) {
  const chat = useExecutableChat();

  return (
    <div className="chat-widget-overlay">
      <div className="chat-widget-container">
        <div className="chat-widget-header">
          <div className="chat-widget-title-group">
            <div className="chat-widget-icon">Ⓩ</div>
            <div className="chat-widget-titles">
              <h3 className="chat-widget-main-title">Zaby AI Assistant</h3>
              <p className="chat-widget-subtitle">Powered by AWS Mentor Agent</p>
            </div>
          </div>
          <button 
            className="chat-widget-close"
            onClick={onClose}
            aria-label="Close chat"
          >
            ✕
          </button>
        </div>
        <div className="chat-widget-content">
          <ChatClient 
            title="" 
            useController={() => chat}
            allowImages={true}
          />
        </div>
      </div>
    </div>
  );
}
