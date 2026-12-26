import type {
  AppSettings,
  BackupFilePayload,
  BillDraft,
  BillItem,
  Customer,
  DataSlice,
  KhataTransaction,
  Language,
  PaymentType,
  Product,
  SavedBill,
  ScannedRegisterRow,
  StoredState,
} from "../types";
import {
  calculateBill,
  generateId,
  getTodayDateKey,
  normalizeUnitName,
  roundMoney,
} from "./billMath";
import { toRomanKey } from "./romanKey";

export const DEFAULT_SETTINGS: AppSettings = {
  shopNameUrdu: "",
  shopNameEnglish: "",
  shopPhone: "",
  language: "ur",
  setupDone: false,
  paymentQrDataUrl: null,
  paymentAccountProvider: "",
  paymentAccountTitle: "",
  paymentAccountNumber: "",
  lastBackupAt: null,
  voiceRepliesEnabled: true,
};

export const DEFAULT_STATE: StoredState = {
  bills: [],
  customers: [],
  transactions: [],
  products: [],
  settings: DEFAULT_SETTINGS,
};

function migrateBillItem(raw: unknown): BillItem | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const fixedAmount =
    typeof obj.fixedAmount === "number" &&
    Number.isFinite(obj.fixedAmount) &&
    obj.fixedAmount > 0
      ? roundMoney(obj.fixedAmount)
      : null;
  const saleType =
    obj.saleType === "amount" || (obj.saleType === undefined && fixedAmount !== null)
      ? "amount"
      : "qty";
  const ratePerUnit =
    typeof obj.ratePerUnit === "number" &&
    Number.isFinite(obj.ratePerUnit) &&
    obj.ratePerUnit > 0
      ? roundMoney(obj.ratePerUnit)
      : null;
  return {
    id: typeof obj.id === "string" && obj.id ? obj.id : generateId("item"),
    productId: typeof obj.productId === "string" ? obj.productId : null,
    nameUrdu: typeof obj.nameUrdu === "string" ? obj.nameUrdu.slice(0, 80) : "",
    nameEnglish:
      typeof obj.nameEnglish === "string" ? obj.nameEnglish.slice(0, 80) : "",
    emoji:
      typeof obj.emoji === "string" && obj.emoji.trim()
        ? obj.emoji.slice(0, 8)
        : "🛒",
    saleType,
    quantity:
      typeof obj.quantity === "number" &&
      Number.isFinite(obj.quantity) &&
      obj.quantity > 0
        ? Math.round(obj.quantity * 1000) / 1000
        : 1,
    unit: normalizeUnitName(obj.unit, "piece"),
    localLabelUrdu:
      typeof obj.localLabelUrdu === "string" ? obj.localLabelUrdu : null,
    localLabelEnglish:
      typeof obj.localLabelEnglish === "string" ? obj.localLabelEnglish : null,
    ratePerUnit,
    rateUnit: normalizeUnitName(obj.rateUnit, normalizeUnitName(obj.unit, "piece")),
    fixedAmount,
    overrideRate: Boolean(obj.overrideRate),
    cataloguePrice:
      typeof obj.cataloguePrice === "number" && obj.cataloguePrice > 0
        ? roundMoney(obj.cataloguePrice)
        : null,
    unclear: Boolean(obj.unclear),
  };
}

