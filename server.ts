import "dotenv/config";
import http from "http";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

const ALLOWED_AUDIO_MIMES = new Map<string, string>([
  ["audio/wav", "audio/wav"],
  ["audio/wave", "audio/wav"],
  ["audio/x-wav", "audio/wav"],
  ["audio/webm", "audio/webm"],
  ["audio/mp4", "audio/mp4"],
  ["audio/x-m4a", "audio/mp4"],
  ["audio/m4a", "audio/mp4"],
  ["audio/aac", "audio/aac"],
  ["audio/ogg", "audio/ogg"],
  ["audio/opus", "audio/ogg"],
  ["audio/mpeg", "audio/mp3"],
  ["audio/mp3", "audio/mp3"],
]);

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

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

function normalizeAudioMime(rawMime: unknown): string | null {
  if (typeof rawMime !== "string") return null;
  const base = rawMime.split(";")[0]?.trim().toLowerCase() ?? "";
  return ALLOWED_AUDIO_MIMES.get(base) ?? null;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(Object.assign(new Error("Request timed out"), { code: "TIMEOUT" }));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function mapApiError(err: unknown) {
  const errObj = err as { code?: string; status?: number; message?: string };
  const msg = String(errObj?.message ?? "");
  if (errObj?.code === "TIMEOUT") {
    return {
      status: 504,
      code: "TIMEOUT",
      messageUrdu: "جواب میں دیر ہو گئی۔ دوبارہ بھیجیں۔",
      messageEnglish: "Request timed out. Please resend.",
    };
  }
  if (
    errObj?.status === 429 ||
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED")
  ) {
    return {
      status: 429,
      code: "RATE_LIMIT",
      messageUrdu: "ابھی بہت زیادہ درخواستیں آ رہی ہیں۔ تھوڑی دیر بعد بھیجیں۔",
      messageEnglish: "Too many requests right now. Please try again shortly.",
    };
  }
  return {
    status: 502,
    code: "API_ERROR",
    messageUrdu: "آواز سمجھنے میں مسئلہ آ گیا۔ دوبارہ بھیجیں۔",
    messageEnglish: "Could not process audio. Please resend.",
  };
}

// Compact single-call schema for POST /api/voice-turn
const VOICE_TURN_SCHEMA = {
  type: "object",
  properties: {
    transcriptUrdu: {
      type: "string",
      description: "Exact transcript in Urdu script ONLY (never Devanagari/Hindi).",
    },
    intent: {
      type: "string",
      enum: [
        "bill",
        "catalogue",
        "rates",
        "khata",
        "sales",
        "confirm_yes",
        "confirm_no",
        "stop",
        "undo",
        "unclear",
      ],
    },
    actions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: [
              "add_items",
              "update_item",
              "remove_item",
              "set_customer",
              "set_tendered",
              "finish_bill",
              "clear_bill",
              "add_products",
              "update_rate",
              "get_balance",
              "list_debtors",
              "record_payment",
              "sales_summary",
              "undo",
              "confirm_yes",
              "confirm_no",
              "stop",
            ],
          },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                nameUrdu: { type: "string" },
                alias: { type: "string" },
                saleType: { type: "string", enum: ["qty", "amount"] },
                quantity: { type: "number" },
                unit: { type: "string" },
                amount: { type: "number" },
                ratePerUnit: { type: "number" },
                rateUnit: { type: "string" },
                localLabelUrdu: { type: "string" },
                localLabelEnglish: { type: "string" },
                emoji: { type: "string" },
                unclear: { type: "boolean" },
              },
              required: ["nameUrdu", "saleType"],
            },
          },
          products: {
            type: "array",
            items: {
              type: "object",
              properties: {
                nameUrdu: { type: "string" },
                alias: { type: "string" },
                unit: { type: "string" },
                pricePerUnit: { type: "number" },
                unclear: { type: "boolean" },
              },
              required: ["nameUrdu", "unit"],
            },
          },
          targetName: { type: "string" },
          customerName: { type: "string" },
          isKhata: { type: "boolean" },
          paymentType: { type: "string", enum: ["cash", "online", "khata", "split"] },
          amount: { type: "number" },
          cashPaidNow: { type: "number" },
          onlinePaidNow: { type: "number" },
          tenderedAmount: { type: "number" },
          paidConfirmed: { type: "boolean" },
          period: { type: "string", enum: ["today", "yesterday", "last_7_days"] },
          note: { type: "string" },
          quantity: { type: "number" },
          unit: { type: "string" },
          ratePerUnit: { type: "number" },
        },
        required: ["type"],
      },
    },
    unclearReason: { type: "string" },
  },
  required: ["transcriptUrdu", "intent", "actions"],
};

