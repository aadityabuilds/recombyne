import React, { useState, useEffect } from "react";
import "../styles/SequenceOptimizerModal.css";

interface GCContentConstraint {
  type: "EnforceGCContent";
  enabled: boolean;
  mini: number;
  maxi: number;
  window: number;
}
interface AvoidPatternConstraint {
  type: "AvoidPattern";
  enabled: boolean;
  pattern: string;
}
interface AvoidHairpinsConstraint {
  type: "AvoidHairpins";
  enabled: boolean;
  hairpin_window: number;
  stem_size: number;
}
type Constraint = GCContentConstraint | AvoidPatternConstraint | AvoidHairpinsConstraint;

interface CodonOptimizeObjective {
  type: "CodonOptimize";
  enabled: boolean;
  species: string;
  location: [number, number];
}

interface SequenceOptimizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  sequence: string;
  onOptimizeComplete: (optimizedSequence: string, summary: string) => void;
}

const PATTERN_OPTIONS = [
  ["BsaI_site", "BsaI Site"],
  ["BsmBI_site", "BsmBI Site"],
  ["BbsI_site", "BbsI Site"],
  ["SapI_site", "SapI Site"],
  ["EcoRI_site", "EcoRI Site"],
  ["BamHI_site", "BamHI Site"],
  ["XhoI_site", "XhoI Site"],
  ["NdeI_site", "NdeI Site"],
] as const;

const SPECIES_OPTIONS = [
  ["e_coli", "E. coli"],
  ["h_sapiens", "H. sapiens"],
  ["s_cerevisiae", "S. cerevisiae"],
  ["c_elegans", "C. elegans"],
  ["b_subtilis", "B. subtilis"],
  ["d_melanogaster", "D. melanogaster"],
] as const;

function formatSummary(raw?: string): string {
  if (!raw) return "";
  return raw
    .replace(/===> SUCCESS/g, "SUCCESS")
    .replace(/✔PASS ┍/g, "PASS ")
    .replace(/[├│┍]/g, "")
    .replace(/Passed\s*[!.]/g, "Passed")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .join("\n");
}

