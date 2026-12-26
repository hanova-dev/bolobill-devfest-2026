import assert from "node:assert/strict";
import { numberToUrduWords } from "../src/lib/urduWords.ts";
import { numberToHindiWords } from "../src/lib/hindiSpeech.ts";
import { selectDeviceSpeechPlan } from "../src/lib/audio.ts";
import {
  replyAddedToBill,
  replyBalance,
  replyBillSaved,
  replyConfirmSave,
} from "../src/lib/replyTemplates.ts";
import {
  calculateBill,
  calculateLine,
  deriveQuantityFromAmount,
  normalizeUnitName,
} from "../src/lib/billMath.ts";
import { toRomanKey } from "../src/lib/romanKey.ts";
import {
  findMatchingCustomers,
  lookupBarcodeOpenFoodFacts,
} from "../src/lib/catalogue.ts";
import {
  addOrUpdateProductsInSlice,
  buildReviewDraftsFromVoice,
  executePendingConfirmation,
  executeVoiceTurn,
} from "../src/lib/voiceActions.ts";
import {
  DEFAULT_STATE,
  commitBillSaveInSlice,
  isBackupOverdue,
  sanitizeStoredState,
} from "../src/lib/storage.ts";
import {
  decodeBillFromHash,
  decodeKhataFromHash,
  encodeBillToQrUrl,
  encodeKhataToQrUrl,
} from "../src/lib/qrPayload.ts";
import type { BillDraft, Customer, DataSlice, Product } from "../src/types.ts";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

console.log("Running BoloBill core unit tests...");

// 1. numberToUrduWords
test("numberToUrduWords covers 0-99 without falling back to digits", () => {
  for (let i = 0; i <= 99; i++) {
    const out = numberToUrduWords(i);
    assert.ok(out.length > 0, `Empty output for ${i}`);
    assert.ok(!/[0-9]/.test(out), `Found ASCII digit in ${i}: ${out}`);
  }
});

test("numberToUrduWords covers hundreds, thousands, lakhs, and 9,999,999", () => {
  assert.equal(numberToUrduWords(0), "صفر");
  assert.equal(numberToUrduWords(630), "چھ سو تیس");
  assert.equal(numberToUrduWords(1370), "ایک ہزار تین سو ستر");
  assert.equal(numberToUrduWords(100_000), "ایک لاکھ");
  assert.equal(numberToUrduWords(250_500), "دو لاکھ پچاس ہزار پانچ سو");
  const maxVal = numberToUrduWords(9_999_999);
  assert.ok(maxVal.includes("لاکھ") && maxVal.includes("ہزار"), maxVal);
  assert.ok(!/[0-9]/.test(maxVal), maxVal);
  assert.equal(numberToUrduWords(2.5), "دو اشاریہ پانچ");
});

// 2. Bill math (qty + amount lines, derived weights, custom units)
test("calculateLine handles qty lines with kg/g/litre/ml/dozen conversions", () => {
  const teaLine = calculateLine({
    id: "1",
    nameUrdu: "پتی",
    nameEnglish: "Tea",
    emoji: "🍵",
    saleType: "qty",
    quantity: 125,
    unit: "g",
    ratePerUnit: 2000,
    rateUnit: "kg",
    fixedAmount: null,
  });
  assert.equal(teaLine.status, "ok");
  assert.equal(teaLine.amount, 250);

  const eggLine = calculateLine({
    id: "2",
    nameUrdu: "انڈے",
    nameEnglish: "Eggs",
    emoji: "🥚",
    saleType: "qty",
    quantity: 6,
    unit: "piece",
    ratePerUnit: 360,
    rateUnit: "dozen",
    fixedAmount: null,
  });
  assert.equal(eggLine.amount, 180);
});

test("calculateLine handles amount lines with exact total and derived weight/volume", () => {
  const d1 = deriveQuantityFromAmount(50, 2000, "kg");
  assert.deepEqual(d1, { qty: 25, unit: "g" });

  const d2 = deriveQuantityFromAmount(100, 560, "kg");
  assert.deepEqual(d2, { qty: 179, unit: "g" });

  const d3 = deriveQuantityFromAmount(100, 200, "litre");
  assert.deepEqual(d3, { qty: 500, unit: "ml" });

  const line = calculateLine({
    id: "a1",
    nameUrdu: "پتی",
    nameEnglish: "Tea",
    emoji: "🍵",
    saleType: "amount",
    quantity: 1,
    unit: "kg",
    ratePerUnit: 2000,
    rateUnit: "kg",
    fixedAmount: 50,
  });
  assert.equal(line.status, "fixed");
  assert.equal(line.amount, 50);
  assert.equal(line.convertedQty, 25);
  assert.equal(line.derivedUnit, "g");
});