function migrateBill(raw: Record<string, unknown>): SavedBill {
  const total = Math.max(0, Number(raw.grandTotal) || 0);
  const rawType = raw.paymentType;
  const paymentType: PaymentType =
    rawType === "online" || rawType === "khata" || rawType === "split"
      ? rawType
      : "cash";

  const cashReceived =
    typeof raw.cashReceived === "number" && Number.isFinite(raw.cashReceived)
      ? Math.max(0, raw.cashReceived)
      : paymentType === "cash"
        ? total
        : 0;

  const onlineReceived =
    typeof raw.onlineReceived === "number" && Number.isFinite(raw.onlineReceived)
      ? Math.max(0, raw.onlineReceived)
      : paymentType === "online"
        ? total
        : 0;

  const khataAmount =
    typeof raw.khataAmount === "number" && Number.isFinite(raw.khataAmount)
      ? Math.max(0, raw.khataAmount)
      : paymentType === "khata"
        ? total
        : 0;

  const items = Array.isArray(raw.items)
    ? raw.items.map(migrateBillItem).filter((i): i is BillItem => Boolean(i))
    : [];

  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : generateId("bill"),
    createdAt:
      typeof raw.createdAt === "string" && raw.createdAt
        ? raw.createdAt
        : new Date().toISOString(),
    dateKey:
      typeof raw.dateKey === "string" && raw.dateKey
        ? raw.dateKey
        : getTodayDateKey(),
    transcript: typeof raw.transcript === "string" ? raw.transcript : "",
    items,
    lineTotals: Array.isArray(raw.lineTotals)
      ? (raw.lineTotals as SavedBill["lineTotals"])
      : [],
    grandTotal: roundMoney(total),
    paymentType,
    cashReceived: roundMoney(cashReceived),
    onlineReceived: roundMoney(onlineReceived),
    khataAmount: roundMoney(khataAmount),
    tenderedAmount:
      typeof raw.tenderedAmount === "number" && raw.tenderedAmount > 0
        ? roundMoney(raw.tenderedAmount)
        : null,
    changeGiven:
      typeof raw.changeGiven === "number" && raw.changeGiven > 0
        ? roundMoney(raw.changeGiven)
        : null,
    customerId: typeof raw.customerId === "string" ? raw.customerId : null,
    customerName: typeof raw.customerName === "string" ? raw.customerName : null,
  };
}

function migrateProduct(raw: unknown): Product | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const nameUrdu =
    typeof obj.nameUrdu === "string" ? obj.nameUrdu.trim().slice(0, 80) : "";
  const alias =
    typeof obj.alias === "string" ? obj.alias.trim().slice(0, 80) : "";
  if (!nameUrdu && !alias) return null;
  const price =
    typeof obj.pricePerUnit === "number" && Number.isFinite(obj.pricePerUnit)
      ? roundMoney(Math.max(0, obj.pricePerUnit))
      : 0;
  const photoRaw =
    typeof obj.photoDataUrl === "string" ? obj.photoDataUrl : null;
  const safePhoto =
    photoRaw && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photoRaw)
      ? photoRaw
      : null;
  const now = new Date().toISOString();
  return {
    id: typeof obj.id === "string" && obj.id ? obj.id : generateId("prod"),
    nameUrdu: nameUrdu || alias,
    alias,
    unit: normalizeUnitName(obj.unit, "piece"),
    pricePerUnit: price,
    barcode:
      typeof obj.barcode === "string" && obj.barcode.trim()
        ? obj.barcode.trim().slice(0, 64)
        : undefined,
    photoDataUrl: safePhoto,
    soldCount:
      typeof obj.soldCount === "number" && Number.isFinite(obj.soldCount)
        ? Math.max(0, Math.round(obj.soldCount))
        : 0,
    createdAt: typeof obj.createdAt === "string" ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : now,
  };
}

/**
 * Validates and safely migrates any stored state (including v1/v2 data).
 * - Strips any leftover sample records without touching real user data.
 * - Populates customer.romanKey for cross-script matching (Rashid === راشد).
 * - Migrates legacy shelfRates into real Product catalogue records once.
 */
