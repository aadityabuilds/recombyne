import {
  calculateGCContent,
  convertNaturalLanguageToEntrezParams,
  type EntrezSearchParams,
} from "./OpenAIService";

const ENTREZ_BASE_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const GENBANK_DATABASE = "nucleotide";
const DEFAULT_RETURN_MAX = 3;
const FETCH_TIMEOUT_MS = 15_000;
const EMAIL = process.env.REACT_APP_NCBI_EMAIL || "your-email@example.com";
const TOOL_NAME = process.env.REACT_APP_NCBI_TOOL_NAME || "recombyne-plasmid-editor";
const DNA_LINE_RE = /^[ATGCNatgcn]+$/;

export interface ParsedFeature {
  id: string;
  start: number;
  end: number;
  type: string;
  name: string;
  forward: boolean;
  notes: Record<string, string>;
}

export interface GenbankImportResult {
  genbankUrl?: string;
  sequenceData: {
    circular: boolean;
    sequence: string;
    features: ParsedFeature[];
    name: string;
    accession: string;
    organism: string;
    gcContent: string;
  };
}

async function fetchWithTimeout(url: URL): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url.toString(), { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`NCBI API error: ${res.status} ${res.statusText}`);
    }
    return res;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("NCBI request timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchGenbank(searchParams: Partial<EntrezSearchParams>) {
  const { term = "", organism, gene, maxResults = DEFAULT_RETURN_MAX, sort = "relevance" } = searchParams;
  let finalTerm = term;

  if (organism && !finalTerm.includes(`${organism}[ORGN]`)) {
    finalTerm = finalTerm ? `${finalTerm} AND ${organism}[ORGN]` : `${organism}[ORGN]`;
  }
  if (gene && !finalTerm.includes(`${gene}[GENE]`)) {
    finalTerm = finalTerm ? `${finalTerm} AND ${gene}[GENE]` : `${gene}[GENE]`;
  }

  const url = new URL(`${ENTREZ_BASE_URL}/esearch.fcgi`);
  url.searchParams.set("db", GENBANK_DATABASE);
  url.searchParams.set("term", finalTerm);
  url.searchParams.set("retmax", String(maxResults));
  url.searchParams.set("sort", sort);
  url.searchParams.set("retmode", "json");
  url.searchParams.set("tool", TOOL_NAME);
  url.searchParams.set("email", EMAIL);

  const res = await fetchWithTimeout(url);
  return res.json() as Promise<{ esearchresult?: { idlist?: string[] } }>;
}

export async function fetchSequenceDetails(ids: string[]): Promise<string> {
  if (!ids || ids.length === 0) {
    throw new Error("No IDs provided for fetching sequence details");
  }

  const url = new URL(`${ENTREZ_BASE_URL}/efetch.fcgi`);
  url.searchParams.set("db", GENBANK_DATABASE);
  url.searchParams.set("id", ids.join(","));
  url.searchParams.set("rettype", "gb");
  url.searchParams.set("retmode", "text");
  url.searchParams.set("tool", TOOL_NAME);
  url.searchParams.set("email", EMAIL);

  const res = await fetchWithTimeout(url);
  return res.text();
}

