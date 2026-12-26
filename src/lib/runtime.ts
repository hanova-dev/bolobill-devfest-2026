// Where this copy of BoloBill is running.
//
// "server"     - AI Studio, Cloud Run or `npm run dev`: Gemini is called by server.ts.
// "standalone" - GitHub Pages or the Android app: there is no server, so Gemini is
//                called from the device with the shopkeeper's own key.
export const IS_STANDALONE = import.meta.env.VITE_STANDALONE === "1";

const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, "");

/** Address put inside receipt QR codes. It must open on the customer's phone. */
export const RECEIPT_ORIGIN: string =
  import.meta.env.VITE_RECEIPT_ORIGIN ||
  (typeof window !== "undefined" ? window.location.origin + BASE_PATH : "");

/** Path inside the app, without the folder the site is hosted in. */
export function appPathname(): string {
  const path = window.location.pathname;
  const inner =
    BASE_PATH && path.startsWith(BASE_PATH) ? path.slice(BASE_PATH.length) : path;
  return inner.replace(/\.html$/, "") || "/";
}

const KEY_STORAGE = "bolobill_gemini_key";

/** The key stays on this device. It is not part of backups, bills or QR codes. */
export function readGeminiKey(): string {
  try {
    return window.localStorage.getItem(KEY_STORAGE) ?? "";
  } catch {
    return "";
  }
}

export function saveGeminiKey(key: string): void {
  const clean = key.trim();
  if (clean) window.localStorage.setItem(KEY_STORAGE, clean);
  else window.localStorage.removeItem(KEY_STORAGE);
}

declare global {
  interface Window {
    bolobillNative?: {
      saveText(filename: string, content: string): Promise<void>;
    };
  }
}