export function sanitizeStoredState(rawInput: unknown): StoredState {
  if (!rawInput || typeof rawInput !== "object") {
    return DEFAULT_STATE;
  }
  const raw = rawInput as Record<string, unknown>;

  const rawBills = Array.isArray(raw.bills) ? raw.bills : [];
  const bills = rawBills
    .filter(
      (b): b is Record<string, unknown> =>
        Boolean(b && typeof b === "object" && !(b as { isSample?: boolean }).isSample)
    )
    .map(migrateBill);

  const rawCustomers = Array.isArray(raw.customers) ? raw.customers : [];
  const customers: Customer[] = rawCustomers
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
    .map((c, idx) => {
      const name = typeof c.name === "string" ? c.name.trim().slice(0, 80) : "";
      return {
        id: typeof c.id === "string" && c.id ? c.id : generateId("cust"),
        name,
        romanKey:
          typeof c.romanKey === "string" && c.romanKey.trim()
            ? c.romanKey.trim()
            : toRomanKey(name),
        phone: typeof c.phone === "string" ? c.phone.trim().slice(0, 30) : "",
        colorIndex: typeof c.colorIndex === "number" ? c.colorIndex : idx,
        balance:
          typeof c.balance === "number" && Number.isFinite(c.balance)
            ? roundMoney(Math.max(0, c.balance))
            : 0,
        createdAt:
          typeof c.createdAt === "string" ? c.createdAt : new Date().toISOString(),
        updatedAt:
          typeof c.updatedAt === "string" ? c.updatedAt : new Date().toISOString(),
      };
    })
    .filter((c) => c.name.length > 0);

  const rawTx = Array.isArray(raw.transactions) ? raw.transactions : [];
  const transactions: KhataTransaction[] = rawTx
    .filter(
      (tx): tx is Record<string, unknown> =>
        Boolean(tx && typeof tx === "object" && !(tx as { isSample?: boolean }).isSample)
    )
    .map((tx) => ({
      id: typeof tx.id === "string" && tx.id ? tx.id : generateId("tx"),
      customerId: typeof tx.customerId === "string" ? tx.customerId : "",
      type: (tx.type === "payment" ? "payment" : "bill") as KhataTransaction["type"],
      amount:
        typeof tx.amount === "number" && Number.isFinite(tx.amount)
          ? roundMoney(Math.max(0, tx.amount))
          : 0,
      billId: typeof tx.billId === "string" ? tx.billId : undefined,
      note: typeof tx.note === "string" ? tx.note.trim().slice(0, 180) : "",
      createdAt:
        typeof tx.createdAt === "string" ? tx.createdAt : new Date().toISOString(),
      dateKey: typeof tx.dateKey === "string" ? tx.dateKey : getTodayDateKey(),
    }))
    .filter((tx) => tx.customerId.length > 0 && tx.amount > 0);

  let products: Product[] = Array.isArray(raw.products)
    ? raw.products.map(migrateProduct).filter((p): p is Product => Boolean(p))
    : [];

  // One-time safe migration: convert legacy remembered shelfRates into real catalogue items
  if (
    products.length === 0 &&
    raw.shelfRates &&
    typeof raw.shelfRates === "object"
  ) {
    const now = new Date().toISOString();
    const migrated: Product[] = [];
    for (const [k, v] of Object.entries(raw.shelfRates as Record<string, unknown>)) {
      if (v && typeof v === "object") {
        const sr = v as {
          nameUrdu?: unknown;
          nameEnglish?: unknown;
          ratePerUnit?: unknown;
          rateUnit?: unknown;
          updatedAt?: unknown;
        };
        const rate = Number(sr.ratePerUnit);
        if (Number.isFinite(rate) && rate > 0) {
          const nu = String(sr.nameUrdu || k).trim().slice(0, 80);
          const en = String(sr.nameEnglish || "").trim().slice(0, 80);
          migrated.push({
            id: generateId("prod"),
            nameUrdu: nu,
            alias: en && en !== nu ? en : "",
            unit: normalizeUnitName(sr.rateUnit, "kg"),
            pricePerUnit: roundMoney(rate),
            soldCount: 0,
            createdAt: typeof sr.updatedAt === "string" ? sr.updatedAt : now,
            updatedAt: typeof sr.updatedAt === "string" ? sr.updatedAt : now,
          });
        }
      }
    }
    products = migrated;
  }

  const rs =
    raw.settings && typeof raw.settings === "object"
      ? (raw.settings as Record<string, unknown>)
      : {};

  const rawUrduName = typeof rs.shopNameUrdu === "string" ? rs.shopNameUrdu.trim() : "";
  const isLegacyPlaceholder = rawUrduName === "بولو بل کریانہ";

  const qrRaw = typeof rs.paymentQrDataUrl === "string" ? rs.paymentQrDataUrl : null;
  const safeQr =
    qrRaw && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(qrRaw)
      ? qrRaw
      : null;

  const hasExistingRealData =
    bills.length > 0 || customers.length > 0 || products.length > 0;

  return {
    bills,
    customers,
    transactions,
    products,
    settings: {
      shopNameUrdu: isLegacyPlaceholder ? "" : rawUrduName.slice(0, 80),
      shopNameEnglish:
        typeof rs.shopNameEnglish === "string" &&
        rs.shopNameEnglish !== "BoloBill Kiryana"
          ? rs.shopNameEnglish.trim().slice(0, 80)
          : "",
      shopPhone:
        typeof rs.shopPhone === "string" ? rs.shopPhone.trim().slice(0, 30) : "",
      language: rs.language === "en" ? "en" : "ur",
      setupDone:
        typeof rs.setupDone === "boolean" ? rs.setupDone : hasExistingRealData,
      paymentQrDataUrl: safeQr,
      paymentAccountProvider:
        typeof rs.paymentAccountProvider === "string"
          ? rs.paymentAccountProvider.trim().slice(0, 40)
          : "",
      paymentAccountTitle:
        typeof rs.paymentAccountTitle === "string"
          ? rs.paymentAccountTitle.trim().slice(0, 80)
          : "",
      paymentAccountNumber:
        typeof rs.paymentAccountNumber === "string"
          ? rs.paymentAccountNumber.trim().slice(0, 40)
          : "",
      lastBackupAt:
        typeof rs.lastBackupAt === "string" ? rs.lastBackupAt : null,
      voiceRepliesEnabled:
        typeof rs.voiceRepliesEnabled === "boolean"
          ? rs.voiceRepliesEnabled
          : true,
    },
  };
}

