"use client";

import { useState } from "react";
import { ChatClient } from "./chat-client";
import { useExecutableChat } from "../lib/executable/use-executable-chat";

const TEMPLATE_PROMPTS = [
  {
    title: "Summarize Request",
    description: "Summarize the latest customer request",
    prompt: "Summarize the latest customer request.",
  },
  {
    title: "Generate Report",
    description: "Create a detailed report",
    prompt: "Generate a comprehensive report based on the provided data.",
  },
  {
    title: "Analyze Sentiment",
    description: "Analyze customer sentiment",
    prompt: "Analyze the sentiment and tone of the customer message.",
  },
  {
    title: "Extract Info",
    description: "Extract key information",
    prompt: "Extract and summarize the key information from this message.",
  },
];

type DashboardMode = "templates" | "chat" | "custom-chat";

export function Dashboard() {
  const [mode, setMode] = useState<DashboardMode>("templates");
  const chat = useExecutableChat();

  const handleQuickPrompt = (prompt: string) => {
    setMode("chat");
    chat.send(prompt);
  };

  const handleStartCustomConversation = () => {
    setMode("custom-chat");
  };

  const handleBackToTemplates = () => {
    setMode("templates");
    // Reset chat state
    window.location.reload();
  };

  if (mode === "chat" || mode === "custom-chat") {
    return (
      <div className="dashboard-container">
        <div className="dashboard-header">
          <button
            className="back-button"
            onClick={handleBackToTemplates}
          >
            ← Back to Templates
          </button>
          <h1 className="dashboard-title">
            {mode === "chat" ? "Executable Agent Chat" : "Custom Conversation"}
          </h1>
        </div>
        <ChatClient 
          title="Agent Assistant" 
          useController={() => chat}
          allowImages={true}
        />
      </div>
    );
  }

  return (
    <div className="dashboard-container">
      <div className="dashboard-header">
        <h1 className="dashboard-title">Zaby AI Agent</h1>
        <p className="dashboard-subtitle">Choose a template or start a custom conversation</p>
      </div>

      <div className="templates-grid">
        {TEMPLATE_PROMPTS.map((template) => (
          <button
            key={template.title}
            className="template-card"
            onClick={() => handleQuickPrompt(template.prompt)}
          >
            <h3 className="template-title">{template.title}</h3>
            <p className="template-description">{template.description}</p>
            <span className="template-arrow">→</span>
          </button>
        ))}
      </div>

      <div className="dashboard-footer">
        <button
          className="custom-chat-button"
          onClick={handleStartCustomConversation}
        >
          Start Custom Conversation
        </button>
      </div>
    </div>
  );
}
