import type {
  ActionChip,
  BillDraft,
  BillItem,
  DataSlice,
  Language,
  PendingConfirmation,
  Product,
  ReviewProductDraft,
  SavedBill,
  UndoEntry,
  VisualAnswerCard,
  VoiceActionItem,
  VoiceTurnAction,
  VoiceTurnResponse,
} from "../types";
import {
  formatMoney,
  calculateBill,
  generateId,
  getDefaultRateUnit,
  getTodayDateKey,
  normalizeUnitName,
  roundMoney,
} from "./billMath";
import {
  createProductRecord,
  findMatchingCustomers,
  findMatchingProducts,
  pickBestProduct,
} from "./catalogue";
import {
  commitBillSaveInSlice,
  recordCustomerPaymentInSlice,
} from "./storage";
import {
  replyAddedToBill,
  replyAmbiguousCustomer,
  replyBalance,
  replyBillSaved,
  replyChangeDue,
  replyConfirmSave,
  replyPaymentMismatch,
  replyProductsForReview,
  replyRateUpdated,
  replySalesSummary,
  replyTopDebtors,
  replyUnclear,
  replyUpdatedOrRemoved,
} from "./replyTemplates";
import { isDevanagariName, numberToHindiWords } from "./hindiSpeech";
import { toRomanKey } from "./romanKey";

export interface VoiceActionContext {
  draft: BillDraft | null;
  slice: DataSlice;
  undoStack: UndoEntry[];
  pendingConfirm: PendingConfirmation | null;
  lang: Language;
  context?: "bill" | "catalogue" | "rates";
}

export interface VoiceMismatchWarning {
  messageUrdu: string;
  messageEnglish: string;
  heardText: string;
  billTotal: number;
  spokenAmount: number;
}

export interface VoiceActionOutcome {
  nextDraft: BillDraft | null;
  nextSlice: DataSlice;
  nextUndoStack: UndoEntry[];
  nextPendingConfirm: PendingConfirmation | null;
  replyDisplay: string;
  replySpeech: string;
  replySpeechHindi?: string;
  warning?: VoiceMismatchWarning | null;
  chips: ActionChip[];
  answerCard: VisualAnswerCard | null;
  savedBill: SavedBill | null;
  addedItemIds: string[];
  reviewProducts: ReviewProductDraft[] | null;
  stopHandsFree: boolean;
}

function makeChip(
  labelUrdu: string,
  labelEnglish: string,
  tone: ActionChip["tone"] = "green",
  undoable = false
): ActionChip {
  return {
    id: generateId("chip"),
    labelUrdu,
    labelEnglish,
    tone,
    undoable,
    createdAt: Date.now(),
  };
}

function createDraftFromTranscript(transcript: string): BillDraft {
  return {
    draftId: generateId("draft"),
    transcript,
    items: [],
    customerName: "",
    customerId: null,
    isKhata: false,
    tenderedAmount: null,
    cashPaidNow: null,
    onlinePaidNow: null,
    savedBillId: null,
    savedAt: null,
  };
}

function matchBillItemIndex(items: BillItem[], query: string): number {
  const q = query.trim().toLowerCase();
  const qKey = toRomanKey(query);
  if (!q && !qKey) return -1;
  return items.findIndex((item) => {
    const nu = item.nameUrdu.trim().toLowerCase();
    const ne = item.nameEnglish.trim().toLowerCase();
    const ku = toRomanKey(item.nameUrdu);
    const ke = toRomanKey(item.nameEnglish);
    return (
      (q && (nu === q || ne === q || nu.includes(q) || ne.includes(q))) ||
      (qKey && (ku === qKey || ke === qKey))
    );
  });
}

function computeSalesSummary(
  slice: DataSlice,
  period: "today" | "yesterday" | "last_7_days"
): Extract<VisualAnswerCard, { kind: "sales" }> {
  const now = new Date();
  const todayKey = getTodayDateKey(now);
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = getTodayDateKey(yest);
  const sevenDaysAgo = new Date(now);
  sevenDaysAgo.setDate(now.getDate() - 6);
  const minKey = getTodayDateKey(sevenDaysAgo);

  const inPeriod = (dateKey: string) => {
    if (period === "today") return dateKey === todayKey;
    if (period === "yesterday") return dateKey === yestKey;
    return dateKey >= minKey && dateKey <= todayKey;
  };

  let totalSales = 0;
  let cashSales = 0;
  let onlineSales = 0;
  let khataSales = 0;
  let billCount = 0;

  for (const bill of slice.bills) {
    if (!inPeriod(bill.dateKey)) continue;
    totalSales += bill.grandTotal;
    cashSales += bill.cashReceived;
    onlineSales += bill.onlineReceived;
    khataSales += bill.khataAmount;
    billCount += 1;
  }

  let collectedPayments = 0;
  for (const tx of slice.transactions) {
    if (tx.type === "payment" && inPeriod(tx.dateKey)) {
      collectedPayments += tx.amount;
    }
  }

  return {
    kind: "sales",
    period,
    totalSales: roundMoney(totalSales),
    cashSales: roundMoney(cashSales),
    onlineSales: roundMoney(onlineSales),
    khataSales: roundMoney(khataSales),
    billCount,
    collectedPayments: roundMoney(collectedPayments),
  };
}

export function buildReviewDraftsFromVoice(
  rawProducts: NonNullable<VoiceTurnAction["products"]>,
  existingProducts: Product[]
): ReviewProductDraft[] {
  return rawProducts
    .filter((p) => (p.nameUrdu || p.alias || "").trim().length > 0)
    .map((p) => {
      const nameUrdu = (p.nameUrdu || p.alias || "").trim().slice(0, 80);
      const alias = (p.alias || "").trim().slice(0, 80);
      const unit = normalizeUnitName(p.unit, "piece");
      const pricePerUnit =
        typeof p.pricePerUnit === "number" &&
        Number.isFinite(p.pricePerUnit) &&
        p.pricePerUnit > 0
          ? roundMoney(p.pricePerUnit)
          : null;
      const matches = findMatchingProducts(existingProducts, nameUrdu);
      const dup =
        matches[0] ||
        (alias ? findMatchingProducts(existingProducts, alias)[0] : null) ||
        null;
      const unclear = Boolean(p.unclear) || pricePerUnit === null;
      return {
        id: generateId("rev"),
        nameUrdu,
        alias,
        unit,
        pricePerUnit,
        include: !unclear && !dup,
        unclear,
        duplicateId: dup?.id ?? null,
        duplicateName: dup?.nameUrdu ?? null,
        duplicatePrice: dup?.pricePerUnit ?? 0,
        dupAction: null,
      };
    });
}

