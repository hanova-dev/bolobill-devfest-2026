import type { AppErrorState, Language } from "../types";
import { convertNumbersToHindiSpeech } from "./hindiSpeech";
import { convertNumbersToUrduSpeech } from "./urduWords";

export function mapMicError(err: unknown): AppErrorState {
  const name = (err as { name?: string })?.name ?? "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return {
      kind: "mic_denied",
      messageUrdu:
        "مائیک کی اجازت نہیں ملی۔ براؤزر سیٹنگ میں مائیک کی اجازت دیں، یا نیچے لکھ کر بل بنائیں۔",
      messageEnglish:
        "Microphone permission was denied. Please allow mic access in your browser settings, or type below.",
    };
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return {
      kind: "no_mic",
      messageUrdu:
        "اس ڈیوائس پر مائیک نہیں ملا۔ براہ کرم نیچے لکھ کر بل بنائیں۔",
      messageEnglish:
        "No microphone was found on this device. Please type your order below.",
    };
  }
  return {
    kind: "mic_denied",
    messageUrdu:
      "مائیک شروع نہیں ہو سکا۔ دوبارہ کوشش کریں یا نیچے لکھ کر بل بنائیں۔",
    messageEnglish:
      "Could not start the microphone. Try again or type your order below.",
  };
}

export interface SimpleSpeechVoice {
  name?: string;
  lang: string;
  localService?: boolean;
}

export type DeviceSpeechPlan<T extends SimpleSpeechVoice = SimpleSpeechVoice> =
  | {
      mode: "device";
      voice: T;
      voiceLang: string;
      text: string;
      script: "ur" | "hi" | "en";
    }
  | {
      mode: "server_once";
      text: string;
      lang: Language;
    };

function pickVoiceByOrder<T extends SimpleSpeechVoice>(
  voices: readonly T[],
  prefixes: readonly string[]
): T | undefined {
  for (const prefix of prefixes) {
    const localMatch = voices.find(
      (v) => v.localService && v.lang.toLowerCase().startsWith(prefix)
    );
    if (localMatch) return localMatch;
    const anyMatch = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (anyMatch) return anyMatch;
  }
  return undefined;
}

/**
 * Pure voice-selection decision:
 * 1) For Urdu UI: prefer `ur` device voice with Urdu script -> else `hi` / `hi-IN` voice with
 *    Devanagari template -> else `/api/tts` once.
 * 2) For English UI: prefer `en` device voice -> else `/api/tts` once.
 */
export function selectDeviceSpeechPlan<T extends SimpleSpeechVoice>(
  voices: readonly T[],
  lang: Language,
  urduOrEnSpokenText: string,
  hindiDevanagariText?: string
): DeviceSpeechPlan<T> {
  if (lang === "en") {
    const enVoice = pickVoiceByOrder(voices, ["en-pk", "en-in", "en-gb", "en-us", "en"]);
    if (enVoice) {
      return {
        mode: "device",
        voice: enVoice,
        voiceLang: enVoice.lang,
        text: urduOrEnSpokenText,
        script: "en",
      };
    }
    return { mode: "server_once", text: urduOrEnSpokenText, lang: "en" };
  }

  // 1) Native Urdu voice on device
  const urVoice = pickVoiceByOrder(voices, ["ur-pk", "ur-in", "ur"]);
  if (urVoice) {
    return {
      mode: "device",
      voice: urVoice,
      voiceLang: urVoice.lang,
      text: urduOrEnSpokenText,
      script: "ur",
    };
  }

  // 2) Fallback to Hindi (hi-IN / hi) voice with Devanagari Urdu-vocabulary template
  const hiVoice = pickVoiceByOrder(voices, ["hi-in", "hi"]);
  if (hiVoice) {
    const text =
      hindiDevanagariText && hindiDevanagariText.trim().length > 0
        ? hindiDevanagariText.trim()
        : convertNumbersToHindiSpeech(urduOrEnSpokenText);
    return {
      mode: "device",
      voice: hiVoice,
      voiceLang: hiVoice.lang,
      text,
      script: "hi",
    };
  }

  // 3) Neither ur nor hi device voice exists -> single server TTS attempt
  return { mode: "server_once", text: urduOrEnSpokenText, lang: "ur" };
}

