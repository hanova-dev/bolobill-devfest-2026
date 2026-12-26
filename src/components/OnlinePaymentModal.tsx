import { useState } from "react";
import { Check, Copy, Settings, Smartphone, X } from "lucide-react";
import type { AppSettings, Language } from "../types";
import { formatMoney } from "../lib/billMath";
import { COPY } from "../lib/i18n";

interface OnlinePaymentModalProps {
  amount: number;
  settings: AppSettings;
  lang: Language;
  onConfirmReceived: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export function OnlinePaymentModal({
  amount,
  settings,
  lang,
  onConfirmReceived,
  onOpenSettings,
  onClose,
}: OnlinePaymentModalProps) {
  const t = COPY[lang];
  const [copied, setCopied] = useState(false);

  const hasQr = Boolean(settings.paymentQrDataUrl);
  const hasAccount = Boolean(
    settings.paymentAccountNumber.trim() || settings.paymentAccountTitle.trim()
  );

  async function handleCopyNumber() {
    if (!settings.paymentAccountNumber) return;
    try {
      await navigator.clipboard.writeText(settings.paymentAccountNumber);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.onlinePayTitle}
        className="w-full max-w-md bg-parchi rounded-t-3xl sm:rounded-3xl border border-rule-strong p-5 space-y-4 max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-bottle font-bold">
            <Smartphone className="w-5 h-5" />
            <h3 className="font-urdu-display text-2xl">{t.onlinePayTitle}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="w-10 h-10 rounded-full flex items-center justify-center text-ink-muted hover:bg-cream"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Exact Amount to Pay */}
        <div className="bg-bottle text-white rounded-2xl p-4 text-center">
          <p className="text-xs font-bold text-white/80">
            {t.onlinePayAmountLabel}
          </p>
          <p className="font-digits text-4xl font-extrabold leading-tight mt-0.5">
            Rs {formatMoney(amount)}
          </p>
        </div>

        {!hasQr && !hasAccount ? (
          <div className="bg-amber-bg border border-amber-border rounded-2xl p-4 text-center space-y-3">
            <p className="text-sm font-bold text-amber-ink leading-relaxed">
              {t.onlinePayNotSetup}
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="w-full min-h-[52px] rounded-xl bg-bottle text-white font-bold text-sm inline-flex items-center justify-center gap-2"
            >
              <Settings className="w-4 h-4" />
              <span>{t.openSettingsBtn}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Real uploaded QR image — NEVER invented or generated */}
            {hasQr && settings.paymentQrDataUrl && (
              <div className="bg-white border border-rule-strong rounded-2xl p-3">
                <img
                  src={settings.paymentQrDataUrl}
                  alt={t.onlinePayTitle}
                  className="w-full max-w-[280px] max-h-[300px] object-contain mx-auto rounded-lg"
                />
              </div>
            )}

            {hasAccount && (
              <div className="bg-cream border border-rule rounded-2xl p-3.5 space-y-1.5">
                {settings.paymentAccountProvider && (
                  <p className="text-xs font-bold text-bottle">
                    {settings.paymentAccountProvider}
                  </p>
                )}
                {settings.paymentAccountTitle && (
                  <p className="text-sm font-bold text-ink">
                    {settings.paymentAccountTitle}
                  </p>
                )}
                {settings.paymentAccountNumber && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="font-digits text-lg font-extrabold text-ink truncate">
                      {settings.paymentAccountNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyNumber()}
                      className="min-h-[36px] px-3 rounded-lg bg-parchi border border-rule-strong text-xs font-bold text-bottle inline-flex items-center gap-1 shrink-0"
                    >
                      {copied ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copied ? t.saved : t.copyBtn}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <p className="text-xs text-center text-amber-ink font-semibold leading-relaxed bg-amber-bg border border-amber-border/50 rounded-xl px-3 py-2">
              {t.onlinePayManualNote}
            </p>

            <button
              type="button"
              onClick={onConfirmReceived}
              className="w-full min-h-[58px] rounded-2xl bg-bottle hover:bg-bottle-hover text-white font-bold text-base flex items-center justify-center gap-2 active:scale-[0.99] transition"
            >
              <Check className="w-5 h-5" />
              <span>{t.onlinePayConfirmBtn}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