export function getActiveSlice(state: StoredState): DataSlice {
  return {
    bills: state.bills,
    customers: state.customers,
    transactions: state.transactions,
    products: state.products,
  };
}

export function withActiveSlice(
  state: StoredState,
  slice: DataSlice
): StoredState {
  return {
    ...state,
    bills: slice.bills,
    customers: slice.customers,
    transactions: slice.transactions,
    products: slice.products,
  };
}

export function setLanguageInState(
  state: StoredState,
  language: Language
): StoredState {
  return {
    ...state,
    settings: { ...state.settings, language },
  };
}

export function upsertCustomerInSlice(
  slice: DataSlice,
  name: string,
  phone = ""
): { slice: DataSlice; customer: Customer } {
  const cleanName = name.trim();
  const romanKey = toRomanKey(cleanName);
  const existing = slice.customers.find(
    (c) =>
      c.name.trim().toLowerCase() === cleanName.toLowerCase() ||
      (romanKey && (c.romanKey || toRomanKey(c.name)) === romanKey)
  );

  if (existing) {
    const updatedCustomer: Customer = {
      ...existing,
      romanKey: existing.romanKey || romanKey,
      phone: phone.trim() || existing.phone,
      updatedAt: new Date().toISOString(),
    };
    return {
      customer: updatedCustomer,
      slice: {
        ...slice,
        customers: slice.customers.map((c) =>
          c.id === existing.id ? updatedCustomer : c
        ),
      },
    };
  }

  const now = new Date().toISOString();
  const newCustomer: Customer = {
    id: generateId("cust"),
    name: cleanName,
    romanKey,
    phone: phone.trim(),
    colorIndex: slice.customers.length,
    balance: 0,
    createdAt: now,
    updatedAt: now,
  };

  return {
    customer: newCustomer,
    slice: {
      ...slice,
      customers: [newCustomer, ...slice.customers],
    },
  };
}

export function upsertCustomer(
  state: StoredState,
  name: string,
  phone = ""
): { state: StoredState; customer: Customer } {
  const res = upsertCustomerInSlice(getActiveSlice(state), name, phone);
  return {
    state: withActiveSlice(state, res.slice),
    customer: res.customer,
  };
}

/**
 * Saves a bill as Cash (default), Online, Khata, or Split (part payment).
 * Increments soldCount on matching catalogue products so most-sold tiles stay fresh.
 */
