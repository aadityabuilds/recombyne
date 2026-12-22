import React, { useState, useEffect, useCallback } from "react";
import SplitPane from "./components/SplitPane";
import ChatInterface from "./components/ChatInterface";
import EditorPane from "./components/EditorPane";
import ErrorBoundary from "./components/ErrorBoundary";
import LoadingScreen from "./components/LoadingScreen";
import "./App.css";

const IS_MAC = typeof navigator !== "undefined" && navigator.platform.includes("Mac");

function App() {
  const [showShortcutTooltip, setShowShortcutTooltip] = useState(true);
  const [isLoading, setIsLoading] = useState(true);

  const handleLoadingComplete = useCallback(() => setIsLoading(false), []);

  useEffect(() => {
    if (!showShortcutTooltip) return;
    const timer = setTimeout(() => setShowShortcutTooltip(false), 5000);
    return () => clearTimeout(timer);
  }, [showShortcutTooltip]);

  return (
    <div className="app-container">
      {isLoading && <LoadingScreen onFadeComplete={handleLoadingComplete} />}

      <div className="app-title-bar">
        <h1 className="app-title">Recombyne</h1>
      </div>

      <ErrorBoundary>
        <SplitPane left={<ChatInterface />} right={<EditorPane />} />

        {showShortcutTooltip && (
          <div className="keyboard-shortcut-tooltip">
            Press <kbd>{IS_MAC ? "⌘" : "Ctrl"}</kbd> + <kbd>R</kbd> to toggle chat panel
            <button
              className="close-tooltip"
              onClick={() => setShowShortcutTooltip(false)}
              aria-label="Dismiss shortcut hint"
            >
              ×
            </button>
          </div>
        )}
      </ErrorBoundary>

      <footer className="app-footer" />
    </div>
  );
}

export default App;
