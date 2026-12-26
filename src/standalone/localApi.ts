import { GoogleGenAI } from "@google/genai";
import {
  handleScanRegister,
  handleTts,
  handleVoiceTurn,
  type ApiRequest,
  type ApiResponse,
} from "../lib/geminiCore";
import { readGeminiKey } from "../lib/runtime";

type Handler = (
  req: ApiRequest,
  res: ApiResponse,
  ai: GoogleGenAI | null
) => Promise<void>;

const ROUTES: Record<string, Handler> = {
  "/api/voice-turn": handleVoiceTurn,
  "/api/scan-register": handleScanRegister,
  "/api/tts": handleTts,
};

const MISSING_KEY = {
  code: "MISSING_KEY",
  messageUrdu:
    "آواز اور تصویر کے لیے سیٹنگز میں اپنی مفت Gemini key ڈالیں۔ بل ہاتھ سے بھی بن سکتا ہے۔",
  messageEnglish:
    "Add your free Gemini key in Settings to use voice and photos. You can still make bills by hand.",
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function runHandler(handler: Handler, body: unknown): Promise<Response> {
  const key = readGeminiKey();
  if (!key) return jsonResponse(503, MISSING_KEY);

  let status = 200;
  let payload: unknown = null;
  const res: ApiResponse = {
    status(code) {
      status = code;
      return res;
    },
    json(value) {
      payload = value;
      return value;
    },
  };
  await handler({ body }, res, new GoogleGenAI({ apiKey: key }));
  return jsonResponse(status, payload);
}

/** Answers the app's own /api calls on the device, using the same code as the server. */
export function installLocalApi(): void {
  const networkFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const handler = typeof input === "string" ? ROUTES[input] : undefined;
    if (!handler) return networkFetch(input, init);
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    const signal = init?.signal;
    if (!signal) return runHandler(handler, body);
    return new Promise<Response>((resolve, reject) => {
      const stop = () => reject(new DOMException("Aborted", "AbortError"));
      if (signal.aborted) return stop();
      signal.addEventListener("abort", stop, { once: true });
      runHandler(handler, body).then(resolve, reject);
    });
  };
}