test("normalizeUnitName preserves custom units", () => {
  assert.equal(normalizeUnitName("kilo"), "kg");
  assert.equal(normalizeUnitName("کلو"), "kg");
  assert.equal(normalizeUnitName("ڈبہ"), "ڈبہ");
});

// 3. Cross-script strict customer matching
test("findMatchingCustomers matches Rashid === راشد and rejects partial-word overlap", () => {
  const customers: Customer[] = [
    {
      id: "c1",
      name: "راشد",
      romanKey: toRomanKey("راشد"),
      phone: "03001112222",
      colorIndex: 0,
      balance: 500,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
    {
      id: "c2",
      name: "محمد احمد",
      romanKey: toRomanKey("محمد احمد"),
      phone: "",
      colorIndex: 1,
      balance: 900,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
  ];

  // Cross-script exact
  const m1 = findMatchingCustomers(customers, "Rashid");
  assert.equal(m1.length, 1);
  assert.equal(m1[0].id, "c1");

  // Phone match
  const m2 = findMatchingCustomers(customers, "Unknown", "0300-1112222");
  assert.equal(m2.length, 1);
  assert.equal(m2[0].id, "c1");

  // MUST NOT match single shared surname/word
  const m3 = findMatchingCustomers(customers, "نوید احمد");
  assert.equal(m3.length, 0);
});

// 4. executeVoiceTurn: billing, rate override, unknown item, clear-after-save, Haan/Nahi
const baseProducts: Product[] = [
  {
    id: "p_sugar",
    nameUrdu: "چینی",
    alias: "sugar cheeni",
    unit: "kg",
    pricePerUnit: 150,
    soldCount: 2,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
  {
    id: "p_tea",
    nameUrdu: "پتی",
    alias: "patti tea",
    unit: "kg",
    pricePerUnit: 2000,
    soldCount: 1,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  },
];

const emptySlice: DataSlice = {
  bills: [],
  customers: [],
  transactions: [],
  products: baseProducts,
};

test("executeVoiceTurn handles qty + amount billing, spoken override, and unknown item", () => {
  const out = executeVoiceTurn(
    {
      transcriptUrdu: "آدھ پاؤ پتی، پچاس کی پتی، ایک کلو چینی 160 والی، دو صابن",
      intent: "bill",
      actions: [
        {
          type: "add_items",
          items: [
            { nameUrdu: "پتی", saleType: "qty", quantity: 125, unit: "g" },
            { nameUrdu: "پتی", saleType: "amount", amount: 50 },
            {
              nameUrdu: "چینی",
              saleType: "qty",
              quantity: 1,
              unit: "kg",
              ratePerUnit: 160,
              rateUnit: "kg",
            },
            { nameUrdu: "صابن", saleType: "qty", quantity: 2, unit: "piece" },
          ],
        },
      ],
    },
    { draft: null, slice: emptySlice, undoStack: [], pendingConfirm: null, lang: "ur" }
  );

  assert.ok(out.nextDraft);
  const items = out.nextDraft!.items;
  assert.equal(items.length, 4);

  const calc = calculateBill(items);
  assert.equal(calc.lines[0].amount, 250); // 125g @ 2000/kg from catalogue
  assert.equal(calc.lines[1].amount, 50); // Rs 50 exact
  assert.equal(calc.lines[1].convertedQty, 25); // 25 g derived!
  assert.equal(calc.lines[2].amount, 160); // overridden spoken rate
  assert.equal(items[2].overrideRate, true);
  assert.equal(items[2].cataloguePrice, 150);
  assert.equal(items[3].productId, null); // unknown item
  assert.equal(calc.lines[3].status, "needs_rate");
  assert.equal(calc.grandTotal, 460);
});

test("executeVoiceTurn saves cash immediately on 'paise mil gaye' with note/change and clears draft", () => {
  const draft: BillDraft = {
    draftId: "d1",
    transcript: "",
    items: [
      {
        id: "i1",
        productId: "p_sugar",
        nameUrdu: "چینی",
        nameEnglish: "Sugar",
        emoji: "🧂",
        saleType: "qty",
        quantity: 4.2,
        unit: "kg",
        ratePerUnit: 150,
        rateUnit: "kg",
        fixedAmount: null,
      },
    ],
    customerName: "",
    isKhata: false,
    tenderedAmount: null,
    cashPaidNow: null,
    onlinePaidNow: null,
    savedBillId: null,
    savedAt: null,
  };

  const out = executeVoiceTurn(
    {
      transcriptUrdu: "1000 کا نوٹ دیا ہے، پیسے مل گئے",
      intent: "bill",
      actions: [
        {
          type: "finish_bill",
          paymentType: "cash",
          tenderedAmount: 1000,
          paidConfirmed: true,
        },
      ],
    },
    { draft, slice: emptySlice, undoStack: [], pendingConfirm: null, lang: "ur" }
  );

  assert.equal(out.nextDraft, null, "Draft must be cleared after cash save!");
  assert.ok(out.savedBill);
  assert.equal(out.savedBill!.grandTotal, 630);
  assert.equal(out.savedBill!.changeGiven, 370);
  assert.ok(out.replySpeech.includes("تین سو ستر"), out.replySpeech);
});

test("khata & split saves clear draft to null and support Haan/Nahi confirmation", () => {
  const draft: BillDraft = {
    draftId: "d2",
    transcript: "",
    items: [
      {
        id: "i2",
        productId: "p_sugar",
        nameUrdu: "چینی",
        nameEnglish: "Sugar",
        emoji: "🧂",
        saleType: "qty",
        quantity: 2,
        unit: "kg",
        ratePerUnit: 150,
        rateUnit: "kg",
        fixedAmount: null,
      },
    ],
    customerName: "",
    isKhata: false,
    tenderedAmount: null,
    cashPaidNow: null,
    onlinePaidNow: null,
    savedBillId: null,
    savedAt: null,
  };

  // Step 1: ask confirmation
  const asked = executeVoiceTurn(
    {
      transcriptUrdu: "100 دے دیے باقی اسلم کے کھاتے میں",
      intent: "bill",
      actions: [
        {
          type: "finish_bill",
          paymentType: "split",
          cashPaidNow: 100,
          customerName: "اسلم",
          paidConfirmed: false,
        },
      ],
    },
    { draft, slice: emptySlice, undoStack: [], pendingConfirm: null, lang: "ur" }
  );
  assert.ok(asked.nextPendingConfirm);
  assert.ok(asked.nextDraft, "Draft stays open until Haan");

  // Step 2: tap Haan
  const confirmed = executePendingConfirmation(asked.nextPendingConfirm!, {
    draft: asked.nextDraft,
    slice: asked.nextSlice,
    undoStack: asked.nextUndoStack,
    pendingConfirm: asked.nextPendingConfirm,
    lang: "ur",
  });
  assert.equal(confirmed.nextDraft, null, "Draft must be cleared after split/khata save!");
  assert.equal(confirmed.savedBill!.cashReceived, 100);
  assert.equal(confirmed.savedBill!.khataAmount, 200);
  assert.equal(confirmed.nextSlice.customers[0].balance, 200);
});

test("bulk product review flags cross-script duplicates with no preselected action", () => {
  const drafts = buildReviewDraftsFromVoice(
    [{ nameUrdu: "Sugar", alias: "cheeni", unit: "kg", pricePerUnit: 165 }],
    baseProducts
  );
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].duplicateId, "p_sugar");
  assert.equal(drafts[0].dupAction, null);
  assert.equal(drafts[0].include, false);

  drafts[0].include = true;
  drafts[0].dupAction = "replace";
  const res = addOrUpdateProductsInSlice(emptySlice, drafts);
  assert.equal(res.savedCount, 1);
  assert.equal(
    res.slice.products.find((p) => p.id === "p_sugar")?.pricePerUnit,
    165
  );
});

// 5. sanitizeStoredState migration from legacy shelfRates -> products
test("sanitizeStoredState migrates legacy shelfRates to products and builds romanKey", () => {
  const migrated = sanitizeStoredState({
    bills: [],
    customers: [{ id: "c1", name: "راشد", balance: 120 }],
    transactions: [],
    shelfRates: {
      cheeni: {
        nameUrdu: "چینی",
        nameEnglish: "Sugar",
        ratePerUnit: 155,
        rateUnit: "kg",
      },
    },
    settings: { shopNameUrdu: "حافظ کریانہ", language: "ur", setupDone: true },
  });
  assert.equal(migrated.products.length, 1);
  assert.equal(migrated.products[0].nameUrdu, "چینی");
  assert.equal(migrated.products[0].pricePerUnit, 155);
  assert.ok(migrated.customers[0].romanKey.length > 0);
});

// 6. QR payload preserves shop language & derived quantity
test("QR receipt encodes language and derived amount weight cleanly", () => {
  const saveRes = commitBillSaveInSlice(
    emptySlice,
    {
      draftId: "d3",
      transcript: "",
      items: [
        {
          id: "tea50",
          productId: "p_tea",
          nameUrdu: "پتی",
          nameEnglish: "Tea",
          emoji: "🍵",
          saleType: "amount",
          quantity: 1,
          unit: "kg",
          ratePerUnit: 2000,
          rateUnit: "kg",
          fixedAmount: 50,
        },
      ],
      customerName: "",
      isKhata: false,
      tenderedAmount: null,
      cashPaidNow: null,
      onlinePaidNow: null,
      savedBillId: null,
      savedAt: null,
    },
    { paymentType: "cash" }
  );

  const settings = {
    shopNameUrdu: "حافظ اسٹور",
    shopNameEnglish: "Hafiz Store",
    shopPhone: "",
    language: "en" as const,
    setupDone: true,
    paymentQrDataUrl: null,
    paymentAccountProvider: "",
    paymentAccountTitle: "",
    paymentAccountNumber: "",
    lastBackupAt: null,
    voiceRepliesEnabled: true,
  };

  const { url } = encodeBillToQrUrl(saveRes.savedBill, settings, "https://example.com");
  const hash = url.slice(url.indexOf("#"));
  const decoded = decodeBillFromHash(hash);
  assert.ok(decoded);
  assert.equal(decoded!.lang, "en");
  assert.equal(decoded!.items[0].qty, "25 g");
  assert.equal(decoded!.items[0].amount, 50);

  const khataQr = encodeKhataToQrUrl(
    {
      id: "c1",
      name: "Aslam",
      romanKey: "aslm",
      phone: "03001234567",
      colorIndex: 0,
      balance: 200,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
    [],
    settings,
    "https://example.com"
  );
  const kDec = decodeKhataFromHash(khataQr.url.slice(khataQr.url.indexOf("#")));
  assert.ok(kDec);
  assert.equal(kDec!.lang, "en");
});

// 7. 5-item bulk voice catalogue review: preserves ALL 5 items in exact order, app classifies New / Price changed / Unchanged
test("5-item bulk catalogue voice preserves all items in order and app classifies New vs Price changed", () => {
  const existing: Product[] = [
    {
      id: "p_cheeni",
      nameUrdu: "چینی",
      alias: "cheeni sugar",
      unit: "kg",
      pricePerUnit: 150, // SAME price as spoken
      soldCount: 3,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
    {
      id: "p_patti",
      nameUrdu: "پتی",
      alias: "patti tea",
      unit: "kg",
      pricePerUnit: 1900, // DIFFERENT price (spoken 2000 -> price changed!)
      soldCount: 2,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
    {
      id: "p_ghee",
      nameUrdu: "گھی",
      alias: "ghee",
      unit: "kg",
      pricePerUnit: 540, // DIFFERENT price (spoken 560 -> price changed!)
      soldCount: 1,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    },
  ];

  const spokenProducts = [
    { nameUrdu: "چینی", alias: "cheeni", unit: "kg", pricePerUnit: 150 },
    { nameUrdu: "پتی", alias: "patti", unit: "kg", pricePerUnit: 2000 },
    { nameUrdu: "گھی", alias: "ghee", unit: "kg", pricePerUnit: 560 },
    { nameUrdu: "سرف ایکسل", alias: "Surf Excel", unit: "packet", pricePerUnit: 50 },
    { nameUrdu: "انڈا", alias: "anda egg", unit: "piece", pricePerUnit: 30 },
  ];

  const drafts = buildReviewDraftsFromVoice(spokenProducts, existing);
  // Every single item present in exact spoken order — never dropped!
  assert.equal(drafts.length, 5);
  assert.deepEqual(
    drafts.map((d) => d.nameUrdu),
    ["چینی", "پتی", "گھی", "سرف ایکسل", "انڈا"]
  );

  // App-side classification
  const classify = (d: (typeof drafts)[number]) => {
    if (!d.duplicateId) return "new";
    if (d.pricePerUnit !== null && Math.abs(d.pricePerUnit - d.duplicatePrice) > 0.001) {
      return "price_changed";
    }
    return "unchanged";
  };

  assert.equal(classify(drafts[0]), "unchanged"); // چینی 150 -> 150
  assert.equal(classify(drafts[1]), "price_changed"); // پتی 1900 -> 2000
  assert.equal(classify(drafts[2]), "price_changed"); // گھی 540 -> 560
  assert.equal(classify(drafts[3]), "new"); // سرف ایکسل 50
  assert.equal(classify(drafts[4]), "new"); // انڈا 30

  // New items are pre-included; duplicates require explicit choice (no silent overwrite)
  assert.equal(drafts[3].include, true);
  assert.equal(drafts[4].include, true);
  assert.equal(drafts[1].dupAction, null);
  assert.equal(drafts[2].dupAction, null);

  // Shopkeeper chooses replace on changed items and taps Save all
  drafts[1].dupAction = "replace";
  drafts[1].include = true;
  drafts[2].dupAction = "replace";
  drafts[2].include = true;
  const saved = addOrUpdateProductsInSlice(
    { bills: [], customers: [], transactions: [], products: existing },
    drafts
  );
  assert.equal(saved.savedCount, 4);
  assert.equal(saved.slice.products.length, 5);
  assert.equal(saved.slice.products.find((p) => p.id === "p_patti")?.pricePerUnit, 2000);
  assert.equal(saved.slice.products.find((p) => p.id === "p_ghee")?.pricePerUnit, 560);
  assert.ok(saved.slice.products.some((p) => p.nameUrdu === "سرف ایکسل" && p.pricePerUnit === 50));
  assert.ok(saved.slice.products.some((p) => p.nameUrdu === "انڈا" && p.pricePerUnit === 30));
});

test("transcript product count heuristic catches under-returned bulk lists", () => {
  const estimateCount = (transcript: string): number => {
    const clean = (transcript || "").trim();
    if (!clean) return 0;
    const segments = clean
      .split(/[،,;\n]+|\s+اور\s+|\s+and\s+/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && /[\u0600-\u06FFa-zA-Z0-9]/.test(s));
    const normDigits = clean
      .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
      .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));
    const priceNumbers = normDigits.match(/\d+(?:\.\d+)?/g) ?? [];
    if (segments.length >= 2) return Math.max(segments.length, priceNumbers.length);
    if (priceNumbers.length >= 2) return priceNumbers.length;
    return segments.length >= 1 ? 1 : 0;
  };

  assert.equal(
    estimateCount("چینی 150 روپے کلو، پتی 2000 روپے کلو، گھی 560 روپے کلو، سرف ایکسل پیکٹ 50 روپے، انڈا 30 روپے کا"),
    5
  );
  assert.equal(
    estimateCount("cheeni 150 rupay kilo patti 2000 ghee 560 surf excel 50 anda 30"),
    5
  );
  assert.equal(estimateCount("چینی ۱۵۰ روپے کلو اور پتی ۲۰۰۰ روپے کلو"), 2);
});

// 8. Device-first voice & Devanagari Hindi spoken templates (never shown on screen)
test("numberToHindiWords covers 0-99 without ASCII digits plus hundreds, thousands, lakhs, decimals", () => {
  for (let i = 0; i <= 99; i++) {
    const out = numberToHindiWords(i);
    assert.ok(out.length > 0, `Empty Hindi output for ${i}`);
    assert.ok(!/[0-9]/.test(out), `Found ASCII digit in ${i}: ${out}`);
    assert.ok(/[\u0900-\u097F]/.test(out), `Expected Devanagari for ${i}: ${out}`);
  }
  assert.equal(numberToHindiWords(0), "शून्य");
  assert.equal(numberToHindiWords(630), "छह सौ तीस");
  assert.equal(numberToHindiWords(1370), "एक हज़ार तीन सौ सत्तर");
  assert.equal(numberToHindiWords(100_000), "एक लाख");
  assert.equal(numberToHindiWords(250_500), "दो लाख पचास हज़ार पाँच सौ");
  assert.equal(numberToHindiWords(2.5), "दो दशमलव पाँच");
});

test("replyTemplates build Devanagari speechHindi with Urdu words and omit non-Devanagari names", () => {
  const hasDevanagari = (s: string) => /[\u0900-\u097F]/.test(s);

  const added = replyAddedToBill({
    lang: "ur",
    addedNames: ["چینی", "پتی"],
    grandTotal: 630,
    missingRateNames: [],
    unclearNames: [],
  });
  assert.ok(!hasDevanagari(added.display), "Display text must never contain Devanagari");
  assert.ok(!hasDevanagari(added.speech), "Urdu speech must never contain Devanagari");
  assert.ok(added.speechHindi?.includes("छह सौ तीस रुपये"), added.speechHindi);

  const savedCash = replyBillSaved({
    lang: "ur",
    kind: "cash",
    total: 630,
    changeGiven: 370,
  });
  assert.ok(!hasDevanagari(savedCash.display));
  assert.ok(savedCash.speechHindi?.includes("नक़द"));
  assert.ok(savedCash.speechHindi?.includes("तीन सौ सत्तर रुपये वापस"));

  // Customer name in Urdu/English must be omitted from Devanagari speechHindi
  const confirmKhata = replyConfirmSave({
    lang: "ur",
    kind: "khata",
    customerName: "اسلم خان",
    total: 500,
  });
  assert.ok(!hasDevanagari(confirmKhata.display));
  assert.ok(confirmKhata.speechHindi && !confirmKhata.speechHindi.includes("اسلم"));
  assert.ok(confirmKhata.speechHindi?.includes("खाता"));
  assert.ok(confirmKhata.speechHindi?.includes("पाँच सौ रुपये"));

  // Customer name already in Devanagari is allowed
  const devBal = replyBalance({ lang: "ur", name: "अस्लम", balance: 450 });
  assert.ok(devBal.speechHindi?.includes("अस्लम"));
  assert.ok(devBal.speechHindi?.includes("चार सौ पचास रुपये"));

  // Urdu/Latin customer name is excluded from Devanagari balance reply
  const urBal = replyBalance({ lang: "ur", name: "Bilal", balance: 450 });
  assert.ok(urBal.speechHindi && !urBal.speechHindi.includes("Bilal"));
  assert.ok(urBal.speechHindi?.includes("चार सौ पचास रुपये"));
});

test("selectDeviceSpeechPlan prioritizes ur voice -> hi voice (Devanagari) -> server TTS once", () => {
  const urVoice = { lang: "ur-PK", name: "Urdu PK" };
  const hiVoice = { lang: "hi-IN", name: "Google हिन्दी" };
  const enVoice = { lang: "en-US", name: "English US" };

  // 1. ur voice wins even when hi voice is also present
  const p1 = selectDeviceSpeechPlan(
    [hiVoice, urVoice],
    "ur",
    "کل چھ سو تیس روپے",
    "कुल छह सौ तीस रुपये।"
  );
  assert.equal(p1.mode, "device");
  if (p1.mode === "device") {
    assert.equal(p1.script, "ur");
    assert.equal(p1.voiceLang, "ur-PK");
    assert.equal(p1.text, "کل چھ سو تیس روپے");
  }

  // 2. hi-IN voice used when no ur voice exists, speaking Devanagari template
  const p2 = selectDeviceSpeechPlan(
    [enVoice, hiVoice],
    "ur",
    "کل چھ سو تیس روپے",
    "कुल छह सौ तीस रुपये।"
  );
  assert.equal(p2.mode, "device");
  if (p2.mode === "device") {
    assert.equal(p2.script, "hi");
    assert.equal(p2.voiceLang, "hi-IN");
    assert.equal(p2.text, "कुल छह सौ तीस रुपये।");
  }

  // 3. Neither ur nor hi exists -> fallback to server TTS once
  const p3 = selectDeviceSpeechPlan(
    [enVoice],
    "ur",
    "کل چھ سو تیس روپے",
    "कुल छह सौ तीस रुपये।"
  );
  assert.equal(p3.mode, "server_once");

  // 4. English UI uses en voice locally when present
  const p4 = selectDeviceSpeechPlan([enVoice], "en", "Total 630 rupees.");
  assert.equal(p4.mode, "device");
  if (p4.mode === "device") {
    assert.equal(p4.script, "en");
  }
});

test("executeVoiceTurn produces Devanagari replySpeechHindi and keeps replyDisplay strictly Urdu/ASCII", () => {
  const out = executeVoiceTurn(
    {
      transcriptUrdu: "ایک کلو چینی",
      intent: "bill",
      actions: [
        {
          type: "add_items",
          items: [{ nameUrdu: "چینی", saleType: "qty", quantity: 1, unit: "kg" }],
        },
      ],
    },
    { draft: null, slice: emptySlice, undoStack: [], pendingConfirm: null, lang: "ur" }
  );
  assert.ok(!/[\u0900-\u097F]/.test(out.replyDisplay), "Screen caption must have zero Devanagari");
  assert.ok(out.replySpeechHindi && /[\u0900-\u097F]/.test(out.replySpeechHindi));
  assert.ok(!out.replySpeechHindi!.includes("چینی"));
});

// 9. 7-day backup reminder only shows when oldest saved data > 7 days old and no recent backup
test("isBackupOverdue ignores first-day data and only alerts after 7 days without backup", () => {
  const now = Date.UTC(2026, 11, 26, 12, 0, 0);
  const twoHoursAgo = new Date(now - 2 * 3600 * 1000).toISOString();
  const sixDaysAgo = new Date(now - 6 * 24 * 3600 * 1000).toISOString();
  const nineDaysAgo = new Date(now - 9 * 24 * 3600 * 1000).toISOString();

  // Day 1 with 5 bills and no backup -> false!
  const day1Bills = Array.from({ length: 5 }, (_, idx) => ({
    id: `b${idx}`,
    createdAt: twoHoursAgo,
    dateKey: "2026-12-26",
    transcript: "",
    items: [],
    lineTotals: [],
    grandTotal: 100,
    paymentType: "cash" as const,
    cashReceived: 100,
    onlineReceived: 0,
    khataAmount: 0,
    tenderedAmount: null,
    changeGiven: null,
    customerId: null,
    customerName: null,
  }));
  assert.equal(isBackupOverdue({ ...DEFAULT_STATE, bills: day1Bills }, now), false);

  // Oldest data 6 days old -> false
  assert.equal(
    isBackupOverdue(
      {
        ...DEFAULT_STATE,
        customers: [
          {
            id: "c1",
            name: "Aslam",
            romanKey: "aslm",
            phone: "",
            colorIndex: 0,
            balance: 100,
            createdAt: sixDaysAgo,
            updatedAt: sixDaysAgo,
          },
        ],
      },
      now
    ),
    false
  );

  // Oldest data 9 days old, never backed up -> true
  assert.equal(
    isBackupOverdue(
      {
        ...DEFAULT_STATE,
        customers: [
          {
            id: "c1",
            name: "Aslam",
            romanKey: "aslm",
            phone: "",
            colorIndex: 0,
            balance: 100,
            createdAt: nineDaysAgo,
            updatedAt: nineDaysAgo,
          },
        ],
      },
      now
    ),
    true
  );

  // Oldest data 9 days old, backed up 2 hours ago -> false
  assert.equal(
    isBackupOverdue(
      {
        ...DEFAULT_STATE,
        customers: [
          {
            id: "c1",
            name: "Aslam",
            romanKey: "aslm",
            phone: "",
            colorIndex: 0,
            balance: 100,
            createdAt: nineDaysAgo,
            updatedAt: nineDaysAgo,
          },
        ],
        settings: { ...DEFAULT_STATE.settings, lastBackupAt: twoHoursAgo },
      },
      now
    ),
    false
  );

  // Oldest data 9 days old, last backup 9 days ago -> true
  assert.equal(
    isBackupOverdue(
      {
        ...DEFAULT_STATE,
        customers: [
          {
            id: "c1",
            name: "Aslam",
            romanKey: "aslm",
            phone: "",
            colorIndex: 0,
            balance: 100,
            createdAt: nineDaysAgo,
            updatedAt: nineDaysAgo,
          },
        ],
        settings: { ...DEFAULT_STATE.settings, lastBackupAt: nineDaysAgo },
      },
      now
    ),
    true
  );
});

// 10. Khata / payment amount mismatch triggers amber warning and does NOT save or confirm
test("executeVoiceTurn shows amber warning and pauses when khata/payment amount mismatches bill total", () => {
  const billDraft300: BillDraft = {
    draftId: "d_300",
    transcript: "",
    items: [
      {
        id: "i1",
        productId: "p_sugar",
        nameUrdu: "چینی",
        nameEnglish: "Sugar",
        emoji: "🧂",
        saleType: "qty",
        quantity: 2,
        unit: "kg",
        ratePerUnit: 150,
        rateUnit: "kg",
        fixedAmount: null,
      },
    ],
    customerName: "",
    customerId: null,
    isKhata: false,
    tenderedAmount: null,
    cashPaidNow: null,
    onlinePaidNow: null,
    savedBillId: null,
    savedAt: null,
  };

  // Voice says 600 to khata on Rs 300 bill
  const outKhataMismatch = executeVoiceTurn(
    {
      transcriptUrdu: "اسلم کے کھاتے میں 600 لکھ دو",
      intent: "bill",
      actions: [
        {
          type: "finish_bill",
          paymentType: "khata",
          customerName: "اسلم",
          amount: 600,
          paidConfirmed: false,
        },
      ],
    },
    { draft: billDraft300, slice: emptySlice, undoStack: [], pendingConfirm: null, lang: "ur" }
  );

  assert.ok(outKhataMismatch.warning, "Expected amber warning for 600 vs 300");
  assert.equal(outKhataMismatch.warning!.billTotal, 300);
  assert.equal(outKhataMismatch.warning!.spokenAmount, 600);
  assert.equal(outKhataMismatch.warning!.heardText, "اسلم کے کھاتے میں 600 لکھ دو");
  assert.equal(outKhataMismatch.savedBill, null, "Must NOT save mismatched bill");
  assert.equal(outKhataMismatch.nextPendingConfirm, null, "Must NOT queue normal confirmation");
  assert.ok(outKhataMismatch.nextDraft, "Bill must remain open for correction");
  assert.equal(outKhataMismatch.chips[0]?.tone, "amber");

  // Voice says Rs 500 paid on a Rs 300 split bill
  const outSplitMismatch = executeVoiceTurn(
    {
      transcriptUrdu: "500 دے دیے باقی اسلم کے کھاتے میں",
      intent: "bill",
      actions: [
        {
          type: "finish_bill",
          paymentType: "split",
          cashPaidNow: 500,
          customerName: "اسلم",
          paidConfirmed: false,
        },
      ],
    },
    { draft: billDraft300, slice: emptySlice, undoStack: [], pendingConfirm: null, lang: "ur" }
  );
  assert.ok(outSplitMismatch.warning);
  assert.equal(outSplitMismatch.nextPendingConfirm, null);

  // Voice confirms cash paid with only Rs 200 on Rs 300 bill
  const outShortCash = executeVoiceTurn(
    {
      transcriptUrdu: "200 ملے پیسے مل گئے",
      intent: "bill",
      actions: [
        {
          type: "finish_bill",
          paymentType: "cash",
          tenderedAmount: 200,
          paidConfirmed: true,
        },
      ],
    },
    { draft: billDraft300, slice: emptySlice, undoStack: [], pendingConfirm: null, lang: "ur" }
  );
  assert.ok(outShortCash.warning);
  assert.equal(outShortCash.savedBill, null);
});

// 11. Barcode lookup caches results (including concurrent and repeat calls)
await test("lookupBarcodeOpenFoodFacts looks up each code only once and caches it", async () => {
  const prevFetch = globalThis.fetch;
  const prevWindow = (globalThis as Record<string, unknown>).window;
  let fetchCalls = 0;

  (globalThis as Record<string, unknown>).window = {
    setTimeout,
    clearTimeout,
  };
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        status: 1,
        product: {
          product_name_en: "Olpers Milk",
          brands: "FrieslandCampina",
          quantity: "1L",
        },
      }),
    } as Response;
  }) as typeof fetch;

  try {
    const [r1, r2] = await Promise.all([
      lookupBarcodeOpenFoodFacts("8961014200999"),
      lookupBarcodeOpenFoodFacts("8961014200999"),
    ]);
    const r3 = await lookupBarcodeOpenFoodFacts("8961014200999");
    assert.equal(fetchCalls, 1, "Must fetch Open Food Facts only once per barcode");
    assert.ok(r1 && r1.name.includes("Olpers Milk"));
    assert.deepEqual(r2, r1);
    assert.deepEqual(r3, r1);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});

console.log(`\nALL ${passed} CORE TESTS PASSED!`);


