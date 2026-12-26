import { useRef, useState } from "react";
import { Check, ImagePlus, PackagePlus, Store, Trash2 } from "lucide-react";
import type { AppSettings, Language } from "../types";
import { COPY } from "../lib/i18n";
import { resizeImageFileToBase64 } from "../lib/imageUtils";

interface SetupWizardProps {
  initialSettings: AppSettings;
  onComplete: (patch: Partial<AppSettings>, goToItems?: boolean) => void;
  onSkip: () => void;
  onToggleLanguage: () => void;
}

export function SetupWizard({
  initialSettings,
  onComplete,
  onSkip,
  onToggleLanguage,
}: SetupWizardProps) {
  const lang: Language = initialSettings.language;
  const t = COPY[lang];
  const isRtl = lang === "ur";

  const qrInputRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [savedPatch, setSavedPatch] = useState<Partial<AppSettings> | null>(null);

  const [shopName, setShopName] = useState(
    lang === "ur"
      ? initialSettings.shopNameUrdu || initialSettings.shopNameEnglish
      : initialSettings.shopNameEnglish || initialSettings.shopNameUrdu
  );
  const [shopPhone, setShopPhone] = useState(initialSettings.shopPhone);
  const [paymentQrDataUrl, setPaymentQrDataUrl] = useState<string | null>(
    initialSettings.paymentQrDataUrl
  );
  const [provider, setProvider] = useState(initialSettings.paymentAccountProvider);
  const [accountTitle, setAccountTitle] = useState(initialSettings.paymentAccountTitle);
  const [accountNumber, setAccountNumber] = useState(
    initialSettings.paymentAccountNumber
  );
  const [qrError, setQrError] = useState<string | null>(null);

  async function handleQrUpload(file: File | undefined) {
    if (!file) return;
    setQrError(null);
    try {
      const resized = await resizeImageFileToBase64(file, 900, 0.85);
      setPaymentQrDataUrl(resized.dataUrl);
    } catch {
      setQrError(
        lang === "ur"
          ? "تصویر لوڈ نہیں ہوئی۔ کوئی اور QR تصویر چنیں۔"
          : "Could not load image. Please choose another QR photo."
      );
    }
  }

  function handleNextStep() {
    const cleanName = shopName.trim();
    setSavedPatch({
      shopNameUrdu: cleanName,
      shopNameEnglish: cleanName,
      shopPhone: shopPhone.trim(),
      paymentQrDataUrl,
      paymentAccountProvider: provider.trim(),
      paymentAccountTitle: accountTitle.trim(),
      paymentAccountNumber: accountNumber.trim(),
      setupDone: true,
    });
    setStep(2);
  }

  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      className="min-h-screen w-full bg-cream text-ink flex flex-col justify-between overflow-x-clip"
    >
      <header className="w-full max-w-md mx-auto px-4 pt-4 pb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-urdu-display text-2xl font-bold text-bottle leading-tight">
            {t.brand}
          </div>
          <div className="text-xs font-bold text-ink-muted">{t.tagline}</div>
        </div>
        <button
          type="button"
          onClick={onToggleLanguage}
          className="min-h-[42px] px-3.5 rounded-xl bg-parchi border border-rule-strong text-bottle text-sm font-bold hover:bg-cream-deep transition shrink-0"
        >
          {t.langToggle}
        </button>
      </header>

      <main className="w-full max-w-md mx-auto px-4 py-4 flex-1 flex flex-col justify-center gap-4">
        {step === 1 ? (
          <>
            <div className="bg-parchi border border-rule-strong rounded-3xl p-5 shadow-sm space-y-5">
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 rounded-2xl bg-bottle-soft text-bottle flex items-center justify-center shrink-0">
                  <Store className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <h1 className="font-urdu-display text-xl font-bold text-ink leading-snug">
                    {t.setupTitle}
                  </h1>
                  <p className="text-xs text-ink-muted leading-relaxed mt-0.5">
                    {t.setupSub}
                  </p>
                </div>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="setup-shop-name"
                    className="block text-sm font-bold text-ink mb-1.5"
                  >
                    {t.setupShopName}
                  </label>
                  <input
                    id="setup-shop-name"
                    type="text"
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder={t.setupShopNamePlaceholder}
                    className="w-full min-h-[54px] px-4 rounded-2xl bg-cream border border-rule-strong text-base font-bold text-ink focus:outline-none focus:border-bottle"
                  />
                </div>

                <div>
                  <label
                    htmlFor="setup-shop-phone"
                    className="block text-sm font-bold text-ink mb-1.5"
                  >
                    {t.setupShopPhone}
                  </label>
                  <input
                    id="setup-shop-phone"
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    value={shopPhone}
                    onChange={(e) => setShopPhone(e.target.value)}
                    placeholder={t.phoneExamplePlaceholder}
                    className="w-full min-h-[52px] px-4 rounded-2xl bg-cream border border-rule-strong font-digits text-base font-bold text-ink text-start focus:outline-none focus:border-bottle"
                  />
                </div>

                <div className="border-t border-dashed border-rule pt-4 space-y-3">
                  <div className="text-sm font-bold text-ink">{t.setupPaymentQr}</div>

                  <input
                    ref={qrInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleQrUpload(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />

                  {paymentQrDataUrl ? (
                    <div className="flex items-center gap-3 p-3 rounded-2xl bg-cream border border-bottle/30">
                      <img
                        src={paymentQrDataUrl}
                        alt={t.setupPaymentQr}
                        className="w-16 h-16 rounded-xl object-contain bg-white border border-rule shrink-0"
                      />
                      <div className="flex-1 min-w-0 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => qrInputRef.current?.click()}
                          className="min-h-[40px] px-3 rounded-xl bg-parchi border border-rule-strong text-xs font-bold text-ink"
                        >
                          {t.setupUploadQr}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentQrDataUrl(null)}
                          className="min-h-[40px] px-3 rounded-xl bg-cream border border-rule text-xs font-bold text-danger inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t.removeQrBtn}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => qrInputRef.current?.click()}
                      className="w-full min-h-[54px] px-3 rounded-2xl bg-cream border-2 border-dashed border-rule-strong hover:border-bottle text-ink font-bold text-sm flex items-center justify-center gap-2 transition"
                    >
                      <ImagePlus className="w-5 h-5 text-bottle shrink-0" />
                      <span>{t.setupUploadQr}</span>
                    </button>
                  )}

                  {qrError && (
                    <p className="text-xs font-bold text-danger">{qrError}</p>
                  )}

                  <div className="grid grid-cols-1 gap-2">
                    <input
                      type="text"
                      value={provider}
                      onChange={(e) => setProvider(e.target.value)}
                      placeholder={t.providerLabel}
                      className="w-full min-h-[48px] px-3.5 rounded-xl bg-cream border border-rule text-sm font-medium text-ink"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={accountTitle}
                        onChange={(e) => setAccountTitle(e.target.value)}
                        placeholder={t.accountTitleLabel}
                        className="w-full min-w-0 min-h-[48px] px-3.5 rounded-xl bg-cream border border-rule text-sm font-medium text-ink"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value)}
                        placeholder={t.accountNumberLabel}
                        className="w-full min-w-0 min-h-[48px] px-3.5 rounded-xl bg-cream border border-rule font-digits text-sm font-bold text-ink text-start"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pb-4">
              <button
                type="button"
                onClick={handleNextStep}
                className="w-full min-h-[60px] rounded-2xl bg-bottle hover:bg-bottle-hover text-white font-bold text-lg flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition"
              >
                <Check className="w-5 h-5 shrink-0" />
                <span>{t.setupStartBtn}</span>
              </button>

              <button
                type="button"
                onClick={onSkip}
                className="w-full min-h-[60px] rounded-2xl bg-parchi hover:bg-bottle-soft border-2 border-bottle text-bottle font-bold text-lg flex items-center justify-center shadow-sm active:scale-[0.99] transition"
              >
                {t.setupSkipBtn}
              </button>
            </div>
          </>
        ) : (
          <div className="bg-parchi border border-rule-strong rounded-3xl p-6 shadow-sm space-y-6 text-center">
            <div className="w-16 h-16 rounded-2xl bg-bottle-soft text-bottle flex items-center justify-center mx-auto">
              <PackagePlus className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h1 className="font-urdu-display text-2xl font-bold text-ink">
                {t.setupStep2Title}
              </h1>
              <p className="text-sm text-ink-muted leading-relaxed">
                {t.setupStep2Sub}
              </p>
            </div>
            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={() => onComplete(savedPatch ?? { setupDone: true }, true)}
                className="w-full min-h-[60px] rounded-2xl bg-bottle hover:bg-bottle-hover text-white font-bold text-lg flex items-center justify-center shadow-sm"
              >
                {t.setupAddItemsNow}
              </button>
              <button
                type="button"
                onClick={() => onComplete(savedPatch ?? { setupDone: true }, false)}
                className="w-full min-h-[60px] rounded-2xl bg-parchi hover:bg-bottle-soft border-2 border-bottle text-bottle font-bold text-lg flex items-center justify-center"
              >
                {t.setupLater}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
