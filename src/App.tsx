import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  Download,
  Languages,
  Mic,
  Package,
  Settings,
  WifiOff,
} from "lucide-react";
import type {
  ActionChip,
  AppErrorState,
  AppSettings,
  BillDraft,
  BillItem,
  Customer,
  DataSlice,
  PaymentType,
  PendingConfirmation,
  Product,
  ReviewProductDraft,
  SavedBill,
  ScannedRegisterRow,
  StoredState,
  TabId,
  UndoEntry,
  VisualAnswerCard,
  VoiceEngineState,
} from "./types";
import {
  calculateBill,
  formatMoney,
  generateId,
  getDefaultRateUnit,
  roundMoney,
} from "./lib/billMath";
import { createBlankItem } from "./lib/billHelpers";
import {
  clearPersistedState,
  readPersistedState,
  requestPersistentStorage,
  writePersistedState,
} from "./lib/db";
import { COPY } from "./lib/i18n";
import { useAutoUpdateServiceWorker, useOnlineStatus } from "./lib/pwa";
import { decodeBillFromHash, decodeKhataFromHash } from "./lib/qrPayload";
import {
  DEFAULT_STATE,
  commitBillSave,
  deleteSavedBill,
  getActiveSlice,
  importRegisterRows,
  isBackupOverdue,
  recordCustomerPayment,
  setLanguageInState,
  updateCustomerPhone,
  upsertCustomer,
  withActiveSlice,
} from "./lib/storage";
import {
  mapMicError,
  speakBillText,
  stopSpeaking,
  unlockSpeechAudio,
} from "./lib/audio";
import {
  addOrUpdateProductsInSlice,
  executePendingConfirmation,
  executeVoiceTurn,
  saveBillItemToCatalogue,
  updateProductPriceInSlice,
  type VoiceMismatchWarning,
} from "./lib/voiceActions";
import { sendVoiceTurn } from "./lib/voiceClient";
import {
  startVoiceTurnRecorder,
  type ActiveVoiceRecorder,
} from "./lib/voiceRecorder";
import { MunshiWorkspace } from "./components/MunshiWorkspace";
import { ParchiBillView } from "./components/ParchiBillView";
import { ItemsCatalogueView } from "./components/ItemsCatalogueView";
import { KhataView } from "./components/KhataView";
import { TodayView } from "./components/TodayView";
import { appPathname } from "./lib/runtime";
import { DesktopGuidePanel } from "./components/DesktopGuidePanel";
import { SetupWizard } from "./components/SetupWizard";
import { SettingsView } from "./components/SettingsView";
import { SavedBillReceiptModal } from "./components/SavedBillReceiptModal";
import { PublicReceiptView } from "./components/PublicReceiptView";
import { BarcodeScannerModal } from "./components/BarcodeScannerModal";
import { OnlinePaymentModal } from "./components/OnlinePaymentModal";

export default function App() {
  const pathname = typeof window !== "undefined" ? appPathname() : "/";
  const isPublicBillRoute = pathname === "/b" || pathname.startsWith("/b/");
  const isPublicKhataRoute = pathname === "/k" || pathname.startsWith("/k/");

  if (isPublicBillRoute || isPublicKhataRoute) {
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    const bill = isPublicBillRoute ? decodeBillFromHash(hash) : null;
    const khata = isPublicKhataRoute ? decodeKhataFromHash(hash) : null;
    const fallbackLang =
      typeof navigator !== "undefined" && navigator.language?.startsWith("en")
        ? "en"
        : "ur";
    return (
      <PublicReceiptView
        mode={isPublicKhataRoute ? "khata" : "bill"}
        bill={bill}
        khata={khata}
        lang={bill?.lang ?? khata?.lang ?? fallbackLang}
        onGoHome={() => {
          window.location.href = import.meta.env.BASE_URL;
        }}
      />
    );
  }

  return <ShopApp />;
}