const VOICE_SYSTEM_PROMPT = `You parse Pakistani kiryana shopkeeper speech (Urdu, Punjabi, Roman Urdu, English) into ONE compact JSON action list.

SCRIPT:
- transcriptUrdu and item nameUrdu MUST be in Urdu script ONLY. NEVER output Devanagari/Hindi characters!

COMMON CONFUSIONS (listen carefully):
- "آدھ" (half, 0.5) vs "آٹھ" (8) — e.g. "آدھ پاؤ پتی" = 125 g (NOT 8 pao!)
- "ڈھائی" / "اڑھائی" = 2.5
- "ڈیڑھ" = 1.5
- "پونے دو" = 1.75, "سوا" = 1.25, "ساڑھے تین" = 3.5
- "پاؤ" = 250 g, "آدھ پاؤ" = 125 g, "تین پاؤ" = 750 g, "سیر" = 1 kg, "درجن" = 12 piece
- "پانچ" (5) vs "پچاس" (50)
- "ساٹھ" (60) vs "سات" (7)
- If a single item's quantity, name, or price is genuinely unclear, set unclear: true on that item instead of guessing!

SALE TYPE (CRITICAL — pick ONE per bill line):
- A number directly before a countable item (WITHOUT "ka/ki/ke/rupay") is ALWAYS a QUANTITY in pieces, NEVER rupees: e.g. "چھ انڈے" / "6 anday" -> saleType="qty", quantity=6, unit="piece" (NOT amount=6, NOT ratePerUnit=6); "دو صابن" -> quantity=2, unit="piece"; "تین بریڈ" -> quantity=3, unit="piece". Only treat a number as rupees when accompanied by "ka/ki/ke/rupay" or unit price context (e.g. "60 ke anday", "انڈا 30 روپے کا").
- "number + ka/ki/ke + item" (e.g. "50 ki patti", "100 ka doodh", "سو کا تیل"): saleType="amount", amount=50 (or 100), NEVER put that rupee number in ratePerUnit or quantity.
- "item + number + wala/wali" or "number rupay kilo" (e.g. "do kilo cheeni 150 wali", "adh pao patti 2000 rupay kilo"): saleType="qty", quantity & unit, ratePerUnit=150 (or 2000), rateUnit="kg".
- Quantity only with no price (e.g. "do kilo cheeni"): saleType="qty", quantity=2, unit="kg", omit ratePerUnit (the app fills from catalogue!).

CASH DEFAULT & PAYMENT WORDS:
- "paise mil gaye", "پیسے مل گئے", "paid", "de diye", "دے دیے", "mil gaye" for full bill (NO khata/udhaar/baaki words) -> finish_bill { paymentType:"cash", paidConfirmed:true } (include tenderedAmount if note or cash amount given, e.g. "1000 ka note diya hai, paise mil gaye" -> tenderedAmount:1000, paidConfirmed:true).
- "500 ka note diya" alone (no paid words) -> set_tendered { tenderedAmount:500, paidConfirmed:false }.
- "300 de diye baaki khate mein Aslam ke" -> finish_bill { paymentType:"split", cashPaidNow:300, customerName:"Aslam", paidConfirmed:false } (if they also name a rupee amount for khata, e.g. "100 de diye, 500 khate mein", include amount:500 too).
- "Aslam ke khate mein likh do" / "udhaar" -> set_customer { customerName:"Aslam", isKhata:true } + finish_bill { paymentType:"khata", customerName:"Aslam", paidConfirmed:false } (or just set_customer if more items were spoken in the same sentence). If the speaker names a specific rupee amount for khata/online/cash payment (e.g. "Aslam ke khate mein 600 likh do" or "online 500"), include amount:600 (or 500) on finish_bill so the app can check it against the bill total.
- "bas" / "بس" / "ho gaya" -> if confirming end of hands-free turn with an open bill, emit finish_bill { paymentType:"cash", paidConfirmed:false }. If just stopping listening with no bill, emit stop.
- "haan" / "جی" / "ہاں" / "yes" / "theek hai" -> intent:"confirm_yes", actions:[{ type:"confirm_yes" }].
- "nahi" / "نہیں" / "no" / "rehne do" -> intent:"confirm_no", actions:[{ type:"confirm_no" }].
- "wapas" / "undo" -> intent:"undo", actions:[{ type:"undo" }].

CATALOGUE & RATES:
- Bulk adding shop items (e.g. "cheeni 150 kilo, Surf Excel packet 50", or when context=catalogue): intent:"catalogue", action type:"add_products" with products:[{ nameUrdu, alias, unit, pricePerUnit }].
- Updating one item's permanent price (e.g. "cheeni ab 155", "patti 2100 kar do", or context=rates): intent:"rates", action type:"update_rate" with targetName, ratePerUnit, unit.

KHATA & SALES:
- "Aslam ka kitna baqi hai?" -> get_balance { customerName:"Aslam" }.
- "sab se zyada udhaar kis ka?" -> list_debtors.
- "Bilal ne 500 de diye" (payment to khata, NOT open cash bill) -> record_payment { customerName:"Bilal", amount:500 }.
- "aaj / kal / 7 din ki sale" -> sales_summary { period:"today"|"yesterday"|"last_7_days" }.

NEVER calculate totals. Match item/customer spelling to the shop vocabulary below whenever possible.`;

