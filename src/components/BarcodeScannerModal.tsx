import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { Camera, Check, Mic, ScanBarcode, X } from "lucide-react";
import type { Language, Product } from "../types";
import {
  SELLING_UNITS,
  formatMoney,
  getUnitMeta,
  normalizeUnitName,
} from "../lib/billMath";
import {
  createProductRecord,
  lookupBarcodeOpenFoodFacts,
  pickBestProduct,
  playScannerBeep,
} from "../lib/catalogue";
import { COPY } from "../lib/i18n";
import { sendVoiceTurn } from "../lib/voiceClient";
import { startVoiceTurnRecorder } from "../lib/voiceRecorder";

interface BarcodeScannerModalProps {
  mode: "catalogue" | "bill";
  products: Product[];
  lang: Language;
  onClose: () => void;
  onProductSaved: (product: Product) => void;
  onAddToBill?: (product: Product) => void;
  onVoiceLookup?: () => Promise<{ nameUrdu?: string; pricePerUnit?: number } | null>;
}

interface NativeBarcodeDetector {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

export function BarcodeScannerModal({
  mode,
  products,
  lang,
  onClose,
  onProductSaved,
  onAddToBill,
}: BarcodeScannerModalProps) {
  const t = COPY[lang];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const productsRef = useRef(products);
  productsRef.current = products;

  const pendingBarcodeRef = useRef<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recentNotice, setRecentNotice] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [pendingBarcode, setPendingBarcode] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [nameUrdu, setNameUrdu] = useState("");
  const [alias, setAlias] = useState("");
  const [unit, setUnit] = useState("piece");
  const [priceStr, setPriceStr] = useState("");
  const [savingVoice, setSavingVoice] = useState(false);

  const setActivePendingBarcode = (code: string | null) => {
    pendingBarcodeRef.current = code;
    setPendingBarcode(code);
  };

  const handleDetected = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    const now = Date.now();
    // Wait until user saves or dismisses current new-barcode prompt (using ref avoids stale camera closure!)
    if (pendingBarcodeRef.current) return;
    // Debounce same barcode for 2.2s so continuous scanning stays pleasant
    if (lastScannedRef.current.code === code && now - lastScannedRef.current.at < 2200) {
      return;
    }
    lastScannedRef.current = { code, at: now };
    playScannerBeep();

    const existing = pickBestProduct(productsRef.current, "", undefined, code);
    if (existing) {
      if (mode === "bill" && onAddToBill) {
        onAddToBill(existing);
        setRecentNotice(
          `${existing.nameUrdu} (Rs ${formatMoney(existing.pricePerUnit)}) — ${t.barcodeAddedToBill}`
        );
      } else {
        setRecentNotice(`${existing.nameUrdu} (Rs ${formatMoney(existing.pricePerUnit)})`);
      }
      window.setTimeout(() => setRecentNotice(null), 2200);
      return;
    }

