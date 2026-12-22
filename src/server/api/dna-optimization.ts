import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import type { Request, Response } from "express";

const MAX_SEQUENCE_LENGTH = 100_000;
const MAX_SPECS = 25;
const MAX_CONCURRENT_JOBS = 2;
const OPTIMIZATION_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const DNA_REGEX = /^[ATGCNatgcn]+$/;

let activeJobs = 0;

function isPlainSpecList(value: unknown): value is Array<Record<string, unknown>> {
  return (
    Array.isArray(value) &&
    value.length <= MAX_SPECS &&
    value.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        !Array.isArray(item) &&
        typeof (item as { type?: unknown }).type === "string"
    )
  );
}

export default function handler(req: Request, res: Response): void {
  const { sequence, constraints = [], objectives = [], isCircular = false } = req.body ?? {};

  if (typeof sequence !== "string" || sequence.length === 0) {
    res.status(400).json({ error: "A non-empty DNA sequence is required." });
    return;
  }
  if (sequence.length > MAX_SEQUENCE_LENGTH) {
    res.status(400).json({ error: `Sequence exceeds maximum length of ${MAX_SEQUENCE_LENGTH} bp.` });
    return;
  }
  if (!DNA_REGEX.test(sequence)) {
    res.status(400).json({ error: "Sequence must contain only valid DNA characters (A, T, G, C, N)." });
    return;
  }
  if (!isPlainSpecList(constraints) || !isPlainSpecList(objectives)) {
    res.status(400).json({ error: `Constraints and objectives must be arrays of up to ${MAX_SPECS} valid specs.` });
    return;
  }
  if (typeof isCircular !== "boolean") {
    res.status(400).json({ error: "isCircular must be a boolean." });
    return;
  }

  if (activeJobs >= MAX_CONCURRENT_JOBS) {
    res.status(429).json({ error: "Too many optimization jobs running. Please try again shortly." });
    return;
  }

  const pythonScript = path.join(process.cwd(), "src", "server", "python", "dna_optimization.py");
  if (!fs.existsSync(pythonScript)) {
    res.status(500).json({ error: "DNA optimization service is unavailable." });
    return;
  }

  activeJobs += 1;
  const child = spawn("python3", [pythonScript], { stdio: ["pipe", "pipe", "pipe"] });

  let stdout = "";
  let stderr = "";
  let finished = false;

  const finish = (status: number, body: Record<string, unknown>) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    activeJobs = Math.max(0, activeJobs - 1);
    if (!res.headersSent) {
      res.status(status).json(body);
    }
  };

  const timer = setTimeout(() => {
    child.kill("SIGKILL");
    finish(504, { error: "DNA optimization timed out." });
  }, OPTIMIZATION_TIMEOUT_MS);

  child.stdout.on("data", (chunk: Buffer) => {
    if (stdout.length + chunk.length > MAX_OUTPUT_BYTES) {
      child.kill("SIGKILL");
      finish(500, { error: "Optimization output exceeded size limit." });
      return;
    }
    stdout += chunk.toString("utf8");
  });

  child.stderr.on("data", (chunk: Buffer) => {
    if (stderr.length < 32_768) {
      stderr += chunk.toString("utf8");
    }
  });

  child.on("error", (err) => {
    console.error("Failed to start Python optimization process:", err.message);
    finish(500, { error: "Failed to run DNA optimization." });
  });

  child.on("close", (code) => {
    if (finished) return;
    if (stderr) console.error("Python optimizer stderr:", stderr.slice(0, 2000));

    try {
      const result = JSON.parse(stdout) as { success?: boolean; error?: string };
      if (code !== 0 || result.success === false) {
        finish(400, { error: result.error || "DNA optimization failed." });
        return;
      }
      finish(200, result);
    } catch {
      finish(500, { error: "Failed to parse DNA optimization results." });
    }
  });

  child.stdin.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code !== "EPIPE") {
      console.error("Python optimizer stdin error:", err.message);
    }
  });

  child.stdin.end(JSON.stringify({ sequence: sequence.toUpperCase(), constraints, objectives, isCircular }));
}