// Strip any stray Devanagari characters if a model ever drifts (last-line guard)
function hasDevanagari(str: string): boolean {
  return /[\u0900-\u097F]/.test(str);
}

const app = express();
app.disable("x-powered-by");

// Dedicated separate schema for My Items bulk voice add (NEVER mixes with bill actions or update_rate)
const CATALOGUE_PRODUCTS_SCHEMA = {
  type: "object",
  properties: {
    transcriptUrdu: {
      type: "string",
      description: "Exact transcript in Urdu script ONLY (never Devanagari/Hindi).",
    },
    products: {
      type: "array",
      description: "EVERY single product mentioned in the audio, in the EXACT order spoken. Never omit any item even if it already exists in the shop list.",
      items: {
        type: "object",
        properties: {
          nameUrdu: {
            type: "string",
            description: "Product name in Urdu script ONLY (e.g. چینی, پتی, گھی, سرف ایکسل, انڈا).",
          },
          alias: {
            type: "string",
            description: "Short Roman Urdu or English alias (e.g. cheeni, sugar, patti, Surf Excel, egg).",
          },
          unit: {
            type: "string",
            description: "Selling unit: kg, litre, packet, piece, dozen, metre, or custom unit name.",
          },
          pricePerUnit: {
            type: "number",
            description: "Price in PKR per unit. Omit or set -1 if genuinely unclear (NEVER guess).",
          },
          unclear: {
            type: "boolean",
            description: "True only if this item's name or price was genuinely unclear.",
          },
        },
        required: ["nameUrdu", "unit"],
      },
    },
  },
  required: ["transcriptUrdu", "products"],
};

const CATALOGUE_SYSTEM_PROMPT = `You extract a Pakistani kiryana shopkeeper's spoken product & price list into JSON.

RULES:
- Extract EVERY SINGLE product spoken, in the EXACT order spoken. NEVER skip, merge, or drop any item — even if it already appears in the shop's list!
- transcriptUrdu and nameUrdu MUST be in Urdu script ONLY. NEVER output Devanagari/Hindi characters.
- Do NOT classify items as "new" or "updated" — simply list ALL items in products[].
- Units:
  - "kilo" / "کلو" / "ser" -> "kg"
  - "litre" / "لیٹر" -> "litre"
  - "packet" / "پیکٹ" -> "packet"
  - "dozen" / "درجن" -> "dozen"
  - "metre" / "میٹر" -> "metre"
  - "ka" / "ki" / "ke" / "piece" / "پیس" / "عدد" (like "anda 30 rupay ka") -> "piece"
- Watch Pakistani Urdu number confusions: آدھ vs آٹھ, پانچ vs پچاس, ساٹھ vs سات.
- If a price is unclear, set pricePerUnit to -1 and unclear to true. Do NOT omit the item!`;

function estimateTranscriptProductCount(transcript: string): number {
  const clean = (transcript || "").trim();
  if (!clean) return 0;

  // Strategy 1: count comma/newline/semicolon/and separated segments that look like items (contain words or digits)
  const segments = clean
    .split(/[،,;\n]+|\s+اور\s+|\s+and\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && /[\u0600-\u06FFa-zA-Z0-9]/.test(s));

  // Strategy 2: count numeric price occurrences (e.g. "150 ... 2000 ... 560 ... 50 ... 30")
  const normDigits = clean
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
  const priceNumbers = normDigits.match(/\d+(?:\.\d+)?/g) ?? [];

  if (segments.length >= 2) {
    return Math.max(segments.length, priceNumbers.length);
  }
  if (priceNumbers.length >= 2) {
    return priceNumbers.length;
  }
  return segments.length >= 1 ? 1 : 0;
}

