import { useState } from "react";
import { AlertTriangle, Download, Printer, Share2 } from "lucide-react";
import type {
  Language,
  PublicBillReceipt,
  PublicKhataStatement,
} from "../types";
import { formatMoney } from "../lib/billMath";
import { COPY } from "../lib/i18n";

interface PublicReceiptViewProps {
  mode: "bill" | "khata";
  bill: PublicBillReceipt | null;
  khata: PublicKhataStatement | null;
  lang: Language;
  onGoHome: () => void;
}

/** Draw a clean downloadable PNG receipt on canvas (text-only safe rendering) */
function saveReceiptAsPng(
  title: string,
  subtitle: string,
  lines: Array<[string, string]>,
  totalLabel: string,
  totalValue: string,
  footerNote: string
) {
  const w = 640;
  const lineH = 44;
  const h = 280 + lines.length * lineH;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#FFFCF5";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#14452F";
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  ctx.fillStyle = "#14452F";
  ctx.font = "bold 36px 'Noto Naskh Arabic', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, w / 2, 74);

  ctx.fillStyle = "#5C5549";
  ctx.font = "20px 'Plus Jakarta Sans', sans-serif";
  ctx.fillText(subtitle, w / 2, 112);

  ctx.strokeStyle = "#C9BDAA";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(40, 134);
  ctx.lineTo(w - 40, 134);
  ctx.stroke();

  let y = 176;
  for (const [left, right] of lines) {
    ctx.fillStyle = "#1E1C17";
    ctx.font = "bold 22px 'Noto Naskh Arabic', sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(left.slice(0, 28), 44, y);
    ctx.font = "bold 22px 'Plus Jakarta Sans', sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(right, w - 44, y);
    y += lineH;
  }

  ctx.strokeStyle = "#14452F";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(40, y - 16);
  ctx.lineTo(w - 40, y - 16);
  ctx.stroke();

  ctx.fillStyle = "#14452F";
  ctx.font = "bold 30px 'Plus Jakarta Sans', sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(totalLabel, 44, y + 28);
  ctx.textAlign = "right";
  ctx.fillText(totalValue, w - 44, y + 28);

  ctx.fillStyle = "#5C5549";
  ctx.font = "16px 'Noto Naskh Arabic', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(footerNote, w / 2, h - 38);

  const link = document.createElement("a");
  link.download = "bolobill-receipt.png";
  link.href = canvas.toDataURL("image/png");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function PublicReceiptView({
  mode,
  bill,
  khata,
  lang,
  onGoHome,
}: PublicReceiptViewProps) {
  const effectiveLang: Language =
    mode === "bill" ? bill?.lang ?? lang : khata?.lang ?? lang;
  const dir = effectiveLang === "ur" ? "rtl" : "ltr";
  const t = COPY[effectiveLang];
  const [notice, setNotice] = useState<string | null>(null);

  async function handleShare() {
    const shareUrl = window.location.href;
    const title = mode === "bill" ? bill?.shopName || t.brand : khata?.shopName || t.brand;
    try {
      if (navigator.share) {
        await navigator.share({ title, url: shareUrl });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setNotice(t.copiedToast);
      window.setTimeout(() => setNotice(null), 2500);
    } catch {
      // User cancelled share dialog
    }
  }

  if ((mode === "bill" && !bill) || (mode === "khata" && !khata)) {
    return (
      <div className="min-h-dvh bg-cream text-ink flex items-center justify-center p-5">
        <div className="w-full max-w-sm bg-parchi border border-rule-strong rounded-2xl p-6 text-center space-y-4">
          <AlertTriangle className="w-10 h-10 text-amber-ink mx-auto" />
          <h1 className="font-urdu-display text-2xl font-bold text-ink">
            {t.invalidQrTitle}
          </h1>
          <p className="text-sm text-ink-muted leading-relaxed">
            {t.invalidQrSub}
          </p>
          <button
            type="button"
            onClick={onGoHome}
            className="w-full min-h-[52px] rounded-xl bg-bottle text-white font-bold text-sm"
          >
            {t.brand}
          </button>
        </div>
      </div>
    );
  }

  if (mode === "bill" && bill) {
    const dateLabel = new Date(bill.createdAt).toLocaleString("en-PK", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    const modeLabel =
      bill.paymentType === "online"
        ? t.onlineBadge
        : bill.paymentType === "khata"
          ? t.khataBadge
          : bill.paymentType === "split"
            ? t.splitBadge
            : t.cashBadge;

    return (
      <div
        dir={dir}
        className="min-h-dvh bg-cream text-ink p-4 flex flex-col items-center justify-start gap-4"
      >
        <article className="thermal-print-root w-full max-w-sm drop-shadow-[0_6px_16px_rgba(30,28,23,0.08)]">
          <div className="parchi-edge-top no-print" aria-hidden="true" />
          <div className="bg-parchi border-x border-rule-strong px-5 py-5 space-y-4">
            <div className="text-center border-b border-dashed border-rule-strong pb-3 space-y-1">
              <h1 className="font-urdu-display text-2xl font-bold text-bottle">
                {bill.shopName}
              </h1>
              {bill.shopPhone && (
                <p className="font-digits text-xs text-ink-muted">
                  {bill.shopPhone}
                </p>
              )}
              <p className="font-digits text-xs text-ink-muted">{dateLabel}</p>
              <div className="flex items-center justify-center gap-2 pt-1 text-xs font-bold">
                <span className="px-2 py-0.5 rounded bg-bottle-soft text-bottle">
                  {modeLabel}
                </span>
                {bill.customerName && (
                  <span className="text-ink">{bill.customerName}</span>
                )}
              </div>
            </div>

            {/* Text-only item list */}
            <div className="divide-y divide-dashed divide-rule">
              {bill.items.map((item, idx) => (
                <div
                  key={`${item.name}_${idx}`}
                  className="py-2 flex items-start justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-ink break-words">
                      {item.name}
                    </div>
                    {item.qty && (
                      <div className="text-xs text-ink-muted">
                        <bdi dir="ltr">{item.qty}</bdi>
                      </div>
                    )}
                  </div>
                  <div className="font-digits font-bold text-ink shrink-0">
                    Rs {formatMoney(item.amount)}
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t-2 border-bottle pt-3 space-y-1.5">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-bold text-ink-muted">
                  {t.totalLabel}
                </span>
                <span className="font-digits text-3xl font-extrabold text-bottle">
                  Rs {formatMoney(bill.total)}
                </span>
              </div>

              {bill.cashPaid > 0 && (
                <div className="flex justify-between text-xs font-semibold text-ink-muted">
                  <span>{t.cashSales}</span>
                  <span className="font-digits">
                    Rs {formatMoney(bill.cashPaid)}
                  </span>
                </div>
              )}
              {bill.onlinePaid > 0 && (
                <div className="flex justify-between text-xs font-semibold text-ink-muted">
                  <span>{t.onlineSales}</span>
                  <span className="font-digits">
                    Rs {formatMoney(bill.onlinePaid)}
                  </span>
                </div>
              )}
              {bill.changeGiven > 0 && (
                <div className="flex justify-between text-xs font-bold text-bottle">
                  <span>{t.changeDueLabel}</span>
                  <span className="font-digits">
                    Rs {formatMoney(bill.changeGiven)}
                  </span>
                </div>
              )}
              {bill.khataDue > 0 && (
                <div className="flex justify-between text-xs font-bold text-marigold-ink">
                  <span>{t.khataSales}</span>
                  <span className="font-digits">
                    Rs {formatMoney(bill.khataDue)}
                  </span>
                </div>
              )}
            </div>

            <p className="text-[11px] text-center text-ink-muted border-t border-dashed border-rule pt-3 leading-relaxed">
              {t.notTaxInvoice}
            </p>
          </div>
          <div className="parchi-edge-bottom no-print" aria-hidden="true" />
        </article>

        {notice && (
          <div className="no-print px-4 py-2 rounded-xl bg-bottle-soft text-bottle text-xs font-bold">
            {notice}
          </div>
        )}

        <div className="no-print w-full max-w-sm grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() =>
              saveReceiptAsPng(
                bill.shopName,
                `${dateLabel} · ${modeLabel}`,
                bill.items.map((it) => [
                  `${it.name}${it.qty ? ` (${it.qty})` : ""}`,
                  `Rs ${formatMoney(it.amount)}`,
                ]),
                t.totalLabel,
                `Rs ${formatMoney(bill.total)}`,
                t.notTaxInvoice
              )
            }
            className="min-h-[52px] px-2 rounded-xl bg-parchi border border-rule-strong text-ink font-bold text-xs flex flex-col items-center justify-center gap-1"
          >
            <Download className="w-4 h-4" />
            <span className="truncate">{t.saveImageBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            className="min-h-[52px] px-2 rounded-xl bg-bottle text-white font-bold text-xs flex flex-col items-center justify-center gap-1"
          >
            <Share2 className="w-4 h-4" />
            <span className="truncate">{t.shareBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[52px] px-2 rounded-xl bg-parchi border border-rule-strong text-ink font-bold text-xs flex flex-col items-center justify-center gap-1"
          >
            <Printer className="w-4 h-4" />
            <span className="truncate">{t.printBtn}</span>
          </button>
        </div>
      </div>
    );
  }

  // Khata Statement Mode (/k#...)
  const k = khata!;
  const asOfLabel = new Date(k.asOf).toLocaleString("en-PK", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div
      dir={dir}
      className="min-h-dvh bg-cream text-ink p-4 flex flex-col items-center justify-start gap-4"
    >
      <article className="thermal-print-root w-full max-w-sm bg-parchi border border-rule-strong rounded-2xl p-5 space-y-4">
        <div className="text-center border-b border-dashed border-rule-strong pb-3 space-y-1">
          <h1 className="font-urdu-display text-2xl font-bold text-bottle">
            {k.shopName}
          </h1>
          {k.shopPhone && (
            <p className="font-digits text-xs text-ink-muted">{k.shopPhone}</p>
          )}
          <p className="text-xs font-bold text-marigold-ink pt-1">
            {t.khataQrTitle}
          </p>
          <p className="font-digits text-[11px] text-ink-muted">{asOfLabel}</p>
        </div>

        <div className="flex items-center justify-between border-b border-rule pb-3">
          <div>
            <div className="text-xs text-ink-muted">{t.khataCustomerLabel}</div>
            <div className="text-lg font-bold text-ink">{k.customerName}</div>
          </div>
          <div className="text-end">
            <div className="text-xs text-ink-muted">
              {k.balance > 0 ? t.balanceLabel : t.settledLabel}
            </div>
            <div
              className={`font-digits text-3xl font-extrabold leading-none ${
                k.balance > 0 ? "text-marigold-ink" : "text-bottle"
              }`}
            >
              Rs {formatMoney(k.balance)}
            </div>
          </div>
        </div>

        {k.entries.length > 0 && (
          <div className="divide-y divide-dashed divide-rule">
            {k.entries.map((entry, idx) => (
              <div
                key={`${entry.dateKey}_${idx}`}
                className="py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-ink">
                    {entry.type === "payment" ? t.paymentEntry : t.billEntry}
                  </div>
                  <div className="text-ink-muted font-digits">
                    {entry.dateKey}
                    {entry.note ? ` · ${entry.note}` : ""}
                  </div>
                </div>
                <span
                  className={`font-digits font-extrabold shrink-0 ${
                    entry.type === "payment" ? "text-bottle" : "text-marigold-ink"
                  }`}
                >
                  {entry.type === "payment" ? "−" : "+"} Rs{" "}
                  {formatMoney(entry.amount)}
                </span>
              </div>
            ))}
          </div>
        )}

        <p className="text-[11px] text-center text-ink-muted border-t border-dashed border-rule pt-3">
          {t.notTaxInvoice}
        </p>
      </article>

      {notice && (
        <div className="no-print px-4 py-2 rounded-xl bg-bottle-soft text-bottle text-xs font-bold">
          {notice}
        </div>
      )}

      <div className="no-print w-full max-w-sm grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() =>
            saveReceiptAsPng(
              k.shopName,
              `${k.customerName} · ${asOfLabel}`,
              k.entries.map((e) => [
                `${e.type === "payment" ? "Payment" : "Bill"} (${e.dateKey})`,
                `${e.type === "payment" ? "-" : "+"} Rs ${formatMoney(e.amount)}`,
              ]),
              t.balanceLabel,
              `Rs ${formatMoney(k.balance)}`,
              t.notTaxInvoice
            )
          }
          className="min-h-[52px] px-2 rounded-xl bg-parchi border border-rule-strong text-ink font-bold text-xs flex flex-col items-center justify-center gap-1"
        >
          <Download className="w-4 h-4" />
          <span className="truncate">{t.saveImageBtn}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleShare()}
          className="min-h-[52px] px-2 rounded-xl bg-bottle text-white font-bold text-xs flex flex-col items-center justify-center gap-1"
        >
          <Share2 className="w-4 h-4" />
          <span className="truncate">{t.shareBtn}</span>
        </button>

        <button
          type="button"
          onClick={() => window.print()}
          className="min-h-[52px] px-2 rounded-xl bg-parchi border border-rule-strong text-ink font-bold text-xs flex flex-col items-center justify-center gap-1"
        >
          <Printer className="w-4 h-4" />
          <span className="truncate">{t.printBtn}</span>
        </button>
      </div>
    </div>
  );
}