export function parseGenbankData(genbankData: string): GenbankImportResult {
  const lines = genbankData.split("\n");
  const seqParts: string[] = [];
  const features: ParsedFeature[] = [];
  let accession = "";
  let name = "";
  let organism = "";
  let inSequence = false;
  let inFeatures = false;
  let currentFeature: ParsedFeature | null = null;
  let lastQualifierKey = "";
  let featureCounter = 1;

  for (const line of lines) {
    if (line.startsWith("ACCESSION")) {
      accession = line.slice(9).trim();
    } else if (line.startsWith("DEFINITION")) {
      name = line.slice(10).trim();
    } else if (line.startsWith("  ORGANISM")) {
      organism = line.slice(10).trim();
    } else if (line.startsWith("FEATURES")) {
      inFeatures = true;
      continue;
    } else if (line.startsWith("ORIGIN")) {
      inFeatures = false;
      inSequence = true;
      continue;
    } else if (line.startsWith("//")) {
      inSequence = false;
      continue;
    }

    if (inFeatures && line.startsWith("     ")) {
      const featureMatch = line.match(/^     (\S+)\s+(.*)/);
      if (featureMatch) {
        const featureType = featureMatch[1];
        const locationText = featureMatch[2].trim();
        const complementMatch = locationText.match(/complement\((\d+)\.\.(\d+)\)/);
        const simpleMatch = complementMatch || locationText.match(/(\d+)\.\.(\d+)/);

        if (simpleMatch) {
          const start = parseInt(simpleMatch[1], 10) - 1;
          const end = parseInt(simpleMatch[2], 10) - 1;
          currentFeature = {
            id: `feature_${featureCounter++}`,
            start,
            end,
            type: featureType,
            name: `${featureType}_${start + 1}-${end + 1}`,
            forward: !complementMatch,
            notes: {},
          };
          lastQualifierKey = "";
          features.push(currentFeature);
        }
      } else if (currentFeature) {
        const trimmed = line.trim();
        const qualifierMatch = trimmed.match(/^\/([^=]+)=?(.*)/);
        if (qualifierMatch) {
          const key = qualifierMatch[1].trim();
          let value = qualifierMatch[2].trim();
          if (value.startsWith('"')) {
            value = value.slice(1);
            value = value.endsWith('"') ? value.slice(0, -1) : `${value} `;
          }
          if ((key === "product" || key === "gene" || key === "label" || key === "note") && value) {
            currentFeature.name = value;
          }
          currentFeature.notes[key] = value;
          lastQualifierKey = key;
        } else if (lastQualifierKey && trimmed.startsWith('"')) {
          currentFeature.notes[lastQualifierKey] += trimmed.replace(/^"|"$/g, "");
        }
      }
    } else if (inSequence) {
      const seqLine = line.replace(/[\d\s]+/g, "");
      if (seqLine && DNA_LINE_RE.test(seqLine)) {
        seqParts.push(seqLine);
      }
    }
  }

  const sequence = seqParts.join("").toUpperCase();
  const lowerName = name.toLowerCase();
  const circular = lowerName.includes("plasmid") || lowerName.includes("vector") || lowerName.includes("circular");

  return {
    sequenceData: {
      circular,
      sequence,
      features,
      name: name || accession,
      accession,
      organism,
      gcContent: calculateGCContent(sequence),
    },
  };
}

export async function convertQueryToSearchParams(naturalLanguageQuery: string): Promise<EntrezSearchParams> {
  const result = await convertNaturalLanguageToEntrezParams(naturalLanguageQuery);
  if (!result?.searchParams) {
    throw new Error("Failed to convert query to search parameters");
  }
  return result.searchParams;
}

export async function importSequenceFromGenbank(naturalLanguageQuery: string): Promise<GenbankImportResult[]> {
  const searchParams = await convertQueryToSearchParams(naturalLanguageQuery);
  const searchResults = await searchGenbank(searchParams);
  const ids = searchResults.esearchresult?.idlist?.slice(0, DEFAULT_RETURN_MAX) ?? [];

  if (ids.length === 0) {
    throw new Error(`No sequences found matching "${naturalLanguageQuery}". Try including specific organism and gene names.`);
  }

  const settled = await Promise.allSettled(
    ids.map(async (id): Promise<GenbankImportResult | null> => {
      const raw = await fetchSequenceDetails([id]);
      const parsed = parseGenbankData(raw);
      const seq = parsed.sequenceData.sequence;
      if (!seq || !DNA_LINE_RE.test(seq)) return null;
      parsed.genbankUrl = `https://www.ncbi.nlm.nih.gov/nuccore/${encodeURIComponent(id)}`;
      return parsed;
    })
  );

  const results = settled
    .filter((r): r is PromiseFulfilledResult<GenbankImportResult | null> => r.status === "fulfilled")
    .map((r) => r.value)
    .filter((r): r is GenbankImportResult => r !== null);

  if (results.length === 0) {
    throw new Error(`No valid DNA sequences found matching "${naturalLanguageQuery}".`);
  }

  return results;
}

export default {
  searchGenbank,
  fetchSequenceDetails,
  parseGenbankData,
  convertQueryToSearchParams,
  importSequenceFromGenbank,
};