let activeAudioEl: HTMLAudioElement | null = null;
let activeFetchController: AbortController | null = null;
let ttsGenId = 0;
let ttsQueue: Promise<void> = Promise.resolve();
let voicesListenerReady = false;
let cachedVoices: SpeechSynthesisVoice[] = [];
let audioUnlocked = false;
let unlockAudioCtx: AudioContext | null = null;

function refreshVoicesFromBrowser(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return [];
  }
  try {
    const list = window.speechSynthesis.getVoices();
    if (list && list.length > 0) {
      cachedVoices = list;
    }
  } catch {
    // Ignore browser speechSynthesis errors
  }
  return cachedVoices;
}

function initVoicesListener(): void {
  if (voicesListenerReady || typeof window === "undefined" || !("speechSynthesis" in window)) {
    return;
  }
  voicesListenerReady = true;
  refreshVoicesFromBrowser();
  try {
    window.speechSynthesis.addEventListener("voiceschanged", refreshVoicesFromBrowser);
  } catch {
    // Safari fallback property
    try {
      window.speechSynthesis.onvoiceschanged = () => {
        refreshVoicesFromBrowser();
      };
    } catch {
      // Ignore
    }
  }
}

async function getVoicesWithWait(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return [];
  }
  initVoicesListener();
  const immediate = refreshVoicesFromBrowser();
  if (immediate.length > 0) return immediate;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(refreshVoicesFromBrowser());
    };
    const onChanged = () => {
      try {
        window.speechSynthesis.removeEventListener("voiceschanged", onChanged);
      } catch {
        // Ignore
      }
      finish();
    };
    try {
      window.speechSynthesis.addEventListener("voiceschanged", onChanged);
    } catch {
      // Ignore
    }
    window.setTimeout(() => {
      try {
        window.speechSynthesis.removeEventListener("voiceschanged", onChanged);
      } catch {
        // Ignore
      }
      finish();
    }, 180);
  });
}

/**
 * Unlocks Web Audio & SpeechSynthesis on the user's first tap (required on iPhone / Safari).
 * Safe to call inside any click/tap handler.
 */
export function unlockSpeechAudio(): void {
  if (typeof window === "undefined") return;
  initVoicesListener();

  if ("speechSynthesis" in window) {
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      if (!audioUnlocked) {
        // Speaking a silent zero-volume space utterance inside a tap gesture unlocks iOS speechSynthesis
        const silent = new SpeechSynthesisUtterance(" ");
        silent.volume = 0;
        silent.rate = 10;
        window.speechSynthesis.speak(silent);
      }
    } catch {
      // Ignore
    }
  }

  if (!audioUnlocked) {
    audioUnlocked = true;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        unlockAudioCtx = unlockAudioCtx || new AudioCtx();
        if (unlockAudioCtx.state === "suspended") {
          void unlockAudioCtx.resume();
        }
        const buf = unlockAudioCtx.createBuffer(1, 1, 22050);
        const src = unlockAudioCtx.createBufferSource();
        src.buffer = buf;
        src.connect(unlockAudioCtx.destination);
        src.start(0);
      }
    } catch {
      // Ignore Web Audio unlock issues
    }
  }
}

export function stopSpeaking(): void {
  ttsGenId += 1;
  if (activeFetchController) {
    try {
      activeFetchController.abort();
    } catch {
      // Ignore
    }
    activeFetchController = null;
  }
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.currentTime = 0;
    activeAudioEl = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis errors
    }
  }
}

