import type { AppStore } from "../store";

const API_TIMEOUT_MS = 35_000;
const MAX_HISTORY_MESSAGES = 12;

const COMPLEMENT: Record<string, string> = {
  A: "T",
  T: "A",
  G: "C",
  C: "G",
  a: "t",
  t: "a",
  g: "c",
  c: "g",
};

const COMMON_ENZYMES: ReadonlyArray<[string, string]> = [
  ["EcoRI", "GAATTC"],
  ["BamHI", "GGATCC"],
  ["HindIII", "AAGCTT"],
  ["XhoI", "CTCGAG"],
  ["NdeI", "CATATG"],
  ["XbaI", "TCTAGA"],
  ["SalI", "GTCGAC"],
  ["NcoI", "CCATGG"],
  ["NotI", "GCGGCCGC"],
  ["SacI", "GAGCTC"],
];

export interface EntrezSearchParams {
  term: string;
  organism: string;
  gene: string;
  maxResults: number;
  sort: string;
}

export interface ChatHistoryItem {
  sender: string;
  text: string;
}

export function calculateGCContent(sequence: string): string {
  if (!sequence) return "0.0";
  let gc = 0;
  for (let i = 0; i < sequence.length; i++) {
    const ch = sequence.charCodeAt(i);
    if (ch === 71 || ch === 67 || ch === 103 || ch === 99) gc++;
  }
  return ((gc / sequence.length) * 100).toFixed(1);
}

function reverseComplement(seq: string): string {
  const out = new Array<string>(seq.length);
  for (let i = 0; i < seq.length; i++) {
    const ch = seq[seq.length - 1 - i];
    out[i] = COMPLEMENT[ch] ?? ch;
  }
  return out.join("");
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
    }
    return data as T;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Request timed out. Please try again.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function convertNaturalLanguageToEntrezParams(
  query: string
): Promise<{ searchParams: EntrezSearchParams; explanation: string }> {
  return postJson("/api/ai/entrez", { query });
}

interface RawAnnotation {
  name?: string;
  type?: string;
  start?: number;
  end?: number;
  forward?: boolean;
  notes?: Record<string, unknown>;
}

interface ProcessedFeature {
  name: string;
  type: string;
  start: number;
  end: number;
  direction: "Forward" | "Reverse";
  length: number;
  notes: Record<string, string>;
  snippet?: string;
}

interface PlasmidSummaryData {
  name: string;
  size: number;
  circular: "Circular" | "Linear";
  gcContent: string;
  sequence: string;
  features: ProcessedFeature[];
  partsCount: number;
  primersCount: number;
  description: string;
  source: string;
}

export function getPlasmidDataForAI(store: AppStore): PlasmidSummaryData | { error: string } {
  const editorState = (store?.getState() as { VectorEditor?: { DemoEditor?: { sequenceData?: Record<string, unknown> } } })
    ?.VectorEditor?.DemoEditor;
  const seqData = editorState?.sequenceData;
  if (!seqData) {
    return { error: "No sequence data available in the editor." };
  }

  const sequence = typeof seqData.sequence === "string" ? seqData.sequence : "";
  const rawFeatures = Array.isArray(seqData.features) ? (seqData.features as RawAnnotation[]) : [];

  const features: ProcessedFeature[] = rawFeatures.map((f) => {
    const start0 = typeof f.start === "number" ? f.start : 0;
    const end0 = typeof f.end === "number" ? f.end : 0;
    const forward = f.forward !== false;

    const notes: Record<string, string> = {};
    if (f.notes && typeof f.notes === "object") {
      for (const [k, v] of Object.entries(f.notes)) {
        if (v !== undefined && v !== null) {
          notes[k] = Array.isArray(v) ? v.join(", ") : String(v);
        }
      }
    }

    let snippet: string | undefined;
    if (sequence && typeof f.start === "number" && typeof f.end === "number" && end0 >= start0) {
      const sliceLen = Math.min(30, end0 - start0 + 1);
      const rawSlice = forward
        ? sequence.slice(start0, start0 + sliceLen)
        : reverseComplement(sequence.slice(Math.max(start0, end0 - sliceLen + 1), end0 + 1));
      snippet = end0 - start0 + 1 > 30 ? `${rawSlice}...` : rawSlice;
    }

    return {
      name: f.name || "Unnamed feature",
      type: f.type || "unknown",
      start: start0 + 1,
      end: end0 + 1,
      direction: forward ? "Forward" : "Reverse",
      length: typeof f.start === "number" && typeof f.end === "number" ? end0 - start0 + 1 : 0,
      notes,
      snippet,
    };
  });

  return {
    name: typeof seqData.name === "string" && seqData.name ? seqData.name : "Unnamed Plasmid",
    size: sequence.length,
    circular: seqData.circular === true ? "Circular" : "Linear",
    gcContent: `${calculateGCContent(sequence)}%`,
    sequence,
    features,
    partsCount: Array.isArray(seqData.parts) ? seqData.parts.length : 0,
    primersCount: Array.isArray(seqData.primers) ? seqData.primers.length : 0,
    description: typeof seqData.description === "string" ? seqData.description : "",
    source: typeof seqData.source === "string" ? seqData.source : "",
  };
}

