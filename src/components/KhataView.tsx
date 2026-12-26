import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  BookOpen,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  MessageCircle,
  Phone,
  Printer,
  QrCode,
  Search,
  Share2,
  Undo2,
  UserPlus,
  X,
} from "lucide-react";
import { RECEIPT_ORIGIN } from "../lib/runtime";
import type {
  AppSettings,
  Customer,
  KhataTransaction,
  Language,
  ScannedRegisterRow,
} from "../types";
import {
  formatMoney,
  getAvatarColor,
  getCustomerInitials,
  getTodayDateKey,
} from "../lib/billMath";
import { COPY, formatWhatsAppReminderUrl } from "../lib/i18n";
import { toRomanKey } from "../lib/romanKey";
import { encodeKhataToQrUrl } from "../lib/qrPayload";
import { buildKhataCsv, triggerFileDownload } from "../lib/storage";
import { QRCodeImage } from "./QRCodeImage";
import { RegisterScanView } from "./RegisterScanView";

interface KhataViewProps {
  lang: Language;
  settings: AppSettings;
  shopNameUrdu: string;
  customers: Customer[];
  transactions: KhataTransaction[];
  onAddCustomer: (name: string, phone: string) => Customer;
  onRecordPayment: (customerId: string, amount: number, note: string) => void;
  onUpdatePhone: (customerId: string, phone: string) => void;
  onImportRegisterRows: (rows: ScannedRegisterRow[]) => { importedCount: number };
  scanUndoAvailable: boolean;
  scanUndoLabel: string;
  onUndoScanImport: () => void;
}