function normalizeCatalogueProducts(raw: unknown): Array<{
  nameUrdu: string;
  alias: string;
  unit: string;
  pricePerUnit: number | null;
  unclear: boolean;
}> {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 80)
    .map((item) => {
      const obj = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      const nameUrdu = typeof obj.nameUrdu === "string" ? obj.nameUrdu.trim().slice(0, 80) : "";
      const alias = typeof obj.alias === "string" ? obj.alias.trim().slice(0, 80) : "";
      const unitRaw = typeof obj.unit === "string" && obj.unit.trim() ? obj.unit.trim().slice(0, 24) : "piece";
      const priceNum =
        typeof obj.pricePerUnit === "number"
          ? obj.pricePerUnit
          : Number(obj.pricePerUnit);
      const validPrice =
        Number.isFinite(priceNum) && priceNum > 0
          ? Math.round(priceNum * 100) / 100
          : null;
      return {
        nameUrdu: nameUrdu && !hasDevanagari(nameUrdu) ? nameUrdu : alias || nameUrdu,
        alias,
        unit: unitRaw,
        pricePerUnit: validPrice,
        unclear: Boolean(obj.unclear) || validPrice === null,
      };
    })
    .filter((p) => p.nameUrdu.length > 0);
}

// --- 1. Single Fast Voice Turn Endpoint ---
app.post(
  "/api/voice-turn",
  express.json({ limit: "8mb" }),
  async (req: Request, res: Response) => {
    const reqStarted = Date.now();
    const ip = getClientIp(req);
    if (!checkRateLimit(httpBuckets, ip, 90, 5 * 60 * 1000)) {
      res.status(429).json({
        code: "RATE_LIMIT",
        messageUrdu: "تھوڑی دیر رک کر دوبارہ کوشش کریں۔",
        messageEnglish: "Too many requests. Please wait a moment.",
      });
      return;
    }

    if (!ai) {
      res.status(503).json({
        code: "MISSING_KEY",
        messageUrdu: "آواز سروس ابھی دستیاب نہیں۔",
        messageEnglish: "Voice service is not configured.",
      });
      return;
    }

    const body = req.body as {
      audioBase64?: unknown;
      mimeType?: unknown;
      text?: unknown;
      context?: unknown;
      vocab?: {
        products?: Array<{ nameUrdu?: string; alias?: string; unit?: string; pricePerUnit?: number }>;
        customers?: string[];
      };
    };

    const hasAudio =
      typeof body?.audioBase64 === "string" && body.audioBase64.trim().length > 0;
    const hasText = typeof body?.text === "string" && body.text.trim().length > 0;
    if (!hasAudio && !hasText) {
      res.status(400).json({
        code: "EMPTY_INPUT",
        messageUrdu: "کچھ سنا نہیں گیا۔ دوبارہ بولیں۔",
        messageEnglish: "No audio or text received.",
      });
      return;
    }

    const modeContext =
      body?.context === "catalogue" || body?.context === "rates"
        ? body.context
        : "bill";

    const vocabProducts = Array.isArray(body?.vocab?.products)
      ? body.vocab!.products.slice(0, 100)
          .map((p) => `${p.nameUrdu || ""}${p.alias ? `(${p.alias})` : ""}:${p.pricePerUnit || 0}/${p.unit || ""}`)
          .filter((s) => s.length > 3)
          .join(", ")
      : "";
    const vocabCustomers = Array.isArray(body?.vocab?.customers)
      ? body.vocab!.customers.slice(0, 80).filter((c) => typeof c === "string" && c.trim()).join(", ")
      : "";

    const modelName = process.env.VOICE_MODEL || "gemini-3.5-flash-lite";

    try {
      let cleanedBase64 = "";
      let safeMime = "audio/wav";
      let safeText = "";

      if (hasAudio) {
        cleanedBase64 = (body.audioBase64 as string)
          .replace(/^data:audio\/[^;]+;base64,/, "")
          .replace(/\s+/g, "");
        if (cleanedBase64.length < 300) {
          res.status(400).json({
            code: "EMPTY_AUDIO",
            messageUrdu: "آواز بہت چھوٹی تھی۔ دوبارہ بولیں۔",
            messageEnglish: "Recording was too short.",
          });
          return;
        }
        if (cleanedBase64.length > 7_500_000) {
          res.status(413).json({
            code: "AUDIO_TOO_LARGE",
            messageUrdu: "آواز بہت لمبی ہے (زیادہ سے زیادہ 45 سیکنڈ)۔",
            messageEnglish: "Recording is too long (max 45s).",
          });
          return;
        }
        safeMime = normalizeAudioMime(body.mimeType) ?? "audio/wav";
      } else {
        safeText = (body.text as string).trim().slice(0, 1000);
      }

      // Dedicated My Items bulk-add path: separate products-only schema + count check + retry once
      if (modeContext === "catalogue") {
        const vocabNamesOnly = Array.isArray(body?.vocab?.products)
          ? body.vocab!.products
              .slice(0, 80)
              .map((p) => `${p.nameUrdu || ""}${p.alias ? `(${p.alias})` : ""}`)
              .filter(Boolean)
              .join(", ")
          : "";

        const runCatalogueCall = async (extraInstruction = "") => {
          const promptText = `Extract EVERY single grocery product and its price in order into products[] (never skip existing items).${
            vocabNamesOnly ? ` Known spelling hints: ${vocabNamesOnly}.` : ""
          }${extraInstruction ? ` ${extraInstruction}` : ""} Return transcriptUrdu (Urdu script only, never Devanagari) and products[].`;

          const catInput = hasAudio
            ? [
                { type: "audio" as const, mime_type: safeMime, data: cleanedBase64 },
                { type: "text" as const, text: promptText },
              ]
            : `${promptText}\nUser text: ${safeText}`;

          const interaction = await withTimeout(
            ai.interactions.create({
              model: modelName,
              input: catInput,
              system_instruction: CATALOGUE_SYSTEM_PROMPT,
              generation_config: { thinking_level: "minimal" },
              response_format: {
                type: "text",
                mime_type: "application/json",
                schema: CATALOGUE_PRODUCTS_SCHEMA,
              },
              store: false,
            }),
            13_000
          );

          const rawText = interaction.output_text?.trim();
          if (!rawText) {
            return { transcriptUrdu: "", products: [] };
          }
          const parsed = JSON.parse(rawText) as Record<string, unknown>;
          const transcript =
            typeof parsed.transcriptUrdu === "string"
              ? parsed.transcriptUrdu.trim().slice(0, 1000)
              : "";
          if (hasDevanagari(transcript)) {
            return { transcriptUrdu: "", products: [] };
          }
          return {
            transcriptUrdu: transcript,
            products: normalizeCatalogueProducts(parsed.products),
          };
        };

        let result = await runCatalogueCall();
        let expectedCount = estimateTranscriptProductCount(result.transcriptUrdu);
        let retried = false;

        if (expectedCount > 0 && result.products.length < expectedCount) {
          retried = true;
          const retryResult = await runCatalogueCall(
            `IMPORTANT: Your first attempt returned only ${result.products.length} item(s), but the transcript "${result.transcriptUrdu}" appears to mention ${expectedCount} items. Extract ALL ${expectedCount} items in order into products[] without dropping any.`
          );
          if (retryResult.products.length >= result.products.length) {
            result = retryResult;
            expectedCount = Math.max(
              expectedCount,
              estimateTranscriptProductCount(retryResult.transcriptUrdu)
            );
          }
        }

        res.json({
          transcriptUrdu: result.transcriptUrdu,
          intent: result.products.length > 0 ? "catalogue" : "unclear",
          products: result.products,
          actions:
            result.products.length > 0
              ? [{ type: "add_products", products: result.products }]
              : [],
          expectedCount,
          retried,
          serverMs: Date.now() - reqStarted,
          model: modelName,
        });
        return;
      }

      // Unchanged voice billing / rates / khata path
      const contextHeader = `Context: ${modeContext}.${vocabProducts ? ` Shop items: ${vocabProducts}.` : ""}${vocabCustomers ? ` Customers: ${vocabCustomers}.` : ""}`;
      const input = hasAudio
        ? [
            { type: "audio" as const, mime_type: safeMime, data: cleanedBase64 },
            {
              type: "text" as const,
              text: `${contextHeader} Return transcriptUrdu (Urdu script only, never Devanagari), intent, and actions.`,
            },
          ]
        : `${contextHeader}\nUser text: ${safeText}\nReturn transcriptUrdu (Urdu script only), intent, and actions.`;

      const interaction = await withTimeout(
        ai.interactions.create({
          model: modelName,
          input,
          system_instruction: VOICE_SYSTEM_PROMPT,
          generation_config: { thinking_level: "minimal" },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: VOICE_TURN_SCHEMA,
          },
          store: false,
        }),
        13_000
      );

      const jsonText = interaction.output_text?.trim();
      if (!jsonText) {
        res.json({
          transcriptUrdu: "",
          intent: "unclear",
          actions: [],
          unclearReason: "empty",
          serverMs: Date.now() - reqStarted,
        });
        return;
      }

      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const transcriptUrdu =
        typeof parsed.transcriptUrdu === "string"
          ? parsed.transcriptUrdu.trim().slice(0, 1000)
          : "";

      if (hasDevanagari(transcriptUrdu)) {
        res.json({
          transcriptUrdu: "",
          intent: "unclear",
          actions: [],
          unclearReason: "script_mismatch",
          serverMs: Date.now() - reqStarted,
        });
        return;
      }

      res.json({
        transcriptUrdu,
        intent: typeof parsed.intent === "string" ? parsed.intent : "unclear",
        actions: Array.isArray(parsed.actions) ? parsed.actions.slice(0, 12) : [],
        unclearReason:
          typeof parsed.unclearReason === "string" ? parsed.unclearReason : undefined,
        serverMs: Date.now() - reqStarted,
        model: modelName,
      });
    } catch (err) {
      console.error("[/api/voice-turn] error:", err);
      const mapped = mapApiError(err);
      res.status(mapped.status).json(mapped);
    }
  }
);

