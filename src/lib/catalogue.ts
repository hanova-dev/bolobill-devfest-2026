import type { Customer, Product } from "../types";
import { generateId, normalizeUnitName, roundMoney } from "./billMath";
import {
  levenshteinDistance,
  normalizeDisplayText,
  normalizePhoneDigits,
  toRomanKey,
} from "./romanKey";

/**
 * STRICT cross-script customer matcher (used everywhere: Register Scan, Khata, Voice).
 * Matches ONLY when:
 * 1) Normalized phone numbers match (non-empty, >= 7 digits), OR
 * 2) Normalized full names match exactly, OR
 * 3) Cross-script Roman phonetic keys match exactly (so "Rashid" === "راشد", "Aslam" === "اسلم"), OR
 * 4) Full normalized names or Roman keys differ by at most 1 letter (when length >= 3).
 * NEVER matches just because a single word is shared (e.g. "نوید احمد" != "محمد احمد").
 */
export function findMatchingCustomers(
  customers: Customer[],
  query: string,
  phone?: string
): Customer[] {
  const normQuery = normalizeDisplayText(query);
  const queryKey = toRomanKey(query);
  const normPhone = phone ? normalizePhoneDigits(phone) : "";
  if (!normQuery && !queryKey && !normPhone) return [];

  return customers.filter((c) => {
    const custPhone = normalizePhoneDigits(c.phone || "");
    if (normPhone && custPhone && normPhone === custPhone) {
      return true;
    }
    if (!normQuery && !queryKey) return false;

    const custName = normalizeDisplayText(c.name);
    const custKey = c.romanKey || toRomanKey(c.name);

    if (normQuery && custName && custName === normQuery) return true;
    if (queryKey && custKey && queryKey === custKey) return true;

    // 1-letter typo check strictly on FULL name (same word count)
    if (normQuery && custName && normQuery.split(" ").length === custName.split(" ").length) {
      if (Math.min(normQuery.length, custName.length) >= 3 && levenshteinDistance(custName, normQuery) <= 1) {
        return true;
      }
    }
    if (queryKey && custKey && queryKey.split(" ").length === custKey.split(" ").length) {
      if (Math.min(queryKey.length, custKey.length) >= 4 && levenshteinDistance(custKey, queryKey) <= 1) {
        return true;
      }
    }
    return false;
  });
}

/**
 * Finds a matching product from the shop's catalogue by barcode, Urdu name,
 * Roman/English alias, or cross-script phonetic key.
 */
export function findMatchingProducts(
  products: Product[],
  query: string,
  barcode?: string
): Product[] {
  const cleanBarcode = (barcode || "").trim();
  if (cleanBarcode) {
    const byBarcode = products.filter(
      (p) => p.barcode && p.barcode.trim() === cleanBarcode
    );
    if (byBarcode.length > 0) return byBarcode;
  }

  const normQuery = normalizeDisplayText(query);
  const queryKey = toRomanKey(query);
  if (!normQuery && !queryKey) return [];

  // Pass 1: exact name, alias, alias token, or romanKey match
  const exact = products.filter((p) => {
    const nu = normalizeDisplayText(p.nameUrdu);
    const al = normalizeDisplayText(p.alias);
    const ku = toRomanKey(p.nameUrdu);
    const ka = toRomanKey(p.alias);
    const aliasTokens = p.alias
      ? p.alias
          .split(/[,/|;]+|\s+/)
          .map((tok) => tok.trim())
          .filter(Boolean)
      : [];
    const tokenMatch = aliasTokens.some((tok) => {
      const nt = normalizeDisplayText(tok);
      const kt = toRomanKey(tok);
      return (normQuery && nt === normQuery) || (queryKey && kt === queryKey);
    });
    return (
      (normQuery && (nu === normQuery || (al && al === normQuery))) ||
      (queryKey && (ku === queryKey || (ka && ka === queryKey))) ||
      tokenMatch
    );
  });
  if (exact.length > 0) return exact;

  // Pass 2: 1-letter typo on full name/alias OR full-word alias match (never accidental substring)
  return products.filter((p) => {
    const nu = normalizeDisplayText(p.nameUrdu);
    const al = normalizeDisplayText(p.alias);
    const ku = toRomanKey(p.nameUrdu);
    const ka = toRomanKey(p.alias);

    if (
      normQuery.length >= 3 &&
      ((nu.length >= 3 && levenshteinDistance(nu, normQuery) <= 1) ||
        (al.length >= 3 && levenshteinDistance(al, normQuery) <= 1))
    ) {
      return true;
    }
    if (
      queryKey.length >= 4 &&
      ((ku.length >= 4 && levenshteinDistance(ku, queryKey) <= 1) ||
        (ka.length >= 4 && levenshteinDistance(ka, queryKey) <= 1))
    ) {
      return true;
    }
    return false;
  });
}

