import type {
  BillCalculation,
  BillItem,
  CalculatedLine,
  Language,
  Unit,
} from "../types";

export const STANDARD_UNITS: string[] = [
  "kg",
  "g",
  "litre",
  "ml",
  "piece",
  "dozen",
  "packet",
  "metre",
];

export const SELLING_UNITS: string[] = [
  "kg",
  "litre",
  "piece",
  "packet",
  "dozen",
  "metre",
];

type UnitGroup = "weight" | "volume" | "count" | "packet" | "length" | "custom";

interface UnitMeta {
  group: UnitGroup;
  toBase: number;
  shortEn: string;
  labelUr: string;
  labelEn: string;
}

export const UNIT_META: Record<string, UnitMeta> = {
  g: {
    group: "weight",
    toBase: 1,
    shortEn: "g",
    labelUr: "گرام",
    labelEn: "g",
  },
  kg: {
    group: "weight",
    toBase: 1000,
    shortEn: "kg",
    labelUr: "کلو",
    labelEn: "kg",
  },
  ml: {
    group: "volume",
    toBase: 1,
    shortEn: "ml",
    labelUr: "ملی لیٹر",
    labelEn: "ml",
  },
  litre: {
    group: "volume",
    toBase: 1000,
    shortEn: "L",
    labelUr: "لیٹر",
    labelEn: "litre",
  },
  piece: {
    group: "count",
    toBase: 1,
    shortEn: "pc",
    labelUr: "پیس",
    labelEn: "piece",
  },
  dozen: {
    group: "count",
    toBase: 12,
    shortEn: "dz",
    labelUr: "درجن",
    labelEn: "dozen",
  },
  packet: {
    group: "packet",
    toBase: 1,
    shortEn: "pkt",
    labelUr: "پیکٹ",
    labelEn: "packet",
  },
  metre: {
    group: "length",
    toBase: 1,
    shortEn: "m",
    labelUr: "میٹر",
    labelEn: "metre",
  },
};

export function getUnitMeta(unit: string): UnitMeta {
  const key = (unit || "").trim().toLowerCase();
  if (UNIT_META[key]) return UNIT_META[key];
  const label = unit.trim() || "unit";
  return {
    group: "custom",
    toBase: 1,
    shortEn: label,
    labelUr: label,
    labelEn: label,
  };
}

export function normalizeUnitName(raw: unknown, fallback = "piece"): string {
  if (typeof raw !== "string") return fallback;
  const clean = raw.trim().toLowerCase();
  if (!clean) return fallback;
  if (clean === "kg" || clean === "kilo" || clean === "ser" || clean === "کلو" || clean === "سیر") return "kg";
  if (clean === "g" || clean === "gm" || clean === "gram" || clean === "grams" || clean === "گرام") return "g";
  if (clean === "l" || clean === "ltr" || clean === "liter" || clean === "litre" || clean === "لیٹر") return "litre";
  if (clean === "ml" || clean === "ملی لیٹر") return "ml";
  if (clean === "pc" || clean === "pcs" || clean === "ad" || clean === "adad" || clean === "piece" || clean === "پیس" || clean === "عدد") return "piece";
  if (clean === "dz" || clean === "doz" || clean === "dozen" || clean === "darjan" || clean === "درجن") return "dozen";
  if (clean === "pkt" || clean === "pack" || clean === "packet" || clean === "پیکٹ") return "packet";
  if (clean === "m" || clean === "meter" || clean === "metre" || clean === "gaz" || clean === "میٹر" || clean === "گز") return "metre";
  return raw.trim().slice(0, 24);
}

export function getDefaultRateUnit(unit: Unit): Unit {
  const u = normalizeUnitName(unit, "piece");
  if (u === "g") return "kg";
  if (u === "ml") return "litre";
  return u;
}

export function getCompatibleRateUnits(unit: Unit): string[] {
  const u = normalizeUnitName(unit, "piece");
  const meta = getUnitMeta(u);
  if (meta.group === "weight") return ["kg", "g"];
  if (meta.group === "volume") return ["litre", "ml"];
  if (meta.group === "count") return ["piece", "dozen"];
  return [u];
}

