import { AlertTriangle, Check, Trash2 } from "lucide-react";
import type { Language, ReviewProductDraft } from "../types";
import { SELLING_UNITS, formatMoney, getUnitMeta } from "../lib/billMath";
import { COPY } from "../lib/i18n";

interface ProductReviewListProps {
  items: ReviewProductDraft[];
  lang: Language;
  transcript?: string;
  onChange: (next: ReviewProductDraft[]) => void;
  onConfirmSave: () => void;
  onCancel: () => void;
}

export function ProductReviewList({
  items,
  lang,
  transcript,
  onChange,
  onConfirmSave,
  onCancel,
}: ProductReviewListProps) {
  const t = COPY[lang];

  const updateRow = (id: string, patch: Partial<ReviewProductDraft>) => {
    onChange(items.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const removeRow = (id: string) => {
    onChange(items.filter((row) => row.id !== id));
  };

  const getRowStatus = (
    row: ReviewProductDraft
  ): "new" | "price_changed" | "unchanged" => {
    if (!row.duplicateId) return "new";
    if (
      row.pricePerUnit !== null &&
      row.pricePerUnit > 0 &&
      Math.abs(row.pricePerUnit - row.duplicatePrice) > 0.001
    ) {
      return "price_changed";
    }
    return "unchanged";
  };

  const newCount = items.filter((r) => getRowStatus(r) === "new").length;
  const changedCount = items.filter((r) => getRowStatus(r) === "price_changed").length;
  const sameCount = items.filter((r) => getRowStatus(r) === "unchanged").length;

  const readyRows = items.filter(
    (r) =>
      r.include &&
      r.nameUrdu.trim().length > 0 &&
      r.pricePerUnit !== null &&
      r.pricePerUnit > 0 &&
      (!r.duplicateId || r.dupAction !== null)
  );

  const missingPriceIncluded = items.some(
    (r) => r.include && (r.pricePerUnit === null || r.pricePerUnit <= 0)
  );
  const missingDupChoiceIncluded = items.some(
    (r) => r.include && Boolean(r.duplicateId && r.dupAction === null)
  );
  const unresolvedDuplicatesCount = items.filter(
    (r) => r.duplicateId && r.dupAction === null
  ).length;

  const summaryParts: string[] = [];
  if (newCount > 0) {
    summaryParts.push(
      lang === "ur" ? `${newCount} ${t.reviewNewBadge}` : `${newCount} new`
    );
  }
  if (changedCount > 0) {
    summaryParts.push(
      lang === "ur"
        ? `${changedCount} ${t.reviewPriceChangedBadge}`
        : `${changedCount} price changed`
    );
  }
  if (sameCount > 0) {
    summaryParts.push(
      lang === "ur"
        ? `${sameCount} ${t.reviewUnchangedBadge}`
        : `${sameCount} unchanged`
    );
  }

  return (
    <div className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <h3 className="font-urdu-display text-lg font-bold text-ink">
            {t.reviewProductsTitle}
          </h3>
          <p className="text-xs font-semibold text-ink-muted">
            {t.reviewFoundBanner(items.length)}
            {summaryParts.length > 0 ? ` · ${summaryParts.join(" · ")}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-bold text-ink-muted hover:text-ink min-h-[36px] px-2 shrink-0"
        >
          {t.cancel}
        </button>
      </div>

      {transcript && transcript.trim().length > 0 && (
        <div className="rounded-xl bg-cream border border-rule px-3 py-2 text-xs text-ink">
          <span className="font-bold text-ink-muted me-1.5">{t.heardLabel}</span>
          <span className="font-medium">{transcript}</span>
        </div>
      )}

      <div className="divide-y divide-rule">
        {items.map((row) => {
          const status = getRowStatus(row);
          const needsPrice = row.pricePerUnit === null || row.pricePerUnit <= 0;
          const needsDupChoice = Boolean(row.duplicateId && row.dupAction === null);

          return (
            <div key={row.id} className="py-3 space-y-2">
              <div className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={row.include}
                  onChange={(e) => updateRow(row.id, { include: e.target.checked })}
                  className="mt-2.5 w-5 h-5 accent-bottle shrink-0"
                />
                <div className="flex-1 min-w-0 space-y-2">
                  {/* Status badge row */}
                  <div className="flex flex-wrap items-center gap-2">
                    {status === "new" && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-bottle-soft text-bottle text-[11px] font-bold">
                        {t.reviewNewBadge}
                      </span>
                    )}
                    {status === "price_changed" && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-marigold-soft text-marigold-ink text-[11px] font-bold">
                        {t.reviewPriceChangedBadge}
                      </span>
                    )}
                    {status === "unchanged" && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-cream border border-rule text-ink-muted text-[11px] font-bold">
                        {t.reviewUnchangedBadge}
                      </span>
                    )}
                    {status === "price_changed" && row.pricePerUnit !== null && (
                      <span className="font-digits text-[11px] font-bold text-marigold-ink">
                        Rs {formatMoney(row.duplicatePrice)} → Rs {formatMoney(row.pricePerUnit)}
                      </span>
                    )}
                    {row.unclear && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-soft text-amber-ink text-[11px] font-bold">
                        {t.itemUnclearBadge}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={row.nameUrdu}
                      onChange={(e) => updateRow(row.id, { nameUrdu: e.target.value })}
                      placeholder={t.productNameUrLabel}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-cream border border-rule-strong text-sm font-bold text-ink"
                    />
                    <input
                      type="text"
                      value={row.alias}
                      onChange={(e) => updateRow(row.id, { alias: e.target.value })}
                      placeholder={t.productAliasLabel}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-cream border border-rule text-xs text-ink"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      value={row.pricePerUnit ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const num = raw === "" ? null : Number(raw);
                        updateRow(row.id, {
                          pricePerUnit:
                            num !== null && Number.isFinite(num) && num >= 0 ? num : null,
                          unclear: num === null || num <= 0,
                        });
                      }}
                      placeholder={t.productPriceLabel}
                      className={`w-full min-h-[42px] px-3 rounded-xl bg-cream border font-digits text-sm font-bold text-ink ${
                        needsPrice ? "border-amber-ink bg-amber-soft/50" : "border-rule-strong"
                      }`}
                    />
                    <select
                      value={SELLING_UNITS.includes(row.unit) ? row.unit : "__custom"}
                      onChange={(e) => {
                        if (e.target.value !== "__custom") {
                          updateRow(row.id, { unit: e.target.value });
                        }
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-cream border border-rule-strong text-sm font-semibold text-ink"
                    >
                      {SELLING_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {lang === "ur" ? getUnitMeta(u).labelUr : getUnitMeta(u).labelEn}
                        </option>
                      ))}
                      {!SELLING_UNITS.includes(row.unit) && (
                        <option value="__custom">{row.unit}</option>
                      )}
                    </select>
                  </div>

                  {row.duplicateId && row.duplicateName && (
                    <div className="rounded-xl bg-marigold-soft/70 border border-marigold/40 p-2.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-marigold-ink">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          {t.duplicateWarn(
                            row.duplicateName,
                            formatMoney(row.duplicatePrice)
                          )}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateRow(row.id, { dupAction: "replace", include: true })
                          }
                          className={`flex-1 min-h-[38px] rounded-lg text-xs font-bold border ${
                            row.dupAction === "replace"
                              ? "bg-bottle text-white border-bottle"
                              : "bg-parchi text-ink border-rule-strong"
                          }`}
                        >
                          {t.dupReplace}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateRow(row.id, { dupAction: "separate", include: true })
                          }
                          className={`flex-1 min-h-[38px] rounded-lg text-xs font-bold border ${
                            row.dupAction === "separate"
                              ? "bg-bottle text-white border-bottle"
                              : "bg-parchi text-ink border-rule-strong"
                          }`}
                        >
                          {t.dupSeparate}
                        </button>
                      </div>
                      {needsDupChoice && (
                        <p className="text-[11px] font-semibold text-amber-ink">
                          {lang === "ur"
                            ? "پہلے 'ریٹ بدلیں' یا 'الگ رکھیں' چنیں"
                            : "Choose 'Update rate' or 'Keep separate'"}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => removeRow(row.id)}
                  aria-label={t.deleteItem}
                  className="mt-1.5 w-9 h-9 rounded-lg flex items-center justify-center text-ink-muted hover:text-amber-ink shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {missingPriceIncluded && (
        <p className="text-xs font-bold text-amber-ink text-center">
          {t.reviewEmptyPriceHint}
        </p>
      )}
      {!missingPriceIncluded && (missingDupChoiceIncluded || (readyRows.length === 0 && unresolvedDuplicatesCount > 0)) && (
        <p className="text-xs font-bold text-marigold-ink text-center">
          {t.reviewChooseDupHint}
        </p>
      )}

      <button
        type="button"
        onClick={onConfirmSave}
        disabled={
          readyRows.length === 0 || missingPriceIncluded || missingDupChoiceIncluded
        }
        className="w-full min-h-[52px] rounded-xl bg-bottle disabled:opacity-45 text-white font-bold text-sm flex items-center justify-center gap-2"
      >
        <Check className="w-5 h-5" />
        <span>{t.reviewSaveAllBtn(readyRows.length)}</span>
      </button>
    </div>
  );
}