export function pickBestProduct(
  products: Product[],
  query: string,
  alias?: string,
  barcode?: string
): Product | null {
  if (barcode) {
    const byBc = findMatchingProducts(products, "", barcode);
    if (byBc.length > 0) return byBc[0];
  }
  const byName = findMatchingProducts(products, query);
  if (byName.length === 1) return byName[0];
  if (alias) {
    const byAlias = findMatchingProducts(products, alias);
    if (byAlias.length === 1) return byAlias[0];
  }
  return byName.length > 0 ? byName[0] : null;
}

export function createProductRecord(input: {
  nameUrdu: string;
  alias?: string;
  unit: string;
  pricePerUnit: number;
  barcode?: string;
  photoDataUrl?: string | null;
}): Product {
  const now = new Date().toISOString();
  return {
    id: generateId("prod"),
    nameUrdu: input.nameUrdu.trim().slice(0, 80),
    alias: (input.alias || "").trim().slice(0, 80),
    unit: normalizeUnitName(input.unit, "piece"),
    pricePerUnit: roundMoney(Math.max(0, input.pricePerUnit)),
    barcode: input.barcode?.trim() || undefined,
    photoDataUrl: input.photoDataUrl || null,
    soldCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export interface BarcodeLookupResult {
  name: string;
  brand: string;
  quantity: string;
}

const barcodeLookupCache = new Map<string, BarcodeLookupResult | null>();
const barcodeInFlight = new Map<string, Promise<BarcodeLookupResult | null>>();

/**
 * Looks up a barcode in the free Open Food Facts API.
 * Looks up each code once and caches the result (including misses) in memory.
 */
export async function lookupBarcodeOpenFoodFacts(
  barcode: string
): Promise<BarcodeLookupResult | null> {
  const clean = barcode.replace(/[^0-9A-Za-z-]/g, "").trim();
  if (clean.length < 6) return null;

  if (barcodeLookupCache.has(clean)) {
    return barcodeLookupCache.get(clean) ?? null;
  }

  const existingPromise = barcodeInFlight.get(clean);
  if (existingPromise) {
    return existingPromise;
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return null;
  }

  const reqPromise = (async (): Promise<BarcodeLookupResult | null> => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 5_000);

    try {
      const res = await fetch(
        `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(clean)}.json?fields=product_name,product_name_en,product_name_ur,brands,quantity`,
        { signal: controller.signal }
      );
      if (!res.ok) {
        if (res.status === 404) {
          barcodeLookupCache.set(clean, null);
        }
        return null;
      }
      const data = (await res.json()) as {
        status?: number;
        product?: {
          product_name?: string;
          product_name_en?: string;
          product_name_ur?: string;
          brands?: string;
          quantity?: string;
        };
      };
      if (data?.status !== 1 || !data.product) {
        barcodeLookupCache.set(clean, null);
        return null;
      }
      const p = data.product;
      const rawName = (
        p.product_name_ur ||
        p.product_name_en ||
        p.product_name ||
        ""
      ).trim();
      if (!rawName) {
        barcodeLookupCache.set(clean, null);
        return null;
      }
      const brand = (p.brands || "").split(",")[0]?.trim() || "";
      const qty = (p.quantity || "").trim();
      const combined =
        brand && !rawName.toLowerCase().includes(brand.toLowerCase())
          ? `${brand} ${rawName}`
          : rawName;
      const result: BarcodeLookupResult = {
        name: combined.slice(0, 72),
        brand,
        quantity: qty.slice(0, 32),
      };
      barcodeLookupCache.set(clean, result);
      return result;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timeoutId);
      barcodeInFlight.delete(clean);
    }
  })();

  barcodeInFlight.set(clean, reqPromise);
  return reqPromise;
}

export function playScannerBeep(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1040, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 200);
  } catch {
    // Ignore audio context restriction errors
  }
}