function buildPlasmidContext(data: PlasmidSummaryData): string {
  const lines: string[] = [
    "Here is the plasmid currently loaded in the Recombyne editor:",
    "",
    "PLASMID OVERVIEW:",
    `- Name: ${data.name}`,
    `- Size: ${data.size} bp`,
    `- Topology: ${data.circular}`,
    `- GC Content: ${data.gcContent}`,
    `- Description: ${data.description || "None provided"}`,
    `- Source: ${data.source || "Unknown"}`,
    `- Elements: ${data.features.length} features, ${data.partsCount} parts, ${data.primersCount} primers`,
  ];

  if (data.features.length > 0) {
    lines.push("", "FEATURE DETAILS:");
    const sorted = [...data.features].sort((a, b) => a.start - b.start);
    for (const f of sorted) {
      const arrow = f.direction === "Forward" ? "→" : "←";
      const noteText = Object.entries(f.notes)
        .slice(0, 4)
        .map(([k, v]) => `${k}: ${v}`)
        .join("; ");
      lines.push(
        `- ${arrow} ${f.name} (${f.type}) [${f.start}-${f.end}, ${f.length} bp]${noteText ? ` | ${noteText}` : ""}${
          f.snippet ? ` | ${f.snippet}` : ""
        }`
      );
    }
  }

  if (data.sequence) {
    const upper = data.sequence.toUpperCase();
    const isCircular = data.circular === "Circular";
    const sites: string[] = [];
    for (const [enzyme, site] of COMMON_ENZYMES) {
      const searchSeq =
        isCircular && upper.length >= site.length ? upper + upper.slice(0, site.length - 1) : upper;
      const positions: number[] = [];
      let pos = searchSeq.indexOf(site);
      while (pos !== -1 && pos < upper.length) {
        positions.push(pos + 1);
        pos = searchSeq.indexOf(site, pos + 1);
      }
      if (positions.length > 0) {
        sites.push(`${enzyme} (${site}): ${positions.join(", ")}`);
      }
    }
    lines.push("", "RESTRICTION ENZYME SITES:", sites.length > 0 ? sites.join("\n") : "No common restriction sites found");
  }

  return lines.join("\n");
}

export async function analyzePlasmidWithAI(
  store: AppStore,
  userQuery: string,
  messageHistory: ChatHistoryItem[] = []
): Promise<string> {
  try {
    const plasmidData = getPlasmidDataForAI(store);
    const plasmidContext = "error" in plasmidData ? "" : buildPlasmidContext(plasmidData);

    const history = messageHistory
      .slice(1)
      .slice(-MAX_HISTORY_MESSAGES)
      .map((m) => ({
        role: (m.sender === "user" ? "user" : "assistant") as "user" | "assistant",
        content: m.text,
      }));

    const { content } = await postJson<{ content: string }>("/api/ai/analyze", {
      userQuery,
      plasmidContext,
      history,
    });
    return content;
  } catch (error) {
    const msg = (error instanceof Error ? error.message : "Unexpected error").replace(/\.+$/, "");
    return `I'm having trouble processing your request: ${msg}. Please try again.`;
  }
}

export default {
  convertNaturalLanguageToEntrezParams,
  getPlasmidDataForAI,
  analyzePlasmidWithAI,
};
