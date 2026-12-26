import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  MessageCircle,
  Mic,
  QrCode,
  ReceiptText,
  Trash2,
  Volume2,
} from "lucide-react";
import type {
  Customer,
  KhataTransaction,
  Language,
  SavedBill,
} from "../types";
import {
  calculateBill,
  formatMoney,
  formatRateFormula,
  getTodayDateKey,
} from "../lib/billMath";
import {
  COPY,
  formatWhatsAppBillUrl,
  getSpokenBillSummary,
  getSpokenBillSummaryHindi,
} from "../lib/i18n";
import { buildTodayCsv, triggerFileDownload } from "../lib/storage";
import { speakBillText, unlockSpeechAudio } from "../lib/audio";

interface TodayViewProps {
  lang: Language;
  shopNameUrdu: string;
  bills: SavedBill[];
  customers: Customer[];
  transactions: KhataTransaction[];
  onGoToBill: () => void;
  onOpenBillQr: (bill: SavedBill) => void;
  onDeleteBill: (billId: string) => void;
}

export function TodayView({
  lang,
  shopNameUrdu,
  bills,
  customers,
  transactions,
  onGoToBill,
  onOpenBillQr,
  onDeleteBill,
}: TodayViewProps) {
  const t = COPY[lang];
  const todayKey = getTodayDateKey();

  const [expandedBillId, setExpandedBillId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const todaysBills = useMemo(
    () =>
      bills
        .filter((b) => b.dateKey === todayKey)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [bills, todayKey]
  );

  const stats = useMemo(() => {
    let totalSales = 0;
    let cashSales = 0;
    let onlineSales = 0;
    let khataSales = 0;

    const itemMap = new Map<
      string,
      {
        nameUrdu: string;
        nameEnglish: string;
        emoji: string;
        revenue: number;
        count: number;
      }
    >();

    for (const bill of todaysBills) {
      totalSales += bill.grandTotal;
      cashSales += bill.cashReceived;
      onlineSales += bill.onlineReceived ?? 0;
      khataSales += bill.khataAmount;

      const amountByItem = new Map(
        bill.lineTotals.map((lt) => [lt.itemId, lt.amount])
      );

      for (const item of bill.items) {
        const key = (item.nameEnglish || item.nameUrdu).trim().toLowerCase();
        if (!key) continue;
        const prev = itemMap.get(key) ?? {
          nameUrdu: item.nameUrdu,
          nameEnglish: item.nameEnglish,
          emoji: item.emoji || "🛒",
          revenue: 0,
          count: 0,
        };
        prev.revenue += amountByItem.get(item.id) ?? 0;
        prev.count += 1;
        itemMap.set(key, prev);
      }
    }

    const collectedToday = transactions
      .filter((tx) => tx.type === "payment" && tx.dateKey === todayKey)
      .reduce((sum, tx) => sum + tx.amount, 0);

    const topItems = Array.from(itemMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    const cashPct = totalSales > 0 ? Math.round((cashSales / totalSales) * 100) : 0;
    const onlinePct =
      totalSales > 0 ? Math.round((onlineSales / totalSales) * 100) : 0;

    return {
      totalSales,
      cashSales,
      onlineSales,
      khataSales,
      billsCount: todaysBills.length,
      collectedToday,
      topItems,
      cashPct,
      onlinePct,
    };
  }, [todaysBills, transactions, todayKey]);

  const dateLabel = new Date().toLocaleDateString(
    lang === "ur" ? "en-PK" : "en-PK",
    {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    }
  );

  return (
    <div className="px-4 pt-4 pb-8 sm:px-5 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div>
          <h2 className="font-urdu-display text-2xl font-bold text-bottle leading-tight">
            {t.todayTitle}
          </h2>
          <span className="font-digits text-xs font-semibold text-ink-muted">
            {dateLabel}
          </span>
        </div>
        {todaysBills.length > 0 && (
          <button
            type="button"
            onClick={() =>
              triggerFileDownload(
                buildTodayCsv(bills, todayKey),
                `bolobill-today-${todayKey}.csv`,
                "text/csv;charset=utf-8"
              )
            }
            className="min-h-[40px] px-3 rounded-xl bg-parchi border border-rule text-xs font-bold text-ink-muted hover:text-bottle inline-flex items-center gap-1.5 shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span>{t.exportCsvBtn}</span>
          </button>
        )}
      </div>

      {/* Hero Total Sales */}
      <section className="bg-bottle text-white rounded-2xl p-5 space-y-4">
        <div>
          <p className="text-xs font-medium text-white/80">{t.todaySales}</p>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-base font-semibold text-white/90">
              {t.rs}
            </span>
            <span className="font-digits text-5xl font-extrabold leading-none">
              {formatMoney(stats.totalSales)}
            </span>
          </div>
        </div>

        {/* Clean 3-segment Cash / Online / Khata proportion bar */}
        {stats.totalSales > 0 && (
          <div className="h-2.5 w-full rounded-full bg-marigold overflow-hidden flex">
            <div
              className="h-full bg-white transition-all duration-300"
              style={{ width: `${stats.cashPct}%` }}
            />
            <div
              className="h-full bg-[#7ECBA1] transition-all duration-300"
              style={{ width: `${stats.onlinePct}%` }}
            />
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/15">
          <div className="min-w-0">
            <p className="text-xs text-white/80 truncate">{t.cashSales}</p>
            <p className="font-digits text-base font-bold mt-0.5">
              Rs {formatMoney(stats.cashSales)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-white/80 truncate">{t.onlineSales}</p>
            <p className="font-digits text-base font-bold mt-0.5 text-[#B7EBD0]">
              Rs {formatMoney(stats.onlineSales)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-white/80 truncate">{t.khataSales}</p>
            <p className="font-digits text-base font-bold mt-0.5 text-[#FCD9A0]">
              Rs {formatMoney(stats.khataSales)}
            </p>
          </div>
        </div>
      </section>

      {/* Secondary KPIs */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-parchi border border-rule rounded-2xl p-4">
          <p className="text-xs font-semibold text-ink-muted">{t.billsCount}</p>
          <p className="font-digits text-3xl font-extrabold text-ink mt-1">
            {stats.billsCount}
          </p>
        </div>
        <div className="bg-parchi border border-rule rounded-2xl p-4">
          <p className="text-xs font-semibold text-ink-muted">
            {t.collectedToday}
          </p>
          <p className="font-digits text-3xl font-extrabold text-bottle mt-1">
            {formatMoney(stats.collectedToday)}
          </p>
        </div>
      </div>

      {/* Empty state */}
      {todaysBills.length === 0 ? (
        <div className="bg-parchi border border-rule rounded-2xl p-8 text-center space-y-3">
          <ReceiptText className="w-10 h-10 text-ink-muted mx-auto stroke-[1.5]" />
          <h3 className="text-lg font-bold text-ink">{t.noBillsToday}</h3>
          <p className="text-sm text-ink-muted max-w-[30ch] mx-auto">
            {t.noBillsTodaySub}
          </p>
          <button
            type="button"
            onClick={onGoToBill}
            className="mt-1 min-h-[54px] px-6 rounded-xl bg-bottle hover:bg-bottle-hover text-white font-bold text-base inline-flex items-center gap-2 transition"
          >
            <Mic className="w-5 h-5" />
            <span>{t.goToBill}</span>
          </button>
        </div>
      ) : (
        <>
          {/* Top Items */}
          {stats.topItems.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-base font-bold text-ink px-1">
                {t.topItemsTitle}
              </h3>
              <div className="bg-parchi border border-rule rounded-2xl divide-y divide-rule">
                {stats.topItems.map((item, idx) => (
                  <div
                    key={`${item.nameEnglish}_${idx}`}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-digits text-sm font-bold text-ink-muted w-5">
                        {idx + 1}.
                      </span>
                      <span className="text-xl shrink-0" aria-hidden="true">
                        {item.emoji}
                      </span>
                      <div className="min-w-0">
                        <div className="text-base font-bold text-ink truncate">
                          {lang === "ur" ? item.nameUrdu : item.nameEnglish}
                        </div>
                        <div className="text-xs text-ink-muted font-digits">
                          {item.count} {lang === "ur" ? "بل" : item.count === 1 ? "bill" : "bills"}
                        </div>
                      </div>
                    </div>
                    <div className="font-digits text-base font-extrabold text-bottle whitespace-nowrap">
                      Rs {formatMoney(item.revenue)}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Today's Bills List */}
          <section className="space-y-2">
            <h3 className="text-base font-bold text-ink px-1">
              {t.todaysBillsTitle}
            </h3>
            <div className="space-y-2.5">
              {todaysBills.map((bill) => {
                const isExpanded = expandedBillId === bill.id;
                const calc = calculateBill(bill.items);
                const customer = bill.customerId
                  ? customers.find((c) => c.id === bill.customerId)
                  : undefined;
                const timeStr = new Date(bill.createdAt).toLocaleTimeString(
                  "en-PK",
                  { hour: "2-digit", minute: "2-digit" }
                );
                const waUrl = formatWhatsAppBillUrl(
                  bill,
                  calc,
                  shopNameUrdu,
                  customer?.phone
                );

                return (
                  <article
                    key={bill.id}
                    className="bg-parchi border border-rule rounded-2xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedBillId(isExpanded ? null : bill.id)
                      }
                      className="w-full min-h-[68px] px-4 py-3 flex items-center justify-between gap-3 text-start hover:bg-cream/50 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-base font-bold text-ink">
                          <span className="truncate">
                            {bill.paymentType === "khata" ||
                            bill.paymentType === "split"
                              ? bill.customerName || t.khataBadge
                              : bill.paymentType === "online"
                                ? bill.customerName || t.onlineBadge
                                : bill.customerName || t.cashBadge}
                          </span>
                          <span aria-hidden="true" className="text-ink-muted">
                            ·
                          </span>
                          <span
                            className={`text-xs font-bold whitespace-nowrap ${
                              bill.paymentType === "khata" ||
                              bill.paymentType === "split"
                                ? "text-marigold-ink"
                                : "text-bottle"
                            }`}
                          >
                            {bill.paymentType === "split"
                              ? t.splitBadge
                              : bill.paymentType === "online"
                                ? t.onlineBadge
                                : bill.paymentType === "khata"
                                  ? t.khataBadge
                                  : t.cashBadge}
                          </span>
                        </div>
                        <div className="text-xs text-ink-muted font-digits mt-0.5">
                          {timeStr} · {bill.items.length} {t.itemsWord}
                          {bill.paymentType === "split" && (
                            <span>
                              {" "}
                              {bill.cashReceived > 0
                                ? `· ${t.cashBadge} Rs ${formatMoney(bill.cashReceived)} `
                                : ""}
                              {bill.onlineReceived > 0
                                ? `· ${t.onlineBadge} Rs ${formatMoney(bill.onlineReceived)} `
                                : ""}
                              · {t.khataBadge} Rs {formatMoney(bill.khataAmount)}
                            </span>
                          )}
                          {bill.changeGiven ? (
                            <span>
                              {" "}
                              · {t.changeDueLabel} Rs{" "}
                              {formatMoney(bill.changeGiven)}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-digits text-xl font-extrabold text-ink">
                          Rs {formatMoney(bill.grandTotal)}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-5 h-5 text-ink-muted" />
                        ) : (
                          <ChevronDown className="w-5 h-5 text-ink-muted" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-dashed border-rule px-4 py-3 bg-cream/40 space-y-3">
                        <div className="divide-y divide-dashed divide-rule">
                          {calc.lines.map((line) => (
                            <div
                              key={line.item.id}
                              className="py-2 flex items-center justify-between gap-2 text-sm"
                            >
                              <div className="min-w-0">
                                <span className="font-bold text-ink">
                                  {line.item.emoji}{" "}
                                  {lang === "ur"
                                    ? line.item.nameUrdu
                                    : line.item.nameEnglish}
                                </span>
                                <span className="block text-xs text-ink-muted mt-0.5">
                                  {formatRateFormula(line, lang)}
                                </span>
                              </div>
                              <span className="font-digits font-bold text-ink shrink-0">
                                Rs {formatMoney(line.amount ?? 0)}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => onOpenBillQr(bill)}
                            className="flex-1 min-h-[48px] px-3 rounded-xl bg-bottle text-white text-sm font-bold flex items-center justify-center gap-1.5"
                          >
                            <QrCode className="w-4 h-4 shrink-0" />
                            <span>{t.showQrBtn}</span>
                          </button>
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[48px] px-3 rounded-xl bg-[#1F6F43] text-white text-sm font-bold flex items-center justify-center gap-1.5"
                          >
                            <MessageCircle className="w-4 h-4 shrink-0" />
                            <span>{t.shareWhatsApp}</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              unlockSpeechAudio();
                              void speakBillText(
                                getSpokenBillSummary(calc, lang),
                                lang,
                                { speechHindi: getSpokenBillSummaryHindi(calc, lang) }
                              );
                            }}
                            aria-label={t.sunein}
                            className="min-h-[48px] px-3 rounded-xl bg-parchi border border-rule-strong text-ink text-sm font-bold flex items-center gap-1.5"
                          >
                            <Volume2 className="w-4 h-4 shrink-0" />
                          </button>

                          {confirmDeleteId === bill.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteBill(bill.id);
                                setConfirmDeleteId(null);
                                setExpandedBillId(null);
                              }}
                              className="min-h-[48px] px-3 rounded-xl bg-danger text-white text-xs font-bold whitespace-nowrap"
                            >
                              {t.confirmDeleteBill}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(bill.id)}
                              aria-label={t.deleteBill}
                              className="min-h-[48px] min-w-[48px] rounded-xl bg-parchi border border-rule text-ink-muted hover:text-danger hover:border-danger/40 flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