function speakWithDeviceVoice(
  plan: Extract<DeviceSpeechPlan<SpeechSynthesisVoice>, { mode: "device" }>,
  genId: number,
  onDone?: () => void
): Promise<boolean> {
  if (genId !== ttsGenId) return Promise.resolve(true);
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    let finished = false;
    let safetyTimer = 0;
    const done = (ok: boolean) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(safetyTimer);
      if (genId === ttsGenId) onDone?.();
      resolve(ok);
    };

    try {
      window.speechSynthesis.cancel();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      const utter = new SpeechSynthesisUtterance(plan.text);
      utter.voice = plan.voice;
      utter.lang = plan.voiceLang;
      utter.rate = 0.96;
      utter.onend = () => done(true);
      utter.onerror = () => done(false);
      // Safety net in case some mobile browsers miss onend for short utterances
      safetyTimer = window.setTimeout(() => done(true), 8_000);
      window.speechSynthesis.speak(utter);
    } catch {
      done(false);
    }
  });
}

async function fetchServerTtsOnce(
  spokenText: string,
  lang: Language,
  genId: number
): Promise<{ audioBase64: string; mimeType: string } | null> {
  if (genId !== ttsGenId) return null;
  const controller = new AbortController();
  activeFetchController = controller;
  const timeoutId = window.setTimeout(() => controller.abort(), 6_000);

  try {
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: spokenText, lang }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      audioBase64?: string;
      mimeType?: string;
    };
    if (!json?.audioBase64) return null;
    return {
      audioBase64: json.audioBase64,
      mimeType: json.mimeType || "audio/wav",
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
    if (activeFetchController === controller) {
      activeFetchController = null;
    }
  }
}

/**
 * Speaks a short reply instantly using device SpeechSynthesis first:
 *   1) Device `ur` voice with Urdu script
 *   2) Device `hi` / `hi-IN` voice with Devanagari Urdu-vocabulary template
 *   3) Server `/api/tts` ONCE (without retries) only if neither voice exists on device.
 * Always calls `onDone` so billing never blocks even if all audio fails.
 */
export function speakBillText(
  text: string,
  lang: Language,
  options?: {
    speechHindi?: string;
    preferLocalOnly?: boolean;
    onDone?: () => void;
  }
): Promise<void> {
  stopSpeaking();
  const myGen = ttsGenId;
  const spokenUrduOrEn =
    lang === "ur" ? convertNumbersToUrduSpeech(text) : text;

  const job = async (): Promise<void> => {
    if (myGen !== ttsGenId) return;

    const voices = await getVoicesWithWait();
    if (myGen !== ttsGenId) return;

    const plan = selectDeviceSpeechPlan(
      voices,
      lang,
      spokenUrduOrEn,
      options?.speechHindi
    );

    if (plan.mode === "device") {
      await speakWithDeviceVoice(plan, myGen, options?.onDone);
      return;
    }

    // Neither ur nor hi device voice exists — single-shot server TTS if online
    const canTryServer =
      !options?.preferLocalOnly &&
      typeof navigator !== "undefined" &&
      navigator.onLine !== false;

    if (!canTryServer) {
      if (myGen === ttsGenId) options?.onDone?.();
      return;
    }

    const payload = await fetchServerTtsOnce(plan.text, lang, myGen);
    if (myGen !== ttsGenId) return;

    if (!payload) {
      options?.onDone?.();
      return;
    }

    try {
      const audio = new Audio(
        `data:${payload.mimeType};base64,${payload.audioBase64}`
      );
      activeAudioEl = audio;
      await new Promise<void>((resolve) => {
        const finish = () => {
          if (activeAudioEl === audio) activeAudioEl = null;
          if (myGen === ttsGenId) options?.onDone?.();
          resolve();
        };
        audio.onended = finish;
        audio.onerror = finish;
        audio.play().catch(finish);
      });
    } catch {
      if (myGen === ttsGenId) options?.onDone?.();
    }
  };

  ttsQueue = ttsQueue.then(job, job);
  return ttsQueue;
}