export function KhataView({
  lang,
  settings,
  shopNameUrdu,
  customers,
  transactions,
  onAddCustomer,
  onRecordPayment,
  onUpdatePhone,
  onImportRegisterRows,
  scanUndoAvailable,
  scanUndoLabel,
  onUndoScanImport,
}: KhataViewProps) {
  const t = COPY[lang];
  const isRtl = lang === "ur";

  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showScanView, setShowScanView] = useState(false);
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");

  const [showPaymentSheet, setShowPaymentSheet] = useState(false);
  const [showKhataQr, setShowKhataQr] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");
  const [phoneDraft, setPhoneDraft] = useState("");
  const [editingPhone, setEditingPhone] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedId) ?? null,
    [customers, selectedId]
  );

  const totalReceivable = useMemo(
    () => customers.reduce((sum, c) => sum + Math.max(0, c.balance), 0),
    [customers]
  );

  const filteredCustomers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...customers].sort((a, b) => {
      if (b.balance !== a.balance) return b.balance - a.balance;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    if (!q) return sorted;
    const qKey = toRomanKey(query);
    return sorted.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (qKey && (c.romanKey || toRomanKey(c.name)).includes(qKey))
    );
  }, [customers, query]);

  const customerTx = useMemo(() => {
    if (!selectedCustomer) return [];
    return transactions
      .filter((tx) => tx.customerId === selectedCustomer.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [transactions, selectedCustomer]);

  function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    const created = onAddCustomer(clean, newPhone.trim());
    setNewName("");
    setNewPhone("");
    setShowAddCustomer(false);
    setSelectedId(created.id);
  }

  function handlePaymentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomer) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    onRecordPayment(selectedCustomer.id, amt, payNote);
    setPayAmount("");
    setPayNote("");
    setShowPaymentSheet(false);
    setNotice(t.paymentSavedToast);
    window.setTimeout(() => setNotice(null), 3500);
  }

  // REGISTER SCAN VIEW
  if (showScanView) {
    return (
      <RegisterScanView
        lang={lang}
        customers={customers}
        onClose={() => setShowScanView(false)}
        onConfirmImport={(rows) => {
          onImportRegisterRows(rows);
          setShowScanView(false);
        }}
      />
    );
  }

  // CUSTOMER DETAIL VIEW
  if (selectedCustomer) {
    const reminderUrl = formatWhatsAppReminderUrl(
      selectedCustomer,
      shopNameUrdu
    );
    const currentCustomer = selectedCustomer;
    const khataQrUrl = showKhataQr
      ? encodeKhataToQrUrl(
          currentCustomer,
          customerTx,
          settings,
          RECEIPT_ORIGIN
        ).url
      : "";

    async function handleShareKhataQr() {
      const { url } = encodeKhataToQrUrl(
        currentCustomer,
        customerTx,
        settings,
        RECEIPT_ORIGIN
      );
      try {
        if (navigator.share) {
          await navigator.share({
            title: `${currentCustomer.name} — ${t.khataQrTitle}`,
            url,
          });
          return;
        }
        await navigator.clipboard.writeText(url);
        setNotice(t.copiedToast);
        window.setTimeout(() => setNotice(null), 2400);
      } catch {
        // cancelled
      }
    }

    return (
      <div className="px-4 pt-4 pb-8 sm:px-5 space-y-4">
        <button
          type="button"
          onClick={() => {
            setSelectedId(null);
            setEditingPhone(false);
            setNotice(null);
          }}
          className="min-h-[48px] px-3.5 rounded-xl bg-parchi border border-rule text-ink font-bold text-sm inline-flex items-center gap-2 hover:bg-cream-deep transition"
        >
          {isRtl ? (
            <ArrowRight className="w-4 h-4" />
          ) : (
            <ArrowLeft className="w-4 h-4" />
          )}
          <span>{t.backToList}</span>
        </button>

        {/* Customer header card */}
        <section className="bg-parchi border border-rule rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-3.5">
            <div
              className="w-14 h-14 rounded-full text-white text-xl font-bold flex items-center justify-center shrink-0"
              style={{
                backgroundColor: getAvatarColor(selectedCustomer.colorIndex),
              }}
            >
              {getCustomerInitials(selectedCustomer.name)}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-2xl font-bold text-ink truncate">
                {selectedCustomer.name}
              </h2>
              {!editingPhone ? (
                <button
                  type="button"
                  onClick={() => {
                    setPhoneDraft(selectedCustomer.phone);
                    setEditingPhone(true);
                  }}
                  className="text-sm text-ink-muted flex items-center gap-1.5 mt-0.5 hover:text-bottle transition"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span className="font-digits">
                    {selectedCustomer.phone || t.phonePlaceholder}
                  </span>
                </button>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onUpdatePhone(selectedCustomer.id, phoneDraft);
                    setEditingPhone(false);
                  }}
                  className="flex items-center gap-2 mt-1.5"
                >
                  <input
                    type="tel"
                    inputMode="tel"
                    value={phoneDraft}
                    onChange={(e) => setPhoneDraft(e.target.value)}
                    placeholder={t.phoneExamplePlaceholder}
                    className="flex-1 min-w-0 min-h-[40px] px-3 rounded-lg bg-cream border border-rule-strong text-sm font-digits"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] px-3 rounded-lg bg-bottle text-white text-xs font-bold shrink-0"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                </form>
              )}
            </div>
          </div>

          <div className="border-t border-dashed border-rule pt-4 flex items-baseline justify-between gap-2">
            <span className="text-sm font-bold text-ink-muted">
              {selectedCustomer.balance > 0 ? t.balanceLabel : t.settledLabel}
            </span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-sm font-bold text-ink-muted">{t.rs}</span>
              <span
                className={`font-digits text-4xl font-extrabold leading-none ${
                  selectedCustomer.balance > 0 ? "text-marigold-ink" : "text-bottle"
                }`}
              >
                {formatMoney(selectedCustomer.balance)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setPayAmount(
                  selectedCustomer.balance > 0
                    ? String(selectedCustomer.balance)
                    : ""
                );
                setPayNote("");
                setShowPaymentSheet(true);
              }}
              className="min-h-[56px] px-4 rounded-xl bg-bottle hover:bg-bottle-hover text-white font-bold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition"
            >
              <Banknote className="w-5 h-5" />
              <span>{t.paymentReceived}</span>
            </button>

            <a
              href={reminderUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[56px] px-4 rounded-xl bg-[#1F6F43] hover:bg-[#185936] text-white font-bold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition"
            >
              <MessageCircle className="w-5 h-5" />
              <span>{t.whatsappReminder}</span>
            </a>
          </div>

          <button
            type="button"
            onClick={() => setShowKhataQr(true)}
            className="w-full min-h-[50px] px-4 rounded-xl bg-cream border border-rule-strong hover:border-bottle text-bottle font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition"
          >
            <QrCode className="w-5 h-5 shrink-0" />
            <span>{t.khataQrBtn}</span>
          </button>
        </section>

        {notice && (
          <div
            role="status"
            className="bg-bottle-soft border border-bottle/30 rounded-xl px-4 py-3 text-sm font-bold text-bottle flex items-center gap-2"
          >
            <Check className="w-5 h-5" />
            <span>{notice}</span>
          </div>
        )}

        {/* Ledger History */}
        <section className="space-y-2.5">
          <h3 className="text-base font-bold text-ink px-1">
            {t.historyTitle}
          </h3>
          {customerTx.length === 0 ? (
            <div className="bg-parchi border border-rule rounded-2xl p-6 text-center text-sm text-ink-muted">
              {t.noBillsToday}
            </div>
          ) : (
            <div className="bg-parchi border border-rule rounded-2xl divide-y divide-rule">
              {customerTx.map((tx) => {
                const isPayment = tx.type === "payment";
                const dt = new Date(tx.createdAt);
                const dateLabel = dt.toLocaleDateString("en-PK", {
                  day: "2-digit",
                  month: "short",
                });
                const timeLabel = dt.toLocaleTimeString("en-PK", {
                  hour: "2-digit",
                  minute: "2-digit",
                });

                return (
                  <div
                    key={tx.id}
                    className="px-4 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-base font-bold text-ink">
                        {isPayment ? t.paymentEntry : t.billEntry}
                      </div>
                      <div className="text-xs text-ink-muted mt-0.5 flex items-center gap-1.5">
                        <span className="font-digits">
                          {dateLabel} · {timeLabel}
                        </span>
                        {tx.note && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{tx.note}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div
                      className={`font-digits text-lg font-extrabold whitespace-nowrap ${
                        isPayment ? "text-bottle" : "text-marigold-ink"
                      }`}
                    >
                      {isPayment ? "−" : "+"} Rs {formatMoney(tx.amount)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Payment Received Modal */}
        {showPaymentSheet && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
            onClick={() => setShowPaymentSheet(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t.paymentReceived}
              className="w-full max-w-md bg-parchi rounded-t-3xl sm:rounded-3xl border border-rule p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-urdu-display text-2xl font-bold text-bottle">
                  {t.paymentReceived}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowPaymentSheet(false)}
                  aria-label={t.cancel}
                  className="w-11 h-11 rounded-full flex items-center justify-center text-ink-muted hover:bg-cream"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {selectedCustomer.balance > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPayAmount(String(selectedCustomer.balance))
                    }
                    className="min-h-[48px] px-3 rounded-xl bg-cream border border-rule text-sm font-bold text-ink hover:border-bottle transition"
                  >
                    {t.fullBalance} (Rs {formatMoney(selectedCustomer.balance)})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPayAmount(
                        String(Math.round(selectedCustomer.balance / 2))
                      )
                    }
                    className="min-h-[48px] px-3 rounded-xl bg-cream border border-rule text-sm font-bold text-ink hover:border-bottle transition"
                  >
                    {t.halfBalance} (Rs{" "}
                    {formatMoney(Math.round(selectedCustomer.balance / 2))})
                  </button>
                </div>
              )}

              <form onSubmit={handlePaymentSubmit} className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-ink-muted">
                    {t.enterAmount}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    step="any"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[58px] px-4 rounded-xl bg-cream border border-rule-strong text-2xl font-digits font-extrabold text-bottle"
                  />
                </label>

                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder={t.notePlaceholder}
                  className="w-full min-h-[52px] px-4 rounded-xl bg-cream border border-rule text-base text-ink"
                />

                <button
                  type="submit"
                  disabled={!payAmount || Number(payAmount) <= 0}
                  className="w-full min-h-[58px] rounded-2xl bg-bottle hover:bg-bottle-hover text-white font-bold text-base disabled:opacity-40 transition"
                >
                  {t.savePayment}
                </button>
              </form>
            </div>
          </div>
        )}
        {/* Khata QR Modal */}
        {showKhataQr && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
            onClick={() => setShowKhataQr(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t.khataQrTitle}
              className="w-full max-w-md bg-cream rounded-t-3xl sm:rounded-3xl border border-rule-strong p-4 space-y-3 max-h-[92dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="no-print flex items-center justify-between gap-2">
                <h3 className="font-urdu-display text-2xl font-bold text-bottle">
                  {t.khataQrTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowKhataQr(false)}
                  aria-label={t.cancel}
                  className="w-10 h-10 rounded-full flex items-center justify-center text-ink-muted hover:bg-cream-deep"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <article className="thermal-print-root bg-parchi border border-rule-strong rounded-2xl p-4 text-center space-y-2.5">
                <div className="font-urdu-display text-xl font-bold text-bottle">
                  {shopNameUrdu || t.brand}
                </div>
                <div className="text-base font-bold text-ink">
                  {selectedCustomer.name}
                </div>
                <div className="font-digits text-3xl font-extrabold text-marigold-ink">
                  Rs {formatMoney(selectedCustomer.balance)}
                </div>
                <div className="bg-white border border-rule rounded-2xl p-2 inline-block mx-auto">
                  <QRCodeImage value={khataQrUrl} size={240} alt={t.khataQrTitle} />
                </div>
                <p className="text-xs text-ink-muted no-print leading-snug">
                  {t.khataQrNote}
                </p>
                <p className="text-[10px] text-ink-muted border-t border-dashed border-rule pt-2">
                  {t.notTaxInvoice}
                </p>
              </article>

              <div className="no-print grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleShareKhataQr()}
                  className="min-h-[50px] rounded-xl bg-bottle text-white font-bold text-sm flex items-center justify-center gap-2"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{t.shareBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[50px] rounded-xl bg-parchi border border-rule-strong text-ink font-bold text-sm flex items-center justify-center gap-2"
                >
                  <Printer className="w-4 h-4" />
                  <span>{t.printBtn}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // CUSTOMER LIST VIEW
  return (
    <div className="px-4 pt-4 pb-8 sm:px-5 space-y-4">
      {/* Header & Receivable Summary */}
      <section className="bg-bottle text-white rounded-2xl p-5 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-white/80">
            {t.totalReceivable}
          </p>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-sm font-semibold text-white/90">{t.rs}</span>
            <span className="font-digits text-4xl font-extrabold leading-none">
              {formatMoney(totalReceivable)}
            </span>
          </div>
        </div>
        <div className="text-end">
          <p className="text-xs text-white/80">{t.customersCount}</p>
          <p className="font-digits text-2xl font-bold mt-0.5">
            {customers.length}
          </p>
        </div>
      </section>

      {/* Prominent Register Scan Card */}
      <button
        type="button"
        onClick={() => setShowScanView(true)}
        className="w-full min-h-[76px] px-4 py-3.5 rounded-2xl bg-parchi border-2 border-marigold/60 hover:bg-marigold-soft/50 text-start flex items-center gap-3.5 active:scale-[0.99] transition shadow-sm"
      >
        <div className="w-12 h-12 rounded-xl bg-marigold text-white flex items-center justify-center shrink-0">
          <Camera className="w-6 h-6" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-base font-bold text-ink leading-snug">
            {t.scanCardTitle}
          </div>
          <div className="text-xs text-ink-muted leading-snug mt-0.5 line-clamp-2">
            {t.scanCardSub}
          </div>
        </div>
        {isRtl ? (
          <ChevronLeft className="w-5 h-5 text-marigold-ink shrink-0" />
        ) : (
          <ChevronRight className="w-5 h-5 text-marigold-ink shrink-0" />
        )}
      </button>

      {/* Undo banner right after Register Scan import */}
      {scanUndoAvailable && (
        <div
          role="status"
          className="bg-bottle-soft border border-bottle/30 rounded-2xl px-4 py-3 flex items-center justify-between gap-2 text-sm font-bold text-bottle"
        >
          <span className="truncate">{scanUndoLabel}</span>
          <button
            type="button"
            onClick={onUndoScanImport}
            className="min-h-[38px] px-3 rounded-xl bg-parchi border border-bottle/30 text-bottle text-xs font-bold inline-flex items-center gap-1.5 shrink-0 hover:bg-cream transition"
          >
            <Undo2 className="w-4 h-4" />
            <span>{t.munshiUndo}</span>
          </button>
        </div>
      )}

      {/* Export CSV when customers exist */}
      {customers.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() =>
              triggerFileDownload(
                buildKhataCsv(customers),
                `bolobill-khata-${getTodayDateKey()}.csv`,
                "text/csv;charset=utf-8"
              )
            }
            className="min-h-[40px] px-3 rounded-xl bg-parchi border border-rule text-xs font-bold text-ink-muted hover:text-bottle inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span>{t.exportCsvBtn}</span>
          </button>
        </div>
      )}

      {/* Search + Add Customer */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            className={`w-5 h-5 text-ink-muted absolute top-1/2 -translate-y-1/2 pointer-events-none ${
              isRtl ? "right-3.5" : "left-3.5"
            }`}
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchPlaceholder}
            className={`w-full min-w-0 min-h-[56px] rounded-2xl bg-parchi border border-rule text-base text-ink placeholder:text-ink-muted/75 ${
              isRtl ? "pr-11 pl-3.5" : "pl-11 pr-3.5"
            }`}
          />
        </div>

        <button
          type="button"
          onClick={() => setShowAddCustomer(true)}
          aria-label={t.addCustomer}
          className="min-h-[56px] min-w-[56px] px-4 rounded-2xl bg-marigold text-white font-bold text-sm flex items-center justify-center gap-1.5 shrink-0 hover:opacity-95 active:scale-95 transition"
        >
          <UserPlus className="w-5 h-5" />
          <span className="hidden sm:inline">{t.addCustomer}</span>
        </button>
      </div>

      {/* Customer List */}
      {filteredCustomers.length === 0 ? (
        <div className="bg-parchi border border-rule rounded-2xl p-8 text-center space-y-2.5">
          <BookOpen className="w-10 h-10 text-ink-muted mx-auto stroke-[1.5]" />
          <h3 className="text-lg font-bold text-ink">{t.noCustomersTitle}</h3>
          <p className="text-sm text-ink-muted max-w-[30ch] mx-auto">
            {t.noCustomersSub}
          </p>
          <button
            type="button"
            onClick={() => setShowAddCustomer(true)}
            className="mt-2 min-h-[52px] px-5 rounded-xl bg-bottle text-white font-bold text-sm inline-flex items-center gap-2"
          >
            <UserPlus className="w-4 h-4" />
            <span>{t.addCustomer}</span>
          </button>
        </div>
      ) : (
        <div className="bg-parchi border border-rule rounded-2xl divide-y divide-rule overflow-hidden">
          {filteredCustomers.map((customer) => (
            <button
              key={customer.id}
              type="button"
              onClick={() => setSelectedId(customer.id)}
              className="w-full min-h-[72px] px-4 py-3 flex items-center gap-3.5 text-start hover:bg-cream/60 active:bg-cream transition"
            >
              <div
                className="w-12 h-12 rounded-full text-white text-lg font-bold flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: getAvatarColor(customer.colorIndex),
                }}
              >
                {getCustomerInitials(customer.name)}
              </div>

              <div className="min-w-0 flex-1">
                <div className="text-lg font-bold text-ink truncate">
                  {customer.name}
                </div>
                {customer.phone && (
                  <div className="font-digits text-xs text-ink-muted mt-0.5 truncate">
                    {customer.phone}
                  </div>
                )}
              </div>

              <div className="text-end shrink-0">
                <div
                  className={`font-digits text-lg font-extrabold ${
                    customer.balance > 0 ? "text-marigold-ink" : "text-bottle"
                  }`}
                >
                  Rs {formatMoney(customer.balance)}
                </div>
                <div className="text-xs text-ink-muted">
                  {customer.balance > 0 ? t.balanceLabel : t.settledLabel}
                </div>
              </div>

              {isRtl ? (
                <ChevronLeft className="w-5 h-5 text-ink-muted shrink-0" />
              ) : (
                <ChevronRight className="w-5 h-5 text-ink-muted shrink-0" />
              )}
            </button>
          ))}
        </div>
      )}

      {/* Add Customer Modal */}
      {showAddCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
          onClick={() => setShowAddCustomer(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.addCustomer}
            className="w-full max-w-md bg-parchi rounded-t-3xl sm:rounded-3xl border border-rule p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-urdu-display text-2xl font-bold text-bottle">
                {t.addCustomer}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddCustomer(false)}
                aria-label={t.cancel}
                className="w-11 h-11 rounded-full flex items-center justify-center text-ink-muted hover:bg-cream"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomer} className="space-y-3">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t.customerNamePlaceholder}
                className="w-full min-h-[56px] px-4 rounded-xl bg-cream border border-rule-strong text-base font-bold text-ink"
              />
              <input
                type="tel"
                inputMode="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder={t.phonePlaceholder}
                className="w-full min-h-[52px] px-4 rounded-xl bg-cream border border-rule text-base font-digits text-ink"
              />
              <button
                type="submit"
                disabled={!newName.trim()}
                className="w-full min-h-[58px] rounded-2xl bg-bottle hover:bg-bottle-hover text-white font-bold text-base disabled:opacity-40 transition"
              >
                {t.addCustomer}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