export function commitBillSaveInSlice(
  slice: DataSlice,
  draft: BillDraft,
  options: {
    paymentType: PaymentType;
    cashPaidNow?: number;
    onlinePaidNow?: number;
    tenderedAmount?: number | null;
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
  }
): {
  slice: DataSlice;
  savedBill: SavedBill;
  customer: Customer | null;
  alreadySaved: boolean;
} {
  if (draft.savedBillId) {
    const existingBill = slice.bills.find((b) => b.id === draft.savedBillId);
    if (existingBill) {
      const existingCustomer = existingBill.customerId
        ? slice.customers.find((c) => c.id === existingBill.customerId) ?? null
        : null;
      return {
        slice,
        savedBill: existingBill,
        customer: existingCustomer,
        alreadySaved: true,
      };
    }
  }

  const calc = calculateBill(draft.items);
  const now = new Date();
  const iso = now.toISOString();
  const dateKey = getTodayDateKey(now);
  const billId = generateId("bill");

  let cashReceived = calc.grandTotal;
  let onlineReceived = 0;
  let khataAmount = 0;
  let effectiveType: PaymentType = options.paymentType;

  if (options.paymentType === "online") {
    cashReceived = 0;
    onlineReceived = calc.grandTotal;
    khataAmount = 0;
  } else if (options.paymentType === "khata") {
    cashReceived = 0;
    onlineReceived = 0;
    khataAmount = calc.grandTotal;
  } else if (options.paymentType === "split") {
    const paidCash = roundMoney(
      Math.max(0, options.cashPaidNow ?? draft.cashPaidNow ?? 0)
    );
    const paidOnline = roundMoney(
      Math.max(0, options.onlinePaidNow ?? draft.onlinePaidNow ?? 0)
    );
    cashReceived = Math.min(calc.grandTotal, paidCash);
    onlineReceived = Math.min(
      roundMoney(Math.max(0, calc.grandTotal - cashReceived)),
      paidOnline
    );
    khataAmount = roundMoney(
      Math.max(0, calc.grandTotal - cashReceived - onlineReceived)
    );
    if (khataAmount <= 0 && onlineReceived <= 0) effectiveType = "cash";
    else if (khataAmount <= 0 && cashReceived <= 0) effectiveType = "online";
    else if (cashReceived <= 0 && onlineReceived <= 0) effectiveType = "khata";
  }

  const tenderedRaw =
    options.tenderedAmount !== undefined
      ? options.tenderedAmount
      : draft.tenderedAmount;
  const tenderedAmount =
    tenderedRaw && tenderedRaw > 0 ? roundMoney(tenderedRaw) : null;
  const changeGiven =
    effectiveType === "cash" && tenderedAmount && tenderedAmount > calc.grandTotal
      ? roundMoney(tenderedAmount - calc.grandTotal)
      : null;

  let nextSlice = slice;
  let customer: Customer | null = null;
  const displayCustomerName = (
    options.customerName ||
    draft.customerName ||
    ""
  ).trim();

  if (khataAmount > 0) {
    const cid = options.customerId || draft.customerId || undefined;
    if (cid) {
      customer = nextSlice.customers.find((c) => c.id === cid) ?? null;
    }
    if (!customer && displayCustomerName) {
      const res = upsertCustomerInSlice(
        nextSlice,
        displayCustomerName,
        options.customerPhone || ""
      );
      nextSlice = res.slice;
      customer = res.customer;
    }
  }

  const savedBill: SavedBill = {
    id: billId,
    createdAt: iso,
    dateKey,
    transcript: draft.transcript,
    items: draft.items.map((item) => ({ ...item })),
    lineTotals: calc.lines.map((line) => ({
      itemId: line.item.id,
      amount: line.amount ?? 0,
    })),
    grandTotal: calc.grandTotal,
    paymentType: effectiveType,
    cashReceived,
    onlineReceived,
    khataAmount,
    tenderedAmount,
    changeGiven,
    customerId: customer?.id ?? null,
    customerName: customer?.name ?? (displayCustomerName || null),
  };

  let nextCustomers = nextSlice.customers;
  let nextTransactions = nextSlice.transactions;

  if (khataAmount > 0 && customer) {
    const txExists = nextTransactions.some((tx) => tx.billId === billId);
    if (!txExists) {
      const updatedCustomer: Customer = {
        ...customer,
        balance: roundMoney(customer.balance + khataAmount),
        updatedAt: iso,
      };
      customer = updatedCustomer;
      nextCustomers = nextCustomers.map((c) =>
        c.id === updatedCustomer.id ? updatedCustomer : c
      );
      const note =
        effectiveType === "split"
          ? `کل Rs ${calc.grandTotal} · نقد Rs ${cashReceived}${onlineReceived > 0 ? ` · آن لائن Rs ${onlineReceived}` : ""}`
          : `${draft.items.length} اشیاء`;
      const tx: KhataTransaction = {
        id: generateId("tx"),
        customerId: updatedCustomer.id,
        type: "bill",
        amount: khataAmount,
        billId,
        note,
        createdAt: iso,
        dateKey,
      };
      nextTransactions = [tx, ...nextTransactions];
    }
  }

  // Increment soldCount for catalogue items used in this bill (drives most-sold quick tiles)
  const soldBump = new Map<string, number>();
  for (const item of draft.items) {
    if (item.productId) {
      soldBump.set(item.productId, (soldBump.get(item.productId) ?? 0) + 1);
    }
  }
  const nextProducts =
    soldBump.size > 0
      ? nextSlice.products.map((p) =>
          soldBump.has(p.id)
            ? { ...p, soldCount: p.soldCount + (soldBump.get(p.id) ?? 0) }
            : p
        )
      : nextSlice.products;

  return {
    slice: {
      bills: [savedBill, ...nextSlice.bills],
      customers: nextCustomers,
      transactions: nextTransactions,
      products: nextProducts,
    },
    savedBill,
    customer,
    alreadySaved: false,
  };
}

