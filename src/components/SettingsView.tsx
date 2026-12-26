import { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  FileSpreadsheet,
  Globe,
  ImagePlus,
  KeyRound,
  Smartphone,
  Store,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import { stopSpeaking, unlockSpeechAudio } from "../lib/audio";
import type { AppSettings, Language, StoredState } from "../types";
import { getTodayDateKey } from "../lib/billMath";
import { COPY } from "../lib/i18n";
import { IS_STANDALONE, readGeminiKey, saveGeminiKey } from "../lib/runtime";
import { resizeImageFileToBase64 } from "../lib/imageUtils";
import { usePWAInstall } from "../lib/pwa";
import {
  buildBackupPayload,
  buildKhataCsv,
  buildTodayCsv,
  parseAndValidateBackup,
  triggerFileDownload,
} from "../lib/storage";

interface SettingsViewProps {
  state: StoredState;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRestoreState: (nextState: StoredState) => void;
  onDeleteAllData: () => void;
  onToast: (msg: string) => void;
}

export function SettingsView({
  state,
  onClose,
  onUpdateSettings,
  onRestoreState,
  onDeleteAllData,
  onToast,
}: SettingsViewProps) {
  const lang: Language = state.settings.language;
  const t = COPY[lang];
  const isRtl = lang === "ur";

  const qrInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [shopName, setShopName] = useState(
    lang === "ur"
      ? state.settings.shopNameUrdu || state.settings.shopNameEnglish
      : state.settings.shopNameEnglish || state.settings.shopNameUrdu
  );
  const [shopPhone, setShopPhone] = useState(state.settings.shopPhone);
  const [paymentQrDataUrl, setPaymentQrDataUrl] = useState<string | null>(
    state.settings.paymentQrDataUrl
  );
  const [provider, setProvider] = useState(state.settings.paymentAccountProvider);
  const [accountTitle, setAccountTitle] = useState(
    state.settings.paymentAccountTitle
  );
  const [accountNumber, setAccountNumber] = useState(
    state.settings.paymentAccountNumber
  );

  const [geminiKey, setGeminiKey] = useState(readGeminiKey);

  // Restore backup preview state
  const [pendingRestore, setPendingRestore] = useState<{
    state: StoredState;
    exportedAt: string;
  } | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  // Delete all confirmation state
  const [showDeleteBox, setShowDeleteBox] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  async function handleQrSelected(file: File | undefined) {
    if (!file) return;
    try {
      const resized = await resizeImageFileToBase64(file, 900, 0.85);
      setPaymentQrDataUrl(resized.dataUrl);
    } catch {
      onToast(
        lang === "ur"
          ? "QR تصویر لوڈ نہ ہو سکی"
          : "Could not load QR image"
      );
    }
  }

  function handleSaveShopAndPayment() {
    const clean = shopName.trim();
    onUpdateSettings({
      shopNameUrdu: clean,
      shopNameEnglish: clean,
      shopPhone: shopPhone.trim(),
      paymentQrDataUrl,
      paymentAccountProvider: provider.trim(),
      paymentAccountTitle: accountTitle.trim(),
      paymentAccountNumber: accountNumber.trim(),
      setupDone: true,
    });
    onToast(t.settingsSavedToast);
  }

  function handleDownloadBackup() {
    const payload = buildBackupPayload(state);
    const dateKey = getTodayDateKey();
    triggerFileDownload(
      JSON.stringify(payload, null, 2),
      `bolobill-backup-${dateKey}.json`,
      "application/json"
    );
    onUpdateSettings({ lastBackupAt: payload.exportedAt });
    onToast(
      lang === "ur"
        ? "بیک اپ فائل ڈاؤن لوڈ ہو گئی!"
        : "Backup downloaded!"
    );
  }

  async function handleRestoreFile(file: File | undefined) {
    if (!file) return;
    setRestoreError(null);
    setPendingRestore(null);
    try {
      const text = await file.text();
      const res = parseAndValidateBackup(text);
      if (!res.ok) {
        setRestoreError(
          lang === "ur"
            ? "یہ درست BoloBill بیک اپ فائل نہیں ہے۔"
            : res.error
        );
        return;
      }
      setPendingRestore({ state: res.state, exportedAt: res.exportedAt });
    } catch {
      setRestoreError(
        lang === "ur"
          ? "فائل پڑھنے میں مسئلہ آیا۔"
          : "Could not read backup file."
      );
    }
  }

  function handleExportTodayCsv() {
    const dateKey = getTodayDateKey();
    const csv = buildTodayCsv(state.bills, dateKey);
    triggerFileDownload(csv, `bolobill-today-${dateKey}.csv`, "text/csv;charset=utf-8");
  }

  function handleExportKhataCsv() {
    const dateKey = getTodayDateKey();
    const csv = buildKhataCsv(state.customers);
    triggerFileDownload(csv, `bolobill-khata-${dateKey}.csv`, "text/csv;charset=utf-8");
  }

  const normalizedDeleteInput = deleteConfirmText.trim().toUpperCase();
  const canConfirmDelete =
    normalizedDeleteInput === "DELETE" || deleteConfirmText.trim() === "حذف";

  const lastBackupFormatted = state.settings.lastBackupAt
    ? new Date(state.settings.lastBackupAt).toLocaleDateString("en-PK", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : t.backupNever;

  return (
    <div className="px-4 pt-3 pb-10 sm:px-5 space-y-4 overflow-x-clip">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[46px] px-3 rounded-xl bg-parchi border border-rule-strong text-ink font-bold text-sm inline-flex items-center gap-1.5 hover:bg-cream-deep transition"
        >
          {isRtl ? (
            <ArrowRight className="w-4 h-4 shrink-0" />
          ) : (
            <ArrowLeft className="w-4 h-4 shrink-0" />
          )}
          <span>{t.cancel}</span>
        </button>

        <h2 className="font-urdu-display text-2xl font-bold text-bottle truncate">
          {t.settingsTitle}
        </h2>

        <span className="w-12 shrink-0" />
      </div>

      {/* Shop Info & Online Payment QR */}
      <section className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-bottle">
          <Store className="w-4 h-4 shrink-0" />
          <span>{t.settingsShopSection}</span>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-ink-muted mb-1">
              {t.shopNameLabel}
            </label>
            <input
              type="text"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder={t.setupShopNamePlaceholder}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-cream border border-rule-strong text-base font-bold text-ink focus:outline-none focus:border-bottle"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-ink-muted mb-1">
              {t.setupShopPhone}
            </label>
            <input
              type="tel"
              inputMode="tel"
              dir="ltr"
              value={shopPhone}
              onChange={(e) => setShopPhone(e.target.value)}
              placeholder={t.phoneExamplePlaceholder}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-cream border border-rule-strong font-digits text-base font-bold text-ink text-start focus:outline-none focus:border-bottle"
            />
          </div>
        </div>

        <div className="border-t border-dashed border-rule pt-4 space-y-3">
          <div className="text-sm font-bold text-bottle">
            {t.settingsPaymentSection}
          </div>

          <input
            ref={qrInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              void handleQrSelected(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          {paymentQrDataUrl ? (
            <div className="flex flex-col sm:flex-row items-center gap-3 p-3 rounded-2xl bg-cream border border-bottle/30">
              <img
                src={paymentQrDataUrl}
                alt={t.settingsPaymentSection}
                className="w-28 h-28 rounded-xl object-contain bg-white border border-rule shrink-0"
              />
              <div className="flex flex-col gap-2 w-full">
                <button
                  type="button"
                  onClick={() => qrInputRef.current?.click()}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-parchi border border-rule-strong text-xs font-bold text-ink"
                >
                  {t.setupUploadQr}
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentQrDataUrl(null)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-cream border border-rule text-xs font-bold text-danger inline-flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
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

          <div className="space-y-2">
            <input
              type="text"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              placeholder={t.providerLabel}
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-cream border border-rule text-sm font-medium text-ink"
            />
            <input
              type="text"
              value={accountTitle}
              onChange={(e) => setAccountTitle(e.target.value)}
              placeholder={t.accountTitleLabel}
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-cream border border-rule text-sm font-medium text-ink"
            />
            <input
              type="text"
              dir="ltr"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder={t.accountNumberLabel}
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-cream border border-rule font-digits text-sm font-bold text-ink text-start"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={handleSaveShopAndPayment}
          className="w-full min-h-[54px] rounded-2xl bg-bottle hover:bg-bottle-hover text-white font-bold text-base flex items-center justify-center gap-2 active:scale-[0.99] transition"
        >
          <Check className="w-5 h-5 shrink-0" />
          <span>{t.saveSettingsBtn}</span>
        </button>
      </section>

      {/* Gemini key: only when there is no server to hold one */}
      {IS_STANDALONE && (
        <section className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-bottle">
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>{lang === "ur" ? "آواز اور تصویر (Gemini key)" : "Voice and photos (Gemini key)"}</span>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">
            {lang === "ur"
              ? "آواز سے بل اور تصویر اسکین کے لیے اپنی مفت key ڈالیں۔ یہ صرف اسی فون میں رہتی ہے۔"
              : "Add your own free key to bill by voice and scan photos. It stays on this device."}
          </p>
          <input
            type="password"
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            aria-label="Gemini API key"
            value={geminiKey}
            onChange={(e) => setGeminiKey(e.target.value)}
            placeholder="Gemini API key"
            className="w-full min-h-[48px] px-3.5 rounded-xl bg-cream border border-rule-strong text-base text-ink text-start focus:outline-none focus:border-bottle"
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                saveGeminiKey(geminiKey);
                onToast(t.settingsSavedToast);
              }}
              className="min-h-[48px] rounded-xl bg-bottle text-white font-bold text-sm"
            >
              {lang === "ur" ? "key محفوظ کریں" : "Save key"}
            </button>
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="min-h-[48px] px-3 rounded-xl bg-cream border border-rule-strong text-ink font-bold text-sm flex items-center justify-center"
            >
              {lang === "ur" ? "مفت key لیں" : "Get a free key"}
            </a>
          </div>
        </section>
      )}

      {/* Language Toggle */}
      <section className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-bottle">
          <Globe className="w-4 h-4 shrink-0" />
          <span>{t.settingsLanguageSection}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onUpdateSettings({ language: "ur" })}
            className={`min-h-[48px] rounded-xl font-bold text-base border transition ${
              lang === "ur"
                ? "bg-bottle text-white border-bottle"
                : "bg-cream text-ink border-rule-strong"
            }`}
          >
            اردو
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ language: "en" })}
            className={`min-h-[48px] rounded-xl font-bold text-base border transition ${
              lang === "en"
                ? "bg-bottle text-white border-bottle"
                : "bg-cream text-ink border-rule-strong"
            }`}
          >
            English
          </button>
        </div>
      </section>

      {/* Munshi Voice Replies On/Off */}
      <section className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-bottle">
            {state.settings.voiceRepliesEnabled ? (
              <Volume2 className="w-4 h-4 shrink-0" />
            ) : (
              <VolumeX className="w-4 h-4 shrink-0" />
            )}
            <span>{t.settingsVoiceSection}</span>
          </div>
          <span className="text-xs font-bold text-ink-muted">
            {state.settings.voiceRepliesEnabled ? t.voiceOnLabel : t.voiceOffLabel}
          </span>
        </div>
        <p className="text-xs text-ink-muted leading-relaxed">
          {t.voiceRepliesSub}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              unlockSpeechAudio();
              onUpdateSettings({ voiceRepliesEnabled: true });
            }}
            className={`min-h-[48px] rounded-xl font-bold text-sm border flex items-center justify-center gap-1.5 transition ${
              state.settings.voiceRepliesEnabled
                ? "bg-bottle text-white border-bottle"
                : "bg-cream text-ink border-rule-strong"
            }`}
          >
            <Volume2 className="w-4 h-4 shrink-0" />
            <span>{t.voiceOnLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopSpeaking();
              onUpdateSettings({ voiceRepliesEnabled: false });
            }}
            className={`min-h-[48px] rounded-xl font-bold text-sm border flex items-center justify-center gap-1.5 transition ${
              !state.settings.voiceRepliesEnabled
                ? "bg-bottle text-white border-bottle"
                : "bg-cream text-ink border-rule-strong"
            }`}
          >
            <VolumeX className="w-4 h-4 shrink-0" />
            <span>{t.voiceOffLabel}</span>
          </button>
        </div>
      </section>

      {/* Install PWA */}
      {!isInstalled && (isInstallable || isIOS) && (
        <section className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-bottle">
            <Smartphone className="w-4 h-4 shrink-0" />
            <span>{t.settingsInstallSection}</span>
          </div>
          {isInstallable ? (
            <button
              type="button"
              onClick={() => void install()}
              className="w-full min-h-[52px] rounded-2xl bg-marigold text-white font-bold text-base flex items-center justify-center gap-2 active:scale-[0.99] transition"
            >
              <Smartphone className="w-5 h-5 shrink-0" />
              <span>{t.installAppBtn}</span>
            </button>
          ) : (
            <p className="text-xs text-ink-muted leading-relaxed">
              {t.iosInstallHint}
            </p>
          )}
        </section>
      )}

      {/* Backup & Restore */}
      <section className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-bottle">
            <Download className="w-4 h-4 shrink-0" />
            <span>{t.settingsBackupSection}</span>
          </div>
          <span className="text-[11px] text-ink-muted font-digits">
            {t.backupLastLabel} {lastBackupFormatted}
          </span>
        </div>

        <input
          ref={restoreInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            void handleRestoreFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="min-h-[50px] px-3 rounded-xl bg-bottle text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.99] transition"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{t.backupDownloadBtn}</span>
          </button>
          <button
            type="button"
            onClick={() => restoreInputRef.current?.click()}
            className="min-h-[50px] px-3 rounded-xl bg-cream border border-rule-strong text-ink font-bold text-sm flex items-center justify-center gap-2 hover:bg-cream-deep transition"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>{t.backupRestoreBtn}</span>
          </button>
        </div>

        {restoreError && (
          <div
            role="alert"
            className="rounded-xl bg-amber-bg border border-amber-border px-3 py-2 text-xs font-bold text-amber-ink"
          >
            {restoreError}
          </div>
        )}

        {pendingRestore && (
          <div className="rounded-2xl bg-amber-bg border border-amber-border p-3.5 space-y-2.5">
            <div className="text-sm font-bold text-amber-ink">
              {t.backupPreviewTitle}
            </div>
            <p className="text-xs text-ink leading-relaxed">
              {t.backupPreviewWarn}
            </p>
            <div className="grid grid-cols-3 gap-2 text-center bg-parchi rounded-xl p-2.5 border border-rule font-digits">
              <div>
                <div className="text-lg font-extrabold text-bottle">
                  {pendingRestore.state.bills.length}
                </div>
                <div className="text-[11px] font-sans text-ink-muted">
                  {t.billsCount}
                </div>
              </div>
              <div>
                <div className="text-lg font-extrabold text-marigold-ink">
                  {pendingRestore.state.customers.length}
                </div>
                <div className="text-[11px] font-sans text-ink-muted">
                  {t.customersCount}
                </div>
              </div>
              <div>
                <div className="text-lg font-extrabold text-ink">
                  {pendingRestore.state.products.length}
                </div>
                <div className="text-[11px] font-sans text-ink-muted">
                  {t.tabItems}
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  onRestoreState(pendingRestore.state);
                  setPendingRestore(null);
                  onToast(t.backupRestoredToast);
                }}
                className="flex-1 min-h-[46px] rounded-xl bg-bottle text-white font-bold text-sm"
              >
                {t.backupConfirmRestore}
              </button>
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="min-h-[46px] px-4 rounded-xl bg-parchi border border-rule-strong text-ink font-bold text-sm"
              >
                {t.cancel}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* CSV Exports */}
      <section className="bg-parchi border border-rule-strong rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-bottle">
          <FileSpreadsheet className="w-4 h-4 shrink-0" />
          <span>{t.settingsExportSection}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExportTodayCsv}
            className="min-h-[48px] px-3 rounded-xl bg-cream border border-rule-strong text-ink font-bold text-sm flex items-center justify-center gap-2 hover:bg-cream-deep transition"
          >
            <FileSpreadsheet className="w-4 h-4 text-bottle shrink-0" />
            <span>{t.exportTodayCsv}</span>
          </button>
          <button
            type="button"
            onClick={handleExportKhataCsv}
            className="min-h-[48px] px-3 rounded-xl bg-cream border border-rule-strong text-ink font-bold text-sm flex items-center justify-center gap-2 hover:bg-cream-deep transition"
          >
            <FileSpreadsheet className="w-4 h-4 text-marigold-ink shrink-0" />
            <span>{t.exportKhataCsv}</span>
          </button>
        </div>
      </section>

      {/* Danger Zone: Delete All Data */}
      <section className="bg-parchi border border-danger/40 rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-danger">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{t.settingsDangerSection}</span>
        </div>

        {!showDeleteBox ? (
          <button
            type="button"
            onClick={() => setShowDeleteBox(true)}
            className="w-full min-h-[48px] rounded-xl bg-cream border border-danger/50 text-danger font-bold text-sm flex items-center justify-center gap-2 hover:bg-danger/10 transition"
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            <span>{t.deleteAllBtn}</span>
          </button>
        ) : (
          <div className="space-y-2.5">
            <label className="block text-xs font-bold text-danger">
              {t.deleteAllPrompt}
            </label>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="DELETE / حذف"
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-cream border border-danger text-base font-bold text-ink focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!canConfirmDelete}
                onClick={() => {
                  setShowDeleteBox(false);
                  setDeleteConfirmText("");
                  onDeleteAllData();
                }}
                className="flex-1 min-h-[48px] rounded-xl bg-danger text-white font-bold text-sm disabled:opacity-40"
              >
                {t.deleteAllConfirmBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDeleteBox(false);
                  setDeleteConfirmText("");
                }}
                className="min-h-[48px] px-4 rounded-xl bg-cream border border-rule-strong text-ink font-bold text-sm"
              >
                {t.cancel}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
