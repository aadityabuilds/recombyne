import dotenv from "dotenv";
const envMode = process.env.NODE_ENV || "development";
dotenv.config({ path: `.env.${envMode}.local` });
dotenv.config({ path: `.env.${envMode}` });
dotenv.config({ path: ".env.local" });
dotenv.config();
import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import dnaOptimization from "./src/server/api/dna-optimization";
import { analyzeHandler, entrezHandler } from "./src/server/api/openai";

const app = express();
const PORT = Number(process.env.SERVER_PORT) || 3001;
const HOST = process.env.SERVER_HOST || "127.0.0.1";

const EXPLICIT_ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS
  ? new Set(
      process.env.ALLOWED_ORIGINS.split(",")
        .map((o) => o.trim())
        .filter(Boolean)
    )
  : null;

function isAllowedOrigin(origin: string): boolean {
  if (EXPLICIT_ALLOWED_ORIGINS) {
    return EXPLICIT_ALLOWED_ORIGINS.has(origin);
  }
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

app.disable("x-powered-by");

// Security headers
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  next();
});

// Strict CORS allowlist
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || isAllowedOrigin(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Origin not allowed by CORS"));
      }
    },
    methods: ["GET", "POST", "OPTIONS"],
  })
);

app.use(express.json({ limit: "1mb" }));

// Lightweight per-IP rate limiter (30 requests / 60s)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of rateBuckets) {
    if (bucket.resetAt <= now) rateBuckets.delete(ip);
  }
}, RATE_WINDOW_MS);
cleanupTimer.unref();

app.use("/api", (req: Request, res: Response, next: NextFunction) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const bucket = rateBuckets.get(ip);

  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    next();
    return;
  }

  if (bucket.count >= RATE_MAX_REQUESTS) {
    res.status(429).json({ error: "Too many requests. Please try again shortly." });
    return;
  }

  bucket.count += 1;
  next();
});

// Routes
app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ status: "ok" });
});
app.post("/api/dna-optimization", dnaOptimization);
app.post("/api/ai/entrez", entrezHandler);
app.post("/api/ai/analyze", analyzeHandler);

// Safe error handling middleware (no raw stack/internal message leaks)
app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Server error:", err.message);
  if (err.message === "Origin not allowed by CORS") {
    res.status(403).json({ error: "Forbidden origin" });
    return;
  }
  if (err.type === "entity.too.large") {
    res.status(413).json({ error: "Request payload too large" });
    return;
  }
  if (err instanceof SyntaxError && err.status === 400) {
    res.status(400).json({ error: "Invalid JSON payload" });
    return;
  }
  res.status(500).json({ error: "Internal Server Error" });
});

app.listen(PORT, HOST, () => {
  console.log(`API Server running on http://${HOST}:${PORT}`);
});
