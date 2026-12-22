import React from "react";
import "./TextShimmer.css";

interface TextShimmerProps {
  text?: string;
}

const TextShimmer: React.FC<TextShimmerProps> = ({ text = "Thinking..." }) => (
  <div className="text-shimmer">
    <div className="shimmer-text">{text}</div>
  </div>
);

export default TextShimmer;