export function convertQuantity(
  qty: number,
  fromUnit: Unit,
  toUnit: Unit
): { converted: number; mismatch: boolean } {
  const f = normalizeUnitName(fromUnit, "piece");
  const t = normalizeUnitName(toUnit, "piece");
  if (f === t) {
    return { converted: qty, mismatch: false };
  }
  const fromMeta = getUnitMeta(f);
  const toMeta = getUnitMeta(t);
  if (fromMeta.group !== toMeta.group || fromMeta.group === "custom") {
    return { converted: qty, mismatch: true };
  }
  return {
    converted: (qty * fromMeta.toBase) / toMeta.toBase,
    mismatch: false,
  };
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Given a rupee amount and a pricePerUnit/rateUnit, derives the human-friendly quantity.
 * Example: Rs 50 of Rs 2000/kg tea -> { qty: 25, unit: "g" }
 * Example: Rs 100 of Rs 560/kg ghee -> { qty: 179, unit: "g" }
 * Example: Rs 100 of Rs 200/litre milk -> { qty: 500, unit: "ml" }
 */
export function deriveQuantityFromAmount(
  amount: number,
  ratePerUnit: number,
  rateUnit: Unit
): { qty: number; unit: Unit } {
  const ru = normalizeUnitName(rateUnit, "piece");
  const rawQty = amount / ratePerUnit;

  if (ru === "kg") {
    if (rawQty < 1) {
      return { qty: Math.round(rawQty * 1000), unit: "g" };
    }
    return { qty: Math.round(rawQty * 100) / 100, unit: "kg" };
  }
  if (ru === "g") {
    const grams = Math.round(rawQty);
    return grams >= 1000
      ? { qty: Math.round((grams / 1000) * 100) / 100, unit: "kg" }
      : { qty: grams, unit: "g" };
  }
  if (ru === "litre") {
    if (rawQty < 1) {
      return { qty: Math.round(rawQty * 1000), unit: "ml" };
    }
    return { qty: Math.round(rawQty * 100) / 100, unit: "litre" };
  }
  if (ru === "ml") {
    const ml = Math.round(rawQty);
    return ml >= 1000
      ? { qty: Math.round((ml / 1000) * 100) / 100, unit: "litre" }
      : { qty: ml, unit: "ml" };
  }
  return { qty: Math.round(rawQty * 100) / 100, unit: ru };
}

/**
 * Deterministic TypeScript calculation for ONE bill line.
 * Supports exactly two sale types:
 * 1) "amount" — fixed rupee amount (line total is EXACTLY fixedAmount; quantity derived from catalogue/spoken price)
 * 2) "qty" — quantity * ratePerUnit (with exact unit conversions)
 */
export function calculateLine(item: BillItem): CalculatedLine {
  const isAmountLine =
    item.saleType === "amount" ||
    (item.fixedAmount !== null &&
      item.fixedAmount !== undefined &&
      Number.isFinite(item.fixedAmount) &&
      item.fixedAmount > 0);

  if (isAmountLine) {
    const amt =
      item.fixedAmount !== null &&
      item.fixedAmount !== undefined &&
      Number.isFinite(item.fixedAmount) &&
      item.fixedAmount > 0
        ? roundMoney(item.fixedAmount)
        : null;

    if (amt === null) {
      return {
        item,
        amount: null,
        status: "needs_rate",
        convertedQty: null,
        derivedUnit: null,
        mismatchUnit: false,
      };
    }

    if (
      item.ratePerUnit !== null &&
      item.ratePerUnit !== undefined &&
      Number.isFinite(item.ratePerUnit) &&
      item.ratePerUnit > 0
    ) {
      const derived = deriveQuantityFromAmount(
        amt,
        item.ratePerUnit,
        item.rateUnit
      );
      return {
        item,
        amount: amt,
        status: "fixed",
        convertedQty: derived.qty,
        derivedUnit: derived.unit,
        mismatchUnit: false,
      };
    }

    return {
      item,
      amount: amt,
      status: "amount_only",
      convertedQty: null,
      derivedUnit: null,
      mismatchUnit: false,
    };
  }

  const qty =
    Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 0;

  if (
    item.ratePerUnit === null ||
    item.ratePerUnit === undefined ||
    !Number.isFinite(item.ratePerUnit) ||
    item.ratePerUnit <= 0
  ) {
    return {
      item,
      amount: null,
      status: "needs_rate",
      convertedQty: null,
      derivedUnit: null,
      mismatchUnit: false,
    };
  }

  const { converted, mismatch } = convertQuantity(
    qty,
    item.unit,
    item.rateUnit
  );
  const amount = roundMoney(converted * item.ratePerUnit);

  return {
    item,
    amount,
    status: "ok",
    convertedQty: converted,
    derivedUnit: null,
    mismatchUnit: mismatch,
  };
}

export function calculateBill(items: BillItem[]): BillCalculation {
  const lines = items.map(calculateLine);
  let grandTotal = 0;
  let missingRateCount = 0;

  for (const line of lines) {
    if (line.status === "needs_rate" || line.amount === null) {
      missingRateCount += 1;
    } else {
      grandTotal += line.amount;
    }
  }

  return {
    lines,
    grandTotal: roundMoney(grandTotal),
    missingRateCount,
    hasMissingRates: missingRateCount > 0,
  };
}

export function formatMoney(amount: number): string {
  const rounded = roundMoney(amount);
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.005;
  return new Intl.NumberFormat("en-PK", {
    minimumFractionDigits: 0,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(rounded);
}

export function formatQtyNumber(qty: number): string {
  if (!Number.isFinite(qty)) return "0";
  const rounded = Math.round(qty * 1000) / 1000;
  return String(rounded);
}

function approxEq(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.001;
}

/**
 * Formats a unit+quantity pair in clean LTR-safe order so "25 g" and "125 g"
 * never flip backwards inside RTL Urdu text.
 */
export function formatStandardQty(qty: number, unit: Unit): string {
  const meta = getUnitMeta(normalizeUnitName(unit, "piece"));
  return `${formatQtyNumber(qty)} ${meta.shortEn}`;
}

export function getLocalMeasureLabel(
  qty: number,
  unit: Unit,
  lang: Language,
  explicitUr?: string | null,
  explicitEn?: string | null
): string {
  const u = normalizeUnitName(unit, "piece");
  const standard = formatStandardQty(qty, u);

  if (u === "g" || u === "kg") {
    const grams = u === "kg" ? qty * 1000 : qty;
    const match = matchWeightMeasure(grams);
    if (match) {
      const word = lang === "ur" ? match.ur : match.en;
      return `${word} (\u2066${standard}\u2069)`;
    }
  }

  if (u === "ml" || u === "litre") {
    const ml = u === "litre" ? qty * 1000 : qty;
    const match = matchVolumeMeasure(ml);
    if (match) {
      const word = lang === "ur" ? match.ur : match.en;
      return `${word} (\u2066${standard}\u2069)`;
    }
  }

  if (u === "piece") {
    if (approxEq(qty, 12)) {
      return lang === "ur" ? `1 درجن (\u206612 pc\u2069)` : `1 dozen (12 pc)`;
    }
    if (approxEq(qty, 6)) {
      return lang === "ur" ? `آدھ درجن (\u20666 pc\u2069)` : `Half dozen (6 pc)`;
    }
    if (qty > 12 && qty % 12 === 0) {
      const dz = qty / 12;
      return lang === "ur"
        ? `${dz} درجن (\u2066${qty} pc\u2069)`
        : `${dz} dozen (${qty} pc)`;
    }
  }

  if (u === "dozen") {
    const pcs = Math.round(qty * 12);
    if (approxEq(qty, 1)) {
      return lang === "ur" ? `1 درجن (\u2066${pcs} pc\u2069)` : `1 dozen (${pcs} pc)`;
    }
    if (approxEq(qty, 0.5)) {
      return lang === "ur" ? `آدھ درجن (\u2066${pcs} pc\u2069)` : `Half dozen (${pcs} pc)`;
    }
    return lang === "ur"
      ? `${formatQtyNumber(qty)} درجن (\u2066${pcs} pc\u2069)`
      : `${formatQtyNumber(qty)} dozen (${pcs} pc)`;
  }

  const explicit = lang === "ur" ? explicitUr : explicitEn;
  if (explicit && explicit.trim()) {
    return `${explicit.trim()} (\u2066${standard}\u2069)`;
  }

  return `\u2066${standard}\u2069`;
}

function matchWeightMeasure(grams: number): { ur: string; en: string } | null {
  if (approxEq(grams, 125)) return { ur: "آدھ پاؤ", en: "Adh pao" };
  if (approxEq(grams, 250)) return { ur: "پاؤ", en: "Pao" };
  if (approxEq(grams, 500)) return { ur: "آدھا کلو", en: "Half kg" };
  if (approxEq(grams, 750)) return { ur: "تین پاؤ", en: "Teen pao" };
  if (approxEq(grams, 1250)) return { ur: "سوا کلو", en: "Sawa kg" };
  if (approxEq(grams, 1500)) return { ur: "ڈیڑھ کلو", en: "Derh kg" };
  if (approxEq(grams, 1750)) return { ur: "پونے دو کلو", en: "Paune do kg" };
  if (approxEq(grams, 2500)) return { ur: "ڈھائی کلو", en: "Dhai kg" };
  if (approxEq(grams, 3500)) return { ur: "ساڑھے تین کلو", en: "Saarhe teen kg" };
  return null;
}

function matchVolumeMeasure(ml: number): { ur: string; en: string } | null {
  if (approxEq(ml, 125)) return { ur: "آدھ پاؤ", en: "Adh pao" };
  if (approxEq(ml, 250)) return { ur: "پاؤ", en: "Pao" };
  if (approxEq(ml, 500)) return { ur: "آدھا لیٹر", en: "Half litre" };
  if (approxEq(ml, 750)) return { ur: "تین پاؤ", en: "Teen pao" };
  if (approxEq(ml, 1250)) return { ur: "سوا لیٹر", en: "Sawa litre" };
  if (approxEq(ml, 1500)) return { ur: "ڈیڑھ لیٹر", en: "Derh litre" };
  if (approxEq(ml, 1750)) return { ur: "پونے دو لیٹر", en: "Paune do litre" };
  if (approxEq(ml, 2500)) return { ur: "ڈھائی لیٹر", en: "Dhai litre" };
  if (approxEq(ml, 3500)) return { ur: "ساڑھے تین لیٹر", en: "Saarhe teen litre" };
  return null;
}

export function formatLineQtyDisplay(
  line: CalculatedLine,
  lang: Language
): string {
  const { item, status, convertedQty, derivedUnit } = line;
  if (status === "fixed" && convertedQty !== null && derivedUnit) {
    const std = formatStandardQty(convertedQty, derivedUnit);
    return lang === "ur"
      ? `رقم ${formatMoney(item.fixedAmount ?? 0)} روپے · \u2066${std}\u2069`
      : `Rs ${formatMoney(item.fixedAmount ?? 0)} · ${std}`;
  }
  if (status === "amount_only" && item.fixedAmount) {
    return lang === "ur"
      ? `مقررہ رقم ${formatMoney(item.fixedAmount)} روپے`
      : `Rs ${formatMoney(item.fixedAmount)}`;
  }
  return getLocalMeasureLabel(
    item.quantity,
    item.unit,
    lang,
    item.localLabelUrdu,
    item.localLabelEnglish
  );
}

export function formatRateFormula(
  line: CalculatedLine,
  lang: Language
): string {
  const { item, status, convertedQty, derivedUnit } = line;
  if (status === "fixed" && item.fixedAmount) {
    const derivedText =
      convertedQty !== null && derivedUnit
        ? `\u2066${formatStandardQty(convertedQty, derivedUnit)}\u2069`
        : "";
    const rateLabel =
      item.ratePerUnit && item.rateUnit
        ? ` (\u2066${formatMoney(item.ratePerUnit)}/${getUnitMeta(item.rateUnit).shortEn}\u2069)`
        : "";
    return derivedText
      ? `${derivedText}${rateLabel}`
      : lang === "ur"
        ? `رقم ${formatMoney(item.fixedAmount)} روپے`
        : `Rs ${formatMoney(item.fixedAmount)}`;
  }
  if (status === "amount_only" && item.fixedAmount) {
    return lang === "ur"
      ? `مقررہ رقم ${formatMoney(item.fixedAmount)} روپے`
      : `Fixed amount Rs ${formatMoney(item.fixedAmount)}`;
  }
  const qtyText = getLocalMeasureLabel(
    item.quantity,
    item.unit,
    lang,
    item.localLabelUrdu,
    item.localLabelEnglish
  );
  if (status === "needs_rate" || !item.ratePerUnit) {
    return qtyText;
  }
  const rateUnitLabel =
    lang === "ur"
      ? getUnitMeta(item.rateUnit).labelUr
      : getUnitMeta(item.rateUnit).shortEn;
  return `${qtyText} × ${formatMoney(item.ratePerUnit)} / ${rateUnitLabel}`;
}

export function getTodayDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getCustomerInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "؟";
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 1).toUpperCase();
  }
  return (parts[0].slice(0, 1) + parts[1].slice(0, 1)).toUpperCase();
}

export function sanitizePhoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0") && digits.length === 11) {
    return "92" + digits.slice(1);
  }
  if (digits.length === 10 && digits.startsWith("3")) {
    return "92" + digits;
  }
  return digits;
}

export function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// Curated warm Pakistani kiryana avatar colors
export const AVATAR_COLORS = [
  "#14452F", // Bottle green
  "#B45309", // Deep marigold
  "#0F766E", // Deep teal
  "#9A3412", // Spiced rust
  "#1E3A5F", // Ink navy
  "#5B4636", // Warm walnut
];

export function getAvatarColor(index: number): string {
  return AVATAR_COLORS[Math.abs(index) % AVATAR_COLORS.length];
}
