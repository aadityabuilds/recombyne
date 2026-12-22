import React, { useEffect } from "react";
import { Editor, updateEditor } from "@teselagen/ove";
import store from "../store";
import "./EditorPane.css";

const EDITOR_PROPS = {
  editorName: "DemoEditor",
  isFullscreen: false,
  showMenuBar: true,
  height: "100%",
  width: "100%",
  annotationVisibility: {
    features: true,
    parts: true,
    primers: true,
    translations: true,
    orfs: true,
    cutsites: true,
    axis: true,
  },
  annotationLabelVisibility: {
    features: true,
    parts: true,
    primers: true,
  },
  colors: {
    primaryColor: "#0F518A",
    secondaryColor: "#2E8BC0",
    warningColor: "#FF6347",
    reverseSequenceColor: "#FF5722",
    forwardSequenceColor: "#107A40",
    promoter: "#FFB347",
    CDS: "#3FB75C",
    terminator: "#FF3855",
    regulatory: "#A67AC5",
  },
  panelsShown: ["circular", "sequence", "properties"],
};

const EditorPane: React.FC = () => {
  useEffect(() => {
    updateEditor(store, "DemoEditor", {
      sequenceData: {
        circular: true,
        sequence: "",
        features: [],
        primers: [],
        parts: [],
      },
    });
  }, []);

  return (
    <div className="editor-pane">
      <Editor {...EDITOR_PROPS} />
    </div>
  );
};

export default EditorPane;
