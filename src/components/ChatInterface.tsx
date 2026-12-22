import React, { useState, useRef, useEffect, useCallback } from "react";
import "./ChatInterface.css";
import { updateEditor } from "@teselagen/ove";
import store from "../store";
import TextShimmer from "./TextShimmer";
import { analyzePlasmidWithAI } from "../services/OpenAIService";
import ReactMarkdown from "react-markdown";
import GenBankSearchPopup from "./GenBankSearchPopup";
import PlasmidSelectorModal from "./PlasmidSelectorModal";
import SequenceOptimizerModal from "./SequenceOptimizerModal";

interface ChatMessage {
  id: number;
  text: string;
  sender: "user" | "ai";
  isError?: boolean;
}

const BACKBONE_KEYWORDS = [
  "backbone",
  "vector",
  "plasmid template",
  "expression vector",
  "cloning vector",
  "show me backbones",
  "select backbone",
  "choose backbone",
  "list of backbones",
  "plasmid options",
  "available plasmids",
];

const WELCOME_MESSAGE: ChatMessage = {
  id: 1,
  text: "Hello! I'm your AI copilot for plasmid sequence design. I can help with:\n\n- Analyzing plasmids\n- Answering molecular biology questions\n- Providing step-by-step guidance for your cloning goals\n- Finding plasmid backbone sequences\n- Optimizing DNA sequences\n\nJust tell me what you're working on, and I'll help you achieve your experimental goals!",
  sender: "ai",
};

function isBackboneQuery(query: string): boolean {
  const lower = query.toLowerCase();
  return BACKBONE_KEYWORDS.some((kw) => lower.includes(kw));
}

function enhanceStepByStepContent(content: string): string {
  if (!content || !/Step \d+:/i.test(content)) return content;
  return content
    .replace(/###\s*Step (\d+):/g, "Step $1:")
    .replace(/\*\*/g, "")
    .replace(/Step (\d+):(.*?)(?=Step \d+:|$)/gs, (_m, num: string, body: string) => `\n\n### Step ${num}:${body.trim()}\n\n`)
    .replace(/\n{3,}/g, "\n\n");
}

const ChatInterface: React.FC = () => {
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [inputText, setInputText] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(true);
  const [isGenBankPopupOpen, setIsGenBankPopupOpen] = useState(false);
  const [isPlasmidSelectorOpen, setIsPlasmidSelectorOpen] = useState(false);
  const [isSequenceOptimizerOpen, setIsSequenceOptimizerOpen] = useState(false);
  const [currentSequence, setCurrentSequence] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const toggleCollapse = useCallback(() => {
    setIsCollapsed((prev) => {
      const next = !prev;
      window.dispatchEvent(new CustomEvent("chat-toggled", { detail: { isCollapsed: next } }));
      return next;
    });
  }, []);

  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "r") {
        e.preventDefault();
        toggleCollapse();
      }
    };
    document.addEventListener("keydown", handleKeyPress);
    return () => document.removeEventListener("keydown", handleKeyPress);
  }, [toggleCollapse]);

  const appendMessage = (msg: Omit<ChatMessage, "id">) => {
    setMessages((prev) => [...prev, { ...msg, id: Date.now() + Math.random() }]);
  };

  const handleOptimizeClick = () => {
    const editorState = (store.getState() as { VectorEditor?: { DemoEditor?: { sequenceData?: { sequence?: string } } } })
      .VectorEditor?.DemoEditor;
    const sequence = editorState?.sequenceData?.sequence;

    if (!sequence) {
      appendMessage({ text: "Please load a sequence into the editor first before optimizing.", sender: "ai" });
      return;
    }

    setCurrentSequence(sequence);
    appendMessage({
      text: "Opening the sequence optimizer. You can specify constraints like GC content, restriction site avoidance, and codon optimization parameters.",
      sender: "ai",
    });
    setIsSequenceOptimizerOpen(true);
  };

  const handleOptimizeComplete = (optimizedSequence: string, summary: string) => {
    const existing = (store.getState() as { VectorEditor?: { DemoEditor?: { sequenceData?: Record<string, unknown> } } })
      .VectorEditor?.DemoEditor?.sequenceData;
    updateEditor(store, "DemoEditor", {
      sequenceData: { ...existing, sequence: optimizedSequence },
    });
    appendMessage({ text: `Successfully optimized your sequence! ${summary}`, sender: "ai" });
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = inputText.trim();
    if (!query || isProcessing) return;

    const historySnapshot = messages;
    appendMessage({ text: query, sender: "user" });
    setInputText("");
    setIsProcessing(true);

    try {
      if (isBackboneQuery(query)) {
        setIsPlasmidSelectorOpen(true);
        appendMessage({
          text: "I've opened the plasmid backbone selector for you. Click any plasmid to load it into the editor.",
          sender: "ai",
        });
      } else {
        const response = await analyzePlasmidWithAI(store, query, historySnapshot);
        appendMessage({ text: response, sender: "ai" });
      }
    } catch (err) {
      appendMessage({
        text: `I had trouble answering your question: ${err instanceof Error ? err.message : "An unexpected error occurred."}`,
        sender: "ai",
        isError: true,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <>
      <div className={`chat-container ${isCollapsed ? "collapsed" : ""}`}>
        <div className="chat-header">
          <h2>Recombyne Copilot</h2>
          <button
            className="collapse-button"
            onClick={toggleCollapse}
            aria-label={isCollapsed ? "Expand chat" : "Collapse chat"}
          >
            {isCollapsed ? "+" : "×"}
          </button>
        </div>

        <div className="messages-container">
          {messages.map((message) => (
            <div
              key={message.id}
              className={`message ${message.sender === "user" ? "user-message" : "ai-message"} ${
                message.isError ? "error-message" : ""
              }`}
            >
              {message.sender === "ai" && !message.isError ? (
                <div className="markdown-content">
                  <ReactMarkdown>{enhanceStepByStepContent(message.text)}</ReactMarkdown>
                </div>
              ) : (
                message.text
              )}
            </div>
          ))}
          {isProcessing && (
            <div className="message ai-message processing">
              <TextShimmer text="Thinking..." />
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="chat-bottom-container">
          <div className="search-button-container">
            <button className="sequence-action-button" onClick={() => setIsGenBankPopupOpen(true)}>
              Find Sequences
            </button>
            <button className="sequence-action-button" onClick={handleOptimizeClick}>
              Optimize
            </button>
          </div>

          <form className="input-container" onSubmit={handleSendMessage}>
            <div className="input-field-wrapper">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Ask anything"
                disabled={isProcessing}
              />
              <button type="submit" className="send-button" disabled={!inputText.trim() || isProcessing}>
                Send
              </button>
            </div>
          </form>
        </div>
      </div>

      <GenBankSearchPopup isOpen={isGenBankPopupOpen} onClose={() => setIsGenBankPopupOpen(false)} />
      {isPlasmidSelectorOpen && (
        <PlasmidSelectorModal isOpen={isPlasmidSelectorOpen} onClose={() => setIsPlasmidSelectorOpen(false)} />
      )}
      <SequenceOptimizerModal
        isOpen={isSequenceOptimizerOpen}
        onClose={() => setIsSequenceOptimizerOpen(false)}
        sequence={currentSequence}
        onOptimizeComplete={(optimizedSequence, summary) => {
          handleOptimizeComplete(optimizedSequence, summary);
          setIsSequenceOptimizerOpen(false);
        }}
      />
    </>
  );
};

export default ChatInterface;
