import { deflateSync, inflateSync } from "fflate";
import type {
  AppSettings,
  Customer,
  KhataTransaction,
  Language,
  PaymentType,
  PublicBillReceipt,
  PublicKhataStatement,
  SavedBill,
} from "../types";
import {
  deriveQuantityFromAmount,
  formatStandardQty,
  getLocalMeasureLabel,
  roundMoney,
} from "./billMath";

// Target max URL length for effortless scanning on budget phone cameras (QR v25-M max ~1850 bytes)
const MAX_QR_URL_LEN = 1550;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(str: string): Uint8Array {
  const normalized = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function compressObject(obj: unknown): string {
  const json = JSON.stringify(obj);
  const raw = new TextEncoder().encode(json);
  const deflated = deflateSync(raw, { level: 9 });
  return bytesToBase64Url(deflated);
}

function decompressObject(hashPayload: string): unknown {
  if (!hashPayload || hashPayload.length > 6000) return null;
  const cleaned = hashPayload.startsWith("#") ? hashPayload.slice(1) : hashPayload;
  if (!/^[A-Za-z0-9_-]+$/.test(cleaned)) return null;
  const compressed = base64UrlToBytes(cleaned);
  const raw = inflateSync(compressed);
  // Protect against decompression bombs (limit inflated JSON to 64 KB)
  if (raw.length > 65536) return null;
  const json = new TextDecoder().decode(raw);
  return JSON.parse(json);
}

function truncateStr(s: string, maxLen: number): string {
  const clean = s.trim();
  return clean.length <= maxLen ? clean : clean.slice(0, maxLen - 1) + "…";
}

function cleanStr(val: unknown, maxLen: number): string {
  return typeof val === "string" ? val.trim().slice(0, maxLen) : "";
}

function cleanNum(val: unknown): number {
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) && n >= 0 ? roundMoney(n) : 0;
}

/**
 * Compact URL-hash QR encoder for a saved bill.
 * PRIVACY: NEVER includes customer phone number or full khata history.
 */
export function encodeBillToQrUrl(
  bill: SavedBill,
  settings: AppSettings,
  origin: string
): { url: string; shortened: boolean } {
  const shopName = settings.shopNameUrdu || settings.shopNameEnglish || "Shop";
  const shopPhone = settings.shopPhone || "";

  const lang: Language = settings.language === "en" ? "en" : "ur";
  const amountMap = new Map(bill.lineTotals.map((lt) => [lt.itemId, lt.amount]));
  const baseItems: Array<[string, string, number]> = bill.items.map((item) => {
    const name =
      lang === "en"
        ? item.nameEnglish || item.nameUrdu || "Item"
        : item.nameUrdu || item.nameEnglish || "Item";
    let qty: string;
    if (item.saleType === "amount" && item.fixedAmount) {
      if (item.ratePerUnit && item.ratePerUnit > 0) {
        const d = deriveQuantityFromAmount(item.fixedAmount, item.ratePerUnit, item.rateUnit);
        qty = formatStandardQty(d.qty, d.unit);
      } else {
        qty = "";
      }
    } else {
      qty = getLocalMeasureLabel(
        item.quantity,
        item.unit,
        lang,
        item.localLabelUrdu,
        item.localLabelEnglish
      ).replace(/[\u2066\u2069]/g, "");
    }
    const amt = roundMoney(amountMap.get(item.id) ?? 0);
    return [name, qty, amt];
  });

  const makePayload = (items: Array<[string, string, number]>) => ({
    v: 1,
    l: lang === "en" ? "e" : "u",
    s: truncateStr(shopName, 48),
    ...(shopPhone ? { p: truncateStr(shopPhone, 22) } : {}),
    d: bill.createdAt,
    m:
      bill.paymentType === "online"
        ? "o"
        : bill.paymentType === "khata"
          ? "k"
          : bill.paymentType === "split"
            ? "s"
            : "c",
    ...(bill.customerName ? { n: truncateStr(bill.customerName, 36) } : {}),
    t: bill.grandTotal,
    ...(bill.cashReceived > 0 ? { c: bill.cashReceived } : {}),
    ...(bill.onlineReceived > 0 ? { o: bill.onlineReceived } : {}),
    ...(bill.khataAmount > 0 ? { k: bill.khataAmount } : {}),
    ...(bill.changeGiven && bill.changeGiven > 0 ? { g: bill.changeGiven } : {}),
    i: items,
  });

  const buildUrl = (items: Array<[string, string, number]>) =>
    `${origin}/b#${compressObject(makePayload(items))}`;

  let url = buildUrl(baseItems);
  if (url.length <= MAX_QR_URL_LEN) {
    return { url, shortened: false };
  }

  // Pass 1: shorten item names & quantity labels
  const trimmedItems: Array<[string, string, number]> = baseItems.map(
    ([name, qty, amt]) => [truncateStr(name, 14), truncateStr(qty, 12), amt]
  );
  url = buildUrl(trimmedItems);
  if (url.length <= MAX_QR_URL_LEN) {
    return { url, shortened: true };
  }

  // Pass 2: progressively keep top items and collapse tail into a summary line
  for (let keep = Math.min(20, trimmedItems.length - 1); keep >= 1; keep--) {
    const head = trimmedItems.slice(0, keep);
    const tail = trimmedItems.slice(keep);
    const tailTotal = roundMoney(tail.reduce((sum, x) => sum + x[2], 0));
    const collapsed: Array<[string, string, number]> = [
      ...head,
      [`+${tail.length} اشیاء`, "", tailTotal],
    ];
    url = buildUrl(collapsed);
    if (url.length <= MAX_QR_URL_LEN) {
      return { url, shortened: true };
    }
  }

  // Final guaranteed-scannable summary
  return {
    url: buildUrl([[`${baseItems.length} اشیاء`, "", bill.grandTotal]]),
    shortened: true,
  };
}

