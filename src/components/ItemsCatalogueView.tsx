import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Mic,
  Plus,
  RotateCcw,
  ScanBarcode,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type { Language, Product, ReviewProductDraft } from "../types";
import {
  SELLING_UNITS,
  formatMoney,
  getUnitMeta,
  normalizeUnitName,
} from "../lib/billMath";
import { createProductRecord, findMatchingProducts } from "../lib/catalogue";
import { COPY } from "../lib/i18n";
import { buildReviewDraftsFromVoice } from "../lib/voiceActions";
import { stopSpeaking, unlockSpeechAudio } from "../lib/audio";
import { resizeImageFileToBase64 } from "../lib/imageUtils";
import { sendVoiceTurn } from "../lib/voiceClient";
import { startVoiceTurnRecorder, type ActiveVoiceRecorder } from "../lib/voiceRecorder";
import { BarcodeScannerModal } from "./BarcodeScannerModal";
import { ProductReviewList } from "./ProductReviewList";

interface ItemsCatalogueViewProps {
  products: Product[];
  lang: Language;
  onAddProduct: (product: Product) => void;
  onSaveReviewBatch: (drafts: ReviewProductDraft[]) => number;
  onUpdatePrice: (productId: string, newPrice: number) => void;
  onDeleteProduct: (productId: string) => void;
  onToast: (msg: string) => void;
}

interface VoiceFeedbackState {
  kind: "error" | "info" | "success";
  text: string;
  transcript?: string;
  canResend?: boolean;
  targetContext?: "catalogue" | "rates";
}

