/**
 * Cross-script Urdu/Arabic <-> Roman phonetic skeleton key for matching
 * customers and products across Urdu and English/Roman Urdu scripts.
 *
 * Examples:
 * - toRomanKey("راشد") === toRomanKey("Rashid")   -> true
 * - toRomanKey("اسلم") === toRomanKey("Aslam")    -> true
 * - toRomanKey("بلال") === toRomanKey("Bilal")    -> true
 * - toRomanKey("نوید احمد") === toRomanKey("محمد احمد") -> false
 */

const URDU_CHAR_MAP: Record<string, string> = {
  // Alif variants
  ا: "a",
  آ: "a",
  أ: "a",
  إ: "a",
  ٱ: "a",
  // Labials
  ب: "b",
  پ: "p",
  // Dentals / retroflex
  ت: "t",
  ٹ: "t",
  ث: "s",
  // Palatals / sibilants
  ج: "j",
  چ: "ch",
  ح: "h",
  خ: "kh",
  // D-group
  د: "d",
  ڈ: "d",
  ذ: "z",
  // R-group
  ر: "r",
  ڑ: "r",
  // Z / S / Sh
  ز: "z",
  ژ: "zh",
  س: "s",
  ش: "sh",
  ص: "s",
  ض: "z",
  ط: "t",
  ظ: "z",
  // Guturals
  ع: "a",
  غ: "gh",
  ف: "f",
  ق: "q",
  ک: "k",
  ك: "k",
  گ: "g",
  ل: "l",
  م: "m",
  ن: "n",
  ں: "n",
  و: "w",
  ؤ: "w",
  ہ: "h",
  ھ: "h",
  ۂ: "h",
  ة: "h",
  ۀ: "h",
  ھـ: "h",
  ء: "",
  ی: "y",
  ي: "y",
  ى: "y",
  ے: "y",
  ئ: "y",
};

function stripDiacritics(input: string): string {
  return input
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u200C\u200D]/g, "");
}

function collapseWordPhonetic(word: string): string {
  let w = word.toLowerCase();
  // Map common English digraphs & phonetic equivalences to match Urdu transliteration
  w = w
    .replace(/ph/g, "f")
    .replace(/sh/g, "s~") // protect sh
    .replace(/ch/g, "c~") // protect ch
    .replace(/kh/g, "k")
    .replace(/gh/g, "g")
    .replace(/zh/g, "z")
    .replace(/ck/g, "k")
    .replace(/qu/g, "k")
    .replace(/q/g, "k")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c(?!~)/g, "k")
    .replace(/v/g, "w")
    .replace(/x/g, "ks")
    .replace(/s~/g, "sh")
    .replace(/c~/g, "ch")
    .replace(/z/g, "z");

  // Drop internal short vowels (a,e,i,o,u) & medial h/w/y vowel carriers so
  // "rashid" and "راشد" ("rashd") and "ahmad" / "ahmed" ("ahmd") align cleanly.
  // Keep digraphs sh, ch intact.
  const out: string[] = [];
  for (let i = 0; i < w.length; i++) {
    const ch = w[i];
    if (i === 0) {
      // Collapse leading vowel sound to single "a" so Ali/اولی/اسلم align
      out.push(/[aeiou]/.test(ch) ? "a" : ch);
      continue;
    }
    if (/[aeiou]/.test(ch)) {
      continue;
    }
    // Collapse silent trailing h (e.g. Hamza / حمزہ, Fatima / فاطمہ)
    if (i === w.length - 1 && ch === "h" && w[i - 1] !== "s" && w[i - 1] !== "c") {
      continue;
    }
    // Collapse medial "w" / "y" long-vowel carriers in Urdu words like سعید/کریم/نوید
    if ((ch === "y" || ch === "w") && i > 0 && i < w.length - 1) {
      continue;
    }
    // Deduplicate consecutive identical consonants (e.g. muhammad -> mhmd, abbas -> abs)
    if (out.length > 0 && out[out.length - 1] === ch) {
      continue;
    }
    out.push(ch);
  }
  return out.join("");
}

/**
 * Generates a deterministic phonetic Roman skeleton key for cross-script matching.
 * Preserves word boundaries so multi-word names like "نوید احمد" ("nwd ahmd")
 * and "محمد احمد" ("mhmd ahmd") remain strictly distinct.
 */
export function toRomanKey(raw: string): string {
  const cleaned = stripDiacritics(raw).trim().toLowerCase();
  if (!cleaned) return "";

  const tokens = cleaned
    .split(/[^a-z0-9\u0600-\u06FF]+/)
    .filter(Boolean);

  return tokens
    .map((tok) => {
      // Convert any Urdu/Arabic chars in the token into rough Latin letters first
      let latin = "";
      for (const ch of tok) {
        if (URDU_CHAR_MAP[ch] !== undefined) {
          latin += URDU_CHAR_MAP[ch];
        } else {
          latin += ch;
        }
      }
      // Special common Pakistani spelling normalizations
      latin = latin
        .replace(/^muham+a?d$/i, "mhmmd")
        .replace(/^moham+a?d$/i, "mhmmd")
        .replace(/^mhmd$/i, "mhmmd")
        .replace(/^muhammad$/i, "mhmmd");
      return collapseWordPhonetic(latin);
    })
    .filter(Boolean)
    .join(" ");
}

export function normalizeDisplayText(raw: string): string {
  return stripDiacritics(raw)
    .trim()
    .toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ةۀ]/g, "ہ")
    .replace(/[آأإ]/g, "ا")
    .replace(/\s+/g, " ");
}

export function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return "";
  if (digits.startsWith("0092") && digits.length >= 11) {
    return digits.slice(4);
  }
  if (digits.startsWith("92") && digits.length >= 12) {
    return digits.slice(2);
  }
  if (digits.startsWith("0") && digits.length >= 10) {
    return digits.slice(1);
  }
  return digits;
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}