    // Unknown barcode -> lock ref synchronously and open inline prompt while looking up at most once
    setActivePendingBarcode(code);
    setNameUrdu("");
    setAlias("");
    setUnit("piece");
    setPriceStr("");
    setLookingUp(true);
    const found = await lookupBarcodeOpenFoodFacts(code);
    setLookingUp(false);
    if (found && pendingBarcodeRef.current === code) {
      setNameUrdu(found.name);
      setAlias(found.name);
    }
  };

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let zxingControls: { stop: () => void } | null = null;

    async function startCamera() {
      try {
        const hasNative =
          typeof window !== "undefined" &&
          "BarcodeDetector" in window &&
          typeof (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector === "function";

        if (hasNative) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" } },
            audio: false,
          });
          if (!active) {
            stream.getTracks().forEach((tr) => tr.stop());
            return;
          }
          const video = videoRef.current;
          if (!video) return;
          video.srcObject = stream;
          await video.play();

          const DetectorCtor = (
            window as unknown as {
              BarcodeDetector: new (opts?: { formats: string[] }) => NativeBarcodeDetector;
            }
          ).BarcodeDetector;
          const detector = new DetectorCtor({
            formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "qr_code"],
          });

          const tick = async () => {
            if (!active || !videoRef.current) return;
            try {
              const results = await detector.detect(videoRef.current);
              if (results.length > 0 && results[0].rawValue) {
                void handleDetected(results[0].rawValue);
              }
            } catch {
              // Ignore single-frame detection errors
            }
            rafId = window.requestAnimationFrame(() => {
              void tick();
            });
          };
          void tick();
          return;
        }

        // Bundled @zxing/browser fallback for Safari / iOS / older browsers
        const reader = new BrowserMultiFormatReader();
        const video = videoRef.current;
        if (!video) return;
        zxingControls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } }, audio: false },
          video,
          (result) => {
            if (!active || !result) return;
            const text = result.getText();
            if (text) {
              void handleDetected(text);
            }
          }
        );
      } catch {
        if (active) {
          setCameraError(
            lang === "ur"
              ? "کیمرہ نہیں کھل سکا۔ اجازت چیک کریں یا نیچے بارکوڈ نمبر لکھیں۔"
              : "Could not open camera. Check permission or enter barcode below."
          );
        }
      }
    }

    void startCamera();

    return () => {
      active = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (zxingControls) {
        try {
          zxingControls.stop();
        } catch {
          // Ignore
        }
      }
      if (stream) {
        stream.getTracks().forEach((tr) => tr.stop());
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSaveNewProduct() {
    if (!pendingBarcode) return;
    const cleanName = nameUrdu.trim() || alias.trim();
    const price = Number(priceStr);
    if (!cleanName || !Number.isFinite(price) || price <= 0) return;
    const prod = createProductRecord({
      nameUrdu: cleanName,
      alias: alias.trim(),
      unit: normalizeUnitName(unit, "piece"),
      pricePerUnit: price,
      barcode: pendingBarcode,
    });
    onProductSaved(prod);
    if (mode === "bill" && onAddToBill) {
      onAddToBill(prod);
    }
    setRecentNotice(
      `${prod.nameUrdu} (Rs ${formatMoney(prod.pricePerUnit)}) — ${
        mode === "bill" ? t.barcodeAddedToBill : t.savedToItemsToast
      }`
    );
    window.setTimeout(() => setRecentNotice(null), 2400);
    setActivePendingBarcode(null);
    setNameUrdu("");
    setAlias("");
    setPriceStr("");
  }

  async function handleQuickVoiceHint() {
    setSavingVoice(true);
    try {
      const rec = await startVoiceTurnRecorder({
        maxDurationMs: 10_000,
        silenceStopMs: 1_100,
        onComplete: async (result) => {
          if (!result.hadSpeech) {
            setSavingVoice(false);
            return;
          }
          const resp = await sendVoiceTurn({
            wavBase64: result.wavBase64,
            context: "catalogue",
            vocab: { products: productsRef.current, customers: [] },
          });
          if (resp.ok) {
            const p =
              resp.data.products?.[0] ??
              resp.data.actions.find((a) => a.type === "add_products")?.products?.[0];
            if (p) {
              if (p.nameUrdu) setNameUrdu(p.nameUrdu);
              if (p.alias) setAlias(p.alias);
              if (p.pricePerUnit && p.pricePerUnit > 0) setPriceStr(String(p.pricePerUnit));
              if (p.unit) setUnit(normalizeUnitName(p.unit, "piece"));
            } else if (resp.data.transcriptUrdu) {
              setNameUrdu(resp.data.transcriptUrdu);
            }
          }
          setSavingVoice(false);
        },
        onError: () => setSavingVoice(false),
      });
      // Automatically release after 10s safety handled inside recorder
      void rec;
    } catch {
      setSavingVoice(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-ink/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-parchi rounded-t-3xl sm:rounded-3xl overflow-hidden border border-rule-strong max-h-[92dvh] flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-rule">
          <div className="flex items-center gap-2">
            <ScanBarcode className="w-5 h-5 text-bottle" />
            <h2 className="font-urdu-display text-lg font-bold text-ink">
              {t.addBarcodeBtn}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-10 h-10 rounded-full bg-cream border border-rule flex items-center justify-center text-ink"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live camera preview */}
        <div className="relative bg-black aspect-[4/3] w-full overflow-hidden shrink-0">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          {!cameraError && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-56 h-36 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
            </div>
          )}
          {cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-5 text-center bg-ink text-white">
              <Camera className="w-8 h-8 opacity-75" />
              <p className="text-sm leading-relaxed">{cameraError}</p>
            </div>
          )}
          {recentNotice && (
            <div className="absolute top-3 inset-x-3 rounded-xl bg-bottle text-white px-3 py-2 text-xs font-bold flex items-center gap-2 shadow-md">
              <Check className="w-4 h-4 shrink-0" />
              <span className="truncate">{recentNotice}</span>
            </div>
          )}
        </div>

        {/* Bottom panel: either New Barcode Quick-Add OR Manual Code Fallback */}
        <div className="p-4 overflow-y-auto space-y-3">
          {pendingBarcode ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-ink">
                    {t.barcodePromptTitle}
                  </div>
                  <div className="font-digits text-xs text-ink-muted">
                    {pendingBarcode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleQuickVoiceHint()}
                  disabled={savingVoice}
                  className="min-h-[40px] px-3 rounded-xl bg-bottle-soft text-bottle text-xs font-bold flex items-center gap-1.5"
                >
                  <Mic className="w-4 h-4" />
                  <span>{savingVoice ? t.listening : t.addVoiceBulkBtn}</span>
                </button>
              </div>

              {lookingUp ? (
                <p className="text-xs text-ink-muted">{t.barcodeLookingUp}</p>
              ) : (
                <p className="text-xs text-marigold-ink font-medium">
                  {t.barcodeNotFound}
                </p>
              )}

              <input
                type="text"
                value={nameUrdu}
                onChange={(e) => setNameUrdu(e.target.value)}
                placeholder={t.productNameUrLabel}
                className="w-full min-h-[46px] px-3 rounded-xl bg-cream border border-rule-strong text-sm font-medium text-ink"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  inputMode="decimal"
                  value={priceStr}
                  onChange={(e) => setPriceStr(e.target.value)}
                  placeholder={t.productPriceLabel}
                  className="w-full min-h-[46px] px-3 rounded-xl bg-cream border border-rule-strong font-digits text-base font-bold text-ink"
                />
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full min-h-[46px] px-3 rounded-xl bg-cream border border-rule-strong text-sm font-semibold text-ink"
                >
                  {SELLING_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {lang === "ur" ? getUnitMeta(u).labelUr : getUnitMeta(u).labelEn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setActivePendingBarcode(null)}
                  className="flex-1 min-h-[48px] rounded-xl bg-cream border border-rule-strong text-ink text-sm font-bold"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveNewProduct()}
                  disabled={!nameUrdu.trim() || !(Number(priceStr) > 0)}
                  className="flex-[2] min-h-[48px] rounded-xl bg-bottle disabled:opacity-45 text-white text-sm font-bold"
                >
                  {t.barcodeSaveAndContinue}
                </button>
              </div>
            </div>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (manualCode.trim()) {
                  void handleDetected(manualCode);
                  setManualCode("");
                }
              }}
            >
              <input
                type="text"
                inputMode="numeric"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={
                  lang === "ur"
                    ? "یا بارکوڈ نمبر لکھیں..."
                    : "Or type barcode number..."
                }
                className="flex-1 min-w-0 min-h-[46px] px-3 rounded-xl bg-cream border border-rule-strong font-digits text-sm text-ink"
              />
              <button
                type="submit"
                className="min-h-[46px] px-4 rounded-xl bg-bottle text-white text-sm font-bold shrink-0"
              >
                {t.addItem}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