function ShopApp() {
  const isOnline = useOnlineStatus();

  const [state, setState] = useState<StoredState>(DEFAULT_STATE);
  const [loaded, setLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>("bill");
  const [showSettings, setShowSettings] = useState(false);
  const [draft, setDraft] = useState<BillDraft | null>(null);
  const [showFullParchi, setShowFullParchi] = useState(false);
  const [showBillBarcode, setShowBillBarcode] = useState(false);
  const [showOnlineModal, setShowOnlineModal] = useState(false);
  const [receiptModalBill, setReceiptModalBill] = useState<SavedBill | null>(null);
  const [receiptModalCanUndo, setReceiptModalCanUndo] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Unified Voice Engine state
  const [voiceState, setVoiceState] = useState<VoiceEngineState>("idle");
  const [micLevel, setMicLevel] = useState(0);
  const [lowVolumeWarning, setLowVolumeWarning] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [userCaption, setUserCaption] = useState("");
  const [munshiCaption, setMunshiCaption] = useState("");
  const [actionChips, setActionChips] = useState<ActionChip[]>([]);
  const [answerCard, setAnswerCard] = useState<VisualAnswerCard | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [recentAddedIds, setRecentAddedIds] = useState<string[]>([]);
  const [mismatchWarning, setMismatchWarning] = useState<VoiceMismatchWarning | null>(null);
  const [voiceParchiPulse, setVoiceParchiPulse] = useState(0);
  const [error, setError] = useState<AppErrorState | null>(null);
  const [hasSavedWav, setHasSavedWav] = useState(false);

  const [scanUndoState, setScanUndoState] = useState<{
    prevSlice: DataSlice;
    labelUrdu: string;
    labelEnglish: string;
  } | null>(null);

  // Refs avoid stale closures inside recorder / TTS / hands-free callbacks
  const stateRef = useRef(state);
  const draftRef = useRef(draft);
  const undoStackRef = useRef(undoStack);
  const pendingConfirmRef = useRef(pendingConfirm);
  const handsFreeRef = useRef(handsFree);
  const recorderRef = useRef<ActiveVoiceRecorder | null>(null);
  const lastWavRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  stateRef.current = state;
  draftRef.current = draft;
  undoStackRef.current = undoStack;
  pendingConfirmRef.current = pendingConfirm;
  handsFreeRef.current = handsFree;

  const lang = state.settings.language;
  const t = COPY[lang];
  const isRtl = lang === "ur";

  // Auto-reload once when a new service worker activates, never during recording or with an open bill
  useAutoUpdateServiceWorker(voiceState === "idle" && draft === null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  // Load persisted data once on mount
  useEffect(() => {
    let active = true;
    void readPersistedState().then((initial) => {
      if (!active) return;
      setState(initial);
      setLoaded(true);
      void requestPersistentStorage();
    });
    return () => {
      active = false;
    };
  }, []);

  // Debounced persist
  useEffect(() => {
    if (!loaded) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void writePersistedState(state);
    }, 220);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [state, loaded]);

  // Cleanup mic on unmount
  useEffect(() => {
    return () => {
      recorderRef.current?.cancel();
      stopSpeaking();
    };
  }, []);

  const stopListeningSession = useCallback(() => {
    recorderRef.current?.cancel();
    recorderRef.current = null;
    stopSpeaking();
    setMicLevel(0);
    setVoiceState("idle");
  }, []);

  const applyOutcomeAndSpeak = useCallback(
    (
      outcome: ReturnType<typeof executeVoiceTurn>,
      transcriptText: string,
      allowAutoListen: boolean
    ) => {
      if (transcriptText) setUserCaption(transcriptText);
      setMunshiCaption(outcome.replyDisplay);
      setDraft(outcome.nextDraft);
      setState((prev) => withActiveSlice(prev, outcome.nextSlice));
      setUndoStack(outcome.nextUndoStack);
      setPendingConfirm(outcome.nextPendingConfirm);
      setMismatchWarning(outcome.warning ?? null);
      if (outcome.chips.length > 0) {
        setActionChips((prev) => [...prev.slice(-3), ...outcome.chips]);
      }
      if (outcome.answerCard) {
        setAnswerCard(outcome.answerCard);
      }
      if (outcome.addedItemIds.length > 0) {
        setRecentAddedIds(outcome.addedItemIds);
        window.setTimeout(() => setRecentAddedIds([]), 1200);
      }
      if (
        outcome.nextDraft &&
        outcome.nextDraft.items.length > 0 &&
        !outcome.nextPendingConfirm &&
        !outcome.warning
      ) {
        setVoiceParchiPulse((n) => n + 1);
      }
      if (outcome.savedBill) {
        // Show QR Receipt Modal while parchi behind it is ALREADY cleared (nextDraft === null)
        setReceiptModalBill(outcome.savedBill);
        setReceiptModalCanUndo(true);
        setShowFullParchi(false);
      }
      if (outcome.stopHandsFree) {
        setHandsFree(false);
      }

      const currentLang = stateRef.current.settings.language;
      const scheduleHandsFreeResume = () => {
        if (
          allowAutoListen &&
          handsFreeRef.current &&
          !outcome.stopHandsFree &&
          !outcome.savedBill
        ) {
          window.setTimeout(() => {
            if (handsFreeRef.current && !recorderRef.current) {
              void startListeningRef.current(true);
            }
          }, 300);
        }
      };

      if (!stateRef.current.settings.voiceRepliesEnabled || !outcome.replySpeech.trim()) {
        setVoiceState("idle");
        scheduleHandsFreeResume();
        return;
      }

      setVoiceState("speaking");
      void speakBillText(outcome.replySpeech, currentLang, {
        speechHindi: outcome.replySpeechHindi,
        onDone: () => {
          setVoiceState("idle");
          scheduleHandsFreeResume();
        },
      });
    },
    []
  );

  const processVoiceTurnInput = useCallback(
    async (input: { wavBase64?: string; text?: string; fromHandsFree?: boolean }) => {
      setVoiceState("sending");
      setError(null);
      setMismatchWarning(null);
      const current = stateRef.current;

      const resp = await sendVoiceTurn({
        wavBase64: input.wavBase64,
        text: input.text,
        context: "bill",
        vocab: {
          products: current.products,
          customers: current.customers,
        },
      });

      if (!resp.ok) {
        setError(resp.error);
        setVoiceState("error");
        setHasSavedWav(Boolean(input.wavBase64 && resp.canResend));
        return;
      }

      // Clear kept WAV once succeeded
      lastWavRef.current = null;
      setHasSavedWav(false);

      const outcome = executeVoiceTurn(resp.data, {
        draft: draftRef.current,
        slice: getActiveSlice(stateRef.current),
        undoStack: undoStackRef.current,
        pendingConfirm: pendingConfirmRef.current,
        lang: stateRef.current.settings.language,
      });

      // Handle review products returned from bill tab voice (rare, e.g. user added shop items from main mic)
      if (outcome.reviewProducts && outcome.reviewProducts.length > 0) {
        setActiveTab("items");
      }

      applyOutcomeAndSpeak(
        outcome,
        resp.data.transcriptUrdu || input.text || "",
        Boolean(input.fromHandsFree || handsFreeRef.current)
      );
    },
    [applyOutcomeAndSpeak]
  );

  const startListening = useCallback(
    async (isHandsFreeAuto = false) => {
      if (recorderRef.current) {
        recorderRef.current.stop();
        return;
      }
      stopSpeaking();
      setError(null);
      setLowVolumeWarning(false);

      try {
        setVoiceState("calibrating");
        const rec = await startVoiceTurnRecorder({
          handsFree: isHandsFreeAuto || handsFreeRef.current,
          onPhase: (phase) => setVoiceState(phase),
          onLevel: (lvl) => setMicLevel(lvl),
          onComplete: (result) => {
            recorderRef.current = null;
            setMicLevel(0);

            if (result.timedOutNoSpeech) {
              // 8s silence in hands-free mode turns hands-free off calmly
              setHandsFree(false);
              setVoiceState("idle");
              return;
            }
            if (!result.hadSpeech) {
              setVoiceState("idle");
              return;
            }
            if (result.lowVolume) {
              setLowVolumeWarning(true);
            }
            lastWavRef.current = result.wavBase64;
            setHasSavedWav(true);
            void processVoiceTurnInput({
              wavBase64: result.wavBase64,
              fromHandsFree: isHandsFreeAuto || handsFreeRef.current,
            });
          },
          onError: (err) => {
            recorderRef.current = null;
            setMicLevel(0);
            setError(mapMicError(err));
            setVoiceState("error");
          },
        });
        recorderRef.current = rec;
      } catch (err) {
        recorderRef.current = null;
        setMicLevel(0);
        setError(mapMicError(err));
        setVoiceState("error");
      }
    },
    [processVoiceTurnInput]
  );

  const startListeningRef = useRef(startListening);
  startListeningRef.current = startListening;

  const handleResendLastAudio = useCallback(() => {
    if (!lastWavRef.current) return;
    void processVoiceTurnInput({
      wavBase64: lastWavRef.current,
      fromHandsFree: handsFreeRef.current,
    });
  }, [processVoiceTurnInput]);

  const handleConfirmYes = useCallback(() => {
    const pending = pendingConfirmRef.current;
    if (!pending) return;
    const outcome = executePendingConfirmation(pending, {
      draft: draftRef.current,
      slice: getActiveSlice(stateRef.current),
      undoStack: undoStackRef.current,
      pendingConfirm: pending,
      lang: stateRef.current.settings.language,
    });
    applyOutcomeAndSpeak(outcome, "", false);
  }, [applyOutcomeAndSpeak]);

  const handleConfirmNo = useCallback(() => {
    setPendingConfirm(null);
    setMunshiCaption(lang === "ur" ? "ٹھیک ہے، منسوخ کر دیا۔" : "Cancelled.");
  }, [lang]);

  const handleUndoLast = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const last = stack[stack.length - 1];
    setDraft(last.prevDraft);
    setState((prev) => withActiveSlice(prev, last.prevSlice));
    setUndoStack((prev) => prev.slice(0, -1));
    setPendingConfirm(null);
    setReceiptModalBill(null);
    setReceiptModalCanUndo(false);
    showToast(t.munshiUndone);
  }, [showToast, t.munshiUndone]);

  const handleSaveBillFromUi = useCallback(
    (options: {
      paymentType: PaymentType;
      cashPaidNow?: number;
      onlinePaidNow?: number;
      tenderedAmount?: number | null;
      customerName?: string;
      customerPhone?: string;
    }): { alreadySaved: boolean } => {
      const currentDraft = draftRef.current;
      if (!currentDraft || currentDraft.items.length === 0) {
        return { alreadySaved: false };
      }
      const prevSlice = getActiveSlice(stateRef.current);
      const prevDraft = currentDraft;
      const result = commitBillSave(stateRef.current, currentDraft, options);
      if (result.alreadySaved) {
        return { alreadySaved: true };
      }
      setState(result.state);
      // CRITICAL: clear parchi after EVERY saved bill (cash, online, khata, or split)
      setDraft(null);
      setShowFullParchi(false);
      setShowOnlineModal(false);
      setPendingConfirm(null);
      setMismatchWarning(null);
      setAnswerCard(null);
      setReceiptModalBill(result.savedBill);
      setReceiptModalCanUndo(true);
      setUndoStack((prev) => [
        ...prev.slice(-11),
        {
          chipId: generateId("chip"),
          labelUrdu: `بل محفوظ (Rs ${result.savedBill.grandTotal})`,
          labelEnglish: `Saved Rs ${result.savedBill.grandTotal}`,
          prevDraft,
          prevSlice,
        },
      ]);

      if (result.savedBill.paymentType === "cash") {
        showToast(t.savedToCashToast);
      } else if (result.savedBill.paymentType === "online") {
        showToast(t.savedToOnlineToast);
      } else if (result.customer) {
        showToast(t.savedToKhataToast(result.customer.name));
      }
      return { alreadySaved: false };
    },
    [showToast, t]
  );

  const handleQuickAddProductToBill = useCallback(
    (
      product: Product,
      mode:
        | {
            saleType: "qty";
            qty: number;
            unit: string;
            localUr?: string | null;
            localEn?: string | null;
          }
        | { saleType: "amount"; amount: number }
    ) => {
      const base: BillDraft = draftRef.current ?? {
        draftId: generateId("draft"),
        transcript: "",
        items: [],
        customerName: "",
        customerId: null,
        isKhata: false,
        tenderedAmount: null,
        cashPaidNow: null,
        onlinePaidNow: null,
        savedBillId: null,
        savedAt: null,
      };
      const newItem: BillItem =
        mode.saleType === "amount"
          ? {
              id: generateId("item"),
              productId: product.id,
              nameUrdu: product.nameUrdu,
              nameEnglish: product.alias || product.nameUrdu,
              emoji: "🛒",
              saleType: "amount",
              quantity: 1,
              unit: product.unit,
              ratePerUnit: product.pricePerUnit,
              rateUnit: product.unit,
              fixedAmount: roundMoney(mode.amount),
              cataloguePrice: product.pricePerUnit,
            }
          : {
              id: generateId("item"),
              productId: product.id,
              nameUrdu: product.nameUrdu,
              nameEnglish: product.alias || product.nameUrdu,
              emoji: "🛒",
              saleType: "qty",
              quantity: mode.qty,
              unit: mode.unit,
              localLabelUrdu: mode.localUr ?? null,
              localLabelEnglish: mode.localEn ?? null,
              ratePerUnit: product.pricePerUnit,
              rateUnit:
                mode.unit === "g"
                  ? "kg"
                  : mode.unit === "ml"
                    ? "litre"
                    : getDefaultRateUnit(mode.unit),
              fixedAmount: null,
              cataloguePrice: product.pricePerUnit,
            };

      setDraft({ ...base, items: [...base.items, newItem] });
      setRecentAddedIds([newItem.id]);
      window.setTimeout(() => setRecentAddedIds([]), 1000);
    },
    []
  );

  const handleUpdateCataloguePrice = useCallback(
    (productId: string, newPrice: number, itemId: string) => {
      setState((prev) =>
        withActiveSlice(
          prev,
          updateProductPriceInSlice(getActiveSlice(prev), productId, newPrice)
        )
      );
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                it.id === itemId
                  ? { ...it, overrideRate: false, cataloguePrice: newPrice }
                  : it
              ),
            }
          : null
      );
      showToast(t.rateForeverUpdated);
    },
    [showToast, t.rateForeverUpdated]
  );

  const handleSaveItemToCatalogue = useCallback(
    (item: BillItem) => {
      const res = saveBillItemToCatalogue(getActiveSlice(stateRef.current), item);
      setState((prev) => withActiveSlice(prev, res.slice));
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                it.id === item.id ? res.updatedItem : it
              ),
            }
          : null
      );
      showToast(t.savedToItemsToast);
    },
    [showToast, t.savedToItemsToast]
  );

  const handleToggleLanguage = useCallback(() => {
    setState((prev) =>
      setLanguageInState(prev, prev.settings.language === "ur" ? "en" : "ur")
    );
  }, []);

  if (!loaded) {
    return (
      <div className="min-h-dvh bg-cream text-ink flex items-center justify-center p-6">
        <div className="font-urdu-display text-2xl font-bold text-bottle">
          بولو بل
        </div>
      </div>
    );
  }

  // First-run setup (2 steps: Shop info -> Add your shop items)
  if (!state.settings.setupDone) {
    return (
      <SetupWizard
        initialSettings={state.settings}
        onToggleLanguage={handleToggleLanguage}
        onComplete={(patch, goToItems) => {
          setState((prev) => ({
            ...prev,
            settings: { ...prev.settings, ...patch, setupDone: true },
          }));
          if (goToItems) setActiveTab("items");
          else setActiveTab("bill");
        }}
        onSkip={() => {
          setState((prev) => ({
            ...prev,
            settings: { ...prev.settings, setupDone: true },
          }));
          setActiveTab("bill");
        }}
      />
    );
  }

  const backupDue = isBackupOverdue(state);
  const shopDisplayName =
    lang === "ur"
      ? state.settings.shopNameUrdu || state.settings.shopNameEnglish || t.brand
      : state.settings.shopNameEnglish || state.settings.shopNameUrdu || t.brand;

  const activeBillCalc = draft ? calculateBill(draft.items) : null;

  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      className="min-h-dvh bg-cream text-ink flex flex-col overflow-x-clip"
    >
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-parchi/95 backdrop-blur border-b border-rule-strong">
        <div className="w-full max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-urdu-display text-xl font-bold text-bottle leading-tight truncate">
              {shopDisplayName}
            </h1>
            <p className="text-[11px] font-semibold text-ink-muted leading-none">
              {t.tagline}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleLanguage}
              aria-label="Toggle language"
              className="min-h-[40px] px-3 rounded-xl bg-cream border border-rule-strong text-bottle text-xs font-bold flex items-center gap-1"
            >
              <Languages className="w-4 h-4" />
              <span>{t.langToggle}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              aria-label={t.settingsTitle}
              className="w-10 h-10 rounded-xl bg-cream border border-rule-strong text-ink flex items-center justify-center"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Offline & Backup Reminders */}
      {!isOnline && (
        <div className="bg-amber-soft border-b border-amber-ink/20 px-4 py-2 text-center text-xs font-bold text-amber-ink flex items-center justify-center gap-1.5">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>{t.offlineBanner}</span>
        </div>
      )}
      {backupDue && !showSettings && (
        <button
          type="button"
          onClick={() => setShowSettings(true)}
          className="w-full bg-marigold-soft border-b border-marigold/30 px-4 py-2 text-center text-xs font-bold text-marigold-ink flex items-center justify-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{t.backupReminderBanner}</span>
        </button>
      )}

      {/* Main Content */}
      <main className="w-full max-w-5xl mx-auto px-4 pt-4 pb-24 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className={activeTab === "bill" ? "lg:col-span-7" : "lg:col-span-12"}>
          {activeTab === "bill" && (
            <>
              {showFullParchi && draft ? (
                <ParchiBillView
                  draft={draft}
                  lang={lang}
                  settings={state.settings}
                  shopNameUrdu={shopDisplayName}
                  customers={state.customers}
                  onChangeDraft={setDraft}
                  onSaveBill={handleSaveBillFromUi}
                  onOpenSettings={() => setShowSettings(true)}
                  onNewBill={() => {
                    setDraft(null);
                    setShowFullParchi(false);
                  }}
                  onUpdateCataloguePrice={handleUpdateCataloguePrice}
                  onSaveItemToCatalogue={handleSaveItemToCatalogue}
                />
              ) : (
                <MunshiWorkspace
                  lang={lang}
                  voiceState={voiceState}
                  micLevel={micLevel}
                  lowVolumeWarning={lowVolumeWarning}
                  handsFree={handsFree}
                  userCaption={userCaption}
                  munshiCaption={munshiCaption}
                  draft={draft}
                  products={state.products}
                  recentAddedIds={recentAddedIds}
                  actionChips={actionChips}
                  answerCard={answerCard}
                  pendingConfirm={pendingConfirm}
                  warning={mismatchWarning}
                  voiceParchiPulse={voiceParchiPulse}
                  error={error}
                  canResend={hasSavedWav}
                  canUndo={undoStack.length > 0}
                  isOffline={!isOnline}
                  onToggleHandsFree={() => {
                    unlockSpeechAudio();
                    setHandsFree((prev) => {
                      const next = !prev;
                      if (!next) {
                        stopListeningSession();
                      } else if (voiceState === "idle") {
                        void startListening(true);
                      }
                      return next;
                    });
                  }}
                  onMicPress={() => {
                    unlockSpeechAudio();
                    stopSpeaking();
                    if (voiceState === "calibrating" || voiceState === "listening") {
                      recorderRef.current?.stop();
                    } else {
                      void startListening(false);
                    }
                  }}
                  onResendLastAudio={handleResendLastAudio}
                  onConfirmYes={handleConfirmYes}
                  onConfirmNo={handleConfirmNo}
                  onDismissWarning={() => setMismatchWarning(null)}
                  onDismissError={() => setError(null)}
                  onUndoLast={handleUndoLast}
                  onSendText={(txt) => {
                    unlockSpeechAudio();
                    stopSpeaking();
                    void processVoiceTurnInput({ text: txt });
                  }}
                  onQuickCashSave={() => {
                    handleSaveBillFromUi({ paymentType: "cash" });
                  }}
                  onOpenOnlinePay={() => setShowOnlineModal(true)}
                  onOpenKhataPay={() => setShowFullParchi(true)}
                  onOpenFullParchi={() => setShowFullParchi(true)}
                  onOpenManualBill={() => {
                    setDraft({
                      draftId: generateId("draft"),
                      transcript: "",
                      items: [createBlankItem()],
                      customerName: "",
                      customerId: null,
                      isKhata: false,
                      tenderedAmount: null,
                      cashPaidNow: null,
                      onlinePaidNow: null,
                      savedBillId: null,
                      savedAt: null,
                    });
                    setShowFullParchi(true);
                  }}
                  onOpenBarcodeScanner={() => setShowBillBarcode(true)}
                  onQuickAddProduct={handleQuickAddProductToBill}
                  onUpdateCataloguePrice={handleUpdateCataloguePrice}
                  onSaveItemToCatalogue={handleSaveItemToCatalogue}
                />
              )}
            </>
          )}

          {activeTab === "items" && (
            <ItemsCatalogueView
              products={state.products}
              lang={lang}
              onAddProduct={(product) => {
                setState((prev) => ({
                  ...prev,
                  products: [product, ...prev.products],
                }));
              }}
              onSaveReviewBatch={(drafts: ReviewProductDraft[]) => {
                const res = addOrUpdateProductsInSlice(
                  getActiveSlice(stateRef.current),
                  drafts
                );
                if (res.savedCount > 0) {
                  setState((prev) => withActiveSlice(prev, res.slice));
                }
                return res.savedCount;
              }}
              onUpdatePrice={(productId, newPrice) => {
                setState((prev) =>
                  withActiveSlice(
                    prev,
                    updateProductPriceInSlice(
                      getActiveSlice(prev),
                      productId,
                      newPrice
                    )
                  )
                );
              }}
              onDeleteProduct={(productId) => {
                setState((prev) => ({
                  ...prev,
                  products: prev.products.filter((p) => p.id !== productId),
                }));
              }}
              onToast={showToast}
            />
          )}

          {activeTab === "khata" && (
            <KhataView
              customers={state.customers}
              transactions={state.transactions}
              settings={state.settings}
              lang={lang}
              shopNameUrdu={shopDisplayName}
              onAddCustomer={(name, phone): Customer => {
                const res = upsertCustomer(stateRef.current, name, phone);
                setState(res.state);
                return res.customer;
              }}
              onRecordPayment={(customerId, amount, note) => {
                setState((prev) =>
                  recordCustomerPayment(prev, customerId, amount, note)
                );
              }}
              onUpdatePhone={(customerId, phone) => {
                setState((prev) =>
                  updateCustomerPhone(prev, customerId, phone)
                );
              }}
              onImportRegisterRows={(rows: ScannedRegisterRow[]) => {
                const res = importRegisterRows(stateRef.current, rows);
                setState(res.state);
                setScanUndoState({
                  prevSlice: res.prevSlice,
                  labelUrdu: `${res.importedCount} کھاتے شامل`,
                  labelEnglish: `${res.importedCount} imported`,
                });
                return { importedCount: res.importedCount };
              }}
              scanUndoAvailable={Boolean(scanUndoState)}
              scanUndoLabel={
                scanUndoState
                  ? lang === "ur"
                    ? scanUndoState.labelUrdu
                    : scanUndoState.labelEnglish
                  : ""
              }
              onUndoScanImport={() => {
                if (!scanUndoState) return;
                setState((prev) => withActiveSlice(prev, scanUndoState.prevSlice));
                setScanUndoState(null);
              }}
            />
          )}

          {activeTab === "today" && (
            <TodayView
              lang={lang}
              shopNameUrdu={shopDisplayName}
              bills={state.bills}
              customers={state.customers}
              transactions={state.transactions}
              onDeleteBill={(billId) => {
                setState((prev) => deleteSavedBill(prev, billId));
              }}
              onOpenBillQr={(bill) => {
                setReceiptModalBill(bill);
                setReceiptModalCanUndo(false);
              }}
              onGoToBill={() => {
                setActiveTab("bill");
                setShowFullParchi(false);
              }}
            />
          )}
        </div>

        {activeTab === "bill" && (
          <aside className="hidden lg:block lg:col-span-5 sticky top-20">
            <DesktopGuidePanel
              lang={lang}
              shopNameUrdu={shopDisplayName}
              onChangeShopName={(name) => {
                setState((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    shopNameUrdu: name,
                    shopNameEnglish: name,
                  },
                }));
              }}
            />
          </aside>
        )}
      </main>

      {/* 4-Tab Bottom Navigation: Bill / Items / Khata / Today */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 inset-x-0 z-30 bg-parchi/95 backdrop-blur border-t border-rule-strong pb-[env(safe-area-inset-bottom)]"
      >
        <div className="w-full max-w-lg mx-auto grid grid-cols-4 h-16">
          {(
            [
              { id: "bill", label: t.tabBill, Icon: Mic },
              { id: "items", label: t.tabItems, Icon: Package },
              { id: "khata", label: t.tabKhata, Icon: BookOpen },
              { id: "today", label: t.tabToday, Icon: CalendarDays },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id !== "bill") stopListeningSession();
                  setActiveTab(id);
                }}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 text-xs font-bold transition-colors ${
                  active ? "text-bottle" : "text-ink-muted"
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? "stroke-[2.5]" : ""}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Online Payment Modal from Bill Screen */}
      {showOnlineModal && activeBillCalc && (
        <OnlinePaymentModal
          lang={lang}
          amount={activeBillCalc.grandTotal}
          settings={state.settings}
          onConfirmReceived={() => handleSaveBillFromUi({ paymentType: "online" })}
          onOpenSettings={() => {
            setShowOnlineModal(false);
            setShowSettings(true);
          }}
          onClose={() => setShowOnlineModal(false)}
        />
      )}

      {/* Barcode Scanner Modal on Bill Tab */}
      {showBillBarcode && (
        <BarcodeScannerModal
          mode="bill"
          products={state.products}
          lang={lang}
          onClose={() => setShowBillBarcode(false)}
          onProductSaved={(prod) => {
            setState((prev) => ({
              ...prev,
              products: [prod, ...prev.products],
            }));
          }}
          onAddToBill={(prod) => {
            handleQuickAddProductToBill(prod, {
              saleType: "qty",
              qty: 1,
              unit: prod.unit,
            });
          }}
        />
      )}

      {/* QR Digital Receipt Modal (shown after any saved bill; parchi behind is ALREADY blank) */}
      {receiptModalBill && (
        <SavedBillReceiptModal
          bill={receiptModalBill}
          settings={state.settings}
          lang={lang}
          onUndo={receiptModalCanUndo ? handleUndoLast : undefined}
          onDone={() => {
            setReceiptModalBill(null);
            setReceiptModalCanUndo(false);
            setDraft(null);
            setShowFullParchi(false);
            setUserCaption("");
            setMunshiCaption("");
            setAnswerCard(null);
          }}
        />
      )}

      {/* Settings Modal */}
      {showSettings && (
        <SettingsView
          state={state}
          onUpdateSettings={(patch: Partial<AppSettings>) => {
            setState((prev) => ({
              ...prev,
              settings: { ...prev.settings, ...patch },
            }));
          }}
          onRestoreState={(next) => {
            setState(next);
            setDraft(null);
            setShowSettings(false);
          }}
          onDeleteAllData={() => {
            void clearPersistedState();
            setState({
              ...DEFAULT_STATE,
              settings: {
                ...DEFAULT_STATE.settings,
                language: state.settings.language,
                setupDone: true,
              },
            });
            setDraft(null);
            setUndoStack([]);
            setActionChips([]);
            setAnswerCard(null);
            setShowSettings(false);
          }}
          onClose={() => setShowSettings(false)}
          onToast={showToast}
        />
      )}

      {/* Toast */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] px-4 py-2.5 rounded-xl bg-ink text-white text-xs font-bold shadow-lg text-center"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