const SequenceOptimizerModal: React.FC<SequenceOptimizerModalProps> = ({
  isOpen,
  onClose,
  sequence,
  onOptimizeComplete,
}) => {
  const [isLoading, setIsLoading] = useState(false);
  const [optimizationError, setOptimizationError] = useState<string | null>(null);
  const [isCircular, setIsCircular] = useState(false);
  const [constraints, setConstraints] = useState<Constraint[]>([
    { type: "EnforceGCContent", enabled: true, mini: 0.3, maxi: 0.7, window: 50 },
    { type: "AvoidPattern", enabled: false, pattern: "BsaI_site" },
    { type: "AvoidHairpins", enabled: false, hairpin_window: 200, stem_size: 6 },
  ]);
  const [objectives, setObjectives] = useState<CodonOptimizeObjective[]>([
    { type: "CodonOptimize", enabled: false, species: "e_coli", location: [0, 0] },
  ]);
  const [selectedRegion, setSelectedRegion] = useState({ start: 0, end: sequence ? sequence.length : 0 });

  useEffect(() => {
    if (!isOpen) return;
    setOptimizationError(null);
    setIsLoading(false);
    setSelectedRegion({ start: 0, end: sequence ? sequence.length : 0 });
  }, [isOpen, sequence]);

  const codonEnabled = objectives.some((o) => o.type === "CodonOptimize" && o.enabled);
  const regionLen = selectedRegion.end - selectedRegion.start;
  const selectionWarning =
    codonEnabled && regionLen % 3 !== 0
      ? `Warning: For codon optimization, the selected region length (${regionLen} bp) should be divisible by 3. The optimization will adjust the selection automatically.`
      : null;

  const updateConstraint = (index: number, patch: Partial<Constraint>) => {
    setConstraints((prev) => prev.map((c, i) => (i === index ? ({ ...c, ...patch } as Constraint) : c)));
  };

  const updateObjective = (index: number, patch: Partial<CodonOptimizeObjective>) => {
    setObjectives((prev) => prev.map((o, i) => (i === index ? { ...o, ...patch } : o)));
  };

  const handleOptimize = async () => {
    if (!sequence) {
      setOptimizationError("No sequence provided for optimization");
      return;
    }

    setIsLoading(true);
    setOptimizationError(null);

    try {
      const activeConstraints = constraints.filter((c) => c.enabled).map(({ enabled: _e, ...rest }) => rest);
      const activeObjectives = objectives
        .filter((o) => o.enabled)
        .map(({ enabled: _e, ...rest }) => ({
          ...rest,
          location: [selectedRegion.start, selectedRegion.end] as [number, number],
        }));

      const response = await fetch("/api/dna-optimization", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sequence,
          constraints: activeConstraints,
          objectives: activeObjectives,
          isCircular,
        }),
      });

      const result = (await response.json().catch(() => null)) as {
        success?: boolean;
        fallback?: boolean;
        error?: string;
        details?: string;
        optimized_sequence?: string;
        constraints_summary?: string;
        objectives_summary?: string;
      } | null;

      if (!response.ok || !result?.success || !result.optimized_sequence) {
        throw new Error(result?.error || result?.details || `Optimization failed (${response.status})`);
      }

      const heading = result.fallback
        ? "**Optimization Skipped (DNAChisel Not Installed)**"
        : "**Successfully Optimized DNA Sequence**";
      const summary = [
        heading,
        formatSummary(result.constraints_summary),
        formatSummary(result.objectives_summary),
        `Sequence length: ${result.optimized_sequence.length} bp`,
      ]
        .filter(Boolean)
        .join("\n\n");

      onOptimizeComplete(result.optimized_sequence, summary);
      onClose();
    } catch (err) {
      setOptimizationError(err instanceof Error ? err.message : "An unknown error occurred");
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="sequence-optimizer-modal-overlay">
      <div className="sequence-optimizer-modal">
        <div className="sequence-optimizer-header">
          <h2>Optimize DNA Sequence</h2>
          <button className="close-button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="sequence-optimizer-content">
          <div className="optimization-section">
            <label className="section-label">Sequence Properties</label>
            <div className="checkbox-option">
              <input
                type="checkbox"
                id="circular-checkbox"
                checked={isCircular}
                onChange={() => setIsCircular((v) => !v)}
              />
              <label htmlFor="circular-checkbox">Circular Sequence</label>
            </div>

            <div className="region-selector">
              <label>Selected Region:</label>
              <div className="region-inputs">
                <input
                  type="number"
                  value={selectedRegion.start}
                  min={0}
                  max={sequence ? sequence.length - 1 : 0}
                  onChange={(e) =>
                    setSelectedRegion((r) => ({
                      ...r,
                      start: Math.max(0, Math.min(parseInt(e.target.value, 10) || 0, r.end)),
                    }))
                  }
                />
                <span>to</span>
                <input
                  type="number"
                  value={selectedRegion.end}
                  min={selectedRegion.start}
                  max={sequence ? sequence.length : 0}
                  onChange={(e) =>
                    setSelectedRegion((r) => ({
                      ...r,
                      end: Math.min(sequence.length, Math.max(parseInt(e.target.value, 10) || 0, r.start)),
                    }))
                  }
                />
              </div>
              {selectionWarning && <div className="selection-warning">{selectionWarning}</div>}
            </div>
          </div>

          <div className="optimization-section">
            <label className="section-label">Constraints</label>
            {constraints.map((constraint, index) => (
              <div key={constraint.type} className="optimization-option">
                <div className="checkbox-option">
                  <input
                    type="checkbox"
                    id={`constraint-${index}`}
                    checked={constraint.enabled}
                    onChange={() => updateConstraint(index, { enabled: !constraint.enabled })}
                  />
                  <label htmlFor={`constraint-${index}`}>{constraint.type}</label>
                </div>

                {constraint.enabled && (
                  <div className="parameter-inputs">
                    {constraint.type === "EnforceGCContent" && (
                      <>
                        <div className="parameter-group">
                          <label>Min GC:</label>
                          <input
                            type="number"
                            value={constraint.mini}
                            min={0}
                            max={1}
                            step={0.1}
                            onChange={(e) => updateConstraint(index, { mini: parseFloat(e.target.value) || 0 })}
                          />
                        </div>
                        <div className="parameter-group">
                          <label>Max GC:</label>
                          <input
                            type="number"
                            value={constraint.maxi}
                            min={0}
                            max={1}
                            step={0.1}
                            onChange={(e) => updateConstraint(index, { maxi: parseFloat(e.target.value) || 0 })}
                          />
                        </div>
                        <div className="parameter-group">
                          <label>Window:</label>
                          <input
                            type="number"
                            value={constraint.window}
                            min={10}
                            onChange={(e) => updateConstraint(index, { window: parseInt(e.target.value, 10) || 10 })}
                          />
                        </div>
                      </>
                    )}

                    {constraint.type === "AvoidPattern" && (
                      <div className="parameter-group">
                        <label>Pattern:</label>
                        <select
                          value={constraint.pattern}
                          onChange={(e) => updateConstraint(index, { pattern: e.target.value })}
                        >
                          {PATTERN_OPTIONS.map(([val, label]) => (
                            <option key={val} value={val}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {constraint.type === "AvoidHairpins" && (
                      <>
                        <div className="parameter-group">
                          <label>Window:</label>
                          <input
                            type="number"
                            value={constraint.hairpin_window}
                            min={50}
                            onChange={(e) =>
                              updateConstraint(index, { hairpin_window: parseInt(e.target.value, 10) || 50 })
                            }
                          />
                        </div>
                        <div className="parameter-group">
                          <label>Stem Size:</label>
                          <input
                            type="number"
                            value={constraint.stem_size}
                            min={3}
                            max={10}
                            onChange={(e) => updateConstraint(index, { stem_size: parseInt(e.target.value, 10) || 6 })}
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="optimization-section">
            <label className="section-label">Objectives</label>
            {objectives.map((objective, index) => (
              <div key={objective.type} className="optimization-option">
                <div className="checkbox-option">
                  <input
                    type="checkbox"
                    id={`objective-${index}`}
                    checked={objective.enabled}
                    onChange={() => updateObjective(index, { enabled: !objective.enabled })}
                  />
                  <label htmlFor={`objective-${index}`}>{objective.type}</label>
                </div>

                {objective.enabled && (
                  <div className="parameter-inputs">
                    <div className="parameter-group">
                      <label>Species:</label>
                      <select
                        value={objective.species}
                        onChange={(e) => updateObjective(index, { species: e.target.value })}
                      >
                        {SPECIES_OPTIONS.map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {optimizationError && (
            <div className="optimization-error">
              <h4>Optimization Error</h4>
              <p>{optimizationError}</p>
              <div className="error-help">
                If this problem persists, try the following:
                <ul>
                  <li>Check that the server is running</li>
                  <li>Make sure Python and DNAChisel are properly installed</li>
                  <li>If using CodonOptimize, ensure the region is divisible by 3</li>
                  <li>Try with fewer constraints</li>
                </ul>
              </div>
            </div>
          )}
        </div>

        <div className="sequence-optimizer-footer">
          <button className="cancel-button" onClick={onClose}>
            Cancel
          </button>
          <button className="optimize-button" onClick={handleOptimize} disabled={isLoading}>
            {isLoading ? "Optimizing..." : "Optimize Sequence"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SequenceOptimizerModal;