export function commitBillSave(
  state: StoredState,
  draft: BillDraft,
  options: {
    paymentType: PaymentType;
    cashPaidNow?: number;
    onlinePaidNow?: number;
    tenderedAmount?: number | null;
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
  }
): {
  state: StoredState;
  savedBill: SavedBill;
  customer: Customer | null;
  alreadySaved: boolean;
} {
  const res = commitBillSaveInSlice(getActiveSlice(state), draft, options);
  return {
    state: withActiveSlice(state, res.slice),
    savedBill: res.savedBill,
    customer: res.customer,
    alreadySaved: res.alreadySaved,
  };
}

export function recordCustomerPaymentInSlice(
  slice: DataSlice,
  customerId: string,
  amount: number,
  note: string
): { slice: DataSlice; customer: Customer | null } {
  const cleanAmount = roundMoney(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    return { slice, customer: null };
  }

  const customer = slice.customers.find((c) => c.id === customerId);
  if (!customer) return { slice, customer: null };

  const now = new Date();
  const iso = now.toISOString();
  const dateKey = getTodayDateKey(now);

  const updatedCustomer: Customer = {
    ...customer,
    balance: roundMoney(Math.max(0, customer.balance - cleanAmount)),
    updatedAt: iso,
  };

  const tx: KhataTransaction = {
    id: generateId("tx"),
    customerId,
    type: "payment",
    amount: cleanAmount,
    note: note.trim(),
    createdAt: iso,
    dateKey,
  };

  return {
    customer: updatedCustomer,
    slice: {
      ...slice,
      customers: slice.customers.map((c) =>
        c.id === customerId ? updatedCustomer : c
      ),
      transactions: [tx, ...slice.transactions],
    },
  };
}

export function recordCustomerPayment(
  state: StoredState,
  customerId: string,
  amount: number,
  note: string
): StoredState {
  const res = recordCustomerPaymentInSlice(
    getActiveSlice(state),
    customerId,
    amount,
    note
  );
  return withActiveSlice(state, res.slice);
}