// --- 2. TTS Endpoint (for Munshi voice replies & Sunein) ---
app.post(
  "/api/tts",
  express.json({ limit: "8kb" }),
  async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(httpBuckets, ip, 60, 5 * 60 * 1000)) {
      res.status(429).json({ code: "RATE_LIMIT" });
      return;
    }

    if (!audioAi) {
      res.status(503).json({ code: "MISSING_KEY" });
      return;
    }

    const body = req.body as { text?: unknown; lang?: unknown };
    const text =
      typeof body?.text === "string" ? body.text.trim().slice(0, 400) : "";
    if (!text) {
      res.status(400).json({ code: "EMPTY_TEXT" });
      return;
    }
    const language = body?.lang === "en" ? "en-US" : "ur-PK";

    try {
      const interaction = await withTimeout(
        audioAi.interactions.create({
          model: "gemini-3.8-flash-lite-tts",
          input: [
            {
              type: "text",
              text,
              annotations: [
                {
                  type: "speech_metadata",
                  style:
                    language === "ur-PK"
                      ? "Warm, respectful, natural Pakistani shop assistant voice speaking concise Urdu"
                      : "Warm, clear voice reading a short grocery update",
                },
              ],
            },
          ],
          response_format: { type: "audio" },
          generation_config: {
            speech_config: [{ language, voice: "Charon" }],
          },
          store: false,
        }),
        8_000
      );

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ code: "TTS_EMPTY" });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || "audio/wav",
      });
    } catch (err) {
      console.error("[/api/tts] error:", err);
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("429") || /rate limit|quota/i.test(msg)) {
        res.status(429).json({ code: "TTS_RATE_LIMIT" });
        return;
      }
      res.status(502).json({ code: "TTS_ERROR" });
    }
  }
);

