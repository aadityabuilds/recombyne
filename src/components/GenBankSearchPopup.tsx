import React, { useState, useRef, useEffect } from "react";
import "./GenBankSearchPopup.css";
import { importSequenceFromGenbank, type GenbankImportResult } from "../services/GenbankService";
import { updateEditor } from "@teselagen/ove";
import store from "../store";
import TextShimmer from "./TextShimmer";
import ExternalLinkIcon from "./ExternalLinkIcon";
import ReactMarkdown from "react-markdown";

interface PopupMessage {
  id: number;
  text: string;
  sender: "user" | "ai";
  isError?: boolean;
  isSequenceResultList?: boolean;
  sequenceResults?: GenbankImportResult[];
}

interface GenBankSearchPopupProps {
  isOpen: boolean;
  onClose: () => void;
}

const INITIAL_MESSAGE: PopupMessage = {
  id: 1,
  text: "Just describe the sequence you are looking for",
  sender: "ai",
};

const GenBankSearchPopup: React.FC<GenBankSearchPopupProps> = ({ isOpen, onClose }) => {
  const [messages, setMessages] = useState<PopupMessage[]>([INITIAL_MESSAGE]);
  const [inputText, setInputText] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasInsertedRef = useRef(false);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (popupRef.current && !popupRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) {
      hasInsertedRef.current = false;
      setMessages([INITIAL_MESSAGE]);
      setInputText("");
      setIsImporting(false);
    }
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [isOpen]);

  const appendMessage = (msg: Omit<PopupMessage, "id">) => {
    setMessages((prev) => [...prev, { ...msg, id: Date.now() + Math.random() }]);
  };

  const scheduleClose = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(onClose, 1200);
  };

  const insertSequenceAtCursor = (sequenceData: GenbankImportResult["sequenceData"]) => {
    if (isImporting || isProcessing || hasInsertedRef.current) return;
    hasInsertedRef.current = true;
    setIsImporting(true);

    try {
      const editorState = (
        store.getState() as {
          VectorEditor?: {
            DemoEditor?: {
              caretPosition?: number;
              sequenceData?: { sequence?: string; features?: unknown[]; circular?: boolean };
            };
          };
        }
      ).VectorEditor?.DemoEditor;

      if (!editorState?.sequenceData?.sequence) {
        updateEditor(store, "DemoEditor", { sequenceData });
        appendMessage({ text: `Successfully imported sequence: ${sequenceData.name || "Unnamed sequence"}`, sender: "ai" });
      } else {
        const caret = editorState.caretPosition || 0;
        const currentSeq = editorState.sequenceData.sequence;
        const inserted = sequenceData.sequence;

        updateEditor(store, "DemoEditor", {
          sequenceData: {
            ...editorState.sequenceData,
            sequence: currentSeq.slice(0, caret) + inserted + currentSeq.slice(caret),
            features: editorState.sequenceData.features || [],
            circular: editorState.sequenceData.circular || false,
          },
          caretPosition: caret + inserted.length,
        });
        appendMessage({ text: `Inserted ${inserted.length} base pairs at position ${caret}`, sender: "ai" });
      }
      scheduleClose();
    } catch (err) {
      hasInsertedRef.current = false;
      setIsImporting(false);
      appendMessage({
        text: `Unable to insert sequence: ${err instanceof Error ? err.message : "Unexpected error"}`,
        sender: "ai",
        isError: true,
      });
    }
  };

  const handleSubmitSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = inputText.trim();
    if (!query || isProcessing) return;

    appendMessage({ text: query, sender: "user" });
    setInputText("");
    setIsProcessing(true);

    try {
      const results = await importSequenceFromGenbank(query);
      appendMessage({
        text: "Found sequences matching your query:",
        sender: "ai",
        isSequenceResultList: true,
        sequenceResults: results,
      });
    } catch (err) {
      appendMessage({
        text: `Sorry, I couldn't find that sequence. ${err instanceof Error ? err.message : "Please try a different search."}`,
        sender: "ai",
        isError: true,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="genbank-popup-overlay">
      <div className="genbank-popup-container" ref={popupRef}>
        <div className="genbank-popup-header">
          <h2>Find Sequences on GenBank</h2>
          <button className="close-button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="genbank-messages-container">
          {messages.map((message) => (
            <div
              key={message.id}
              className={`message ${message.sender === "user" ? "user-message" : "ai-message"} ${
                message.isError ? "error-message" : ""
              } ${message.isSequenceResultList ? "sequence-results-container" : ""}`}
            >
              {message.isSequenceResultList && message.sequenceResults ? (
                <div className="sequence-results-list">
                  {message.sequenceResults.map((result, idx) => (
                    <div key={result.sequenceData.accession || idx} className="sequence-result-card">
                      <div className="sequence-result-header">
                        <a
                          href={result.genbankUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="see-detail-link"
                        >
                          View in Genbank <ExternalLinkIcon />
                        </a>
                      </div>
                      <div className="sequence-result-body">
                        <div className="sequence-title">
                          Found sequence: <strong>{result.sequenceData.name}</strong>
                        </div>
                        <div className="sequence-info">
                          <div className="sequence-details">
                            <div className="sequence-size">{result.sequenceData.sequence.length} bp</div>
                            <div className="sequence-structure">
                              {result.sequenceData.circular ? "Circular" : "Linear"}
                            </div>
                          </div>
                          <button
                            className="import-button insert-button"
                            onClick={() => insertSequenceAtCursor(result.sequenceData)}
                            disabled={isProcessing || isImporting}
                          >
                            {isImporting ? "Inserting..." : "Insert"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : message.sender === "ai" && !message.isError ? (
                <div className="markdown-content">
                  <ReactMarkdown>{message.text}</ReactMarkdown>
                </div>
              ) : (
                message.text
              )}
            </div>
          ))}
          {isProcessing && (
            <div className="message ai-message processing">
              <TextShimmer text="Searching..." />
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <form className="genbank-input-container" onSubmit={handleSubmitSearch}>
          <div className="input-field-wrapper">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Search for genes, plasmids, or accession numbers"
              disabled={isProcessing}
              autoFocus
            />
            <button type="submit" className="send-button" disabled={isProcessing || !inputText.trim()}>
              Search
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default GenBankSearchPopup;