export function updateProductPriceInSlice(
  slice: DataSlice,
  productId: string,
  newPrice: number
): DataSlice {
  const clean = roundMoney(Math.max(0, newPrice));
  const now = new Date().toISOString();
  return {
    ...slice,
    products: slice.products.map((p) =>
      p.id === productId ? { ...p, pricePerUnit: clean, updatedAt: now } : p
    ),
  };
}

export function addOrUpdateProductsInSlice(
  slice: DataSlice,
  drafts: ReviewProductDraft[]
): { slice: DataSlice; savedCount: number } {
  let nextProducts = [...slice.products];
  let savedCount = 0;
  const now = new Date().toISOString();

  for (const d of drafts) {
    if (!d.include) continue;
    const cleanName = d.nameUrdu.trim();
    if (!cleanName) continue;
    if (d.pricePerUnit === null || !Number.isFinite(d.pricePerUnit) || d.pricePerUnit <= 0) {
      continue;
    }
    if (d.duplicateId && d.dupAction === null) continue;

    if (d.duplicateId && d.dupAction === "replace") {
      nextProducts = nextProducts.map((p) =>
        p.id === d.duplicateId
          ? {
              ...p,
              nameUrdu: cleanName,
              alias: d.alias.trim() || p.alias,
              unit: normalizeUnitName(d.unit, p.unit),
              pricePerUnit: roundMoney(d.pricePerUnit!),
              barcode: d.barcode || p.barcode,
              updatedAt: now,
            }
          : p
      );
      savedCount += 1;
      continue;
    }

    const created = createProductRecord({
      nameUrdu: cleanName,
      alias: d.alias,
      unit: d.unit,
      pricePerUnit: d.pricePerUnit,
      barcode: d.barcode,
      photoDataUrl: d.photoDataUrl,
    });
    nextProducts = [created, ...nextProducts];
    savedCount += 1;
  }

  return {
    slice: { ...slice, products: nextProducts },
    savedCount,
  };
}

export function saveBillItemToCatalogue(
  slice: DataSlice,
  item: BillItem,
  explicitPrice?: number
): { slice: DataSlice; product: Product; updatedItem: BillItem } {
  const unit = normalizeUnitName(item.rateUnit || item.unit, "piece");
  const price =
    explicitPrice && explicitPrice > 0
      ? roundMoney(explicitPrice)
      : item.ratePerUnit && item.ratePerUnit > 0
        ? roundMoney(item.ratePerUnit)
        : 0;
  const product = createProductRecord({
    nameUrdu: item.nameUrdu || item.nameEnglish,
    alias: item.nameEnglish && item.nameEnglish !== item.nameUrdu ? item.nameEnglish : "",
    unit,
    pricePerUnit: price,
  });
  return {
    slice: { ...slice, products: [product, ...slice.products] },
    product,
    updatedItem: {
      ...item,
      productId: product.id,
      cataloguePrice: price > 0 ? price : null,
      overrideRate: false,
    },
  };
}

function buildBillItemFromVoice(
  raw: VoiceActionItem,
  products: Product[]
): BillItem {
  const matched = pickBestProduct(products, raw.nameUrdu, raw.alias);
  const nameUrdu = matched?.nameUrdu || raw.nameUrdu.trim() || raw.alias?.trim() || "سامان";
  const nameEnglish = matched?.alias || raw.alias?.trim() || nameUrdu;
  const isAmount =
    raw.saleType === "amount" &&
    typeof raw.amount === "number" &&
    Number.isFinite(raw.amount) &&
    raw.amount > 0;

  if (isAmount) {
    const spokenRate =
      typeof raw.ratePerUnit === "number" && raw.ratePerUnit > 0
        ? roundMoney(raw.ratePerUnit)
        : null;
    const catPrice = matched && matched.pricePerUnit > 0 ? matched.pricePerUnit : null;
    const ratePerUnit = spokenRate ?? catPrice;
    const rateUnit = normalizeUnitName(
      raw.rateUnit || matched?.unit || "kg",
      "kg"
    );
    const overrideRate = Boolean(
      spokenRate !== null && catPrice !== null && Math.abs(spokenRate - catPrice) > 0.01
    );

    return {
      id: generateId("item"),
      productId: matched?.id ?? null,
      nameUrdu,
      nameEnglish,
      emoji: raw.emoji?.trim() || "🛒",
      saleType: "amount",
      quantity: 1,
      unit: rateUnit,
      localLabelUrdu: null,
      localLabelEnglish: null,
      ratePerUnit,
      rateUnit,
      fixedAmount: roundMoney(raw.amount!),
      overrideRate,
      cataloguePrice: catPrice,
      unclear: Boolean(raw.unclear),
    };
  }

  // Quantity line
  const unit = normalizeUnitName(raw.unit || matched?.unit || "piece", "piece");
  const quantity =
    typeof raw.quantity === "number" && Number.isFinite(raw.quantity) && raw.quantity > 0
      ? Math.round(raw.quantity * 1000) / 1000
      : 1;
  const spokenRate =
    typeof raw.ratePerUnit === "number" && raw.ratePerUnit > 0
      ? roundMoney(raw.ratePerUnit)
      : null;
  const catPrice = matched && matched.pricePerUnit > 0 ? matched.pricePerUnit : null;
  const ratePerUnit = spokenRate ?? catPrice;
  const rateUnit = normalizeUnitName(
    raw.rateUnit || (spokenRate !== null ? getDefaultRateUnit(unit) : matched?.unit || getDefaultRateUnit(unit)),
    getDefaultRateUnit(unit)
  );
  const overrideRate = Boolean(
    spokenRate !== null && catPrice !== null && Math.abs(spokenRate - catPrice) > 0.01
  );

  return {
    id: generateId("item"),
    productId: matched?.id ?? null,
    nameUrdu,
    nameEnglish,
    emoji: raw.emoji?.trim() || "🛒",
    saleType: "qty",
    quantity,
    unit,
    localLabelUrdu: raw.localLabelUrdu || null,
    localLabelEnglish: raw.localLabelEnglish || null,
    ratePerUnit,
    rateUnit,
    fixedAmount: null,
    overrideRate,
    cataloguePrice: catPrice,
    unclear: Boolean(raw.unclear),
  };
}

