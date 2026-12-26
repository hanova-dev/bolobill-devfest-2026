import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  BookOpen,
  Check,
  Mic,
  PenLine,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  Send,
  Smartphone,
  Square,
  TrendingUp,
  Undo2,
  X,
} from "lucide-react";
import type {
  ActionChip,
  AppErrorState,
  BillDraft,
  BillItem,
  Language,
  PendingConfirmation,
  Product,
  VisualAnswerCard,
  VoiceEngineState,
} from "../types";
import {
  calculateBill,
  formatMoney,
  formatRateFormula,
  getAvatarColor,
  getCustomerInitials,
  getUnitMeta,
} from "../lib/billMath";
import {
  QUICK_AMOUNT_PRESETS,
  QUICK_COUNT_PRESETS,
  QUICK_VOLUME_PRESETS,
  QUICK_WEIGHT_PRESETS,
} from "../lib/billHelpers";
import type { VoiceMismatchWarning } from "../lib/voiceActions";
import { COPY } from "../lib/i18n";

interface MunshiWorkspaceProps {
  lang: Language;
  voiceState: VoiceEngineState;
  micLevel: number;
  lowVolumeWarning: boolean;
  handsFree: boolean;
  userCaption: string;
  munshiCaption: string;
  draft: BillDraft | null;
  products: Product[];
  recentAddedIds: string[];
  actionChips: ActionChip[];
  answerCard: VisualAnswerCard | null;
  pendingConfirm: PendingConfirmation | null;
  warning: VoiceMismatchWarning | null;
  voiceParchiPulse: number;
  error: AppErrorState | null;
  canResend: boolean;
  canUndo: boolean;
  isOffline: boolean;
  onToggleHandsFree: () => void;
  onMicPress: () => void;
  onResendLastAudio: () => void;
  onConfirmYes: () => void;
  onConfirmNo: () => void;
  onDismissWarning: () => void;
  onDismissError: () => void;
  onUndoLast: () => void;
  onSendText: (text: string) => void;
  onQuickCashSave: () => void;
  onOpenOnlinePay: () => void;
  onOpenKhataPay: () => void;
  onOpenFullParchi: () => void;
  onOpenManualBill: () => void;
  onOpenBarcodeScanner: () => void;
  onQuickAddProduct: (
    product: Product,
    mode: { saleType: "qty"; qty: number; unit: string; localUr?: string | null; localEn?: string | null } | { saleType: "amount"; amount: number }
  ) => void;
  onUpdateCataloguePrice: (productId: string, newPrice: number, itemId: string) => void;
  onSaveItemToCatalogue: (item: BillItem) => void;
}

