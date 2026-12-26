const URDU_0_TO_99: readonly string[] = [
  "صفر",
  "ایک",
  "دو",
  "تین",
  "چار",
  "پانچ",
  "چھ",
  "سات",
  "آٹھ",
  "نو",
  "دس",
  "گیارہ",
  "بارہ",
  "تیرہ",
  "چودہ",
  "پندرہ",
  "سولہ",
  "سترہ",
  "اٹھارہ",
  "انیس",
  "بیس",
  "اکیس",
  "بائیس",
  "تئیس",
  "چوبیس",
  "پچیس",
  "چھبیس",
  "ستائیس",
  "اٹھائیس",
  "انتیس",
  "تیس",
  "اکتیس",
  "بتیس",
  "تینتیس",
  "چونتیس",
  "پینتیس",
  "چھتیس",
  "سینتیس",
  "اڑتیس",
  "انتالیس",
  "چالیس",
  "اکتالیس",
  "بیالیس",
  "تینتالیس",
  "چوالیس",
  "پینتالیس",
  "چھیالیس",
  "سینتالیس",
  "اڑتالیس",
  "انچاس",
  "پچاس",
  "اکیاون",
  "باون",
  "تریپن",
  "چون",
  "پچپن",
  "چھپن",
  "ستاون",
  "اٹھاون",
  "انسٹھ",
  "ساٹھ",
  "اکسٹھ",
  "باسٹھ",
  "تریسٹھ",
  "چونسٹھ",
  "پینسٹھ",
  "چھیاسٹھ",
  "سڑسٹھ",
  "اڑسٹھ",
  "انہتر",
  "ستر",
  "اکہتر",
  "بہتر",
  "تہتر",
  "چوہتر",
  "پچہتر",
  "چھہتر",
  "ستتر",
  "اٹھہتر",
  "اناسی",
  "اسی",
  "اکیاسی",
  "بیاسی",
  "تراسی",
  "چوراسی",
  "پچاسی",
  "چھیاسی",
  "ستاسی",
  "اٹھاسی",
  "نواسی",
  "نوے",
  "اکانوے",
  "بانوے",
  "ترانوے",
  "چورانوے",
  "پچانوے",
  "چھیانوے",
  "ستانوے",
  "اٹھانوے",
  "ننانوے",
];

function integerToUrduWords(n: number): string {
  if (n < 0) return `منفی ${integerToUrduWords(-n)}`;
  if (n < 100) return URDU_0_TO_99[n] ?? String(n);

  const parts: string[] = [];
  let rem = n;

  if (rem >= 10_000_000) {
    const crore = Math.floor(rem / 10_000_000);
    parts.push(`${integerToUrduWords(crore)} کروڑ`);
    rem %= 10_000_000;
  }
  if (rem >= 100_000) {
    const lakh = Math.floor(rem / 100_000);
    parts.push(`${URDU_0_TO_99[lakh]} لاکھ`);
    rem %= 100_000;
  }
  if (rem >= 1_000) {
    const thousand = Math.floor(rem / 1_000);
    parts.push(`${URDU_0_TO_99[thousand]} ہزار`);
    rem %= 1_000;
  }
  if (rem >= 100) {
    const hundred = Math.floor(rem / 100);
    parts.push(`${URDU_0_TO_99[hundred]} سو`);
    rem %= 100;
  }
  if (rem > 0) {
    parts.push(URDU_0_TO_99[rem] ?? String(rem));
  }

  return parts.join(" ");
}

/**
 * Converts a non-negative number (integer or decimal) into natural Pakistani Urdu words.
 * Example: 630 -> "چھ سو تیس", 1370 -> "ایک ہزار تین سو ستر", 2.5 -> "دو اشاریہ پانچ"
 */
export function numberToUrduWords(value: number): string {
  if (!Number.isFinite(value)) return "";
  const isNegative = value < 0;
  const abs = Math.abs(value);
  const rounded = Math.round(abs * 100) / 100;
  const intPart = Math.floor(rounded);
  const fracStr = String(rounded).split(".")[1];

  const words = integerToUrduWords(intPart);
  const withPrefix = isNegative ? `منفی ${words}` : words;
  if (!fracStr || Number(fracStr) === 0) {
    return withPrefix;
  }
  const fracWords = fracStr
    .split("")
    .map((d) => URDU_0_TO_99[Number(d)] ?? d)
    .join(" ");
  return `${withPrefix} اشاریہ ${fracWords}`;
}

/**
 * Converts Urdu-Indic digits (۰-۹) and Arabic-Indic digits (٠-٩) to ASCII 0-9.
 */
function normalizeDigits(text: string): string {
  return text
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

/**
 * Replaces currency amounts and standalone numbers in an Urdu speech string
 * with natural Urdu words so TTS reads every number cleanly in Urdu.
 * Leaves phone-like sequences (9+ digits without commas) untouched.
 */
export function convertNumbersToUrduSpeech(rawText: string): string {
  let text = normalizeDigits(rawText);

  // Convert "Rs 1,234" or "Rs. 1,234.50" or "PKR 500" -> "<urdu words> روپے"
  text = text.replace(
    /\b(?:Rs\.?|PKR)\s*([0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]+)(?:\.([0-9]{1,2}))?(?![0-9])/gi,
    (_m, intRaw: string, fracRaw?: string) => {
      const num = Number(`${intRaw.replace(/,/g, "")}${fracRaw ? `.${fracRaw}` : ""}`);
      if (!Number.isFinite(num)) return _m;
      return `${numberToUrduWords(num)} روپے`;
    }
  );

  // Convert standalone numbers (with optional commas/decimals), skipping 9+ digit phone runs
  text = text.replace(
    /([0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]+)(?:\.([0-9]{1,2}))?/g,
    (match, intRaw: string, fracRaw?: string) => {
      const cleanInt = intRaw.replace(/,/g, "");
      if (!intRaw.includes(",") && cleanInt.length >= 9) {
        return match;
      }
      const num = Number(`${cleanInt}${fracRaw ? `.${fracRaw}` : ""}`);
      if (!Number.isFinite(num) || num > 99_99_99_999) return match;
      return numberToUrduWords(num);
    }
  );

  return text.replace(/\s{2,}/g, " ").trim();
}