export function updateCustomerPhone(
  state: StoredState,
  customerId: string,
  phone: string
): StoredState {
  const slice = getActiveSlice(state);
  return withActiveSlice(state, {
    ...slice,
    customers: slice.customers.map((c) =>
      c.id === customerId
        ? { ...c, phone: phone.trim(), updatedAt: new Date().toISOString() }
        : c
    ),
  });
}

export function deleteSavedBill(state: StoredState, billId: string): StoredState {
  const slice = getActiveSlice(state);
  const bill = slice.bills.find((b) => b.id === billId);
  if (!bill) return state;

  let nextCustomers = slice.customers;
  let nextTransactions = slice.transactions;

  if (
    (bill.paymentType === "khata" || bill.paymentType === "split") &&
    bill.customerId
  ) {
    const linkedTx = nextTransactions.find(
      (tx) => tx.type === "bill" && tx.billId === billId
    );
    if (linkedTx) {
      nextCustomers = nextCustomers.map((c) =>
        c.id === bill.customerId
          ? {
              ...c,
              balance: roundMoney(Math.max(0, c.balance - linkedTx.amount)),
              updatedAt: new Date().toISOString(),
            }
          : c
      );
      nextTransactions = nextTransactions.filter((tx) => tx.id !== linkedTx.id);
    }
  }

  return withActiveSlice(state, {
    ...slice,
    bills: slice.bills.filter((b) => b.id !== billId),
    customers: nextCustomers,
    transactions: nextTransactions,
  });
}

export function importRegisterRows(
  state: StoredState,
  rows: ScannedRegisterRow[]
): { state: StoredState; prevSlice: DataSlice; importedCount: number } {
  const prevSlice = getActiveSlice(state);
  const nextCustomers = [...prevSlice.customers];
  const nextTransactions = [...prevSlice.transactions];
  const nowIso = new Date().toISOString();
  const dateKey = getTodayDateKey();
  let importedCount = 0;

  for (const row of rows) {
    if (!row.include) continue;
    const cleanName = row.name.trim();
    if (!cleanName) continue;
    if (
      row.balance === null ||
      !Number.isFinite(row.balance) ||
      row.balance < 0
    ) {
      continue;
    }
    if (row.duplicateId && row.mergeAction === null) {
      continue;
    }
    const cleanBalance = roundMoney(row.balance);

    if (row.duplicateId && row.mergeAction === "merge") {
      const idx = nextCustomers.findIndex((c) => c.id === row.duplicateId);
      if (idx >= 0) {
        const existing = nextCustomers[idx];
        nextCustomers[idx] = {
          ...existing,
          balance: roundMoney(existing.balance + cleanBalance),
          phone: existing.phone || row.phone.trim(),
          updatedAt: nowIso,
        };
        if (cleanBalance > 0) {
          nextTransactions.unshift({
            id: generateId("tx"),
            customerId: existing.id,
            type: "bill",
            amount: cleanBalance,
            note: `پرانا رجسٹر${row.date ? ` (${row.date})` : ""}`,
            createdAt: nowIso,
            dateKey,
          });
        }
        importedCount += 1;
        continue;
      }
    }

    const newCustomer: Customer = {
      id: generateId("cust"),
      name: cleanName,
      romanKey: toRomanKey(cleanName),
      phone: row.phone.trim(),
      colorIndex: nextCustomers.length,
      balance: cleanBalance,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    nextCustomers.unshift(newCustomer);
    if (cleanBalance > 0) {
      nextTransactions.unshift({
        id: generateId("tx"),
        customerId: newCustomer.id,
        type: "bill",
        amount: cleanBalance,
        note: `پرانا رجسٹر${row.date ? ` (${row.date})` : ""}`,
        createdAt: nowIso,
        dateKey,
      });
    }
    importedCount += 1;
  }

  return {
    state: withActiveSlice(state, {
      ...prevSlice,
      customers: nextCustomers,
      transactions: nextTransactions,
    }),
    prevSlice,
    importedCount,
  };
}

// --- Backup & Restore ---
export function buildBackupPayload(state: StoredState): BackupFilePayload {
  const { setupDone: _setup, ...restSettings } = state.settings;
  return {
    app: "BoloBill",
    version: 3,
    exportedAt: new Date().toISOString(),
    data: {
      bills: state.bills,
      customers: state.customers,
      transactions: state.transactions,
      products: state.products,
    },
    settings: restSettings,
  };
}

export function parseAndValidateBackup(
  jsonText: string
): { ok: true; state: StoredState; exportedAt: string } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, error: "Invalid JSON file" };
    }
    if (parsed.app !== "BoloBill" || !parsed.data || typeof parsed.data !== "object") {
      return { ok: false, error: "Not a valid BoloBill backup file" };
    }
    const data = parsed.data as Record<string, unknown>;
    const sanitized = sanitizeStoredState({
      bills: data.bills,
      customers: data.customers,
      transactions: data.transactions,
      products: data.products,
      shelfRates: data.shelfRates,
      settings: {
        ...(typeof parsed.settings === "object" && parsed.settings ? parsed.settings : {}),
        setupDone: true,
      },
    });
    return {
      ok: true,
      state: sanitized,
      exportedAt:
        typeof parsed.exportedAt === "string"
          ? parsed.exportedAt
          : new Date().toISOString(),
    };
  } catch {
    return { ok: false, error: "Could not read backup file" };
  }
}

