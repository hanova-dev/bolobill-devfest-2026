import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  BookOpen,
  Check,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  Smartphone,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type {
  AppSettings,
  BillDraft,
  BillItem,
  Customer,
  Language,
  PaymentType,
  Unit,
} from "../types";
import {
  STANDARD_UNITS,
  calculateBill,
  formatMoney,
  formatRateFormula,
  getAvatarColor,
  getCompatibleRateUnits,
  getCustomerInitials,
  getDefaultRateUnit,
  getUnitMeta,
  roundMoney,
} from "../lib/billMath";
import {
  COPY,
  formatWhatsAppBillUrl,
  getSpokenBillSummary,
  getSpokenBillSummaryHindi,
} from "../lib/i18n";
import { QUICK_UNIT_PRESETS, createBlankItem } from "../lib/billHelpers";
import { speakBillText, stopSpeaking, unlockSpeechAudio } from "../lib/audio";
import { OnlinePaymentModal } from "./OnlinePaymentModal";

interface ParchiBillViewProps {
  draft: BillDraft;
  lang: Language;
  settings: AppSettings;
  shopNameUrdu: string;
  customers: Customer[];
  onChangeDraft: (next: BillDraft) => void;
  onSaveBill: (options: {
    paymentType: PaymentType;
    cashPaidNow?: number;
    onlinePaidNow?: number;
    tenderedAmount?: number | null;
    customerName?: string;
    customerPhone?: string;
  }) => { alreadySaved: boolean };
  onOpenSettings: () => void;
  onNewBill: () => void;
  onUpdateCataloguePrice?: (productId: string, newPrice: number, itemId: string) => void;
  onSaveItemToCatalogue?: (item: BillItem) => void;
}

