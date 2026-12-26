import type { AppErrorState, VoiceTurnResponse } from "../types";

export interface VoiceVocab {
  products: Array<{ nameUrdu: string; alias?: string; unit: string; pricePerUnit: number }>;
  customers: Array<{ name: string }>;
}

export interface VoiceTurnClientResult {
  ok: true;
  data: VoiceTurnResponse;
  elapsedMs: number;
  serverMs: number | null;
}

export interface VoiceTurnClientFailure {
  ok: false;
  error: AppErrorState;
  canResend: boolean;
  elapsedMs: number;
}

async function postVoiceTurnOnce(
  bodyPayload: Record<string, unknown>,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch("/api/voice-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Calls the single fast POST /api/voice-turn endpoint.
 * Retries ONCE automatically on network/timeout/5xx failure.
 * On second failure, keeps the recording and returns canResend: true ("دوبارہ بھیجیں").
 */
export async function sendVoiceTurn(input: {
  wavBase64?: string;
  text?: string;
  context?: "bill" | "catalogue" | "rates";
  vocab: VoiceVocab;
}): Promise<VoiceTurnClientResult | VoiceTurnClientFailure> {
  const started = performance.now();

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      ok: false,
      canResend: Boolean(input.wavBase64),
      elapsedMs: Math.round(performance.now() - started),
      error: {
        kind: "offline",
        canResend: Boolean(input.wavBase64),
        messageUrdu: "انٹرنیٹ بند ہے۔ نیٹ چیک کر کے دوبارہ بھیجیں۔",
        messageEnglish: "You appear to be offline. Check connection and resend.",
      },
    };
  }

  const payload: Record<string, unknown> = {
    context: input.context ?? "bill",
    vocab: {
      products: input.vocab.products.slice(0, 120).map((p) => ({
        nameUrdu: p.nameUrdu,
        alias: p.alias || "",
        unit: p.unit,
        pricePerUnit: p.pricePerUnit,
      })),
      customers: input.vocab.customers.slice(0, 100).map((c) => c.name),
    },
  };

  if (input.wavBase64) {
    payload.audioBase64 = input.wavBase64;
    payload.mimeType = "audio/wav";
  }
  if (input.text) {
    payload.text = input.text.trim();
  }

  let lastErr: unknown = null;
  let lastStatus = 0;
  let lastJson: Record<string, unknown> | null = null;

  // Try up to 2 times (initial + 1 automatic retry)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await postVoiceTurnOnce(payload, 14_000);
      lastStatus = res.status;
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      lastJson = json;

      if (res.ok && json) {
        const data: VoiceTurnResponse = {
          transcriptUrdu:
            typeof json.transcriptUrdu === "string" ? json.transcriptUrdu : "",
          intent: (typeof json.intent === "string"
            ? json.intent
            : "unclear") as VoiceTurnResponse["intent"],
          actions: Array.isArray(json.actions)
            ? (json.actions as VoiceTurnResponse["actions"])
            : [],
          products: Array.isArray(json.products)
            ? (json.products as VoiceTurnResponse["products"])
            : undefined,
          expectedCount:
            typeof json.expectedCount === "number" ? json.expectedCount : undefined,
          retried: typeof json.retried === "boolean" ? json.retried : undefined,
          unclearReason:
            typeof json.unclearReason === "string" ? json.unclearReason : undefined,
        };
        return {
          ok: true,
          data,
          elapsedMs: Math.round(performance.now() - started),
          serverMs: typeof json.serverMs === "number" ? json.serverMs : null,
        };
      }

      // Do not retry client-side 4xx errors except 408/429
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        break;
      }
    } catch (err) {
      lastErr = err;
    }
  }

  const isAbort = (lastErr as { name?: string })?.name === "AbortError";
  const isRateLimit = lastStatus === 429 || lastJson?.code === "RATE_LIMIT";
  const canResend = Boolean(input.wavBase64);

  return {
    ok: false,
    canResend,
    elapsedMs: Math.round(performance.now() - started),
    error: {
      kind: isRateLimit ? "rate_limit" : isAbort ? "timeout" : "api_error",
      canResend,
      messageUrdu:
        (typeof lastJson?.messageUrdu === "string" && lastJson.messageUrdu) ||
        (isAbort
          ? "جواب میں دیر ہو گئی۔ آپ دوبارہ بھیج سکتے ہیں۔"
          : isRateLimit
            ? "تھوڑی دیر رک کر دوبارہ بھیجیں۔"
            : "آواز بھیجنے میں مسئلہ آیا۔ دوبارہ بھیجیں۔"),
      messageEnglish:
        (typeof lastJson?.messageEnglish === "string" && lastJson.messageEnglish) ||
        (isAbort
          ? "Request timed out. You can resend the same recording."
          : isRateLimit
            ? "Too many requests right now. Please resend in a moment."
            : "Could not send audio. Tap Resend to try again."),
    },
  };
}
