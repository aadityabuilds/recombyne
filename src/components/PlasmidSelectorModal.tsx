import React, { useState, useEffect } from "react";
import { updateEditor } from "@teselagen/ove";
import store from "../store";
import { plasmidBackbones, getPlasmidSequence } from "../services/PlasmidBackboneService";
import "./PlasmidSelectorModal.css";

type BackboneCategory = keyof typeof plasmidBackbones;

const CATEGORIES: ReadonlyArray<{ id: BackboneCategory; label: string }> = [
  { id: "mammalian", label: "Mammalian Expression" },
  { id: "bacterial", label: "Bacterial Expression" },
  { id: "cloning", label: "Bacterial Cloning" },
  { id: "synthetic", label: "Synthetic Biology" },
];

interface PlasmidSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PlasmidSelectorModal: React.FC<PlasmidSelectorModalProps> = ({ isOpen, onClose }) => {
  const [selectedCategory, setSelectedCategory] = useState<BackboneCategory>("mammalian");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSelectPlasmid = async (plasmidId: string) => {
    try {
      setIsLoading(true);
      setError(null);
      const sequenceData = await getPlasmidSequence(plasmidId);
      updateEditor(store, "DemoEditor", sequenceData);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load plasmid sequence");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="plasmid-selector-modal">
        <div className="modal-header">
          <h2>Select Plasmid Backbone</h2>
          <button className="close-button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="modal-tabs">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              className={selectedCategory === cat.id ? "active" : ""}
              onClick={() => setSelectedCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="plasmid-list">
          {plasmidBackbones[selectedCategory].map((plasmid) => {
            const hasAddgene = Boolean(plasmid.addgene_id && plasmid.addgene_id !== 1000000);
            return (
              <div key={plasmid.id} className="plasmid-card" onClick={() => handleSelectPlasmid(plasmid.id)}>
                <h3>
                  {plasmid.name}
                  {hasAddgene && <span className="addgene-badge">Addgene</span>}
                </h3>
                <p className="plasmid-description">{plasmid.description}</p>
                <div className="plasmid-details">
                  <span>{plasmid.size} bp</span>
                  <span>{plasmid.source}</span>
                </div>
                <div className="plasmid-features">
                  {plasmid.features.map((feature, idx) => (
                    <span key={idx} className="feature-tag">
                      {feature}
                    </span>
                  ))}
                </div>
                {hasAddgene && (
                  <a
                    href={`https://www.addgene.org/vector-database/${plasmid.addgene_id}/`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="addgene-link"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <svg className="addgene-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
                      <path
                        fill="currentColor"
                        d="M14,3V5H17.59L7.76,14.83L9.17,16.24L19,6.41V10H21V3M19,19H5V5H12V3H5C3.89,3 3,3.9 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V12H19V19Z"
                      />
                    </svg>
                    View on Addgene
                  </a>
                )}
              </div>
            );
          })}
        </div>

        {isLoading && <div className="loading-overlay">Loading sequence...</div>}
        {error && <div className="error-message">{error}</div>}

        <div className="modal-footer">
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
};

export default PlasmidSelectorModal;
