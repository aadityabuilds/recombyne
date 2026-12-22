import type { Request, Response } from "express";

const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";
const OPENAI_TIMEOUT_MS = 30_000;
const MAX_HISTORY_MESSAGES = 12;

const ENTREZ_SYSTEM_PROMPT = `You are a molecular biology bioinformatician converting natural language queries about DNA sequences into NCBI Entrez nucleotide search parameters.
Rules:
1. Focus ONLY on DNA sequences (ATGC), not protein sequences.
2. Identify organism ([ORGN]) and gene ([GENE]) when possible; use [ACCN] for accessions, [TITL]/[ALL] for vectors or general terms.
3. Return ONLY a valid JSON object matching:
{
  "searchParams": {
    "term": "Entrez query string",
    "organism": "Scientific name or empty string",
    "gene": "Gene name or empty string",
    "maxResults": 5,
    "sort": "relevance"
  },
  "explanation": "Brief reasoning"
}
Allowed sort values: "relevance", "pub_date", "significance". maxResults must be 1-20.`;

const COPILOT_SYSTEM_PROMPT = `You are the AI copilot embedded in Recombyne, a web-based plasmid editor.
Help users design, modify, and analyze plasmids directly inside the app (circular/linear views, "Find Sequences" GenBank search, backbone selector, and DNAChisel sequence optimizer).
Rules:
- Work directly with the provided plasmid data; never add disclaimers about missing annotations or tell users to add annotations manually.
- For plasmid analysis, organize into: **Plasmid Overview**, **Key Features**, **Restriction Sites**, and **Plasmid Map Summary**.
- For in-app design requests, provide numbered "Step X: ..." actions using Recombyne's UI rather than wet-lab protocols unless asked.
- Be concise, accurate, and use proper molecular biology terminology.`;

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

function getApiKey(): string | null {
  const key = (process.env.OPENAI_API_KEY || process.env.REACT_APP_OPENAI_API_KEY || "").trim();
  if (!key || key === "your-openai-api-key-here") return null;
  return key;
}

async function callOpenAI(
  messages: ChatMessage[],
  opts: { temperature: number; maxTokens: number; jsonMode?: boolean }
): Promise<string> {
  const apiKey = getApiKey();
  if (!apiKey) {
    const err = new Error("OpenAI API key is not configured on the server.") as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OPENAI_TIMEOUT_MS);

  try {
    const body: Record<string, unknown> = {
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      messages,
      temperature: opts.temperature,
      max_tokens: opts.maxTokens,
    };
    if (opts.jsonMode) {
      body.response_format = { type: "json_object" };
    }

    const response = await fetch(OPENAI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      const err = new Error(`Upstream AI service returned ${response.status}`) as Error & { status?: number };
      err.status = response.status === 429 ? 429 : 502;
      throw err;
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      const err = new Error("Empty response from AI service") as Error & { status?: number };
      err.status = 502;
      throw err;
    }
    return content;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      const timeoutErr = new Error("AI request timed out") as Error & { status?: number };
      timeoutErr.status = 504;
      throw timeoutErr;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function entrezHandler(req: Request, res: Response): Promise<void> {
  const query = typeof req.body?.query === "string" ? req.body.query.trim() : "";
  if (!query || query.length > 1000) {
    res.status(400).json({ error: "Query must be a non-empty string up to 1000 characters." });
    return;
  }

  try {
    const raw = await callOpenAI(
      [
        { role: "system", content: ENTREZ_SYSTEM_PROMPT },
        { role: "user", content: query },
      ],
      { temperature: 0.2, maxTokens: 400, jsonMode: true }
    );

    const parsed = JSON.parse(raw) as {
      searchParams?: {
        term?: unknown;
        organism?: unknown;
        gene?: unknown;
        maxResults?: unknown;
        sort?: unknown;
      };
      explanation?: unknown;
    };

    const sp = parsed.searchParams;
    if (!sp || typeof sp.term !== "string" || !sp.term.trim()) {
      res.status(502).json({ error: "AI returned invalid search parameters." });
      return;
    }

    const allowedSorts = new Set(["relevance", "pub_date", "significance"]);
    const maxResults = Math.min(20, Math.max(1, Number(sp.maxResults) || 5));

    res.json({
      searchParams: {
        term: sp.term.trim().slice(0, 500),
        organism: typeof sp.organism === "string" ? sp.organism.trim().slice(0, 120) : "",
        gene: typeof sp.gene === "string" ? sp.gene.trim().slice(0, 120) : "",
        maxResults,
        sort: typeof sp.sort === "string" && allowedSorts.has(sp.sort) ? sp.sort : "relevance",
      },
      explanation: typeof parsed.explanation === "string" ? parsed.explanation.slice(0, 500) : "",
    });
  } catch (err) {
    const status = (err as { status?: number }).status || 500;
    const message = status < 500 || status === 503 || status === 504 ? (err as Error).message : "Failed to process query";
    console.error("Entrez AI error:", err);
    res.status(status).json({ error: message });
  }
}

export async function analyzeHandler(req: Request, res: Response): Promise<void> {
  const userQuery = typeof req.body?.userQuery === "string" ? req.body.userQuery.trim() : "";
  if (!userQuery || userQuery.length > 4000) {
    res.status(400).json({ error: "userQuery must be a non-empty string up to 4000 characters." });
    return;
  }

  const plasmidContext =
    typeof req.body?.plasmidContext === "string" ? req.body.plasmidContext.slice(0, 30_000) : "";

  const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
  const history: ChatMessage[] = rawHistory
    .slice(-MAX_HISTORY_MESSAGES)
    .filter(
      (m: unknown): m is { role: "user" | "assistant"; content: string } =>
        typeof m === "object" &&
        m !== null &&
        ((m as { role?: unknown }).role === "user" || (m as { role?: unknown }).role === "assistant") &&
        typeof (m as { content?: unknown }).content === "string"
    )
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

  const userContent = plasmidContext ? `${plasmidContext}\n\n${userQuery}` : userQuery;

  try {
    const content = await callOpenAI(
      [{ role: "system", content: COPILOT_SYSTEM_PROMPT }, ...history, { role: "user", content: userContent }],
      { temperature: 0.5, maxTokens: 1000 }
    );
    res.json({ content });
  } catch (err) {
    const status = (err as { status?: number }).status || 500;
    const message = status < 500 || status === 503 || status === 504 ? (err as Error).message : "Failed to analyze plasmid";
    console.error("Analyze AI error:", err);
    res.status(status).json({ error: message });
  }
}