export function MunshiWorkspace({
  lang,
  voiceState,
  micLevel,
  lowVolumeWarning,
  handsFree,
  userCaption,
  munshiCaption,
  draft,
  products,
  recentAddedIds,
  actionChips,
  answerCard,
  pendingConfirm,
  warning,
  voiceParchiPulse,
  error,
  canResend,
  canUndo,
  isOffline,
  onToggleHandsFree,
  onMicPress,
  onResendLastAudio,
  onConfirmYes,
  onConfirmNo,
  onDismissWarning,
  onDismissError,
  onUndoLast,
  onSendText,
  onQuickCashSave,
  onOpenOnlinePay,
  onOpenKhataPay,
  onOpenFullParchi,
  onOpenManualBill,
  onOpenBarcodeScanner,
  onQuickAddProduct,
  onUpdateCataloguePrice,
  onSaveItemToCatalogue,
}: MunshiWorkspaceProps) {
  const t = COPY[lang];
  const [textInput, setTextInput] = useState("");
  const [selectedTile, setSelectedTile] = useState<Product | null>(null);
  const parchiRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!voiceParchiPulse) return;
    if (typeof window === "undefined" || window.innerWidth >= 1024) return;
    const timer = window.setTimeout(() => {
      parchiRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [voiceParchiPulse]);

  const isListening = voiceState === "calibrating" || voiceState === "listening";
  const isSending = voiceState === "sending";
  const calc = useMemo(
    () => (draft ? calculateBill(draft.items) : null),
    [draft]
  );

  // Top 8 most-sold products for instant tap billing
  const topTiles = useMemo(() => {
    if (products.length === 0) return [];
    return [...products]
      .sort((a, b) => b.soldCount - a.soldCount)
      .slice(0, 8);
  }, [products]);

  const statusLabel =
    voiceState === "calibrating"
      ? t.voiceCalibrating
      : voiceState === "listening"
        ? t.munshiListening
        : voiceState === "sending"
          ? t.voiceSending
          : voiceState === "speaking"
            ? t.munshiSpeaking
            : handsFree
              ? t.handsFreeOn
              : t.tapToSpeak;

  function submitText(e: React.FormEvent) {
    e.preventDefault();
    const clean = textInput.trim();
    if (!clean || isSending) return;
    setTextInput("");
    onSendText(clean);
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Stationary Single Mic Panel — button NEVER moves or bounces while recording */}
      <div className="bg-parchi border border-rule-strong rounded-3xl p-5 flex flex-col items-center gap-4 text-center">
        <div className="w-full flex items-center justify-between gap-2">
          <div className="text-start min-w-0">
            <div className="font-urdu-display text-lg font-bold text-ink leading-tight">
              {t.munshiTitle}
            </div>
            <div className="text-xs font-semibold text-ink-muted truncate">
              {statusLabel}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleHandsFree}
            aria-pressed={handsFree}
            className={`min-h-[38px] px-3 rounded-xl text-[11px] font-bold border transition-colors shrink-0 ${
              handsFree
                ? "bg-bottle text-white border-bottle"
                : "bg-cream text-ink-muted border-rule-strong"
            }`}
          >
            {t.handsFreeLabel}
          </button>
        </div>

        {/* Stationary mic button: exact fixed dimensions & position, zero transform/bounce */}
        <button
          type="button"
          onClick={onMicPress}
          disabled={isOffline && !isListening}
          aria-label={isListening ? t.tapToStop : t.tapToSpeak}
          className={`w-28 h-28 rounded-full flex items-center justify-center border-4 transition-colors disabled:opacity-45 ${
            isListening
              ? "bg-amber-ink text-white border-amber-soft"
              : isSending
                ? "bg-marigold text-white border-marigold-soft"
                : "bg-bottle text-white border-bottle-soft"
          }`}
        >
          {isListening ? (
            <Square className="w-10 h-10 fill-current" />
          ) : (
            <Mic className="w-12 h-12" />
          )}
        </button>

        {/* Real level meter bar (separate from stationary button) */}
        <div className="w-full max-w-[220px] space-y-1">
          <div className="h-2.5 w-full rounded-full bg-cream border border-rule overflow-hidden">
            <div
              className={`h-full transition-[width] duration-75 ${
                isListening ? "bg-bottle" : "bg-transparent"
              }`}
              style={{
                width: isListening
                  ? `${Math.max(4, Math.min(100, Math.round(micLevel * 100)))}%`
                  : "0%",
              }}
            />
          </div>
          {lowVolumeWarning && (
            <p className="text-[11px] font-bold text-amber-ink">
              {t.voiceLowVolume}
            </p>
          )}
        </div>

        {/* Plain example hints when idle and bill empty */}
        {!draft && !userCaption && !munshiCaption && !error && (
          <div className="w-full flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-ink-muted">
            {t.micHints.map((hint) => (
              <span key={hint}>{hint}</span>
            ))}
          </div>
        )}

        {/* Quick secondary actions: Barcode Scan + Manual Bill */}
        <div className="w-full grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={onOpenBarcodeScanner}
            className="min-h-[46px] px-3 rounded-xl bg-cream border border-rule-strong text-ink text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <ScanBarcode className="w-4 h-4 text-bottle" />
            <span>{t.scanBarcodeBtn}</span>
          </button>
          <button
            type="button"
            onClick={onOpenManualBill}
            className="min-h-[46px] px-3 rounded-xl bg-cream border border-rule-strong text-ink text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <PenLine className="w-4 h-4 text-bottle" />
            <span>{t.manualBillBtn}</span>
          </button>
        </div>

        {/* Compact text backup input */}
        <form onSubmit={submitText} className="w-full flex gap-2">
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder={t.munshiAskPlaceholder}
            className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl bg-cream border border-rule-strong text-sm text-ink placeholder:text-ink-muted/70"
          />
          <button
            type="submit"
            disabled={!textInput.trim() || isSending}
            aria-label={t.munshiSend}
            className="min-h-[44px] w-12 rounded-xl bg-bottle disabled:opacity-40 text-white flex items-center justify-center shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* Error + Resend ("دوبارہ بھیجیں") */}
      {error && (
        <div className="rounded-2xl bg-amber-soft border border-amber-ink/30 p-3.5 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 text-xs font-bold text-amber-ink">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{lang === "ur" ? error.messageUrdu : error.messageEnglish}</span>
            </div>
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Dismiss"
              className="text-amber-ink/80 p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {canResend && (
            <button
              type="button"
              onClick={onResendLastAudio}
              className="w-full min-h-[44px] rounded-xl bg-amber-ink text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{t.voiceResendBtn}</span>
            </button>
          )}
        </div>
      )}

      {/* Amber Warning for khata / payment amount mismatch */}
      {warning && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-soft border-2 border-amber-ink/50 p-4 space-y-1.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 text-sm font-bold text-amber-ink">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                {warning.heardText && (
                  <div className="text-xs font-semibold text-ink">
                    <span className="font-bold me-1">{t.heardLabel}</span>
                    <span>&ldquo;{warning.heardText}&rdquo;</span>
                  </div>
                )}
                <p className="leading-relaxed">
                  {lang === "ur" ? warning.messageUrdu : warning.messageEnglish}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismissWarning}
              aria-label="Dismiss"
              className="text-amber-ink/80 p-1 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Live captions & Haan / Nahi confirmation buttons */}
      {(userCaption || munshiCaption || pendingConfirm) && (
        <div className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-2.5">
          {userCaption && (
            <div className="text-xs text-ink-muted">
              <span className="font-bold me-1.5">{t.heardLabel}</span>
              <span className="text-ink font-medium">{userCaption}</span>
            </div>
          )}
          {munshiCaption && (
            <div className="text-sm font-bold text-bottle leading-relaxed">
              {munshiCaption}
            </div>
          )}
          {pendingConfirm && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={onConfirmYes}
                className="min-h-[50px] rounded-xl bg-bottle text-white font-bold text-base flex items-center justify-center gap-1.5"
              >
                <Check className="w-5 h-5" />
                <span>{t.yesBtn}</span>
              </button>
              <button
                type="button"
                onClick={onConfirmNo}
                className="min-h-[50px] rounded-xl bg-cream border-2 border-rule-strong text-ink font-bold text-base flex items-center justify-center gap-1.5"
              >
                <X className="w-5 h-5" />
                <span>{t.noBtn}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Action feedback + Undo */}
      {(actionChips.length > 0 || canUndo) && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            {actionChips.slice(-2).map((chip) => (
              <span
                key={chip.id}
                className={`text-xs font-bold ${
                  chip.tone === "amber"
                    ? "text-amber-ink"
                    : chip.tone === "marigold"
                      ? "text-marigold-ink"
                      : chip.tone === "neutral"
                        ? "text-ink-muted"
                        : "text-bottle"
                }`}
              >
                • {lang === "ur" ? chip.labelUrdu : chip.labelEnglish}
              </span>
            ))}
          </div>
          {canUndo && (
            <button
              type="button"
              onClick={onUndoLast}
              className="min-h-[36px] px-3 rounded-lg bg-cream border border-rule-strong text-xs font-bold text-ink flex items-center gap-1 shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{t.munshiUndo}</span>
            </button>
          )}
        </div>
      )}

      {/* Visual Answer Cards (Balance, Debtors, Sales, Change) */}
      {answerCard && (
        <div className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-2.5">
          {answerCard.kind === "change" && (
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-ink-muted">
                  {t.cashNoteLabel}: Rs {formatMoney(answerCard.tendered)} ·{" "}
                  {t.totalLabel}: Rs {formatMoney(answerCard.total)}
                </div>
                <div className="font-urdu-display text-lg font-bold text-ink">
                  {t.changeDueLabel}
                </div>
              </div>
              <div className="font-digits text-3xl font-extrabold text-bottle shrink-0">
                Rs {formatMoney(answerCard.changeDue)}
              </div>
            </div>
          )}

          {answerCard.kind === "balance" && (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-10 h-10 rounded-full text-white font-bold text-sm flex items-center justify-center shrink-0"
                  style={{ backgroundColor: getAvatarColor(answerCard.colorIndex) }}
                >
                  {getCustomerInitials(answerCard.name)}
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-ink truncate">{answerCard.name}</div>
                  <div className="text-xs text-ink-muted">
                    {answerCard.balance > 0 ? t.balanceLabel : t.settledLabel}
                  </div>
                </div>
              </div>
              <div className="font-digits text-2xl font-extrabold text-marigold-ink shrink-0">
                Rs {formatMoney(answerCard.balance)}
              </div>
            </div>
          )}

          {answerCard.kind === "top_debtors" && (
            <div className="space-y-2">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-bold text-ink-muted">{t.totalReceivable}</span>
                <span className="font-digits text-xl font-extrabold text-marigold-ink">
                  Rs {formatMoney(answerCard.totalReceivable)}
                </span>
              </div>
              <div className="divide-y divide-rule">
                {answerCard.debtors.map((d) => (
                  <div key={d.id} className="py-1.5 flex items-center justify-between text-sm">
                    <span className="font-semibold text-ink">{d.name}</span>
                    <span className="font-digits font-bold text-marigold-ink">
                      Rs {formatMoney(d.balance)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {answerCard.kind === "sales" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-ink-muted">
                  <TrendingUp className="w-4 h-4 text-bottle" />
                  <span>
                    {answerCard.period === "today"
                      ? t.tabToday
                      : answerCard.period === "yesterday"
                        ? lang === "ur" ? "کل" : "Yesterday"
                        : lang === "ur" ? "7 دن" : "Last 7 days"}
                  </span>
                </div>
                <span className="font-digits text-xl font-extrabold text-bottle">
                  Rs {formatMoney(answerCard.totalSales)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-xl bg-cream py-1.5">
                  <div className="text-ink-muted">{t.cashSales}</div>
                  <div className="font-digits font-bold text-ink">
                    {formatMoney(answerCard.cashSales)}
                  </div>
                </div>
                <div className="rounded-xl bg-cream py-1.5">
                  <div className="text-ink-muted">{t.onlineSales}</div>
                  <div className="font-digits font-bold text-ink">
                    {formatMoney(answerCard.onlineSales)}
                  </div>
                </div>
                <div className="rounded-xl bg-cream py-1.5">
                  <div className="text-ink-muted">{t.khataSales}</div>
                  <div className="font-digits font-bold text-marigold-ink">
                    {formatMoney(answerCard.khataSales)}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Live Paper Parchi */}
      {draft && calc && draft.items.length > 0 && (
        <div
          ref={parchiRef}
          className="scroll-mt-20 bg-parchi border border-rule-strong rounded-2xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-dashed border-rule-strong flex items-center justify-between gap-2">
            <div>
              <div className="font-urdu-display text-lg font-bold text-ink">
                {t.parchiTitle}
              </div>
              {draft.customerName && (
                <div className="text-xs font-semibold text-marigold-ink">
                  {draft.customerName} ({draft.isKhata ? t.khataBadge : t.cashBadge})
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenFullParchi}
              className="min-h-[38px] px-3 rounded-xl bg-cream border border-rule-strong text-xs font-bold text-bottle"
            >
              {t.editItem}
            </button>
          </div>

          <div className="divide-y divide-dashed divide-rule px-4">
            {calc.lines.map((line) => {
              const isNew = recentAddedIds.includes(line.item.id);
              const displayName =
                lang === "ur"
                  ? line.item.nameUrdu || line.item.nameEnglish
                  : line.item.nameEnglish || line.item.nameUrdu;
              return (
                <div
                  key={line.item.id}
                  className={`py-2.5 flex items-start justify-between gap-3 ${
                    isNew ? "parchi-line-pop" : ""
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-ink text-base leading-snug break-words">
                      {displayName}
                      {line.item.unclear && (
                        <span className="ms-2 text-[11px] font-bold text-amber-ink">
                          ({t.itemUnclearBadge})
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-ink-muted">
                      {formatRateFormula(line, lang)}
                    </div>

                    {/* One-tap permanent rate update when spoken rate differs from catalogue */}
                    {line.item.overrideRate &&
                      line.item.productId &&
                      line.item.ratePerUnit && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateCataloguePrice(
                              line.item.productId!,
                              line.item.ratePerUnit!,
                              line.item.id
                            )
                          }
                          className="mt-1 text-xs font-bold text-bottle underline underline-offset-2"
                        >
                          {t.updateRateForeverBtn}
                        </button>
                      )}

                    {/* One-tap save unknown item to My Items */}
                    {!line.item.productId &&
                      line.item.ratePerUnit &&
                      line.item.ratePerUnit > 0 && (
                        <button
                          type="button"
                          onClick={() => onSaveItemToCatalogue(line.item)}
                          className="mt-1 text-xs font-bold text-marigold-ink underline underline-offset-2"
                        >
                          {t.saveToItemsBtn}
                        </button>
                      )}
                  </div>

                  <div className="font-digits text-lg font-extrabold text-ink shrink-0">
                    {line.amount !== null ? (
                      `Rs ${formatMoney(line.amount)}`
                    ) : (
                      <button
                        type="button"
                        onClick={onOpenFullParchi}
                        className="text-xs font-bold text-amber-ink underline"
                      >
                        {t.missingRateBanner}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="px-4 py-3 border-t-2 border-bottle bg-cream/40 space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-bold text-ink-muted">
                {t.totalLabel}
              </span>
              <span className="font-digits text-3xl font-extrabold text-bottle">
                Rs {formatMoney(calc.grandTotal)}
              </span>
            </div>

            {calc.hasMissingRates && (
              <p className="text-xs font-bold text-amber-ink">
                {t.missingRateSummary(calc.missingRateCount)}
              </p>
            )}

            {/* Cash is DEFAULT primary action */}
            <button
              type="button"
              onClick={onQuickCashSave}
              disabled={calc.hasMissingRates}
              className="w-full min-h-[56px] rounded-2xl bg-bottle disabled:opacity-45 text-white font-bold text-lg flex items-center justify-center gap-2"
            >
              <Banknote className="w-5 h-5" />
              <span>{t.cashDoneBtn}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onOpenOnlinePay}
                disabled={calc.hasMissingRates}
                className="min-h-[46px] px-2 rounded-xl bg-parchi border border-rule-strong disabled:opacity-45 text-ink text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Smartphone className="w-4 h-4 text-bottle" />
                <span>{t.onlinePayBtn}</span>
              </button>
              <button
                type="button"
                onClick={onOpenKhataPay}
                disabled={calc.hasMissingRates}
                className="min-h-[46px] px-2 rounded-xl bg-parchi border border-rule-strong disabled:opacity-45 text-marigold-ink text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <BookOpen className="w-4 h-4" />
                <span>{t.khataOptionalBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Most-sold item quick tiles (tapping opens quick qty / quick rupee amount picker) */}
      {topTiles.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-bold text-ink-muted px-1">
            {t.quickTilesTitle}
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {topTiles.map((prod) => (
              <button
                key={prod.id}
                type="button"
                onClick={() => setSelectedTile(prod)}
                className="min-h-[64px] p-3 rounded-2xl bg-parchi border border-rule-strong text-start flex flex-col justify-between hover:border-bottle transition-colors"
              >
                <span className="font-bold text-sm text-ink truncate w-full">
                  {prod.nameUrdu}
                </span>
                <span className="font-digits text-xs font-bold text-bottle">
                  Rs {formatMoney(prod.pricePerUnit)} /{" "}
                  {lang === "ur"
                    ? getUnitMeta(prod.unit).labelUr
                    : getUnitMeta(prod.unit).shortEn}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Quick quantity / rupee amount sheet for tapped product tile */}
      {selectedTile && (
        <div
          className="fixed inset-0 z-50 bg-ink/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedTile(null)}
        >
          <div
            className="w-full sm:max-w-sm bg-parchi rounded-t-3xl sm:rounded-3xl p-5 space-y-4 border border-rule-strong"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-urdu-display text-xl font-bold text-ink">
                  {selectedTile.nameUrdu}
                </h3>
                <p className="font-digits text-xs font-bold text-bottle">
                  Rs {formatMoney(selectedTile.pricePerUnit)} /{" "}
                  {lang === "ur"
                    ? getUnitMeta(selectedTile.unit).labelUr
                    : getUnitMeta(selectedTile.unit).labelEn}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTile(null)}
                aria-label="Close"
                className="w-10 h-10 rounded-full bg-cream border border-rule flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Quantities */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-ink-muted">{t.qtyLabel}</div>
              <div className="grid grid-cols-2 gap-2">
                {selectedTile.unit === "kg" || selectedTile.unit === "g"
                  ? QUICK_WEIGHT_PRESETS.map((p) => (
                      <button
                        key={p.labelEn}
                        type="button"
                        onClick={() => {
                          onQuickAddProduct(selectedTile, {
                            saleType: "qty",
                            qty: p.qty,
                            unit: p.unit,
                            localUr: p.localUr,
                            localEn: p.localEn,
                          });
                          setSelectedTile(null);
                        }}
                        className="min-h-[48px] rounded-xl bg-bottle text-white font-bold text-sm"
                      >
                        {lang === "ur" ? p.labelUr : p.labelEn}
                      </button>
                    ))
                  : selectedTile.unit === "litre" || selectedTile.unit === "ml"
                    ? QUICK_VOLUME_PRESETS.map((p) => (
                        <button
                          key={p.labelEn}
                          type="button"
                          onClick={() => {
                            onQuickAddProduct(selectedTile, {
                              saleType: "qty",
                              qty: p.qty,
                              unit: p.unit,
                              localUr: p.localUr,
                              localEn: p.localEn,
                            });
                            setSelectedTile(null);
                          }}
                          className="min-h-[48px] rounded-xl bg-bottle text-white font-bold text-sm"
                        >
                          {lang === "ur" ? p.labelUr : p.labelEn}
                        </button>
                      ))
                    : QUICK_COUNT_PRESETS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            onQuickAddProduct(selectedTile, {
                              saleType: "qty",
                              qty: c,
                              unit: selectedTile.unit,
                            });
                            setSelectedTile(null);
                          }}
                          className="min-h-[48px] rounded-xl bg-bottle text-white font-digits font-bold text-base"
                        >
                          {c}
                        </button>
                      ))}
              </div>
            </div>

            {/* Quick Rupee Amounts (exact total, derived weight!) */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-ink-muted">
                {t.amountSaleLabel}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {QUICK_AMOUNT_PRESETS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      onQuickAddProduct(selectedTile, {
                        saleType: "amount",
                        amount: amt,
                      });
                      setSelectedTile(null);
                    }}
                    className="min-h-[46px] rounded-xl bg-cream border border-rule-strong font-digits font-bold text-sm text-ink hover:border-bottle"
                  >
                    {amt}
                  </button>
                ))}
              </div>
            </div>

            {draft && (
              <button
                type="button"
                onClick={() => setSelectedTile(null)}
                className="w-full min-h-[44px] rounded-xl bg-cream text-xs font-bold text-ink-muted flex items-center justify-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t.cancel}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