// --- 3. Register Scan & Rate List Photo OCR ---
const REGISTER_SCAN_SCHEMA = {
  type: "object",
  properties: {
    rows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          balance: { type: "number" },
          phone: { type: "string" },
          date: { type: "string" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          unclearReason: { type: "string" },
          box: {
            type: "object",
            properties: {
              ymin: { type: "number" },
              xmin: { type: "number" },
              ymax: { type: "number" },
              xmax: { type: "number" },
            },
            required: ["ymin", "xmin", "ymax", "xmax"],
          },
        },
        required: ["name", "confidence", "box"],
      },
    },
  },
  required: ["rows"],
};

const RATE_LIST_SCAN_SCHEMA = {
  type: "object",
  properties: {
    rows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          nameUrdu: { type: "string" },
          alias: { type: "string" },
          unit: { type: "string" },
          pricePerUnit: { type: "number" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          unclearReason: { type: "string" },
          box: {
            type: "object",
            properties: {
              ymin: { type: "number" },
              xmin: { type: "number" },
              ymax: { type: "number" },
              xmax: { type: "number" },
            },
            required: ["ymin", "xmin", "ymax", "xmax"],
          },
        },
        required: ["nameUrdu", "unit", "confidence", "box"],
      },
    },
  },
  required: ["rows"],
};