export function ItemsCatalogueView({
  products,
  lang,
  onAddProduct,
  onSaveReviewBatch,
  onUpdatePrice,
  onDeleteProduct,
  onToast,
}: ItemsCatalogueViewProps) {
  const t = COPY[lang];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<ActiveVoiceRecorder | null>(null);
  const lastWavRef = useRef<string | null>(null);
  const reviewPanelRef = useRef<HTMLDivElement | null>(null);

  const [subView, setSubView] = useState<"all" | "rates">("all");
  const [search, setSearch] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [reviewDrafts, setReviewDrafts] = useState<ReviewProductDraft[]>([]);
  const [reviewTranscript, setReviewTranscript] = useState("");
  const [busyPhoto, setBusyPhoto] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceSending, setVoiceSending] = useState(false);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [voiceFeedback, setVoiceFeedback] = useState<VoiceFeedbackState | null>(null);

  // Manual form (stays open for next item!)
  const [nameUrdu, setNameUrdu] = useState("");
  const [alias, setAlias] = useState("");
  const [priceStr, setPriceStr] = useState("");
  const [unit, setUnit] = useState("kg");
  const [customUnit, setCustomUnit] = useState("");
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Scroll the Review List into view whenever new items arrive
  useEffect(() => {
    if (reviewDrafts.length > 0 && reviewPanelRef.current) {
      reviewPanelRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [reviewDrafts.length]);

  const filtered = search.trim()
    ? products.filter((p) => {
        const q = search.trim().toLowerCase();
        return (
          p.nameUrdu.toLowerCase().includes(q) ||
          p.alias.toLowerCase().includes(q) ||
          (p.barcode || "").includes(q)
        );
      })
    : products;

  const manualDup = nameUrdu.trim()
    ? findMatchingProducts(products, nameUrdu.trim())[0] ?? null
    : null;

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = nameUrdu.trim();
    const price = Number(priceStr);
    if (!cleanName || !Number.isFinite(price) || price <= 0) return;
    const effectiveUnit =
      unit === "__custom" && customUnit.trim()
        ? normalizeUnitName(customUnit.trim(), "piece")
        : normalizeUnitName(unit, "piece");

    const prod = createProductRecord({
      nameUrdu: cleanName,
      alias: alias.trim(),
      unit: effectiveUnit,
      pricePerUnit: price,
    });
    onAddProduct(prod);
    onToast(t.savedToItemsToast);
    // Keep form open for rapid next entry!
    setNameUrdu("");
    setAlias("");
    setPriceStr("");
    setCustomUnit("");
    nameInputRef.current?.focus();
  }

  async function processCatalogueVoice(
    wavBase64: string,
    targetContext: "catalogue" | "rates"
  ) {
    setVoiceSending(true);
    setVoiceFeedback(null);

    const resp = await sendVoiceTurn({
      wavBase64,
      context: targetContext,
      vocab: { products, customers: [] },
    });

    setVoiceSending(false);

    if (!resp.ok) {
      const msg = lang === "ur" ? resp.error.messageUrdu : resp.error.messageEnglish;
      setVoiceFeedback({
        kind: "error",
        text: msg,
        canResend: resp.canResend,
        targetContext,
      });
      onToast(msg);
      return;
    }

    lastWavRef.current = null;
    const heard = (resp.data.transcriptUrdu || "").trim();

    if (targetContext === "rates") {
      const updatedNames: string[] = [];
      const fallbackRaw: NonNullable<typeof resp.data.products> = [];

      if (resp.data.products && resp.data.products.length > 0) {
        fallbackRaw.push(...resp.data.products);
      }

      for (const act of resp.data.actions) {
        if (act.type === "update_rate" && act.targetName && act.ratePerUnit && act.ratePerUnit > 0) {
          const match = findMatchingProducts(products, act.targetName)[0];
          if (match) {
            onUpdatePrice(match.id, act.ratePerUnit);
            updatedNames.push(`${match.nameUrdu}: Rs ${formatMoney(act.ratePerUnit)}`);
          } else {
            fallbackRaw.push({
              nameUrdu: act.targetName,
              alias: "",
              unit: normalizeUnitName(act.unit || "kg", "kg"),
              pricePerUnit: act.ratePerUnit,
            });
          }
        } else if (act.type === "add_products" && act.products && act.products.length > 0) {
          for (const p of act.products) {
            if (!fallbackRaw.some((existing) => existing.nameUrdu === p.nameUrdu && existing.pricePerUnit === p.pricePerUnit)) {
              fallbackRaw.push(p);
            }
          }
        }
      }

      if (fallbackRaw.length > 0) {
        const drafts = buildReviewDraftsFromVoice(fallbackRaw, products);
        if (drafts.length > 0) {
          setReviewTranscript(heard);
          setReviewDrafts((prev) => [...prev, ...drafts]);
          setVoiceFeedback({
            kind: "success",
            text: t.reviewFoundBanner(drafts.length),
            transcript: heard,
          });
          return;
        }
      }

      if (updatedNames.length > 0) {
        const msg = updatedNames.join(" · ");
        setVoiceFeedback({
          kind: "success",
          text: msg,
          transcript: heard,
        });
        onToast(msg);
        return;
      }

      setVoiceFeedback({
        kind: "error",
        text: t.reviewNoItemsHeard,
        transcript: heard,
      });
      onToast(t.reviewNoItemsHeard);
      return;
    }

    // context === "catalogue": ALWAYS read top-level products array (falling back to actions)
    const rawProds =
      resp.data.products && resp.data.products.length > 0
        ? resp.data.products
        : resp.data.actions.flatMap((a) => a.products ?? []);

    const drafts = buildReviewDraftsFromVoice(rawProds, products);
    if (drafts.length > 0) {
      setReviewTranscript(heard);
      setReviewDrafts((prev) => [...prev, ...drafts]);
      setVoiceFeedback({
        kind: "success",
        text: t.reviewFoundBanner(drafts.length),
        transcript: heard,
      });
    } else {
      setVoiceFeedback({
        kind: "error",
        text: t.reviewNoItemsHeard,
        transcript: heard,
      });
      onToast(t.reviewNoItemsHeard);
    }
  }

  async function toggleVoiceAdd(targetContext: "catalogue" | "rates") {
    unlockSpeechAudio();
    stopSpeaking();
    if (voiceActive && recorderRef.current) {
      recorderRef.current.stop();
      return;
    }
    setVoiceFeedback(null);
    try {
      setVoiceActive(true);
      const rec = await startVoiceTurnRecorder({
        onLevel: setVoiceLevel,
        onComplete: async (result) => {
          recorderRef.current = null;
          setVoiceActive(false);
          setVoiceLevel(0);
          if (!result.hadSpeech) {
            setVoiceFeedback({
              kind: "info",
              text: t.reviewNoSpeechHeard,
            });
            onToast(t.reviewNoSpeechHeard);
            return;
          }
          lastWavRef.current = result.wavBase64;
          await processCatalogueVoice(result.wavBase64, targetContext);
        },
        onError: () => {
          recorderRef.current = null;
          setVoiceActive(false);
          setVoiceLevel(0);
          const msg =
            lang === "ur"
              ? "مائیک کی ریکارڈنگ میں مسئلہ آیا۔ دوبارہ کوشش کریں۔"
              : "Microphone error. Please try again.";
          setVoiceFeedback({ kind: "error", text: msg });
          onToast(msg);
        },
      });
      recorderRef.current = rec;
    } catch {
      setVoiceActive(false);
      const msg =
        lang === "ur"
          ? "مائیک کی اجازت نہیں ملی۔"
          : "Microphone permission denied.";
      setVoiceFeedback({ kind: "error", text: msg });
      onToast(msg);
    }
  }

  async function handleRatePhoto(file: File) {
    setBusyPhoto(true);
    setVoiceFeedback(null);
    try {
      const resized = await resizeImageFileToBase64(file, 1280);

      const res = await fetch("/api/scan-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "rates",
          imageBase64: resized.base64,
          mimeType: resized.mimeType,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        rows?: Array<{
          nameUrdu: string;
          alias?: string;
          unit: string;
          pricePerUnit: number | null;
          confidence: string;
          box?: { ymin: number; xmin: number; ymax: number; xmax: number };
        }>;
        messageUrdu?: string;
        messageEnglish?: string;
      } | null;

      if (!res.ok || !json?.rows || json.rows.length === 0) {
        const msg =
          (lang === "ur" ? json?.messageUrdu : json?.messageEnglish) ||
          (lang === "ur" ? "ریٹ لسٹ واضح نہیں پڑھی گئی۔" : "Could not read rate list.");
        setVoiceFeedback({ kind: "error", text: msg });
        onToast(msg);
        return;
      }

      const drafts = buildReviewDraftsFromVoice(
        json.rows.map((r) => ({
          nameUrdu: r.nameUrdu,
          alias: r.alias,
          unit: r.unit,
          pricePerUnit: r.pricePerUnit,
          unclear: r.confidence === "low" || r.pricePerUnit === null,
        })),
        products
      );
      setReviewTranscript("");
      setReviewDrafts((prev) => [...prev, ...drafts]);
      setVoiceFeedback({
        kind: "success",
        text: t.reviewFoundBanner(drafts.length),
      });
    } catch {
      const msg =
        lang === "ur"
          ? "تصویر اسکین کرنے میں مسئلہ آیا۔"
          : "Could not scan rate list photo.";
      setVoiceFeedback({ kind: "error", text: msg });
      onToast(msg);
    } finally {
      setBusyPhoto(false);
    }
  }

  return (
    <div className="space-y-4 pb-8">
      {/* Header row + sub-view switch */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-urdu-display text-2xl font-bold text-ink">
          {t.itemsTitle}
        </h2>
        <div className="inline-flex rounded-xl bg-cream border border-rule-strong p-0.5">
          <button
            type="button"
            onClick={() => setSubView("all")}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors ${
              subView === "all" ? "bg-bottle text-white" : "text-ink-muted"
            }`}
          >
            {t.allItemsTab}
          </button>
          <button
            type="button"
            onClick={() => setSubView("rates")}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors ${
              subView === "rates" ? "bg-bottle text-white" : "text-ink-muted"
            }`}
          >
            {t.todaysRatesTab}
          </button>
        </div>
      </div>

      {/* 4 ways to add */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => void toggleVoiceAdd(subView === "rates" ? "rates" : "catalogue")}
          disabled={voiceSending}
          className={`min-h-[54px] px-3 rounded-2xl border font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-65 ${
            voiceActive
              ? "bg-amber-ink text-white border-amber-ink"
              : "bg-bottle text-white border-bottle"
          }`}
        >
          {voiceActive ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
          <span>{voiceActive ? t.tapToStop : voiceSending ? t.voiceSending : t.addVoiceBulkBtn}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowScanner(true)}
          className="min-h-[54px] px-3 rounded-2xl bg-parchi border border-rule-strong text-ink font-bold text-xs flex items-center justify-center gap-2"
        >
          <ScanBarcode className="w-4 h-4 text-bottle" />
          <span>{t.addBarcodeBtn}</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={busyPhoto}
          className="min-h-[54px] px-3 rounded-2xl bg-parchi border border-rule-strong text-ink font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Camera className="w-4 h-4 text-bottle" />
          <span>{busyPhoto ? t.scanScanning : t.addRatePhotoBtn}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowManual((v) => !v)}
          className="min-h-[54px] px-3 rounded-2xl bg-parchi border border-rule-strong text-ink font-bold text-xs flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4 text-bottle" />
          <span>{t.addManualBtn}</span>
        </button>
      </div>

      {/* Live level bar when adding/updating by voice */}
      {voiceActive && (
        <div className="bg-parchi border border-rule-strong rounded-xl p-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-ink">
            <span>{subView === "rates" ? t.rateVoiceHint : t.listening}</span>
          </div>
          <div className="h-2 rounded-full bg-cream overflow-hidden">
            <div
              className="h-full bg-bottle transition-[width] duration-75"
              style={{ width: `${Math.max(4, Math.round(voiceLevel * 100))}%` }}
            />
          </div>
        </div>
      )}

      {/* Persistent visible feedback banner — NEVER end silently */}
      {voiceFeedback && reviewDrafts.length === 0 && (
        <div
          role={voiceFeedback.kind === "error" ? "alert" : "status"}
          className={`rounded-2xl border p-3.5 flex items-start gap-2.5 text-xs ${
            voiceFeedback.kind === "error"
              ? "bg-amber-soft/80 border-amber-ink/40 text-amber-ink"
              : voiceFeedback.kind === "success"
                ? "bg-bottle-soft border-bottle/30 text-bottle"
                : "bg-parchi border-rule-strong text-ink"
          }`}
        >
          {voiceFeedback.kind === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0 space-y-1.5">
            <p className="font-bold leading-snug">{voiceFeedback.text}</p>
            {voiceFeedback.transcript && (
              <p className="text-ink/80 leading-snug">
                <span className="font-bold me-1">{t.heardLabel}</span>
                {voiceFeedback.transcript}
              </p>
            )}
            {voiceFeedback.canResend && lastWavRef.current && (
              <button
                type="button"
                onClick={() => {
                  const wav = lastWavRef.current;
                  if (wav) {
                    void processCatalogueVoice(
                      wav,
                      voiceFeedback.targetContext || "catalogue"
                    );
                  }
                }}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-bottle text-white font-bold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t.voiceResendBtn}</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setVoiceFeedback(null)}
            aria-label={t.cancel}
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 opacity-70 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleRatePhoto(file);
          e.target.value = "";
        }}
      />

      {/* Shared Review List (bulk Voice add + Rate List Photo scan) */}
      {reviewDrafts.length > 0 && (
        <div ref={reviewPanelRef}>
          <ProductReviewList
            items={reviewDrafts}
            lang={lang}
            transcript={reviewTranscript}
            onChange={setReviewDrafts}
            onCancel={() => {
              setReviewDrafts([]);
              setReviewTranscript("");
              setVoiceFeedback(null);
            }}
            onConfirmSave={() => {
              const count = onSaveReviewBatch(reviewDrafts);
              if (count > 0) {
                const msg = t.reviewAllSavedToast(count);
                onToast(msg);
                setVoiceFeedback({ kind: "success", text: msg });
                setReviewDrafts([]);
                setReviewTranscript("");
              }
            }}
          />
        </div>
      )}

      {/* Manual form that stays open for rapid entry */}
      {showManual && (
        <form
          onSubmit={handleManualSubmit}
          className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-ink">{t.addManualBtn}</span>
            <span className="text-[11px] text-ink-muted">{t.manualStayOpenHint}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              ref={nameInputRef}
              type="text"
              value={nameUrdu}
              onChange={(e) => setNameUrdu(e.target.value)}
              placeholder={t.productNameUrLabel}
              className="w-full min-h-[46px] px-3 rounded-xl bg-cream border border-rule-strong text-sm font-bold text-ink"
            />
            <input
              type="text"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder={t.productAliasLabel}
              className="w-full min-h-[46px] px-3 rounded-xl bg-cream border border-rule text-sm text-ink"
            />
          </div>

          {manualDup && (
            <p className="text-xs font-bold text-marigold-ink">
              {t.duplicateWarn(manualDup.nameUrdu, formatMoney(manualDup.pricePerUnit))}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              inputMode="decimal"
              value={priceStr}
              onChange={(e) => setPriceStr(e.target.value)}
              placeholder={t.productPriceLabel}
              className="w-full min-h-[46px] px-3 rounded-xl bg-cream border border-rule-strong font-digits text-base font-bold text-ink"
            />
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="w-full min-h-[46px] px-3 rounded-xl bg-cream border border-rule-strong text-sm font-semibold text-ink"
            >
              {SELLING_UNITS.map((u) => (
                <option key={u} value={u}>
                  {lang === "ur" ? getUnitMeta(u).labelUr : getUnitMeta(u).labelEn}
                </option>
              ))}
              <option value="__custom">
                {lang === "ur" ? "دیگر یونٹ..." : "Custom unit..."}
              </option>
            </select>
          </div>

          {unit === "__custom" && (
            <input
              type="text"
              value={customUnit}
              onChange={(e) => setCustomUnit(e.target.value)}
              placeholder={t.customUnitPlaceholder}
              className="w-full min-h-[44px] px-3 rounded-xl bg-cream border border-rule-strong text-sm text-ink"
            />
          )}

          <button
            type="submit"
            disabled={!nameUrdu.trim() || !(Number(priceStr) > 0)}
            className="w-full min-h-[48px] rounded-xl bg-bottle disabled:opacity-45 text-white font-bold text-sm"
          >
            {t.addSaveNextBtn}
          </button>
        </form>
      )}

      {/* Search */}
      {products.length > 0 && (
        <div className="relative">
          <Search className="w-4 h-4 text-ink-muted absolute top-1/2 -translate-y-1/2 start-3.5" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.itemsSearchPlaceholder}
            className="w-full min-h-[46px] ps-10 pe-3 rounded-xl bg-parchi border border-rule-strong text-sm text-ink"
          />
        </div>
      )}

      {/* Empty state */}
      {products.length === 0 && reviewDrafts.length === 0 ? (
        <div className="bg-parchi border border-dashed border-rule-strong rounded-2xl p-8 text-center space-y-3">
          <p className="font-urdu-display text-lg font-bold text-ink">
            {t.itemsEmptyTitle}
          </p>
          <p className="text-sm text-ink-muted leading-relaxed">
            {t.itemsEmptySub}
          </p>
          <button
            type="button"
            onClick={() => setShowManual(true)}
            className="min-h-[48px] px-6 rounded-xl bg-bottle text-white font-bold text-sm"
          >
            {t.addManualBtn}
          </button>
        </div>
      ) : subView === "rates" ? (
        /* Today's Rates view: big price inputs for instant morning rate changes */
        <div className="bg-parchi border border-rule-strong rounded-2xl divide-y divide-rule">
          <div className="px-4 py-2.5 text-xs font-semibold text-ink-muted">
            {t.rateVoiceHint}
          </div>
          {filtered.map((p) => (
            <div
              key={p.id}
              className="px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="font-bold text-ink text-sm truncate">
                  {p.nameUrdu}
                </div>
                <div className="text-xs text-ink-muted truncate">
                  {p.alias ? `${p.alias} · ` : ""}
                  {lang === "ur" ? getUnitMeta(p.unit).labelUr : getUnitMeta(p.unit).labelEn}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-xs font-bold text-ink-muted">Rs</span>
                <input
                  type="number"
                  inputMode="decimal"
                  defaultValue={p.pricePerUnit}
                  key={`${p.id}_${p.pricePerUnit}`}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0 && Math.abs(v - p.pricePerUnit) > 0.001) {
                      onUpdatePrice(p.id, v);
                      onToast(`${p.nameUrdu}: Rs ${formatMoney(v)}`);
                    }
                  }}
                  className="w-24 min-h-[46px] px-2.5 rounded-xl bg-cream border border-rule-strong font-digits text-base font-extrabold text-bottle text-center"
                />
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* All Items list */
        <div className="bg-parchi border border-rule-strong rounded-2xl divide-y divide-rule">
          {filtered.map((p) => (
            <div
              key={p.id}
              className="px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="font-bold text-ink text-sm truncate">
                  {p.nameUrdu}
                </div>
                <div className="text-xs text-ink-muted truncate">
                  {p.alias ? `${p.alias} · ` : ""}
                  {p.barcode ? `${p.barcode}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="text-end">
                  <div className="font-digits text-base font-extrabold text-bottle">
                    Rs {formatMoney(p.pricePerUnit)}
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    / {lang === "ur" ? getUnitMeta(p.unit).labelUr : getUnitMeta(p.unit).labelEn}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteProduct(p.id)}
                  aria-label={t.deleteItem}
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-ink-muted hover:text-amber-ink"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showScanner && (
        <BarcodeScannerModal
          mode="catalogue"
          products={products}
          lang={lang}
          onClose={() => setShowScanner(false)}
          onProductSaved={(prod) => {
            onAddProduct(prod);
            onToast(t.savedToItemsToast);
          }}
        />
      )}
    </div>
  );
}