export function executePendingConfirmation(
  pending: PendingConfirmation,
  ctx: VoiceActionContext
): VoiceActionOutcome {
  const { lang } = ctx;
  const baseOutcome: VoiceActionOutcome = {
    nextDraft: ctx.draft,
    nextSlice: ctx.slice,
    nextUndoStack: ctx.undoStack,
    nextPendingConfirm: null,
    replyDisplay: "",
    replySpeech: "",
    replySpeechHindi: undefined,
    warning: null,
    chips: [],
    answerCard: null,
    savedBill: null,
    addedItemIds: [],
    reviewProducts: null,
    stopHandsFree: false,
  };

  if (pending.kind === "record_payment") {
    if (!pending.customerId || !pending.amount || pending.amount <= 0) {
      const r = replyUnclear(lang);
      return {
        ...baseOutcome,
        replyDisplay: r.display,
        replySpeech: r.speech,
        replySpeechHindi: r.speechHindi,
      };
    }
    const prevSlice = ctx.slice;
    const payRes = recordCustomerPaymentInSlice(
      ctx.slice,
      pending.customerId,
      pending.amount,
      pending.note || ""
    );
    if (!payRes.customer) {
      const r = replyUnclear(lang);
      return {
        ...baseOutcome,
        replyDisplay: r.display,
        replySpeech: r.speech,
        replySpeechHindi: r.speechHindi,
      };
    }
    const chip = makeChip(
      `${payRes.customer.name}: Rs ${pending.amount} وصول`,
      `${payRes.customer.name}: Rs ${pending.amount} paid`,
      "green",
      true
    );
    const balReply = replyBalance({
      lang,
      name: payRes.customer.name,
      balance: payRes.customer.balance,
    });
    const prefixUr = `${pending.amount} روپے وصول لکھ دیے۔ `;
    const prefixEn = `Recorded Rs ${pending.amount} payment. `;
    return {
      ...baseOutcome,
      nextSlice: payRes.slice,
      nextUndoStack: [
        ...ctx.undoStack.slice(-11),
        {
          chipId: chip.id,
          labelUrdu: chip.labelUrdu,
          labelEnglish: chip.labelEnglish,
          prevDraft: ctx.draft,
          prevSlice,
        },
      ],
      chips: [chip],
      replyDisplay: (lang === "ur" ? prefixUr : prefixEn) + balReply.display,
      replySpeech: balReply.speech,
      replySpeechHindi: balReply.speechHindi,
      answerCard: {
        kind: "balance",
        name: payRes.customer.name,
        colorIndex: payRes.customer.colorIndex,
        balance: payRes.customer.balance,
        phone: payRes.customer.phone || null,
        recent: payRes.slice.transactions
          .filter((tx) => tx.customerId === payRes.customer!.id)
          .slice(0, 5)
          .map((tx) => ({ type: tx.type, amount: tx.amount, dateKey: tx.dateKey })),
      },
    };
  }

  // save_bill confirmation
  if (!ctx.draft || ctx.draft.items.length === 0) {
    const r = replyUnclear(lang);
    return {
      ...baseOutcome,
      replyDisplay: r.display,
      replySpeech: r.speech,
      replySpeechHindi: r.speechHindi,
    };
  }

  const prevSlice = ctx.slice;
  const prevDraft = ctx.draft;
  const saveRes = commitBillSaveInSlice(ctx.slice, ctx.draft, {
    paymentType: pending.paymentType ?? "cash",
    cashPaidNow: pending.cashPaidNow,
    onlinePaidNow: pending.onlinePaidNow,
    tenderedAmount: pending.tenderedAmount ?? ctx.draft.tenderedAmount,
    customerId: pending.customerId ?? ctx.draft.customerId ?? undefined,
    customerName: pending.customerName || ctx.draft.customerName || undefined,
  });

  const saved = saveRes.savedBill;
  const chip = makeChip(
    saved.paymentType === "cash"
      ? `نقد بل محفوظ (Rs ${saved.grandTotal})`
      : saved.paymentType === "online"
        ? `آن لائن بل محفوظ (Rs ${saved.grandTotal})`
        : `${saved.customerName || "کھاتہ"} بل محفوظ (Rs ${saved.grandTotal})`,
    `Saved Rs ${saved.grandTotal}`,
    "green",
    true
  );
  const r = replyBillSaved({
    lang,
    kind: saved.paymentType,
    total: saved.grandTotal,
    changeGiven: saved.changeGiven,
    customerName: saved.customerName,
    khataAmount: saved.khataAmount,
  });

  return {
    ...baseOutcome,
    nextDraft: null, // CRITICAL: clear parchi after ANY saved bill so next customer starts blank
    nextSlice: saveRes.slice,
    nextUndoStack: [
      ...ctx.undoStack.slice(-11),
      {
        chipId: chip.id,
        labelUrdu: chip.labelUrdu,
        labelEnglish: chip.labelEnglish,
        prevDraft,
        prevSlice,
      },
    ],
    chips: [chip],
    replyDisplay: r.display,
    replySpeech: r.speech,
    replySpeechHindi: r.speechHindi,
    savedBill: saved,
    answerCard:
      saved.tenderedAmount && saved.changeGiven && saved.changeGiven > 0
        ? {
            kind: "change",
            total: saved.grandTotal,
            tendered: saved.tenderedAmount,
            changeDue: saved.changeGiven,
          }
        : null,
  };
}

/**
 * Pure TypeScript execution engine for a single /api/voice-turn response.
 * Zero second AI call: all math, matching, saving, and replies happen right here.
 */