export function ParchiBillView({
  draft,
  lang,
  settings,
  shopNameUrdu,
  customers,
  onChangeDraft,
  onSaveBill,
  onOpenSettings,
  onNewBill,
  onUpdateCataloguePrice,
  onSaveItemToCatalogue,
}: ParchiBillViewProps) {
  const t = COPY[lang];
  const calc = useMemo(() => calculateBill(draft.items), [draft.items]);

  const [editingItemId, setEditingItemId] = useState<string | null>(() => {
    const missing = draft.items.find(
      (i) => !i.fixedAmount && (!i.ratePerUnit || i.ratePerUnit <= 0)
    );
    return missing?.id ?? null;
  });
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [showKhataSheet, setShowKhataSheet] = useState(false);
  const [showOnlineSheet, setShowOnlineSheet] = useState(false);
  const [khataName, setKhataName] = useState(draft.customerName || "");
  const [khataPhone, setKhataPhone] = useState("");
  const [partPayEnabled, setPartPayEnabled] = useState(false);
  const [cashPaidNowInput, setCashPaidNowInput] = useState(
    draft.cashPaidNow ? String(draft.cashPaidNow) : ""
  );
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const isSaved = Boolean(draft.savedBillId);
  const tendered = draft.tenderedAmount ?? null;
  const changeDue =
    tendered !== null && tendered > calc.grandTotal
      ? roundMoney(tendered - calc.grandTotal)
      : null;
  const shortBy =
    tendered !== null && tendered > 0 && tendered < calc.grandTotal
      ? roundMoney(calc.grandTotal - tendered)
      : null;

  const parsedCashNow = Math.max(0, Number(cashPaidNowInput) || 0);
  const clampedCashNow = Math.min(calc.grandTotal, roundMoney(parsedCashNow));
  const remainingUdhaar = roundMoney(
    Math.max(0, calc.grandTotal - (partPayEnabled ? clampedCashNow : 0))
  );

  const matchedCustomer = useMemo(() => {
    const name = draft.customerName.trim().toLowerCase();
    if (!name) return undefined;
    return customers.find((c) => c.name.trim().toLowerCase() === name);
  }, [customers, draft.customerName]);

  const whatsAppUrl = useMemo(
    () =>
      formatWhatsAppBillUrl(draft, calc, shopNameUrdu, matchedCustomer?.phone),
    [draft, calc, shopNameUrdu, matchedCustomer]
  );

  function updateItem(id: string, patch: Partial<BillItem>) {
    if (isSaved) return;
    onChangeDraft({
      ...draft,
      items: draft.items.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    });
  }

  function deleteItem(id: string) {
    if (isSaved) return;
    onChangeDraft({
      ...draft,
      items: draft.items.filter((item) => item.id !== id),
    });
    if (editingItemId === id) setEditingItemId(null);
  }

  function addItem() {
    if (isSaved) return;
    const blank = createBlankItem();
    onChangeDraft({
      ...draft,
      items: [...draft.items, blank],
    });
    setEditingItemId(blank.id);
  }

  async function handleSunein() {
    unlockSpeechAudio();
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    setIsSpeaking(true);
    const spoken = getSpokenBillSummary(calc, lang);
    const speechHindi = getSpokenBillSummaryHindi(calc, lang);
    await speakBillText(spoken, lang, {
      speechHindi,
      onDone: () => setIsSpeaking(false),
    });
  }

  function handlePrimaryCashSave() {
    if (isSaved) {
      setSaveNotice(t.alreadySaved);
      return;
    }
    const res = onSaveBill({
      paymentType: "cash",
      tenderedAmount: draft.tenderedAmount,
    });
    if (res.alreadySaved) {
      setSaveNotice(t.alreadySaved);
    }
  }

  function handleKhataSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = khataName.trim();
    if (!clean) return;
    const useSplit =
      partPayEnabled && clampedCashNow > 0 && clampedCashNow < calc.grandTotal;
    const res = onSaveBill({
      paymentType: useSplit ? "split" : "khata",
      cashPaidNow: useSplit ? clampedCashNow : undefined,
      customerName: clean,
      customerPhone: khataPhone.trim(),
    });
    setShowKhataSheet(false);
    setSaveNotice(
      res.alreadySaved ? t.alreadySaved : t.savedToKhataToast(clean)
    );
  }

  return (
    <div className="px-3.5 pt-3 pb-8 sm:px-5 space-y-4">
      {/* Top utility bar above parchi */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onNewBill}
          className="min-h-[48px] px-3.5 rounded-xl bg-parchi border border-rule text-ink font-semibold text-sm flex items-center gap-2 hover:bg-cream-deep active:scale-[0.98] transition whitespace-nowrap"
        >
          <RotateCcw className="w-4 h-4" />
          <span>{t.newBill}</span>
        </button>

        <div className="flex items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap ${
              draft.isKhata
                ? "bg-marigold-soft text-marigold-ink border border-marigold/40"
                : "bg-bottle-soft text-bottle border border-bottle/25"
            }`}
          >
            {draft.isKhata ? t.khataBadge : t.cashBadge}
          </span>
        </div>
      </div>

      {/* Real paper parchi receipt */}
      <article className="relative drop-shadow-[0_6px_16px_rgba(30,28,23,0.08)]">
        <div className="parchi-edge-top" aria-hidden="true" />
        <div className="bg-parchi border-x border-rule-strong px-4 py-4 sm:px-5 space-y-4">
          {/* Parchi Header */}
          <div className="text-center border-b border-dashed border-rule-strong pb-3 space-y-1">
            <h2 className="font-urdu-display text-2xl font-bold text-bottle">
              {t.parchiTitle}
            </h2>
            <div className="flex items-center justify-center gap-2 text-xs text-ink-muted">
              <span>{shopNameUrdu}</span>
              <span aria-hidden="true">·</span>
              <span className="font-digits">
                {new Date().toLocaleDateString("en-PK", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
              </span>
            </div>
            {draft.customerName && (
              <p className="text-sm font-bold text-marigold-ink pt-1">
                {t.khataCustomerLabel}: {draft.customerName}
                {draft.isKhata ? ` (${t.khataBadge})` : ""}
              </p>
            )}
          </div>

          {/* What was heard */}
          {draft.transcript && (
            <div className="bg-cream/80 rounded-xl px-3.5 py-2.5 text-sm text-ink-muted leading-relaxed">
              <span className="font-bold text-ink">{t.heardLabel} </span>
              <span>{draft.transcript}</span>
            </div>
          )}

          {/* Missing rate summary banner */}
          {calc.hasMissingRates && (
            <div
              role="alert"
              className="bg-amber-bg border border-amber-border rounded-xl px-3.5 py-3 flex items-center gap-3 text-amber-ink"
            >
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <div className="text-sm font-bold leading-snug">
                {t.missingRateSummary(calc.missingRateCount)}
              </div>
            </div>
          )}

          {/* Line items */}
          <div className="divide-y divide-dashed divide-rule">
            {calc.lines.map((line) => {
              const { item, amount, status } = line;
              const isEditing = editingItemId === item.id && !isSaved;
              const isMissing = status === "needs_rate";
              const displayName =
                lang === "ur"
                  ? item.nameUrdu || item.nameEnglish || t.itemNamePlaceholder
                  : item.nameEnglish || item.nameUrdu || t.itemNamePlaceholder;

              return (
                <div
                  key={item.id}
                  className={`py-3 first:pt-1 last:pb-1 transition-colors ${
                    isMissing
                      ? "bg-amber-bg -mx-4 px-4 sm:-mx-5 sm:px-5 border-y border-amber-border/60"
                      : ""
                  }`}
                >
                  {/* Item Display Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span
                        className="text-2xl leading-none mt-1 shrink-0 select-none"
                        aria-hidden="true"
                      >
                        {item.emoji || "🛒"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-lg font-bold text-ink leading-snug break-words">
                          {displayName}
                        </div>
                        <div className="text-sm text-ink-muted leading-snug mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>{formatRateFormula(line, lang)}</span>
                          {item.unclear && (
                            <span className="text-[11px] font-bold text-amber-ink">
                              · {t.itemUnclearBadge}
                            </span>
                          )}
                        </div>
                        {!isSaved &&
                          item.overrideRate &&
                          item.productId &&
                          item.ratePerUnit &&
                          onUpdateCataloguePrice && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateCataloguePrice(
                                  item.productId!,
                                  item.ratePerUnit!,
                                  item.id
                                )
                              }
                              className="mt-1 text-xs font-bold text-bottle underline underline-offset-2"
                            >
                              {t.updateRateForeverBtn}
                            </button>
                          )}
                        {!isSaved &&
                          !item.productId &&
                          item.ratePerUnit &&
                          item.ratePerUnit > 0 &&
                          item.nameUrdu.trim() &&
                          onSaveItemToCatalogue && (
                            <button
                              type="button"
                              onClick={() => onSaveItemToCatalogue(item)}
                              className="mt-1 text-xs font-bold text-marigold-ink underline underline-offset-2"
                            >
                              {t.saveToItemsBtn}
                            </button>
                          )}
                        {isMissing && !isEditing && (
                          <p className="text-xs font-bold text-amber-ink mt-1">
                            {t.missingRatePrompt}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      {isMissing ? (
                        <button
                          type="button"
                          onClick={() => setEditingItemId(item.id)}
                          disabled={isSaved}
                          className="min-h-[40px] px-3 rounded-lg bg-amber-border text-white text-xs font-bold whitespace-nowrap active:scale-95 transition"
                        >
                          {t.missingRateBanner}
                        </button>
                      ) : (
                        <div className="font-digits text-xl font-extrabold text-ink">
                          Rs {formatMoney(amount ?? 0)}
                        </div>
                      )}

                      {!isSaved && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingItemId(isEditing ? null : item.id)
                            }
                            aria-label={t.editItem}
                            className="w-10 h-10 rounded-lg flex items-center justify-center text-ink-muted hover:text-bottle hover:bg-bottle-soft transition"
                          >
                            {isEditing ? (
                              <Check className="w-4 h-4 text-bottle" />
                            ) : (
                              <Pencil className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteItem(item.id)}
                            aria-label={t.deleteItem}
                            className="w-10 h-10 rounded-lg flex items-center justify-center text-ink-muted hover:text-danger hover:bg-danger-soft transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Quick inline missing-rate entry even when collapsed */}
                  {isMissing && !isEditing && !isSaved && (
                    <div className="mt-2.5 flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        placeholder={`${t.rateLabel} / ${getUnitMeta(item.rateUnit)[lang === "ur" ? "labelUr" : "shortEn"]}`}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          updateItem(item.id, {
                            saleType: "qty",
                            ratePerUnit:
                              e.target.value === "" || !Number.isFinite(v)
                                ? null
                                : v,
                            fixedAmount: null,
                            unclear: false,
                          });
                        }}
                        className="flex-1 min-w-0 min-h-[52px] px-3.5 rounded-xl bg-parchi border-2 border-amber-border text-lg font-digits font-bold text-ink placeholder:text-amber-ink/60 placeholder:font-sans placeholder:text-sm"
                      />
                    </div>
                  )}

                  {/* Full inline editor */}
                  {isEditing && (
                    <div className="mt-3 pt-3 border-t border-rule space-y-3 bg-cream/60 rounded-xl p-3">
                      <div className="grid grid-cols-1 gap-2.5">
                        <input
                          type="text"
                          value={lang === "ur" ? item.nameUrdu : item.nameEnglish}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateItem(
                              item.id,
                              lang === "ur"
                                ? {
                                    nameUrdu: val,
                                    nameEnglish: item.nameEnglish || val,
                                  }
                                : {
                                    nameEnglish: val,
                                    nameUrdu: item.nameUrdu || val,
                                  }
                            );
                          }}
                          placeholder={t.itemNamePlaceholder}
                          className="w-full min-h-[48px] px-3 rounded-xl bg-parchi border border-rule-strong text-base font-bold text-ink"
                        />
                      </div>

                      {/* Quick Pakistani measure presets */}
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                        {QUICK_UNIT_PRESETS.map((preset) => (
                          <button
                            key={preset.labelEn}
                            type="button"
                            onClick={() =>
                              updateItem(item.id, {
                                quantity: preset.qty,
                                unit: preset.unit,
                                rateUnit: preset.rateUnit,
                                localLabelUrdu: preset.localUr,
                                localLabelEnglish: preset.localEn,
                              })
                            }
                            className="min-h-[38px] px-3 rounded-lg bg-parchi border border-rule text-xs font-bold text-ink hover:border-bottle hover:text-bottle whitespace-nowrap shrink-0 transition"
                          >
                            {lang === "ur" ? preset.labelUr : preset.labelEn}
                          </button>
                        ))}
                      </div>

                      {/* Quantity + Unit */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-ink-muted">
                            {t.qtyLabel}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            value={item.quantity}
                            onChange={(e) =>
                              updateItem(item.id, {
                                quantity: Math.max(0, Number(e.target.value) || 0),
                                localLabelUrdu: null,
                                localLabelEnglish: null,
                              })
                            }
                            className="w-full min-h-[48px] px-3 rounded-xl bg-parchi border border-rule-strong text-base font-digits font-bold text-ink"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-ink-muted">
                            {t.unitLabel}
                          </span>
                          <select
                            value={item.unit}
                            onChange={(e) => {
                              const nextUnit = e.target.value as Unit;
                              updateItem(item.id, {
                                unit: nextUnit,
                                rateUnit: getDefaultRateUnit(nextUnit),
                                localLabelUrdu: null,
                                localLabelEnglish: null,
                              });
                            }}
                            className="w-full min-h-[48px] px-3 rounded-xl bg-parchi border border-rule-strong text-base font-semibold text-ink"
                          >
                            {STANDARD_UNITS.map((u) => (
                              <option key={u} value={u}>
                                {lang === "ur"
                                  ? `${getUnitMeta(u).labelUr} (${getUnitMeta(u).shortEn})`
                                  : getUnitMeta(u).labelEn}
                              </option>
                            ))}
                            {!STANDARD_UNITS.includes(item.unit) && (
                              <option value={item.unit}>{item.unit}</option>
                            )}
                          </select>
                        </label>
                      </div>

                      {/* Mode toggle: By Qty vs By Rs Amount */}
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-cream-deep">
                        <button
                          type="button"
                          onClick={() =>
                            updateItem(item.id, {
                              saleType: "qty",
                              fixedAmount: null,
                            })
                          }
                          className={`min-h-[42px] rounded-lg text-sm font-bold transition ${
                            item.saleType !== "amount" && item.fixedAmount === null
                              ? "bg-parchi text-bottle shadow-sm"
                              : "text-ink-muted"
                          }`}
                        >
                          {t.modeRate}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateItem(item.id, {
                              saleType: "amount",
                              fixedAmount:
                                amount && amount > 0 ? amount : 100,
                            })
                          }
                          className={`min-h-[42px] rounded-lg text-sm font-bold transition ${
                            item.saleType === "amount" || item.fixedAmount !== null
                              ? "bg-parchi text-bottle shadow-sm"
                              : "text-ink-muted"
                          }`}
                        >
                          {t.amountSaleLabel}
                        </button>
                      </div>

                      {item.fixedAmount !== null ? (
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-ink-muted">
                            {t.fixedAmountLabel}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            value={item.fixedAmount}
                            onChange={(e) =>
                              updateItem(item.id, {
                                fixedAmount:
                                  e.target.value === ""
                                    ? null
                                    : Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full min-h-[48px] px-3 rounded-xl bg-parchi border border-rule-strong text-lg font-digits font-bold text-ink"
                          />
                        </label>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5">
                          <label className="block space-y-1">
                            <span className="text-xs font-semibold text-ink-muted">
                              {t.rateLabel}
                            </span>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={item.ratePerUnit ?? ""}
                              placeholder="0"
                              onChange={(e) =>
                                updateItem(item.id, {
                                  saleType: "qty",
                                  ratePerUnit:
                                    e.target.value === ""
                                      ? null
                                      : Math.max(0, Number(e.target.value) || 0),
                                  unclear: false,
                                })
                              }
                              className={`w-full min-h-[48px] px-3 rounded-xl bg-parchi text-lg font-digits font-bold text-ink border ${
                                isMissing
                                  ? "border-amber-border border-2"
                                  : "border-rule-strong"
                              }`}
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-xs font-semibold text-ink-muted">
                              {t.perUnitLabel}
                            </span>
                            <select
                              value={item.rateUnit}
                              onChange={(e) =>
                                updateItem(item.id, {
                                  rateUnit: e.target.value as Unit,
                                })
                              }
                              className="w-full min-h-[48px] px-3 rounded-xl bg-parchi border border-rule-strong text-base font-semibold text-ink"
                            >
                              {getCompatibleRateUnits(item.unit).map((u) => (
                                <option key={u} value={u}>
                                  {lang === "ur"
                                    ? getUnitMeta(u).labelUr
                                    : getUnitMeta(u).labelEn}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => setEditingItemId(null)}
                        className="w-full min-h-[46px] rounded-xl bg-bottle text-white text-sm font-bold flex items-center justify-center gap-2"
                      >
                        <Check className="w-4 h-4" />
                        <span>{t.doneEditing}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Add item button */}
          {!isSaved && (
            <button
              type="button"
              onClick={addItem}
              className="w-full min-h-[50px] rounded-xl border border-dashed border-rule-strong text-bottle font-bold text-sm flex items-center justify-center gap-2 hover:bg-bottle-soft/60 active:scale-[0.99] transition"
            >
              <Plus className="w-5 h-5" />
              <span>{t.addItem}</span>
            </button>
          )}

          {/* Very large Grand Total block */}
          <div className="border-t-2 border-bottle pt-4 pb-1 flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-ink-muted">
                {t.totalLabel}
              </div>
              {calc.hasMissingRates && (
                <div className="text-xs font-semibold text-amber-ink mt-0.5">
                  * {t.missingRateSummary(calc.missingRateCount)}
                </div>
              )}
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-bold text-bottle">{t.rs}</span>
              <span className="font-digits text-5xl font-extrabold text-bottle tracking-tight leading-none">
                {formatMoney(calc.grandTotal)}
              </span>
            </div>
          </div>

          {/* Optional Quick Cash Note / Change calculator */}
          {!isSaved && calc.grandTotal > 0 && (
            <div className="bg-cream/80 border border-rule rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-ink-muted flex items-center gap-1.5">
                  <Banknote className="w-4 h-4 text-bottle" />
                  <span>{t.cashNoteLabel}</span>
                </span>
                {tendered !== null && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeDraft({ ...draft, tenderedAmount: null })
                    }
                    className="text-xs font-bold text-ink-muted underline"
                  >
                    {t.cancel}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {[500, 1000, 2000, 5000].map((note) => (
                  <button
                    key={note}
                    type="button"
                    onClick={() =>
                      onChangeDraft({
                        ...draft,
                        tenderedAmount: tendered === note ? null : note,
                      })
                    }
                      className={`min-h-[38px] px-3 rounded-lg font-digits text-xs font-bold border whitespace-nowrap shrink-0 transition ${
                        tendered === note
                          ? "bg-bottle text-white border-bottle"
                          : "bg-parchi text-ink border-rule hover:border-bottle"
                      }`}
                  >
                    {formatMoney(note)}
                  </button>
                ))}
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={tendered ?? ""}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const num = Number(raw);
                    onChangeDraft({
                      ...draft,
                      tenderedAmount:
                        raw === "" || !Number.isFinite(num) || num <= 0
                          ? null
                          : roundMoney(num),
                    });
                  }}
                  placeholder={t.rs}
                  className="w-24 min-h-[38px] px-2.5 rounded-lg bg-parchi border border-rule-strong font-digits text-xs font-bold text-ink shrink-0"
                />
              </div>

              {changeDue !== null && (
                <div className="flex items-baseline justify-between pt-1.5 border-t border-dashed border-rule">
                  <span className="text-xs font-bold text-bottle">
                    {t.changeDueLabel}
                  </span>
                  <span className="font-digits text-2xl font-extrabold text-bottle leading-none">
                    Rs {formatMoney(changeDue)}
                  </span>
                </div>
              )}

              {shortBy !== null && (
                <div className="flex items-baseline justify-between pt-1.5 border-t border-dashed border-amber-border/50">
                  <span className="text-xs font-bold text-amber-ink">
                    {t.shortByLabel}
                  </span>
                  <span className="font-digits text-xl font-extrabold text-amber-ink leading-none">
                    Rs {formatMoney(shortBy)}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Sunein (Read aloud) button right on the parchi */}
          <button
            type="button"
            onClick={() => void handleSunein()}
            className={`w-full min-h-[56px] rounded-xl font-bold text-base flex items-center justify-center gap-2.5 border transition active:scale-[0.99] ${
              isSpeaking
                ? "bg-marigold text-white border-marigold"
                : "bg-cream border-rule-strong text-ink hover:bg-cream-deep"
            }`}
          >
            <Volume2 className={`w-5 h-5 ${isSpeaking ? "animate-pulse" : ""}`} />
            <span>{isSpeaking ? t.speaking : t.sunein}</span>
          </button>
        </div>
        <div className="parchi-edge-bottom" aria-hidden="true" />
      </article>

      {/* Saved feedback banner */}
      {(saveNotice || isSaved) && (
        <div
          role="status"
          className="bg-bottle-soft border border-bottle/30 rounded-2xl px-4 py-3 flex items-center gap-2.5 text-bottle font-bold text-sm"
        >
          <Check className="w-5 h-5 shrink-0" />
          <span>{saveNotice || t.alreadySaved}</span>
        </div>
      )}

      {/* Primary Action Buttons: CASH IS ALWAYS DEFAULT (one tap, ready for next customer) */}
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={handlePrimaryCashSave}
          disabled={isSaved || draft.items.length === 0}
          className={`w-full min-h-[60px] rounded-2xl font-bold text-lg flex items-center justify-center gap-2.5 transition active:scale-[0.99] ${
            isSaved
              ? "bg-bottle-soft text-bottle border border-bottle/30 cursor-default"
              : "bg-bottle hover:bg-bottle-hover text-white shadow-sm"
          }`}
        >
          <Check className="w-6 h-6" />
          <span>{isSaved ? t.saved : t.cashDoneBtn}</span>
        </button>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (isSaved) return;
              setShowOnlineSheet(true);
            }}
            disabled={isSaved || draft.items.length === 0 || calc.grandTotal <= 0}
            className="min-h-[54px] px-3 rounded-2xl bg-parchi border border-bottle text-bottle hover:bg-bottle-soft font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition"
          >
            <Smartphone className="w-5 h-5 shrink-0" />
            <span className="truncate">{t.onlinePayBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (isSaved) return;
              setKhataName(draft.customerName || "");
              setKhataPhone(matchedCustomer?.phone || "");
              setPartPayEnabled(Boolean(draft.cashPaidNow && draft.cashPaidNow > 0));
              setCashPaidNowInput(
                draft.cashPaidNow && draft.cashPaidNow > 0
                  ? String(draft.cashPaidNow)
                  : ""
              );
              setShowKhataSheet(true);
            }}
            disabled={isSaved || draft.items.length === 0}
            className="min-h-[54px] px-3 rounded-2xl bg-parchi border border-marigold text-marigold-ink hover:bg-marigold-soft font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition"
          >
            <BookOpen className="w-5 h-5 shrink-0" />
            <span className="truncate">{t.khataOptionalBtn}</span>
          </button>
        </div>

        <a
          href={whatsAppUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full min-h-[50px] px-3 rounded-2xl bg-[#1F6F43] hover:bg-[#185936] text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition text-center"
        >
          <MessageCircle className="w-5 h-5 shrink-0" />
          <span className="truncate">{t.shareWhatsApp}</span>
        </a>
      </div>

      {/* Real Online Payment QR Modal */}
      {showOnlineSheet && (
        <OnlinePaymentModal
          amount={calc.grandTotal}
          settings={settings}
          lang={lang}
          onConfirmReceived={() => {
            setShowOnlineSheet(false);
            const res = onSaveBill({
              paymentType: "online",
              customerName: draft.customerName || undefined,
            });
            if (res.alreadySaved) {
              setSaveNotice(t.alreadySaved);
            } else {
              setSaveNotice(t.savedToOnlineToast);
            }
          }}
          onOpenSettings={onOpenSettings}
          onClose={() => setShowOnlineSheet(false)}
        />
      )}

      {/* Add to Khata Modal Sheet */}
      {showKhataSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
          onClick={() => setShowKhataSheet(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.khataSheetTitle}
            className="w-full max-w-md bg-parchi rounded-t-3xl sm:rounded-3xl border border-rule p-5 space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-urdu-display text-2xl font-bold text-bottle">
                {t.khataSheetTitle}
              </h3>
              <button
                type="button"
                onClick={() => setShowKhataSheet(false)}
                aria-label={t.cancel}
                className="w-11 h-11 rounded-full flex items-center justify-center text-ink-muted hover:bg-cream"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-cream rounded-xl px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-ink-muted">
                {t.totalLabel}
              </span>
              <span className="font-digits text-2xl font-extrabold text-bottle">
                Rs {formatMoney(calc.grandTotal)}
              </span>
            </div>

            {customers.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-ink-muted">
                  {t.khataPickExisting}
                </p>
                <div className="flex flex-wrap gap-2">
                  {customers.slice(0, 12).map((cust) => (
                    <button
                      key={cust.id}
                      type="button"
                      onClick={() => {
                        setKhataName(cust.name);
                        setKhataPhone(cust.phone);
                      }}
                      className={`min-h-[48px] px-3.5 rounded-xl border flex items-center gap-2 text-sm font-bold transition ${
                        khataName.trim().toLowerCase() ===
                        cust.name.trim().toLowerCase()
                          ? "bg-bottle text-white border-bottle"
                          : "bg-parchi text-ink border-rule hover:border-bottle"
                      }`}
                    >
                      <span
                        className="w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: getAvatarColor(cust.colorIndex) }}
                      >
                        {getCustomerInitials(cust.name)}
                      </span>
                      <span>{cust.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleKhataSubmit} className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-ink-muted">
                  {t.khataOrNew}
                </span>
                <input
                  type="text"
                  required
                  value={khataName}
                  onChange={(e) => setKhataName(e.target.value)}
                  placeholder={t.customerNamePlaceholder}
                  className="w-full min-h-[56px] px-4 rounded-xl bg-cream border border-rule-strong text-base font-bold text-ink"
                />
              </label>

              <input
                type="tel"
                inputMode="tel"
                value={khataPhone}
                onChange={(e) => setKhataPhone(e.target.value)}
                placeholder={t.phonePlaceholder}
                className="w-full min-h-[52px] px-4 rounded-xl bg-cream border border-rule text-base font-digits text-ink"
              />

              {/* Part payment toggle ("300 de diye, baaki khate mein") */}
              <div className="bg-cream rounded-xl p-3 space-y-2.5 border border-rule">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-sm font-bold text-ink">
                    {t.partPayToggle}
                  </span>
                  <input
                    type="checkbox"
                    checked={partPayEnabled}
                    onChange={(e) => setPartPayEnabled(e.target.checked)}
                    className="w-5 h-5 accent-bottle"
                  />
                </label>

                {partPayEnabled && (
                  <div className="space-y-2 pt-1 border-t border-dashed border-rule">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-ink-muted">
                        {t.cashReceivedNowLabel}
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        max={calc.grandTotal}
                        value={cashPaidNowInput}
                        onChange={(e) => setCashPaidNowInput(e.target.value)}
                        placeholder="0"
                        className="w-full min-h-[50px] px-3.5 rounded-xl bg-parchi border border-rule-strong font-digits text-xl font-extrabold text-bottle"
                      />
                    </label>
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-ink-muted">
                        {t.remainingKhataLabel}
                      </span>
                      <span className="font-digits text-base text-marigold-ink">
                        Rs {formatMoney(remainingUdhaar)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={!khataName.trim()}
                className="w-full min-h-[58px] rounded-2xl bg-bottle hover:bg-bottle-hover text-white font-bold text-base disabled:opacity-40 transition"
              >
                {partPayEnabled && clampedCashNow > 0 && clampedCashNow < calc.grandTotal
                  ? t.confirmSplitSave
                  : t.confirmKhataSave}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
