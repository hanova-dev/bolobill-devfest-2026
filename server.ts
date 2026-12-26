import "dotenv/config";
import http from "http";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
import {
  handleScanRegister,
  handleTts,
  handleVoiceTurn,
} from "./src/lib/geminiCore.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

// Module-scope clients (per SDK guidelines)
const ai = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    })
  : null;

const audioAi = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      apiVersion: "v1beta",
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    })
  : null;

// --- Per-IP Rate Limiter ---
interface RateBucket {
  count: number;
  resetAt: number;
}
const httpBuckets = new Map<string, RateBucket>();

function getClientIp(req: http.IncomingMessage): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim().slice(0, 64);
  }
  return req.socket?.remoteAddress || "unknown";
}

function checkRateLimit(
  map: Map<string, RateBucket>,
  ip: string,
  maxCount: number,
  windowMs: number
): boolean {
  const now = Date.now();
  if (map.size > 500) {
    for (const [key, bucket] of map) {
      if (bucket.resetAt <= now) map.delete(key);
    }
  }
  const existing = map.get(ip);
  if (!existing || existing.resetAt <= now) {
    map.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxCount) {
    return false;
  }
  existing.count += 1;
  return true;
}

const app = express();
app.disable("x-powered-by");

const FIVE_MINUTES = 5 * 60 * 1000;

function allowRequest(req: Request, res: Response, maxCount: number): boolean {
  if (checkRateLimit(httpBuckets, getClientIp(req), maxCount, FIVE_MINUTES)) {
    return true;
  }
  res.status(429).json({
    code: "RATE_LIMIT",
    messageUrdu: "تھوڑی دیر رک کر دوبارہ کوشش کریں۔",
    messageEnglish: "Too many requests. Please wait a moment.",
  });
  return false;
}

app.post("/api/voice-turn", express.json({ limit: "8mb" }), async (req, res) => {
  if (allowRequest(req, res, 90)) await handleVoiceTurn(req, res, ai);
});

app.post("/api/tts", express.json({ limit: "8kb" }), async (req, res) => {
  if (allowRequest(req, res, 60)) await handleTts(req, res, audioAi);
});

app.post("/api/scan-register", express.json({ limit: "12mb" }), async (req, res) => {
  if (allowRequest(req, res, 30)) await handleScanRegister(req, res, ai);
});

app.use("/api", (_req: Request, res: Response) => {
  res
    .status(404)
    .json({ code: "NOT_FOUND", messageEnglish: "API route not found" });
});

async function startServer() {
  const server = http.createServer(app);

  if (!IS_PROD) {
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`BoloBill server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