export function executeVoiceTurn(
  response: VoiceTurnResponse,
  ctx: VoiceActionContext
): VoiceActionOutcome {
  let draft = ctx.draft;
  let slice = ctx.slice;
  let undoStack = ctx.undoStack;
  let pendingConfirm = ctx.pendingConfirm;
  const { lang } = ctx;

  const chips: ActionChip[] = [];
  let answerCard: VisualAnswerCard | null = null;
  let savedBill: SavedBill | null = null;
  const addedItemIds: string[] = [];
  let reviewProducts: ReviewProductDraft[] | null = null;
  let warning: VoiceMismatchWarning | null = null;
  let stopHandsFree = false;
  const displayParts: string[] = [];
  const speechParts: string[] = [];
  const speechHindiParts: string[] = [];

  // Handle direct stop intent
  if (response.intent === "stop" || response.actions.some((a) => a.type === "stop")) {
    stopHandsFree = true;
    if (response.actions.every((a) => a.type === "stop")) {
      return {
        nextDraft: draft,
        nextSlice: slice,
        nextUndoStack: undoStack,
        nextPendingConfirm: pendingConfirm,
        replyDisplay: lang === "ur" ? "ٹھیک ہے، بند کر رہا ہوں۔" : "Okay, stopping now.",
        replySpeech: lang === "ur" ? "ٹھیک ہے، اللہ حافظ۔" : "Okay, stopping.",
        replySpeechHindi: lang === "ur" ? "ठीक है, अल्लाह हाफ़िज़।" : undefined,
        chips: [],
        answerCard: null,
        savedBill: null,
        addedItemIds: [],
        reviewProducts: null,
        stopHandsFree: true,
      };
    }
  }

  // Handle Haan / Nahi when a confirmation question is pending
  if (
    pendingConfirm &&
    (response.intent === "confirm_yes" ||
      response.actions.some((a) => a.type === "confirm_yes"))
  ) {
    return executePendingConfirmation(pendingConfirm, ctx);
  }
  if (
    pendingConfirm &&
    (response.intent === "confirm_no" ||
      response.actions.some((a) => a.type === "confirm_no"))
  ) {
    return {
      nextDraft: draft,
      nextSlice: slice,
      nextUndoStack: undoStack,
      nextPendingConfirm: null,
      replyDisplay: lang === "ur" ? "ٹھیک ہے، منسوخ کر دیا۔" : "Okay, cancelled.",
      replySpeech: lang === "ur" ? "منسوخ کر دیا۔" : "Cancelled.",
      replySpeechHindi: lang === "ur" ? "मंसूख़ कर दिया।" : undefined,
      chips: [makeChip("منسوخ", "Cancelled", "neutral", false)],
      answerCard: null,
      savedBill: null,
      addedItemIds: [],
      reviewProducts: null,
      stopHandsFree: false,
    };
  }

  if (response.intent === "unclear" || response.actions.length === 0) {
    const r = replyUnclear(lang);
    return {
      nextDraft: draft,
      nextSlice: slice,
      nextUndoStack: undoStack,
      nextPendingConfirm: pendingConfirm,
      replyDisplay: r.display,
      replySpeech: r.speech,
      replySpeechHindi: r.speechHindi,
      chips: [],
      answerCard: null,
      savedBill: null,
      addedItemIds: [],
      reviewProducts: null,
      stopHandsFree,
    };
  }

  const pushUndo = (labelUrdu: string, labelEnglish: string, prevDraft: BillDraft | null, prevSlice: DataSlice, tone: ActionChip["tone"] = "green") => {
    const chip = makeChip(labelUrdu, labelEnglish, tone, true);
    chips.push(chip);
    undoStack = [
      ...undoStack.slice(-11),
      { chipId: chip.id, labelUrdu, labelEnglish, prevDraft, prevSlice },
    ];
  };

  for (const action of response.actions) {
    switch (action.type) {
      case "add_items": {
        const rawItems = action.items ?? [];
        if (rawItems.length === 0) break;
        const prevDraft = draft;
        const base = draft ?? createDraftFromTranscript(response.transcriptUrdu);
        const created = rawItems.map((ri) => buildBillItemFromVoice(ri, slice.products));
        draft = {
          ...base,
          transcript: response.transcriptUrdu || base.transcript,
          items: [...base.items, ...created],
        };
        addedItemIds.push(...created.map((i) => i.id));
        const calc = calculateBill(draft.items);
        const missingNames = calc.lines
          .filter((l) => l.status === "needs_rate")
          .map((l) => (lang === "ur" ? l.item.nameUrdu : l.item.nameEnglish));
        const unclearNames = created
          .filter((i) => i.unclear)
          .map((i) => (lang === "ur" ? i.nameUrdu : i.nameEnglish));

        pushUndo(
          `${created.length} اشیاء شامل`,
          `Added ${created.length} item${created.length === 1 ? "" : "s"}`,
          prevDraft,
          slice,
          missingNames.length > 0 || unclearNames.length > 0 ? "amber" : "green"
        );
        const r = replyAddedToBill({
          lang,
          addedNames: created.map((i) => (lang === "ur" ? i.nameUrdu : i.nameEnglish)),
          grandTotal: calc.grandTotal,
          missingRateNames: missingNames,
          unclearNames,
        });
        displayParts.push(r.display);
        speechParts.push(r.speech);
        if (r.speechHindi) speechHindiParts.push(r.speechHindi);
        break;
      }

      case "update_item": {
        if (!draft || draft.items.length === 0 || !action.targetName) break;
        const idx = matchBillItemIndex(draft.items, action.targetName);
        if (idx < 0) break;
        const prevDraft = draft;
        const existing = draft.items[idx];
        const nextQty =
          typeof action.quantity === "number" && action.quantity > 0
            ? action.quantity
            : existing.quantity;
        const nextUnit = action.unit
          ? normalizeUnitName(action.unit, existing.unit)
          : existing.unit;
        const nextAmount =
          typeof action.amount === "number" && action.amount > 0
            ? roundMoney(action.amount)
            : null;
        const nextRate =
          typeof action.ratePerUnit === "number" && action.ratePerUnit > 0
            ? roundMoney(action.ratePerUnit)
            : existing.ratePerUnit;

        const updated: BillItem = nextAmount
          ? {
              ...existing,
              saleType: "amount",
              fixedAmount: nextAmount,
              ratePerUnit: nextRate,
              unclear: false,
            }
          : {
              ...existing,
              saleType: "qty",
              quantity: nextQty,
              unit: nextUnit,
              fixedAmount: null,
              ratePerUnit: nextRate,
              overrideRate: Boolean(
                existing.cataloguePrice &&
                  nextRate &&
                  Math.abs(nextRate - existing.cataloguePrice) > 0.01
              ),
              unclear: false,
            };

        const items = draft.items.map((it, i) => (i === idx ? updated : it));
        draft = { ...draft, items };
        const calc = calculateBill(items);
        pushUndo(
          `${updated.nameUrdu} تبدیل`,
          `Updated ${updated.nameEnglish}`,
          prevDraft,
          slice
        );
        const r = replyUpdatedOrRemoved({
          lang,
          verb: "updated",
          name: lang === "ur" ? updated.nameUrdu : updated.nameEnglish,
          grandTotal: calc.grandTotal,
        });
        displayParts.push(r.display);
        speechParts.push(r.speech);
        if (r.speechHindi) speechHindiParts.push(r.speechHindi);
        break;
      }

      case "remove_item": {
        if (!draft || draft.items.length === 0 || !action.targetName) break;
        const idx = matchBillItemIndex(draft.items, action.targetName);
        if (idx < 0) break;
        const prevDraft = draft;
        const removed = draft.items[idx];
        const items = draft.items.filter((_, i) => i !== idx);
        draft = items.length > 0 ? { ...draft, items } : null;
        const calc = calculateBill(items);
        pushUndo(
          `${removed.nameUrdu} ہٹایا`,
          `Removed ${removed.nameEnglish}`,
          prevDraft,
          slice,
          "neutral"
        );
        const r = replyUpdatedOrRemoved({
          lang,
          verb: "removed",
          name: lang === "ur" ? removed.nameUrdu : removed.nameEnglish,
          grandTotal: calc.grandTotal,
        });
        displayParts.push(r.display);
        speechParts.push(r.speech);
        if (r.speechHindi) speechHindiParts.push(r.speechHindi);
        break;
      }

      case "clear_bill": {
        if (!draft) break;
        const prevDraft = draft;
        draft = null;
        pendingConfirm = null;
        pushUndo("پرچی صاف", "Bill cleared", prevDraft, slice, "neutral");
        const r = replyUpdatedOrRemoved({ lang, verb: "cleared", grandTotal: 0 });
        displayParts.push(r.display);
        speechParts.push(r.speech);
        if (r.speechHindi) speechHindiParts.push(r.speechHindi);
        break;
      }

      case "set_customer": {
        const name = (action.customerName || action.targetName || "").trim();
        if (!name) break;
        const matches = findMatchingCustomers(slice.customers, name);
        if (matches.length > 1) {
          const r = replyAmbiguousCustomer({ lang, names: matches.map((m) => m.name) });
          displayParts.push(r.display);
          speechParts.push(r.speech);
          if (r.speechHindi) speechHindiParts.push(r.speechHindi);
          break;
        }
        const matched = matches[0] ?? null;
        const base = draft ?? createDraftFromTranscript(response.transcriptUrdu);
        draft = {
          ...base,
          customerName: matched?.name || name,
          customerId: matched?.id ?? null,
          isKhata: Boolean(action.isKhata),
        };
        if (matched && action.isKhata && matched.balance > 0) {
          const b = replyBalance({ lang, name: matched.name, balance: matched.balance });
          displayParts.push(b.display);
          speechParts.push(b.speech);
          if (b.speechHindi) speechHindiParts.push(b.speechHindi);
        } else {
          displayParts.push(
            lang === "ur"
              ? `${draft.customerName} (${draft.isKhata ? "کھاتہ" : "نقد"})۔`
              : `${draft.customerName} (${draft.isKhata ? "khata" : "cash"}).`
          );
          speechParts.push(
            lang === "ur"
              ? `${draft.isKhata ? "کھاتہ" : "نقد"} لکھ لیا۔`
              : `Customer set.`
          );
          if (lang === "ur") {
            const devCust = isDevanagariName(draft.customerName) ? draft.customerName : "";
            speechHindiParts.push(
              draft.isKhata
                ? `${devCust ? `${devCust} का ` : ""}खाता लिख लिया।`
                : `${devCust ? `${devCust} ` : ""}नक़द लिख लिया।`
            );
          }
        }
        break;
      }

      case "set_tendered": {
        const tendered =
          typeof action.tenderedAmount === "number" && action.tenderedAmount > 0
            ? roundMoney(action.tenderedAmount)
            : typeof action.amount === "number" && action.amount > 0
              ? roundMoney(action.amount)
              : null;
        if (!draft || draft.items.length === 0 || !tendered) break;
        const calc = calculateBill(draft.items);
        if (calc.hasMissingRates) {
          displayParts.push(
            lang === "ur"
              ? "پہلے تمام سامان کا ریٹ لکھیں۔"
              : "Please enter missing rates first."
          );
          speechParts.push(
            lang === "ur"
              ? "پہلے باقی ریٹ بتائیں۔"
              : "Please enter missing rates first."
          );
          if (lang === "ur") speechHindiParts.push("पहले बाक़ी रेट बताएं।");
          break;
        }

        // If user also confirmed full cash payment ("1000 ka note diya hai, paise mil gaye"), save immediately!
        if (action.paidConfirmed) {
          if (tendered < calc.grandTotal - 0.01) {
            const ur = replyPaymentMismatch({
              lang: "ur",
              billTotal: calc.grandTotal,
              spokenAmount: tendered,
            });
            const en = replyPaymentMismatch({
              lang: "en",
              billTotal: calc.grandTotal,
              spokenAmount: tendered,
            });
            const r = lang === "en" ? en : ur;
            warning = {
              messageUrdu: ur.display,
              messageEnglish: en.display,
              heardText: response.transcriptUrdu || "",
              billTotal: calc.grandTotal,
              spokenAmount: tendered,
            };
            pendingConfirm = null;
            chips.push(
              makeChip(
                `رقم میں فرق (Rs ${formatMoney(tendered)})`,
                `Mismatch (Rs ${formatMoney(tendered)})`,
                "amber",
                false
              )
            );
            displayParts.push(r.display);
            speechParts.push(r.speech);
            if (r.speechHindi) speechHindiParts.push(r.speechHindi);
            break;
          }

          const prevDraft = draft;
          const prevSlice = slice;
          const saveRes = commitBillSaveInSlice(slice, draft, {
            paymentType: "cash",
            tenderedAmount: tendered,
          });
          slice = saveRes.slice;
          savedBill = saveRes.savedBill;
          draft = null;
          pendingConfirm = null;
          pushUndo(
            `نقد بل محفوظ (Rs ${savedBill.grandTotal})`,
            `Cash saved (Rs ${savedBill.grandTotal})`,
            prevDraft,
            prevSlice
          );
          const r = replyBillSaved({
            lang,
            kind: "cash",
            total: savedBill.grandTotal,
            changeGiven: savedBill.changeGiven,
          });
          displayParts.push(r.display);
          speechParts.push(r.speech);
          if (r.speechHindi) speechHindiParts.push(r.speechHindi);
          if (savedBill.changeGiven && savedBill.changeGiven > 0) {
            answerCard = {
              kind: "change",
              total: savedBill.grandTotal,
              tendered,
              changeDue: savedBill.changeGiven,
            };
          }
          break;
        }

        draft = { ...draft, tenderedAmount: tendered };
        const changeDue = roundMoney(Math.max(0, tendered - calc.grandTotal));
        answerCard = {
          kind: "change",
          total: calc.grandTotal,
          tendered,
          changeDue,
        };
        const r = replyChangeDue({
          lang,
          total: calc.grandTotal,
          tendered,
          changeDue,
        });
        displayParts.push(r.display);
        speechParts.push(r.speech);
        if (r.speechHindi) speechHindiParts.push(r.speechHindi);
        break;
      }

      case "finish_bill": {
        if (!draft || draft.items.length === 0) {
          displayParts.push(lang === "ur" ? "ابھی پرچی خالی ہے۔" : "The bill is empty.");
          speechParts.push(lang === "ur" ? "ابھی پرچی خالی ہے۔" : "The bill is empty.");
          if (lang === "ur") speechHindiParts.push("अभी पर्ची ख़ाली है।");
          break;
        }
        const calc = calculateBill(draft.items);
        if (calc.hasMissingRates) {
          const missNames = calc.lines
            .filter((l) => l.status === "needs_rate")
            .map((l) => (lang === "ur" ? l.item.nameUrdu : l.item.nameEnglish));
          const r = replyAddedToBill({
            lang,
            addedNames: [],
            grandTotal: calc.grandTotal,
            missingRateNames: missNames,
            unclearNames: [],
          });
          displayParts.push(r.display);
          speechParts.push(r.speech);
          if (r.speechHindi) speechHindiParts.push(r.speechHindi);
          break;
        }

        const pType = action.paymentType ?? (action.isKhata ? "khata" : "cash");
        const tendered =
          action.tenderedAmount && action.tenderedAmount > 0
            ? roundMoney(action.tenderedAmount)
            : draft.tenderedAmount;
        const cashNow =
          action.cashPaidNow && action.cashPaidNow > 0
            ? roundMoney(action.cashPaidNow)
            : 0;
        const onlineNow =
          action.onlinePaidNow && action.onlinePaidNow > 0
            ? roundMoney(action.onlinePaidNow)
            : 0;

        let custName = (action.customerName || draft.customerName || "").trim();
        let custId = draft.customerId || null;
        if (custName && !custId) {
          const matches = findMatchingCustomers(slice.customers, custName);
          if (matches.length > 1) {
            const r = replyAmbiguousCustomer({ lang, names: matches.map((m) => m.name) });
            displayParts.push(r.display);
            speechParts.push(r.speech);
            if (r.speechHindi) speechHindiParts.push(r.speechHindi);
            break;
          }
          if (matches.length === 1) {
            custId = matches[0].id;
            custName = matches[0].name;
          }
        }

        // Check if shopkeeper stated an amount for khata/payment that does not match the bill total
        const spokenAmt =
          typeof action.amount === "number" && action.amount > 0
            ? roundMoney(action.amount)
            : null;
        let mismatchSpokenAmount: number | null = null;
        if (pType === "khata" || pType === "online") {
          if (spokenAmt !== null && Math.abs(spokenAmt - calc.grandTotal) > 0.01) {
            mismatchSpokenAmount = spokenAmt;
          } else if (
            pType === "online" &&
            onlineNow > 0 &&
            Math.abs(onlineNow - calc.grandTotal) > 0.01
          ) {
            mismatchSpokenAmount = onlineNow;
          }
        } else if (pType === "split") {
          const paidNow = roundMoney(cashNow + onlineNow);
          if (paidNow > calc.grandTotal + 0.01) {
            mismatchSpokenAmount = paidNow;
          } else if (spokenAmt !== null) {
            const combined = roundMoney(paidNow + spokenAmt);
            if (
              Math.abs(combined - calc.grandTotal) > 0.01 &&
              Math.abs(spokenAmt - calc.grandTotal) > 0.01
            ) {
              mismatchSpokenAmount = combined;
            }
          }
        } else {
          // cash
          if (spokenAmt !== null && Math.abs(spokenAmt - calc.grandTotal) > 0.01) {
            mismatchSpokenAmount = spokenAmt;
          } else if (
            action.paidConfirmed &&
            tendered !== null &&
            tendered > 0 &&
            tendered < calc.grandTotal - 0.01
          ) {
            mismatchSpokenAmount = tendered;
          }
        }

        if (mismatchSpokenAmount !== null) {
          const ur = replyPaymentMismatch({
            lang: "ur",
            billTotal: calc.grandTotal,
            spokenAmount: mismatchSpokenAmount,
          });
          const en = replyPaymentMismatch({
            lang: "en",
            billTotal: calc.grandTotal,
            spokenAmount: mismatchSpokenAmount,
          });
          const r = lang === "en" ? en : ur;
          warning = {
            messageUrdu: ur.display,
            messageEnglish: en.display,
            heardText: response.transcriptUrdu || "",
            billTotal: calc.grandTotal,
            spokenAmount: mismatchSpokenAmount,
          };
          pendingConfirm = null;
          chips.push(
            makeChip(
              `رقم میں فرق (Rs ${formatMoney(mismatchSpokenAmount)})`,
              `Mismatch (Rs ${formatMoney(mismatchSpokenAmount)})`,
              "amber",
              false
            )
          );
          displayParts.push(r.display);
          speechParts.push(r.speech);
          if (r.speechHindi) speechHindiParts.push(r.speechHindi);
          break;
        }

        // Immediate full cash save when user explicitly said "paise mil gaye" / "paid" / "de diye"
        if (pType === "cash" && action.paidConfirmed) {
          const prevDraft = draft;
          const prevSlice = slice;
          const saveRes = commitBillSaveInSlice(slice, draft, {
            paymentType: "cash",
            tenderedAmount: tendered,
            customerId: custId || undefined,
            customerName: custName || undefined,
          });
          slice = saveRes.slice;
          savedBill = saveRes.savedBill;
          draft = null;
          pendingConfirm = null;
          pushUndo(
            `نقد بل محفوظ (Rs ${savedBill.grandTotal})`,
            `Cash saved (Rs ${savedBill.grandTotal})`,
            prevDraft,
            prevSlice
          );
          const r = replyBillSaved({
            lang,
            kind: "cash",
            total: savedBill.grandTotal,
            changeGiven: savedBill.changeGiven,
          });
          displayParts.push(r.display);
          speechParts.push(r.speech);
          if (r.speechHindi) speechHindiParts.push(r.speechHindi);
          if (savedBill.changeGiven && savedBill.changeGiven > 0) {
            answerCard = {
              kind: "change",
              total: savedBill.grandTotal,
              tendered: savedBill.tenderedAmount ?? savedBill.grandTotal,
              changeDue: savedBill.changeGiven,
            };
          }
          break;
        }

        if ((pType === "khata" || pType === "split") && !custName) {
          displayParts.push(
            lang === "ur"
              ? "کس گاہک کے کھاتے میں لکھوں؟ نام بتائیں۔"
              : "Which customer's khata? Please say the name."
          );
          speechParts.push(
            lang === "ur"
              ? "گاہک کا نام بتائیں۔"
              : "Please say the customer name."
          );
          if (lang === "ur") speechHindiParts.push("ग्राहक का नाम बताएं।");
          break;
        }

        // Ask confirmation with Haan / Nahi buttons
        const khataDue = roundMoney(Math.max(0, calc.grandTotal - cashNow - onlineNow));
        const q = replyConfirmSave({
          lang,
          kind: pType,
          total: calc.grandTotal,
          customerName: custName,
          paidNow: roundMoney(cashNow + onlineNow),
          khataDue,
        });
        pendingConfirm = {
          id: generateId("conf"),
          kind: "save_bill",
          paymentType: pType,
          customerId: custId,
          customerName: custName,
          cashPaidNow: cashNow,
          onlinePaidNow: onlineNow,
          tenderedAmount: tendered,
          questionUrdu: q.display,
          questionEnglish: q.display,
        };
        displayParts.push(q.display);
        speechParts.push(q.speech);
        if (q.speechHindi) speechHindiParts.push(q.speechHindi);
        break;
      }

      case "add_products": {
        const rawProds = action.products ?? [];
        if (rawProds.length === 0) break;
        const drafts = buildReviewDraftsFromVoice(rawProds, slice.products);
        if (drafts.length > 0) {
          reviewProducts = [...(reviewProducts ?? []), ...drafts];
          const r = replyProductsForReview({ lang, count: reviewProducts.length });
          displayParts.push(r.display);
          speechParts.push(r.speech);
          if (r.speechHindi) speechHindiParts.push(r.speechHindi);
        }
        break;
      }

      case "update_rate": {
        const name = (action.targetName || "").trim();
        const price =
          typeof action.ratePerUnit === "number" && action.ratePerUnit > 0
            ? roundMoney(action.ratePerUnit)
            : typeof action.amount === "number" && action.amount > 0
              ? roundMoney(action.amount)
              : null;
        if (!name || price === null) break;
        const match = pickBestProduct(slice.products, name);
        if (!match) {
          // Offer to add it via review list
          reviewProducts = [
            ...(reviewProducts ?? []),
            ...buildReviewDraftsFromVoice(
              [
                {
                  nameUrdu: name,
                  alias: "",
                  unit: normalizeUnitName(action.unit || "kg", "kg"),
                  pricePerUnit: price,
                },
              ],
              slice.products
            ),
          ];
          displayParts.push(
            lang === "ur"
              ? `${name} لسٹ میں نہیں ملا — شامل کرنے کے لیے چیک کریں۔`
              : `${name} not found — review to add.`
          );
          speechParts.push(
            lang === "ur"
              ? "فہرست میں نہیں ملا۔"
              : "Item was not found."
          );
          if (lang === "ur") speechHindiParts.push("फ़हरिस्त में नहीं मिला।");
          break;
        }
        const prevSlice = slice;
        slice = updateProductPriceInSlice(slice, match.id, price);
        pushUndo(
          `${match.nameUrdu} نیا ریٹ Rs ${price}`,
          `${match.nameUrdu} rate Rs ${price}`,
          draft,
          prevSlice,
          "marigold"
        );
        const r = replyRateUpdated({
          lang,
          name: match.nameUrdu,
          price,
          unit: match.unit,
        });
        displayParts.push(r.display);
        speechParts.push(r.speech);
        if (r.speechHindi) speechHindiParts.push(r.speechHindi);
        break;
      }

      case "get_balance": {
        const name = (action.customerName || action.targetName || "").trim();
        if (!name) break;
        const matches = findMatchingCustomers(slice.customers, name);
        if (matches.length === 0) {
          displayParts.push(
            lang === "ur"
              ? `${name} کا کھاتہ نہیں ملا۔`
              : `No khata found for ${name}.`
          );
          speechParts.push(
            lang === "ur"
              ? "کھاتہ نہیں ملا۔"
              : "No khata found."
          );
          if (lang === "ur") speechHindiParts.push("खाता नहीं मिला।");
          break;
        }
        if (matches.length > 1) {
          const r = replyAmbiguousCustomer({ lang, names: matches.map((m) => m.name) });
          displayParts.push(r.display);
          speechParts.push(r.speech);
          if (r.speechHindi) speechHindiParts.push(r.speechHindi);
          break;
        }
        const c = matches[0];
        answerCard = {
          kind: "balance",
          name: c.name,
          colorIndex: c.colorIndex,
          balance: c.balance,
          phone: c.phone || null,
          recent: slice.transactions
            .filter((tx) => tx.customerId === c.id)
            .slice(0, 5)
            .map((tx) => ({ type: tx.type, amount: tx.amount, dateKey: tx.dateKey })),
        };
        const r = replyBalance({ lang, name: c.name, balance: c.balance });
        displayParts.push(r.display);
        speechParts.push(r.speech);
        if (r.speechHindi) speechHindiParts.push(r.speechHindi);
        break;
      }

      case "list_debtors": {
        const debtors = [...slice.customers]
          .filter((c) => c.balance > 0)
          .sort((a, b) => b.balance - a.balance)
          .slice(0, 6);
        const totalReceivable = roundMoney(
          slice.customers.reduce((sum, c) => sum + Math.max(0, c.balance), 0)
        );
        answerCard = {
          kind: "top_debtors",
          totalReceivable,
          debtors: debtors.map((d) => ({
            id: d.id,
            name: d.name,
            colorIndex: d.colorIndex,
            balance: d.balance,
          })),
        };
        const r = replyTopDebtors({
          lang,
          totalReceivable,
          topName: debtors[0]?.name,
          topBalance: debtors[0]?.balance,
          count: debtors.length,
        });
        displayParts.push(r.display);
        speechParts.push(r.speech);
        if (r.speechHindi) speechHindiParts.push(r.speechHindi);
        break;
      }

      case "record_payment": {
        const name = (action.customerName || action.targetName || "").trim();
        const amt =
          typeof action.amount === "number" && action.amount > 0
            ? roundMoney(action.amount)
            : 0;
        if (!name || amt <= 0) break;
        const matches = findMatchingCustomers(slice.customers, name);
        if (matches.length === 0) {
          displayParts.push(
            lang === "ur" ? `${name} کا کھاتہ نہیں ملا۔` : `No khata found for ${name}.`
          );
          speechParts.push(
            lang === "ur" ? "کھاتہ نہیں ملا۔" : "No khata found."
          );
          if (lang === "ur") speechHindiParts.push("खाता नहीं मिला।");
          break;
        }
        if (matches.length > 1) {
          const r = replyAmbiguousCustomer({ lang, names: matches.map((m) => m.name) });
          displayParts.push(r.display);
          speechParts.push(r.speech);
          if (r.speechHindi) speechHindiParts.push(r.speechHindi);
          break;
        }
        const c = matches[0];
        const qUr = `${c.name} کی ${amt} روپے وصولی لکھ دوں؟`;
        const qEn = `Record Rs ${amt} payment from ${c.name}?`;
        pendingConfirm = {
          id: generateId("conf"),
          kind: "record_payment",
          customerId: c.id,
          customerName: c.name,
          amount: amt,
          note: action.note || "",
          questionUrdu: qUr,
          questionEnglish: qEn,
        };
        displayParts.push(lang === "ur" ? qUr : qEn);
        speechParts.push(lang === "ur" ? "وصولی لکھ دوں؟" : `Record ${amt} rupees payment?`);
        if (lang === "ur") {
          const devName = isDevanagariName(c.name) ? `${c.name} के ` : "";
          speechHindiParts.push(`${devName}${numberToHindiWords(amt)} रुपये वसूली लिख दूँ?`);
        }
        break;
      }

      case "sales_summary": {
        const period = action.period ?? "today";
        const card = computeSalesSummary(slice, period);
        answerCard = card;
        const r = replySalesSummary({
          lang,
          period,
          totalSales: card.totalSales,
          cashSales: card.cashSales,
          khataSales: card.khataSales,
        });
        displayParts.push(r.display);
        speechParts.push(r.speech);
        if (r.speechHindi) speechHindiParts.push(r.speechHindi);
        break;
      }

      case "undo": {
        if (undoStack.length === 0) {
          displayParts.push(
            lang === "ur" ? "واپس کرنے کے لیے کچھ نہیں ہے۔" : "Nothing to undo."
          );
          speechParts.push(
            lang === "ur" ? "واپس کرنے کے لیے کچھ نہیں ہے۔" : "Nothing to undo."
          );
          if (lang === "ur") speechHindiParts.push("वापस करने के लिए कुछ नहीं।");
          break;
        }
        const last = undoStack[undoStack.length - 1];
        draft = last.prevDraft;
        slice = last.prevSlice;
        undoStack = undoStack.slice(0, -1);
        pendingConfirm = null;
        chips.push(makeChip("آخری عمل واپس ہو گیا", "Undone", "neutral", false));
        displayParts.push(
          lang === "ur" ? "آخری عمل واپس ہو گیا۔" : "Last action undone."
        );
        speechParts.push(
          lang === "ur" ? "واپس ہو گیا۔" : "Undone."
        );
        if (lang === "ur") speechHindiParts.push("वापस हो गया।");
        break;
      }

      default:
        break;
    }
  }

  return {
    nextDraft: draft,
    nextSlice: slice,
    nextUndoStack: undoStack,
    nextPendingConfirm: pendingConfirm,
    replyDisplay:
      displayParts.join(" ") ||
      (lang === "ur" ? "جی، سمجھ گیا۔" : "Got it."),
    replySpeech:
      speechParts.join(" ") ||
      (lang === "ur" ? "جی، سمجھ گیا۔" : "Got it."),
    replySpeechHindi:
      speechHindiParts.length > 0
        ? speechHindiParts.join(" ")
        : lang === "ur"
          ? "जी, समझ गया।"
          : undefined,
    chips,
    warning,
    answerCard,
    savedBill,
    addedItemIds,
    reviewProducts,
    stopHandsFree,
  };
}
