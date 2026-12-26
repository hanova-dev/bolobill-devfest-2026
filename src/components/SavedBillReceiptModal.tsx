import { useMemo, useState } from "react";
import {
  Check,
  MessageCircle,
  Printer,
  Share2,
  Undo2,
  X,
} from "lucide-react";
import { RECEIPT_ORIGIN } from "../lib/runtime";
import type { AppSettings, Language, SavedBill } from "../types";
import { calculateBill, formatMoney, getLocalMeasureLabel } from "../lib/billMath";
import { COPY, formatWhatsAppBillUrl } from "../lib/i18n";
import { encodeBillToQrUrl } from "../lib/qrPayload";
import { QRCodeImage } from "./QRCodeImage";

interface SavedBillReceiptModalProps {
  bill: SavedBill;
  settings: AppSettings;
  lang: Language;
  customerPhone?: string;
  onUndo?: () => void;
  onDone: () => void;
}

export function SavedBillReceiptModal({
  bill,
  settings,
  lang,
  customerPhone,
  onUndo,
  onDone,
}: SavedBillReceiptModalProps) {
  const t = COPY[lang];
  const [notice, setNotice] = useState<string | null>(null);

  const calc = useMemo(() => calculateBill(bill.items), [bill.items]);
  const shopName =
    settings.shopNameUrdu || settings.shopNameEnglish || t.brand;

  const qr = useMemo(
    () => encodeBillToQrUrl(bill, settings, RECEIPT_ORIGIN),
    [bill, settings]
  );

  const waUrl = useMemo(
    () => formatWhatsAppBillUrl(bill, calc, shopName, customerPhone, qr.url),
    [bill, calc, shopName, customerPhone, qr.url]
  );

  async function handleShare() {
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${shopName} — Rs ${formatMoney(bill.grandTotal)}`,
          url: qr.url,
        });
        return;
      }
      await navigator.clipboard.writeText(qr.url);
      setNotice(t.copiedToast);
      window.setTimeout(() => setNotice(null), 2200);
    } catch {
      // Cancelled
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      onClick={onDone}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.billSavedTitle}
        className="w-full max-w-md bg-cream rounded-t-3xl sm:rounded-3xl border border-rule-strong max-h-[92dvh] overflow-y-auto p-4 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="no-print flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-bottle font-bold">
            <span className="w-8 h-8 rounded-full bg-bottle text-white flex items-center justify-center shrink-0">
              <Check className="w-5 h-5" />
            </span>
            <span className="text-lg">{t.billSavedTitle}</span>
          </div>
          <button
            type="button"
            onClick={onDone}
            aria-label={t.cancel}
            className="w-10 h-10 rounded-full flex items-center justify-center text-ink-muted hover:bg-cream-deep"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Printable 58mm thermal receipt block */}
        <article className="thermal-print-root bg-parchi border border-rule-strong rounded-2xl p-4 space-y-3 text-center">
          <div className="border-b border-dashed border-rule-strong pb-2">
            <div className="font-urdu-display text-xl font-bold text-bottle">
              {shopName}
            </div>
            {settings.shopPhone && (
              <div className="font-digits text-xs text-ink-muted">
                {settings.shopPhone}
              </div>
            )}
            <div className="font-digits text-xs text-ink-muted">
              {new Date(bill.createdAt).toLocaleString("en-PK", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </div>
          </div>

          {/* Item breakdown (compact, printed cleanly on 58mm) */}
          <div className="hidden print:block text-start divide-y divide-dashed divide-rule text-[11px]">
            {calc.lines.map((line) => (
              <div
                key={line.item.id}
                className="py-1 flex items-center justify-between gap-2"
              >
                <span>
                  {line.item.nameUrdu || line.item.nameEnglish} (
                  {getLocalMeasureLabel(
                    line.item.quantity,
                    line.item.unit,
                    lang,
                    line.item.localLabelUrdu,
                    line.item.localLabelEnglish
                  )})
                </span>
                <span className="font-digits">
                  {formatMoney(line.amount ?? 0)}
                </span>
              </div>
            ))}
          </div>

          {/* Amount Paid Summary */}
          <div>
            <div className="text-xs font-bold text-ink-muted">
              {t.totalLabel}
            </div>
            <div className="font-digits text-4xl font-extrabold text-bottle leading-tight">
              Rs {formatMoney(bill.grandTotal)}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-bold mt-1">
              {bill.cashReceived > 0 && (
                <span className="text-bottle">
                  {t.cashBadge}: Rs {formatMoney(bill.cashReceived)}
                </span>
              )}
              {bill.onlineReceived > 0 && (
                <span className="text-bottle">
                  {t.onlineBadge}: Rs {formatMoney(bill.onlineReceived)}
                </span>
              )}
              {bill.khataAmount > 0 && (
                <span className="text-marigold-ink">
                  {t.khataBadge}: Rs {formatMoney(bill.khataAmount)}
                </span>
              )}
              {bill.changeGiven ? (
                <span className="text-ink-muted">
                  · {t.changeDueLabel}: Rs {formatMoney(bill.changeGiven)}
                </span>
              ) : null}
            </div>
          </div>

          {/* Large scannable QR code (>=240px, quiet zone, level M) */}
          <div className="bg-white rounded-2xl p-2 inline-block border border-rule mx-auto">
            <QRCodeImage value={qr.url} size={240} alt={t.showQrBtn} />
          </div>

          <p className="text-xs text-ink-muted no-print leading-snug">
            {t.scanForReceipt}
          </p>
          {qr.shortened && (
            <p className="text-[11px] font-bold text-amber-ink bg-amber-bg border border-amber-border/50 rounded-lg px-2.5 py-1.5 no-print">
              {t.qrShortenedNote}
            </p>
          )}
          <p className="text-[10px] text-ink-muted border-t border-dashed border-rule pt-2">
            {t.notTaxInvoice}
          </p>
        </article>

        {notice && (
          <div className="no-print text-center text-xs font-bold text-bottle">
            {notice}
          </div>
        )}

        {/* Action buttons */}
        <div className="no-print grid grid-cols-3 gap-2">
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[50px] px-2 rounded-xl bg-[#1F6F43] text-white text-xs font-bold flex flex-col items-center justify-center gap-1"
          >
            <MessageCircle className="w-4 h-4" />
            <span className="truncate">{t.shareWhatsApp}</span>
          </a>
          <button
            type="button"
            onClick={() => void handleShare()}
            className="min-h-[50px] px-2 rounded-xl bg-parchi border border-rule-strong text-ink text-xs font-bold flex flex-col items-center justify-center gap-1"
          >
            <Share2 className="w-4 h-4" />
            <span className="truncate">{t.shareBtn}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[50px] px-2 rounded-xl bg-parchi border border-rule-strong text-ink text-xs font-bold flex flex-col items-center justify-center gap-1"
          >
            <Printer className="w-4 h-4" />
            <span className="truncate">{t.printBtn}</span>
          </button>
        </div>

        <div className="no-print flex items-center gap-2">
          {onUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="min-h-[54px] px-4 rounded-2xl bg-parchi border border-rule-strong text-ink font-bold text-sm inline-flex items-center gap-1.5 shrink-0"
            >
              <Undo2 className="w-4 h-4" />
              <span>{t.munshiUndo}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDone}
            className="flex-1 min-h-[54px] rounded-2xl bg-bottle hover:bg-bottle-hover text-white font-bold text-base active:scale-[0.99] transition"
          >
            {t.nextCustomer}
          </button>
        </div>
      </div>
    </div>
  );
}
