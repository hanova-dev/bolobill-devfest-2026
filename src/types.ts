export type Unit =
  | "kg"
  | "g"
  | "litre"
  | "ml"
  | "piece"
  | "dozen"
  | "packet"
  | "metre"
  | string;

export type Language = "ur" | "en";

export type TabId = "bill" | "items" | "khata" | "today";

export type PaymentType = "cash" | "online" | "khata" | "split";

export type SaleType = "qty" | "amount";

export interface Product {
  id: string;
  nameUrdu: string;
  alias: string; // Roman or English alias
  unit: string; // selling unit: kg, litre, piece, packet, dozen, metre, or custom
  pricePerUnit: number;
  barcode?: string;
  photoDataUrl?: string | null;
  soldCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BillItem {
  id: string;
  productId?: string | null;
  nameUrdu: string;
  nameEnglish: string;
  emoji: string;
  saleType: SaleType; // ONE sale type per line: by quantity OR by rupee amount
  quantity: number;
  unit: Unit;
  localLabelUrdu?: string | null;
  localLabelEnglish?: string | null;
  ratePerUnit: number | null;
  rateUnit: Unit;
  fixedAmount: number | null; // Used when saleType === "amount"
  overrideRate?: boolean; // True when spoken rate differs from catalogue price
  cataloguePrice?: number | null; // Original catalogue price for "rate hamesha ke liye badlein"
  unclear?: boolean; // True when voice engine marked this single item unclear
}

export interface CalculatedLine {
  item: BillItem;
  amount: number | null; // Exact PKR line total, null when rate missing
  status: "ok" | "needs_rate" | "amount_only" | "fixed";
  convertedQty: number | null; // Derived quantity when saleType === "amount" and ratePerUnit is known
  derivedUnit: Unit | null; // Display unit for derived quantity (e.g. "g", "ml", "kg")
  mismatchUnit: boolean;
}

export interface BillCalculation {
  lines: CalculatedLine[];
  grandTotal: number;
  missingRateCount: number;
  hasMissingRates: boolean;
}

export interface BillDraft {
  draftId: string;
  transcript: string;
  items: BillItem[];
  customerName: string;
  customerId?: string | null;
  isKhata: boolean;
  tenderedAmount: number | null;
  cashPaidNow: number | null;
  onlinePaidNow: number | null;
  savedBillId: string | null;
  savedAt: string | null;
}

export interface SavedBill {
  id: string;
  createdAt: string;
  dateKey: string;
  transcript: string;
  items: BillItem[];
  lineTotals: Array<{ itemId: string; amount: number }>;
  grandTotal: number;
  paymentType: PaymentType;
  cashReceived: number;
  onlineReceived: number;
  khataAmount: number;
  tenderedAmount?: number | null;
  changeGiven?: number | null;
  customerId: string | null;
  customerName: string | null;
}

export interface Customer {
  id: string;
  name: string;
  romanKey: string; // Cross-script phonetic key for Rashid === راشد
  phone: string;
  colorIndex: number;
  balance: number;
  createdAt: string;
  updatedAt: string;
}

export interface KhataTransaction {
  id: string;
  customerId: string;
  type: "bill" | "payment";
  amount: number;
  billId?: string;
  note: string;
  createdAt: string;
  dateKey: string;
}

export interface AppSettings {
  shopNameUrdu: string;
  shopNameEnglish: string;
  shopPhone: string;
  language: Language;
  setupDone: boolean;
  paymentQrDataUrl: string | null;
  paymentAccountProvider: string;
  paymentAccountTitle: string;
  paymentAccountNumber: string;
  lastBackupAt: string | null;
  voiceRepliesEnabled: boolean;
}

export interface DataSlice {
  bills: SavedBill[];
  customers: Customer[];
  transactions: KhataTransaction[];
  products: Product[];
}

export interface StoredState extends DataSlice {
  settings: AppSettings;
}

export interface BackupFilePayload {
  app: "BoloBill";
  version: 3;
  exportedAt: string;
  data: DataSlice;
  settings: Omit<AppSettings, "setupDone">;
}

export type VoiceEngineState =
  | "idle"
  | "calibrating"
  | "listening"
  | "sending"
  | "speaking"
  | "error";

export interface ActionChip {
  id: string;
  labelUrdu: string;
  labelEnglish: string;
  tone: "green" | "marigold" | "amber" | "neutral";
  undoable: boolean;
  createdAt: number;
}

export type VisualAnswerCard =
  | {
      kind: "balance";
      name: string;
      colorIndex: number;
      balance: number;
      phone: string | null;
      recent: Array<{ type: "bill" | "payment"; amount: number; dateKey: string }>;
    }
  | {
      kind: "top_debtors";
      totalReceivable: number;
      debtors: Array<{ id: string; name: string; colorIndex: number; balance: number }>;
    }
  | {
      kind: "sales";
      period: "today" | "yesterday" | "last_7_days";
      totalSales: number;
      cashSales: number;
      onlineSales: number;
      khataSales: number;
      billCount: number;
      collectedPayments: number;
    }
  | {
      kind: "change";
      total: number;
      tendered: number;
      changeDue: number;
    };

export interface UndoEntry {
  chipId: string;
  labelUrdu: string;
  labelEnglish: string;
  prevDraft: BillDraft | null;
  prevSlice: DataSlice;
}

export interface PendingConfirmation {
  id: string;
  kind: "save_bill" | "record_payment";
  paymentType?: PaymentType;
  customerId?: string | null;
  customerName?: string;
  cashPaidNow?: number;
  onlinePaidNow?: number;
  tenderedAmount?: number | null;
  amount?: number;
  note?: string;
  questionUrdu: string;
  questionEnglish: string;
}

export interface VoiceActionItem {
  nameUrdu: string;
  alias?: string;
  saleType: SaleType;
  quantity?: number;
  unit?: string;
  amount?: number | null; // rupee amount for saleType === "amount"
  ratePerUnit?: number | null;
  rateUnit?: string | null;
  localLabelUrdu?: string | null;
  localLabelEnglish?: string | null;
  emoji?: string;
  unclear?: boolean;
}

export interface VoiceTurnAction {
  type:
    | "add_items"
    | "update_item"
    | "remove_item"
    | "set_customer"
    | "set_tendered"
    | "finish_bill"
    | "clear_bill"
    | "add_products"
    | "update_rate"
    | "get_balance"
    | "list_debtors"
    | "record_payment"
    | "sales_summary"
    | "undo"
    | "confirm_yes"
    | "confirm_no"
    | "stop";
  items?: VoiceActionItem[];
  products?: Array<{
    nameUrdu: string;
    alias?: string;
    unit: string;
    pricePerUnit: number | null;
    unclear?: boolean;
  }>;
  targetName?: string;
  customerName?: string;
  isKhata?: boolean;
  paymentType?: PaymentType;
  amount?: number | null;
  cashPaidNow?: number | null;
  onlinePaidNow?: number | null;
  tenderedAmount?: number | null;
  paidConfirmed?: boolean;
  period?: "today" | "yesterday" | "last_7_days";
  note?: string;
  quantity?: number | null;
  unit?: string | null;
  ratePerUnit?: number | null;
}

export interface VoiceTurnResponse {
  transcriptUrdu: string;
  intent:
    | "bill"
    | "catalogue"
    | "rates"
    | "khata"
    | "sales"
    | "confirm_yes"
    | "confirm_no"
    | "stop"
    | "undo"
    | "unclear";
  actions: VoiceTurnAction[];
  products?: Array<{
    nameUrdu: string;
    alias?: string;
    unit: string;
    pricePerUnit: number | null;
    unclear?: boolean;
  }>;
  expectedCount?: number;
  retried?: boolean;
  unclearReason?: string;
}

export interface ReviewProductDraft {
  id: string;
  nameUrdu: string;
  alias: string;
  unit: string;
  pricePerUnit: number | null;
  barcode?: string;
  photoDataUrl?: string | null;
  include: boolean;
  unclear: boolean;
  duplicateId: string | null;
  duplicateName: string | null;
  duplicatePrice: number;
  dupAction: "replace" | "separate" | null;
  box?: { ymin: number; xmin: number; ymax: number; xmax: number };
}

export interface ScannedRegisterRow {
  id: string;
  name: string;
  balance: number | null;
  phone: string;
  date: string;
  confidence: "high" | "medium" | "low";
  unclearReason: string;
  box: { ymin: number; xmin: number; ymax: number; xmax: number };
  include: boolean;
  duplicateId: string | null;
  duplicateName: string | null;
  duplicateBalance: number;
  mergeAction: "merge" | "separate" | null;
}

export interface PublicBillReceipt {
  lang: Language;
  shopName: string;
  shopPhone: string;
  createdAt: string;
  paymentType: PaymentType;
  customerName: string;
  items: Array<{ name: string; qty: string; amount: number }>;
  total: number;
  cashPaid: number;
  onlinePaid: number;
  changeGiven: number;
  khataDue: number;
  shortened?: boolean;
}

export interface PublicKhataStatement {
  lang: Language;
  shopName: string;
  shopPhone: string;
  asOf: string;
  customerName: string;
  balance: number;
  entries: Array<{
    type: "bill" | "payment";
    amount: number;
    dateKey: string;
    note: string;
  }>;
}

export type AppErrorKind =
  | "mic_denied"
  | "no_mic"
  | "unsupported_browser"
  | "empty_audio"
  | "low_volume"
  | "unclear_audio"
  | "offline"
  | "timeout"
  | "api_error"
  | "rate_limit";

export interface AppErrorState {
  kind: AppErrorKind;
  messageUrdu: string;
  messageEnglish: string;
  canResend?: boolean;
}
