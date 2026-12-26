import { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ImagePlus,
  Loader2,
  X,
} from "lucide-react";
import type { Customer, Language, ScannedRegisterRow } from "../types";
import { formatMoney } from "../lib/billMath";
import { COPY } from "../lib/i18n";
import { attachRowId, resizeImageFileToBase64 } from "../lib/imageUtils";
import { findMatchingCustomers } from "../lib/catalogue";

interface RegisterScanViewProps {
  lang: Language;
  customers: Customer[];
  onClose: () => void;
  onConfirmImport: (rows: ScannedRegisterRow[]) => void;
}

type RawScanRow = {
  name: string;
  balance: number | null;
  phone: string;
  date: string;
  confidence: "high" | "medium" | "low";
  unclearReason: string;
  box: { ymin: number; xmin: number; ymax: number; xmax: number };
};

export function RegisterScanView({
  lang,
  customers,
  onClose,
  onConfirmImport,
}: RegisterScanViewProps) {
  const t = COPY[lang];
  const isRtl = lang === "ur";

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<"pick" | "scanning" | "review">("pick");
  const [imageDataUrl, setImageDataUrl] = useState<string>("");
  const [rows, setRows] = useState<ScannedRegisterRow[]>([]);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function hydrateRows(rawRows: RawScanRow[]): ScannedRegisterRow[] {
    return rawRows.map((r) => {
      const matches = findMatchingCustomers(customers, r.name, r.phone);
      const dup = matches.length === 1 ? matches[0] : null;
      const isUnclearAmount =
        r.confidence === "low" ||
        r.balance === null ||
        !Number.isFinite(r.balance) ||
        r.balance < 0;
      return {
        id: attachRowId(),
        name: r.name || "",
        balance: isUnclearAmount ? null : r.balance,
        phone: r.phone || "",
        date: r.date || "",
        confidence: isUnclearAmount ? "low" : r.confidence || "medium",
        unclearReason: r.unclearReason || "",
        box: r.box || { ymin: 100, xmin: 80, ymax: 200, xmax: 920 },
        include: true,
        duplicateId: dup?.id ?? null,
        duplicateName: dup?.name ?? null,
        duplicateBalance: dup?.balance ?? 0,
        mergeAction: dup ? null : "separate",
      };
    });
  }

  function revealRowsStaggered(hydrated: ScannedRegisterRow[]) {
    setRows([]);
    setStep("review");
    // Animate row boxes & cards flying in one by one
    hydrated.forEach((row, idx) => {
      window.setTimeout(() => {
        setRows((prev) => [...prev, row]);
      }, idx * 140);
    });
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    setErrorMsg(null);
    setStep("scanning");

    try {
      const resized = await resizeImageFileToBase64(file, 1280);
      setImageDataUrl(resized.dataUrl);

      const response = await fetch("/api/scan-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: resized.base64,
          mimeType: resized.mimeType,
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        rows?: RawScanRow[];
        error?: string;
        messageUrdu?: string;
        messageEnglish?: string;
      } | null;

      if (!response.ok || !data || !Array.isArray(data.rows)) {
        setStep("pick");
        setErrorMsg(
          lang === "ur"
            ? data?.messageUrdu || data?.error || "رجسٹر پڑھنے میں مسئلہ آیا۔ دوبارہ کوشش کریں۔"
            : data?.messageEnglish || data?.error || "Could not scan this page. Please try again."
        );
        return;
      }

      if (data.rows.length === 0) {
        setStep("pick");
        setErrorMsg(t.scanNoRows);
        return;
      }

      revealRowsStaggered(hydrateRows(data.rows));
    } catch {
      setStep("pick");
      setErrorMsg(
        lang === "ur"
          ? "تصویر پڑھنے یا انٹرنیٹ میں مسئلہ آیا۔ دوبارہ کوشش کریں۔"
          : "Could not read image or reach server. Please try again."
      );
    }
  }

  function updateRow(id: string, patch: Partial<ScannedRegisterRow>) {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  }

  const selectedRows = rows.filter((r) => r.include && r.name.trim().length > 0);
  const missingAmountCount = selectedRows.filter(
    (r) => r.balance === null
  ).length;
  const undecidedDuplicateCount = selectedRows.filter(
    (r) => Boolean(r.duplicateId) && r.mergeAction === null
  ).length;
  const importableRows = selectedRows.filter(
    (r) => r.balance !== null && (!r.duplicateId || r.mergeAction !== null)
  );
  const canImport =
    importableRows.length > 0 &&
    missingAmountCount === 0 &&
    undecidedDuplicateCount === 0;

  function handleImport() {
    if (!canImport) return;
    onConfirmImport(importableRows);
  }

  return (
    <div className="px-4 pt-3 pb-8 sm:px-5 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[46px] px-3 rounded-xl bg-parchi border border-rule text-ink font-bold text-sm inline-flex items-center gap-1.5 hover:bg-cream-deep transition"
        >
          {isRtl ? (
            <ArrowRight className="w-4 h-4" />
          ) : (
            <ArrowLeft className="w-4 h-4" />
          )}
          <span>{t.cancel}</span>
        </button>

        <h2 className="font-urdu-display text-xl font-bold text-bottle truncate">
          {t.scanCardTitle}
        </h2>

        <span className="w-10 shrink-0" />
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="bg-amber-bg border border-amber-border rounded-2xl px-4 py-3 flex items-start gap-2.5 text-sm font-bold text-amber-ink"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <span className="flex-1 leading-relaxed">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label={t.cancel}
            className="p-0.5 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Hidden file inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleFileSelected(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleFileSelected(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {/* Step 1: Pick photo */}
      {step === "pick" && (
        <div className="space-y-3">
          <div className="bg-parchi border border-rule-strong rounded-2xl p-5 text-center space-y-3">
            <div className="w-16 h-16 rounded-2xl bg-bottle-soft text-bottle flex items-center justify-center mx-auto">
              <Camera className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-ink">{t.scanCardTitle}</h3>
              <p className="text-sm text-ink-muted leading-relaxed max-w-[34ch] mx-auto">
                {t.scanCardSub}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[58px] px-3 rounded-2xl bg-bottle hover:bg-bottle-hover text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition"
              >
                <Camera className="w-5 h-5 shrink-0" />
                <span>{t.scanTakePhoto}</span>
              </button>
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="min-h-[58px] px-3 rounded-2xl bg-cream border border-rule-strong text-ink hover:bg-cream-deep font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition"
              >
                <ImagePlus className="w-5 h-5 shrink-0" />
                <span>{t.scanUploadPhoto}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 2 & 3: Photo preview with scanning laser OR bounding boxes */}
      {(step === "scanning" || step === "review") && imageDataUrl && (
        <div className="flex justify-center rounded-2xl overflow-hidden border border-rule-strong bg-cream-deep shadow-sm">
          {/* Shrink-wrap wrapper matches exact displayed image dimensions (no letterboxing drift) */}
          <div className="relative inline-block max-w-full leading-none">
            <img
              src={imageDataUrl}
              alt={t.scanCardTitle}
              className="block max-w-full max-h-[340px] w-auto h-auto"
            />

            {/* Laser sweep line while scanning */}
            {step === "scanning" && (
              <>
                <div
                  aria-hidden="true"
                  className="animate-scan-sweep absolute left-0 right-0 h-1 bg-marigold shadow-[0_0_16px_4px_rgba(217,130,43,0.75)]"
                />
                <div className="absolute inset-0 bg-bottle/25 flex flex-col items-center justify-center gap-2 text-white p-4 text-center">
                  <div className="bg-bottle/90 rounded-2xl px-5 py-3.5 flex items-center gap-3 shadow-lg">
                    <Loader2 className="w-6 h-6 animate-spin shrink-0" />
                    <div className="text-start">
                      <div className="text-sm font-bold">{t.scanScanning}</div>
                      <div className="text-xs text-white/80">
                        {t.scanScanningSub}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* Detected row bounding boxes overlaid strictly on the displayed photo area */}
            {step === "review" &&
              rows.map((row) => {
                const isUnclear =
                  row.confidence === "low" || row.balance === null;
                const isActive = activeRowId === row.id;
                const top = Math.max(0, Math.min(98, row.box.ymin / 10));
                const left = Math.max(0, Math.min(98, row.box.xmin / 10));
                const height = Math.max(
                  4,
                  Math.min(100 - top, (row.box.ymax - row.box.ymin) / 10)
                );
                const width = Math.max(
                  8,
                  Math.min(100 - left, (row.box.xmax - row.box.xmin) / 10)
                );

                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setActiveRowId(row.id)}
                    aria-label={row.name}
                    style={{
                      top: `${top}%`,
                      left: `${left}%`,
                      width: `${width}%`,
                      height: `${height}%`,
                    }}
                    className={`absolute border-2 rounded-md transition-all cursor-pointer ${
                      !row.include
                        ? "border-ink-muted/40 bg-black/5 opacity-45"
                        : isUnclear
                          ? "border-amber-border bg-amber-border/20"
                          : "border-bottle bg-bottle/12"
                    } ${isActive ? "ring-2 ring-white shadow-md z-10" : ""}`}
                  />
                );
              })}
          </div>
        </div>
      )}

      {/* Step 3: Flying-in editable review cards */}
      {step === "review" && (
        <div className="space-y-3">
          <div className="px-1 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-ink">
                {t.scanReviewTitle} ({selectedRows.length})
              </h3>
              <p className="text-xs text-ink-muted">{t.scanReviewSub}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setRows([]);
                setImageDataUrl("");
                setStep("pick");
              }}
              className="text-xs font-bold text-bottle underline underline-offset-2 shrink-0"
            >
              {t.retry}
            </button>
          </div>

          {missingAmountCount > 0 && (
            <div
              role="alert"
              className="bg-amber-bg border border-amber-border rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-amber-ink"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{t.scanCheckMissing}</span>
            </div>
          )}

          {undecidedDuplicateCount > 0 && (
            <div
              role="alert"
              className="bg-marigold-soft border border-marigold/60 rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-marigold-ink"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{t.scanChooseMergePrompt}</span>
            </div>
          )}

          <div className="space-y-2.5">
            {rows.map((row) => {
              const isUnclear =
                row.confidence === "low" || row.balance === null;
              const isActive = activeRowId === row.id;
              return (
                <div
                  key={row.id}
                  onFocus={() => setActiveRowId(row.id)}
                  onClick={() => setActiveRowId(row.id)}
                  className={`animate-print-line rounded-2xl border p-3.5 space-y-2.5 transition ${
                    !row.include
                      ? "bg-cream/60 border-rule opacity-60"
                      : isUnclear
                        ? "bg-amber-bg border-amber-border border-2"
                        : isActive
                          ? "bg-parchi border-bottle border-2"
                          : "bg-parchi border-rule-strong"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={row.include}
                      onChange={(e) =>
                        updateRow(row.id, { include: e.target.checked })
                      }
                      className="mt-3 w-5 h-5 accent-bottle shrink-0 cursor-pointer"
                    />
                    <div className="flex-1 min-w-0 grid grid-cols-12 gap-2">
                      <input
                        type="text"
                        value={row.name}
                        onChange={(e) =>
                          updateRow(row.id, { name: e.target.value })
                        }
                        placeholder={t.scanNamePlaceholder}
                        className="col-span-7 min-h-[46px] px-3 rounded-xl bg-cream border border-rule text-base font-bold text-ink"
                      />
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        value={row.balance ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const val = Number(raw);
                          updateRow(row.id, {
                            balance:
                              raw === "" || !Number.isFinite(val) || val < 0
                                ? null
                                : Math.round(val),
                          });
                        }}
                        placeholder={t.scanBalancePlaceholder}
                        className={`col-span-5 min-h-[46px] px-3 rounded-xl bg-cream text-base font-digits font-extrabold text-ink border ${
                          row.balance === null
                            ? "border-amber-border border-2 placeholder:text-amber-ink/70 placeholder:font-sans placeholder:text-xs"
                            : "border-rule"
                        }`}
                      />
                    </div>
                  </div>

                  {/* Unclear warning reason */}
                  {isUnclear && (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-ink px-7">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {row.unclearReason || t.scanUnclearHint}
                      </span>
                    </div>
                  )}

                  {/* Optional phone & date metadata */}
                  {(row.phone || row.date) && (
                    <div className="flex items-center gap-3 text-xs text-ink-muted font-digits px-7">
                      {row.phone && <span>{row.phone}</span>}
                      {row.date && <span>{row.date}</span>}
                    </div>
                  )}

                  {/* Duplicate customer prompt: Merge vs Keep separate (nothing preselected) */}
                  {row.duplicateId && row.include && (
                    <div
                      className={`mx-7 rounded-xl px-3 py-2 space-y-1.5 text-xs border ${
                        row.mergeAction === null
                          ? "bg-amber-bg border-amber-border border-2"
                          : "bg-marigold-soft/80 border-marigold/50"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-marigold-ink">
                          {t.scanDuplicateFound(
                            row.duplicateName || row.name,
                            formatMoney(row.duplicateBalance)
                          )}
                        </span>
                        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-parchi border border-marigold/40">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateRow(row.id, { mergeAction: "merge" });
                            }}
                            className={`min-h-[32px] px-2.5 rounded-md font-bold transition ${
                              row.mergeAction === "merge"
                                ? "bg-bottle text-white"
                                : "text-ink-muted hover:text-ink"
                            }`}
                          >
                            {t.scanMerge}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateRow(row.id, { mergeAction: "separate" });
                            }}
                            className={`min-h-[32px] px-2.5 rounded-md font-bold transition ${
                              row.mergeAction === "separate"
                                ? "bg-marigold text-white"
                                : "text-ink-muted hover:text-ink"
                            }`}
                          >
                            {t.scanSeparate}
                          </button>
                        </div>
                      </div>
                      {row.mergeAction === null && (
                        <div className="font-bold text-amber-ink">
                          {t.scanChooseMergePrompt}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!canImport}
            onClick={handleImport}
            className="w-full min-h-[60px] rounded-2xl bg-bottle hover:bg-bottle-hover text-white font-bold text-base flex items-center justify-center gap-2 shadow-sm disabled:opacity-40 active:scale-[0.99] transition"
          >
            <Check className="w-5 h-5 shrink-0" />
            <span>{t.scanImportAll(importableRows.length)}</span>
          </button>
        </div>
      )}
    </div>
  );
}
