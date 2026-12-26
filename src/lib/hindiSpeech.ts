// Converts numbers and short Urdu shopkeeper templates into Devanagari Hindi
// with natural Pakistani Urdu vocabulary (रुपये, वापस, नक़द, खाता, बाक़ी, उधार).
// NEVER used on screen — strictly for spoken output when a device lacks an `ur`
// voice and uses a `hi` / `hi-IN` SpeechSynthesis voice instead.

const HINDI_UNITS = [
  "शून्य",
  "एक",
  "दो",
  "तीन",
  "चार",
  "पाँच",
  "छह",
  "सात",
  "आठ",
  "नौ",
];

const HINDI_TEENS = [
  "दस",
  "ग्यारह",
  "बारह",
  "तेरह",
  "चौदह",
  "पंद्रह",
  "सोलह",
  "सत्रह",
  "अठारह",
  "उन्नीस",
];

// Each decade block 20..99 organized as pairs for clarity and correctness
const HINDI_20_TO_99: readonly string[] = [
  // 20..29
  "बीस", "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस", "उनतीस",
  // 30..39
  "तीस", "इकतीस", "बत्तीस", "तैंतीस", "चौंतीस", "पैंतीस", "छत्तीस", "सैंतीस", "अड़तीस", "उनतालीस",
  // 40..49
  "चालीस", "इकतालीस", "बयालीस", "तैंतालीस", "चवालीस", "पैंतालीस", "छियालीस", "सैंतालीस", "अड़तालीस", "उनचास",
  // 50..59
  "पचास", "इक्यावन", "बावन", "तिरपन", "चौवन", "पचपन", "छप्पन", "सत्तावन", "अट्ठावन", "उनसठ",
  // 60..69
  "साठ", "इकसठ", "बासठ", "तिरसठ", "चौंसठ", "पैंसठ", "छियासठ", "सड़सठ", "अड़सठ", "उनहत्तर",
  // 70..79
  "सत्तर", "इकहत्तर", "बहत्तर", "तिहत्तर", "चौहत्तर", "पचहत्तर", "छिहत्तर", "सतहत्तर", "अठहत्तर", "उनासी",
  // 80..89
  "अस्सी", "इक्यासी", "बयासी", "तिरासी", "चौरासी", "पचासी", "छियासी", "सत्तासी", "अट्ठासी", "नवासी",
  // 90..99
  "नब्बे", "इक्यानबे", "बानबे", "तिरानबे", "चौरानबे", "पचानबे", "छियानबे", "सत्तानबे", "अट्ठानबे", "निन्यानबे",
];

function underHundredHindi(n: number): string {
  if (n < 10) return HINDI_UNITS[n] ?? String(n);
  if (n < 20) return HINDI_TEENS[n - 10] ?? String(n);
  return HINDI_20_TO_99[n - 20] ?? String(n);
}

function integerToHindiWords(n: number): string {
  if (n < 0) return `माइनस ${integerToHindiWords(-n)}`;
  if (n < 100) return underHundredHindi(n);

  const parts: string[] = [];
  let rem = n;

  if (rem >= 10_000_000) {
    const crore = Math.floor(rem / 10_000_000);
    parts.push(`${integerToHindiWords(crore)} करोड़`);
    rem %= 10_000_000;
  }
  if (rem >= 100_000) {
    const lakh = Math.floor(rem / 100_000);
    parts.push(`${underHundredHindi(lakh)} लाख`);
    rem %= 100_000;
  }
  if (rem >= 1_000) {
    const thousand = Math.floor(rem / 1_000);
    parts.push(`${underHundredHindi(thousand)} हज़ार`);
    rem %= 1_000;
  }
  if (rem >= 100) {
    const hundred = Math.floor(rem / 100);
    parts.push(`${underHundredHindi(hundred)} सौ`);
    rem %= 100;
  }
  if (rem > 0) {
    parts.push(underHundredHindi(rem));
  }

  return parts.join(" ");
}

/**
 * Converts a number (integer or decimal up to 2 places) into spoken Devanagari Hindi words.
 */
export function numberToHindiWords(value: number): string {
  if (!Number.isFinite(value)) return "";
  const isNegative = value < 0;
  const rounded = Math.round(Math.abs(value) * 100) / 100;
  const intPart = Math.floor(rounded);
  const fracStr = String(rounded).split(".")[1];

  const words = integerToHindiWords(intPart);
  const prefixed = isNegative ? `माइनस ${words}` : words;
  if (!fracStr || Number(fracStr) === 0) {
    return prefixed;
  }
  const fracWords = fracStr
    .split("")
    .map((d) => HINDI_UNITS[Number(d)] ?? d)
    .join(" ");
  return `${prefixed} दशमलव ${fracWords}`;
}

/**
 * True only if the string already uses Devanagari script and no Perso-Arabic script,
 * so non-Devanagari customer/product names can be omitted cleanly in hi-IN speech.
 */
export function isDevanagariName(name?: string | null): boolean {
  const s = (name ?? "").trim();
  if (!s) return false;
  const hasDev = /[\u0900-\u097F]/.test(s);
  const hasArabicOrLatin = /[\u0600-\u06FFa-zA-Z]/.test(s);
  return hasDev && !hasArabicOrLatin;
}

function normalizeDigits(text: string): string {
  return text
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

/**
 * Fallback converter if an arbitrary numeric string ever needs Devanagari number words.
 */
export function convertNumbersToHindiSpeech(rawText: string): string {
  const text = normalizeDigits(rawText);
  return text
    .replace(
      /\b(?:Rs\.?|PKR)\s*([0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]+)(?:\.([0-9]{1,2}))?(?![0-9])/gi,
      (_m, intRaw: string, fracRaw?: string) => {
        const num = Number(`${intRaw.replace(/,/g, "")}${fracRaw ? `.${fracRaw}` : ""}`);
        return Number.isFinite(num) ? `${numberToHindiWords(num)} रुपये` : _m;
      }
    )
    .replace(
      /([0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]+)(?:\.([0-9]{1,2}))?/g,
      (match, intRaw: string, fracRaw?: string) => {
        const cleanInt = intRaw.replace(/,/g, "");
        if (!intRaw.includes(",") && cleanInt.length >= 9) return match;
        const num = Number(`${cleanInt}${fracRaw ? `.${fracRaw}` : ""}`);
        if (!Number.isFinite(num) || num > 99_99_99_999) return match;
        return numberToHindiWords(num);
      }
    )
    .replace(/\s{2,}/g, " ")
    .trim();
}