export function decodeBillFromHash(hash: string): PublicBillReceipt | null {
  try {
    const obj = decompressObject(hash);
    if (!obj || typeof obj !== "object") return null;
    const raw = obj as Record<string, unknown>;
    if (raw.v !== 1 || !Array.isArray(raw.i)) return null;

    const paymentType: PaymentType =
      raw.m === "o"
        ? "online"
        : raw.m === "k"
          ? "khata"
          : raw.m === "s"
            ? "split"
            : "cash";

    const items = raw.i
      .slice(0, 60)
      .filter((x): x is unknown[] => Array.isArray(x) && x.length >= 3)
      .map((arr) => ({
        name: cleanStr(arr[0], 60) || "Item",
        qty: cleanStr(arr[1], 32),
        amount: cleanNum(arr[2]),
      }));

    return {
      lang: raw.l === "e" ? "en" : "ur",
      shopName: cleanStr(raw.s, 60) || "Shop",
      shopPhone: cleanStr(raw.p, 24),
      createdAt: cleanStr(raw.d, 40) || new Date().toISOString(),
      paymentType,
      customerName: cleanStr(raw.n, 48),
      items,
      total: cleanNum(raw.t),
      cashPaid: cleanNum(raw.c),
      onlinePaid: cleanNum(raw.o),
      changeGiven: cleanNum(raw.g),
      khataDue: cleanNum(raw.k),
    };
  } catch {
    return null;
  }
}

/**
 * Compact URL-hash QR encoder for a customer khata statement (current balance + last 10 entries).
 * PRIVACY: NEVER includes customer phone number.
 */
export function encodeKhataToQrUrl(
  customer: Customer,
  transactions: KhataTransaction[],
  settings: AppSettings,
  origin: string
): { url: string } {
  const shopName = settings.shopNameUrdu || settings.shopNameEnglish || "Shop";
  const last10 = transactions
    .filter((tx) => tx.customerId === customer.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10)
    .map((tx) => [
      tx.type === "payment" ? "p" : "b",
      roundMoney(tx.amount),
      tx.dateKey.slice(0, 10),
      truncateStr(tx.note || "", 18),
    ]);

  const lang: Language = settings.language === "en" ? "en" : "ur";
  const payload = {
    v: 1,
    l: lang === "en" ? "e" : "u",
    s: truncateStr(shopName, 48),
    ...(settings.shopPhone ? { p: truncateStr(settings.shopPhone, 22) } : {}),
    a: new Date().toISOString(),
    n: truncateStr(customer.name, 40),
    b: roundMoney(customer.balance),
    e: last10,
  };

  return {
    url: `${origin}/k#${compressObject(payload)}`,
  };
}

export function decodeKhataFromHash(hash: string): PublicKhataStatement | null {
  try {
    const obj = decompressObject(hash);
    if (!obj || typeof obj !== "object") return null;
    const raw = obj as Record<string, unknown>;
    if (raw.v !== 1 || !Array.isArray(raw.e)) return null;

    const entries = raw.e
      .slice(0, 10)
      .filter((x): x is unknown[] => Array.isArray(x) && x.length >= 3)
      .map((arr) => ({
        type: (arr[0] === "p" ? "payment" : "bill") as "bill" | "payment",
        amount: cleanNum(arr[1]),
        dateKey: cleanStr(arr[2], 16),
        note: cleanStr(arr[3], 32),
      }));

    return {
      lang: raw.l === "e" ? "en" : "ur",
      shopName: cleanStr(raw.s, 60) || "Shop",
      shopPhone: cleanStr(raw.p, 24),
      asOf: cleanStr(raw.a, 40) || new Date().toISOString(),
      customerName: cleanStr(raw.n, 48) || "Customer",
      balance: cleanNum(raw.b),
      entries,
    };
  } catch {
    return null;
  }
}