app.post(
  "/api/scan-register",
  express.json({ limit: "12mb" }),
  async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(httpBuckets, ip, 30, 5 * 60 * 1000)) {
      res.status(429).json({
        code: "RATE_LIMIT",
        messageUrdu: "تھوڑی دیر رک کر دوبارہ کوشش کریں۔",
        messageEnglish: "Too many scans right now. Please wait a moment.",
      });
      return;
    }

    if (!ai) {
      res.status(503).json({
        code: "MISSING_KEY",
        messageUrdu: "اسکین سروس ابھی دستیاب نہیں۔",
        messageEnglish: "Scan service is not configured.",
      });
      return;
    }

    const body = req.body as {
      imageBase64?: unknown;
      mimeType?: unknown;
      mode?: unknown;
    };
    const mode = body?.mode === "rates" ? "rates" : "register";
    const rawBase64 = typeof body?.imageBase64 === "string" ? body.imageBase64 : "";
    const cleaned = rawBase64
      .replace(/^data:image\/[^;]+;base64,/, "")
      .replace(/\s+/g, "");

    if (cleaned.length < 400) {
      res.status(400).json({
        code: "EMPTY_IMAGE",
        messageUrdu: "تصویر خالی یا خراب ہے۔ دوبارہ تصویر لیں۔",
        messageEnglish: "Image is empty or invalid. Please retake.",
      });
      return;
    }
    if (cleaned.length > 10_000_000) {
      res.status(413).json({
        code: "IMAGE_TOO_LARGE",
        messageUrdu: "تصویر بہت بڑی ہے، براہ کرم چھوٹی تصویر چنیں۔",
        messageEnglish: "Image is too large. Please upload a smaller photo.",
      });
      return;
    }

    const rawMime =
      typeof body?.mimeType === "string"
        ? body.mimeType.trim().toLowerCase()
        : "image/jpeg";
    const safeMime = ALLOWED_IMAGE_MIMES.has(rawMime) ? rawMime : "image/jpeg";

    const clamp = (v: unknown, def: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(1000, Math.round(n))) : def;
    };

    const runScanCall = async (useFallbackModel: boolean) => {
      const scanModel = useFallbackModel ? "gemini-helium" : "gemini-3.5-flash-lite";
      const genConfig = useFallbackModel
        ? { thinking_level: mode === "rates" ? ("low" as const) : ("medium" as const) }
        : { thinking_level: "minimal" as const, temperature: 0 };

      if (mode === "rates") {
        const interaction = await withTimeout(
          ai.interactions.create({
            model: scanModel,
            input: [
              { type: "image", mime_type: safeMime, data: cleaned },
              {
                type: "text",
                text: "Extract every grocery product row from this handwritten or printed Pakistani shop rate list (Urdu, English, or mixed). For each row return nameUrdu (Urdu script), alias (Roman/English if written), unit (kg, litre, piece, packet, dozen, metre, or custom), pricePerUnit in PKR (-1 if smudged/unclear, NEVER guess!), confidence (high/medium/low), short Urdu unclearReason if needed, and box {ymin,xmin,ymax,xmax} in 0..1000 coordinates.",
              },
            ],
            system_instruction:
              "You are an expert OCR reader for Pakistani kiryana shop rate lists. Always write nameUrdu in Urdu script (never Devanagari). Never guess unreadable prices — set pricePerUnit to -1 and mark confidence 'low'.",
            generation_config: genConfig,
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: RATE_LIST_SCAN_SCHEMA,
            },
            store: false,
          }),
          25_000
        );

        const jsonText = interaction.output_text?.trim();
        if (!jsonText) return null;
        const parsed = JSON.parse(jsonText) as { rows?: unknown[] };
        const rawRows = Array.isArray(parsed?.rows) ? parsed.rows : [];
        return rawRows
          .slice(0, 80)
          .map((r) => {
            const obj = r && typeof r === "object" ? (r as Record<string, unknown>) : {};
            const priceNum =
              typeof obj.pricePerUnit === "number"
                ? obj.pricePerUnit
                : Number(obj.pricePerUnit);
            const validPrice =
              Number.isFinite(priceNum) && priceNum > 0
                ? Math.round(priceNum * 100) / 100
                : null;
            const boxObj =
              obj.box && typeof obj.box === "object"
                ? (obj.box as Record<string, unknown>)
                : {};
            return {
              nameUrdu:
                typeof obj.nameUrdu === "string"
                  ? obj.nameUrdu.trim().slice(0, 80)
                  : "",
              alias:
                typeof obj.alias === "string" ? obj.alias.trim().slice(0, 80) : "",
              unit:
                typeof obj.unit === "string" && obj.unit.trim()
                  ? obj.unit.trim().slice(0, 24)
                  : "piece",
              pricePerUnit: validPrice,
              confidence:
                validPrice === null
                  ? "low"
                  : obj.confidence === "high" ||
                      obj.confidence === "medium" ||
                      obj.confidence === "low"
                    ? obj.confidence
                    : "medium",
              unclearReason:
                typeof obj.unclearReason === "string"
                  ? obj.unclearReason.trim().slice(0, 140)
                  : "",
              box: {
                ymin: clamp(boxObj.ymin, 0),
                xmin: clamp(boxObj.xmin, 0),
                ymax: clamp(boxObj.ymax, 100),
                xmax: clamp(boxObj.xmax, 1000),
              },
            };
          })
          .filter((row) => row.nameUrdu.length > 0 && !hasDevanagari(row.nameUrdu));
      }

      const interaction = await withTimeout(
        ai.interactions.create({
          model: scanModel,
          input: [
            { type: "image", mime_type: safeMime, data: cleaned },
            {
              type: "text",
              text: "Extract every handwritten customer khata row from this Pakistani shop register page (Urdu, English, or mixed). For each row return name, balance in PKR (set -1 if any digit is smudged/unclear — NEVER guess!), optional phone, optional date, confidence (high/medium/low), short Urdu unclearReason if needed, and normalized bounding box {ymin,xmin,ymax,xmax} in 0..1000 coordinates.",
            },
          ],
          system_instruction:
            "You are an expert OCR reader for handwritten Pakistani kiryana shop khata registers in Urdu, English, and mixed script. Be strictly honest about unclear handwriting: if any digit or name is smudged, faint, or crossed out, mark confidence 'low', set balance to -1 if illegible, and explain briefly in Urdu unclearReason. Never invent numbers.",
          generation_config: genConfig,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: REGISTER_SCAN_SCHEMA,
          },
          store: false,
        }),
        25_000
      );

      const jsonText = interaction.output_text?.trim();
      if (!jsonText) return null;

      const parsed = JSON.parse(jsonText) as { rows?: unknown[] };
      const rawRows = Array.isArray(parsed?.rows) ? parsed.rows : [];
      return rawRows
        .slice(0, 60)
        .map((r) => {
          const obj = r && typeof r === "object" ? (r as Record<string, unknown>) : {};
          const balNum =
            typeof obj.balance === "number" ? obj.balance : Number(obj.balance);
          const validBal =
            Number.isFinite(balNum) && balNum >= 0
              ? Math.round(balNum * 100) / 100
              : null;
          const boxObj =
            obj.box && typeof obj.box === "object"
              ? (obj.box as Record<string, unknown>)
              : {};
          const confidence =
            obj.confidence === "high" ||
            obj.confidence === "medium" ||
            obj.confidence === "low"
              ? obj.confidence
              : validBal === null
                ? "low"
                : "medium";
          return {
            name: typeof obj.name === "string" ? obj.name.trim().slice(0, 80) : "",
            balance: validBal,
            phone:
              typeof obj.phone === "string" ? obj.phone.trim().slice(0, 30) : "",
            date: typeof obj.date === "string" ? obj.date.trim().slice(0, 30) : "",
            confidence: validBal === null ? "low" : confidence,
            unclearReason:
              typeof obj.unclearReason === "string"
                ? obj.unclearReason.trim().slice(0, 140)
                : "",
            box: {
              ymin: clamp(boxObj.ymin, 0),
              xmin: clamp(boxObj.xmin, 0),
              ymax: clamp(boxObj.ymax, 100),
              xmax: clamp(boxObj.xmax, 1000),
            },
          };
        })
        .filter((row) => row.name.length > 0);
    };

    try {
      let rows: unknown[] | null = null;
      let firstErr: unknown = null;

      try {
        rows = await runScanCall(false);
      } catch (err) {
        firstErr = err;
      }

      // Retry once with gemini-helium if first attempt failed, timed out, or returned no rows
      if (!rows || rows.length === 0) {
        try {
          const retryRows = await runScanCall(true);
          if (retryRows && retryRows.length > 0) {
            rows = retryRows;
          }
        } catch (retryErr) {
          if (!rows) {
            throw retryErr ?? firstErr;
          }
        }
      }

      if (!rows) {
        if (firstErr) throw firstErr;
        res.status(422).json({
          code: "SCAN_EMPTY",
          messageUrdu:
            mode === "rates"
              ? "اس تصویر پر کوئی واضح سامان نہیں ملا۔"
              : "اس صفحے پر کوئی واضح کھاتہ نام نہیں ملا۔",
          messageEnglish:
            mode === "rates"
              ? "No legible rate rows were found."
              : "No legible khata rows were found on this page.",
        });
        return;
      }

      res.json({ rows });
    } catch (err) {
      console.error("[/api/scan-register] error:", err);
      const mapped = mapApiError(err);
      res.status(mapped.status).json(mapped);
    }
  }
);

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