export function isBackupOverdue(state: StoredState, nowMs = Date.now()): boolean {
  const timestamps: number[] = [];
  for (const b of state.bills) {
    const t = Date.parse(b.createdAt);
    if (Number.isFinite(t)) timestamps.push(t);
  }
  for (const c of state.customers) {
    const t = Date.parse(c.createdAt);
    if (Number.isFinite(t)) timestamps.push(t);
  }
  for (const tx of state.transactions) {
    const t = Date.parse(tx.createdAt);
    if (Number.isFinite(t)) timestamps.push(t);
  }
  for (const p of state.products) {
    const t = Date.parse(p.createdAt);
    if (Number.isFinite(t)) timestamps.push(t);
  }

  if (timestamps.length === 0) return false;

  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
  const oldestMs = Math.min(...timestamps);
  if (nowMs - oldestMs <= SEVEN_DAYS_MS) {
    return false;
  }

  if (!state.settings.lastBackupAt) {
    return true;
  }

  const lastBackupMs = Date.parse(state.settings.lastBackupAt);
  if (!Number.isFinite(lastBackupMs)) {
    return true;
  }

  // Only overdue if no backup was made since oldest data passed 7 days (or within last 7 days)
  return nowMs - lastBackupMs > SEVEN_DAYS_MS;
}

// --- Safe CSV Export (neutralizes spreadsheet formula injection) ---
function csvCell(val: unknown): string {
  let str = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  if (/[",\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildTodayCsv(bills: SavedBill[], dateKey = getTodayDateKey()): string {
  const header = [
    "Bill ID",
    "Date",
    "Time",
    "Payment Type",
    "Customer",
    "Items Count",
    "Total (PKR)",
    "Cash (PKR)",
    "Online (PKR)",
    "Khata (PKR)",
    "Change Given (PKR)",
  ];
  const rows = bills
    .filter((b) => b.dateKey === dateKey)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((b) => [
      b.id,
      b.dateKey,
      new Date(b.createdAt).toLocaleTimeString("en-PK", {
        hour: "2-digit",
        minute: "2-digit",
      }),
      b.paymentType,
      b.customerName || "",
      b.items.length,
      b.grandTotal,
      b.cashReceived,
      b.onlineReceived,
      b.khataAmount,
      b.changeGiven ?? 0,
    ]);
  return "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}

export function buildKhataCsv(customers: Customer[]): string {
  const header = ["Customer ID", "Name", "Phone", "Balance (PKR)", "Last Updated"];
  const rows = [...customers]
    .sort((a, b) => b.balance - a.balance)
    .map((c) => [c.id, c.name, c.phone, c.balance, c.updatedAt]);
  return "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string
) {
  if (window.bolobillNative) {
    void window.bolobillNative.saveText(filename, content);
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
