import React, { useState, useRef, useEffect } from "react";
import "./SplitPane.css";

interface SplitPaneProps {
  left: React.ReactNode;
  right: React.ReactNode;
}

const SplitPane: React.FC<SplitPaneProps> = ({ left, right }) => {
  const [splitPosition, setSplitPosition] = useState(30);
  const [isChatCollapsed, setIsChatCollapsed] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const lastValidSplitPosition = useRef(30);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isDragging) return;

    const updateFromClientX = (clientX: number) => {
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const container = splitContainerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0) return;
        const pct = Math.min(Math.max(((clientX - rect.left) / rect.width) * 100, 15), 60);
        const rounded = Math.round(pct * 100) / 100;
        lastValidSplitPosition.current = rounded;
        setSplitPosition(rounded);
      });
    };

    const onMouseMove = (e: MouseEvent) => updateFromClientX(e.clientX);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) updateFromClientX(e.touches[0].clientX);
    };
    const onEnd = () => setIsDragging(false);

    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onEnd);
    document.addEventListener("touchmove", onTouchMove, { passive: true });
    document.addEventListener("touchend", onEnd);

    return () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onEnd);
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchend", onEnd);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isDragging]);

  useEffect(() => {
    const handleChatToggle = (event: Event) => {
      const collapsed = (event as CustomEvent<{ isCollapsed?: boolean }>).detail?.isCollapsed;
      if (typeof collapsed !== "boolean") return;
      setIsChatCollapsed((prev) => {
        if (!collapsed && prev) setSplitPosition(lastValidSplitPosition.current);
        return collapsed;
      });
    };

    window.addEventListener("chat-toggled", handleChatToggle);
    return () => window.removeEventListener("chat-toggled", handleChatToggle);
  }, []);

  const startDrag = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  return (
    <div
      className={`split-pane-container ${isDragging ? "dragging" : ""} ${isChatCollapsed ? "chat-collapsed" : ""}`}
      ref={splitContainerRef}
    >
      <div
        className="split-pane-left"
        style={{
          width: isChatCollapsed ? "0%" : `${splitPosition}%`,
          transition: isDragging ? "none" : "width 0.3s ease-in-out",
          overflow: "hidden",
          flexShrink: isChatCollapsed ? 1 : 0,
          flexGrow: 0,
          opacity: isChatCollapsed ? 0 : 1,
        }}
      >
        {left}
      </div>

      <div
        className="split-pane-divider"
        onMouseDown={startDrag}
        onTouchStart={startDrag}
        style={{
          display: isChatCollapsed ? "none" : "block",
          width: isChatCollapsed ? "0px" : "6px",
        }}
      />

      <div
        className="split-pane-right"
        style={{
          width: isChatCollapsed ? "100%" : `calc(100% - ${splitPosition}% - 6px)`,
          transition: isDragging ? "none" : "width 0.3s ease-in-out",
          flexGrow: 1,
          flexShrink: 0,
        }}
      >
        {right}
      </div>
    </div>
  );
};

export default SplitPane;
