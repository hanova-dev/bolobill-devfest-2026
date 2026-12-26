import { Banknote, TrendingUp, Users } from "lucide-react";
import type { Language, VisualAnswerCard } from "../types";
import {
  formatMoney,
  getAvatarColor,
  getCustomerInitials,
} from "../lib/billMath";
import { COPY } from "../lib/i18n";

interface MunshiAnswerCardProps {
  card: VisualAnswerCard;
  lang: Language;
}

export function MunshiAnswerCard({ card, lang }: MunshiAnswerCardProps) {
  const t = COPY[lang];

  if (card.kind === "balance") {
    return (
      <section className="animate-chip-in bg-parchi border border-bottle/30 rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-12 h-12 rounded-full text-white text-lg font-bold flex items-center justify-center shrink-0"
              style={{ backgroundColor: getAvatarColor(card.colorIndex) }}
            >
              {getCustomerInitials(card.name)}
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold text-ink truncate">
                {card.name}
              </div>
              {card.phone && (
                <div className="font-digits text-xs text-ink-muted truncate">
                  {card.phone}
                </div>
              )}
            </div>
          </div>

          <div className="text-end shrink-0">
            <div className="text-[11px] font-bold text-ink-muted">
              {card.balance > 0 ? t.balanceLabel : t.settledLabel}
            </div>
            <div
              className={`font-digits text-2xl font-extrabold leading-tight ${
                card.balance > 0 ? "text-marigold-ink" : "text-bottle"
              }`}
            >
              Rs {formatMoney(card.balance)}
            </div>
          </div>
        </div>

        {card.recent.length > 0 && (
          <div className="border-t border-dashed border-rule pt-2.5 space-y-1.5">
            {card.recent.map((tx, idx) => (
              <div
                key={`${tx.dateKey}_${idx}`}
                className="flex items-center justify-between text-xs"
              >
                <span className="text-ink-muted font-medium">
                  {tx.type === "payment" ? t.paymentEntry : t.billEntry}
                  <span className="font-digits mx-1.5">· {tx.dateKey}</span>
                </span>
                <span
                  className={`font-digits font-bold ${
                    tx.type === "payment" ? "text-bottle" : "text-marigold-ink"
                  }`}
                >
                  {tx.type === "payment" ? "−" : "+"} Rs {formatMoney(tx.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  if (card.kind === "top_debtors") {
    const maxBal = card.debtors.reduce(
      (max, d) => Math.max(max, d.balance),
      1
    );

    return (
      <section className="animate-chip-in bg-parchi border border-marigold/50 rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-dashed border-rule pb-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-marigold-ink">
            <Users className="w-4 h-4 shrink-0" />
            <span>{t.totalReceivable}</span>
          </div>
          <span className="font-digits text-xl font-extrabold text-marigold-ink">
            Rs {formatMoney(card.totalReceivable)}
          </span>
        </div>

        {card.debtors.length === 0 ? (
          <p className="text-sm text-ink-muted text-center py-2">
            {t.settledLabel}
          </p>
        ) : (
          <div className="space-y-2.5">
            {card.debtors.map((d) => {
              const pct = Math.max(8, Math.round((d.balance / maxBal) * 100));
              return (
                <div key={d.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-6 h-6 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: getAvatarColor(d.colorIndex) }}
                      >
                        {getCustomerInitials(d.name)}
                      </span>
                      <span className="font-bold text-ink truncate">
                        {d.name}
                      </span>
                    </div>
                    <span className="font-digits font-extrabold text-marigold-ink shrink-0">
                      Rs {formatMoney(d.balance)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-cream-deep overflow-hidden">
                    <div
                      className="h-full rounded-full bg-marigold transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  if (card.kind === "sales") {
    const periodLabel =
      card.period === "today"
        ? lang === "ur"
          ? "آج کی سیل"
          : "Today's sales"
        : card.period === "yesterday"
          ? lang === "ur"
            ? "کل کی سیل"
            : "Yesterday's sales"
          : lang === "ur"
            ? "7 دن کی سیل"
            : "Last 7 days";
    const cashPct =
      card.totalSales > 0
        ? Math.round((card.cashSales / card.totalSales) * 100)
        : 0;
    const onlinePct =
      card.totalSales > 0
        ? Math.round((card.onlineSales / card.totalSales) * 100)
        : 0;

    return (
      <section className="animate-chip-in bg-bottle text-white rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-white/85">
            <TrendingUp className="w-4 h-4 shrink-0" />
            <span>{periodLabel}</span>
          </div>
          <span className="font-digits text-xs font-bold text-white/85">
            {card.billCount} {lang === "ur" ? "بل" : card.billCount === 1 ? "bill" : "bills"}
          </span>
        </div>

        <div className="flex items-baseline gap-1.5">
          <span className="text-sm font-semibold text-white/90">{t.rs}</span>
          <span className="font-digits text-4xl font-extrabold leading-none">
            {formatMoney(card.totalSales)}
          </span>
        </div>

        {card.totalSales > 0 && (
          <div className="h-2 w-full rounded-full bg-marigold overflow-hidden flex">
            <div
              className="h-full bg-white transition-all duration-300"
              style={{ width: `${cashPct}%` }}
            />
            <div
              className="h-full bg-[#7ECBA1] transition-all duration-300"
              style={{ width: `${onlinePct}%` }}
            />
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/15 text-xs">
          <div className="min-w-0">
            <span className="block text-white/80 truncate">{t.cashSales}</span>
            <span className="font-digits text-sm font-extrabold">
              Rs {formatMoney(card.cashSales)}
            </span>
          </div>
          <div className="min-w-0">
            <span className="block text-white/80 truncate">{t.onlineSales}</span>
            <span className="font-digits text-sm font-extrabold text-[#B7EBD0]">
              Rs {formatMoney(card.onlineSales)}
            </span>
          </div>
          <div className="min-w-0">
            <span className="block text-white/80 truncate">{t.khataSales}</span>
            <span className="font-digits text-sm font-extrabold text-[#FCD9A0]">
              Rs {formatMoney(card.khataSales)}
            </span>
          </div>
        </div>
      </section>
    );
  }

  // Change due card
  const shortBy = Math.max(0, card.total - card.tendered);
  return (
    <section
      className={`animate-chip-in rounded-2xl p-4 border space-y-2.5 shadow-sm ${
        shortBy > 0
          ? "bg-amber-bg border-amber-border text-amber-ink"
          : "bg-parchi border-bottle/35 text-ink"
      }`}
    >
      <div className="flex items-center justify-between text-xs font-bold">
        <span className="flex items-center gap-1.5">
          <Banknote className="w-4 h-4 shrink-0" />
          <span>{t.cashNoteLabel}</span>
        </span>
        <span className="font-digits text-sm">
          Rs {formatMoney(card.tendered)} − Rs {formatMoney(card.total)}
        </span>
      </div>
      <div className="border-t border-dashed border-current/20 pt-2 flex items-baseline justify-between">
        <span className="text-sm font-bold">
          {shortBy > 0 ? t.shortByLabel : t.changeDueLabel}
        </span>
        <span
          className={`font-digits text-3xl font-extrabold leading-none ${
            shortBy > 0 ? "text-amber-ink" : "text-bottle"
          }`}
        >
          Rs {formatMoney(shortBy > 0 ? shortBy : card.changeDue)}
        </span>
      </div>
    </section>
  );
}
