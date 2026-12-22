import React, { useState, useEffect } from "react";
import "./LoadingScreen.css";

interface LoadingScreenProps {
  onFadeComplete: () => void;
}

const LoadingScreen: React.FC<LoadingScreenProps> = ({ onFadeComplete }) => {
  const [isFading, setIsFading] = useState(false);

  useEffect(() => {
    let completeTimer: ReturnType<typeof setTimeout> | undefined;
    const fadeTimer = setTimeout(() => {
      setIsFading(true);
      completeTimer = setTimeout(onFadeComplete, 150);
    }, 300);

    return () => {
      clearTimeout(fadeTimer);
      if (completeTimer) clearTimeout(completeTimer);
    };
  }, [onFadeComplete]);

  return (
    <div className={`loading-screen ${isFading ? "fade-out" : ""}`}>
      <div className="loading-content">
        <img src="/favicon.png" alt="Loading..." className="loading-icon" />
        <h1 className="loading-title">Recombyne</h1>
        <p className="loading-subtitle">Redefining Plasmid Design</p>
      </div>
    </div>
  );
};

export default LoadingScreen;
