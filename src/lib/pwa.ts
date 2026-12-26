import { useEffect, useRef, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone ===
        true;
    setIsInstalled(isStandalone || Boolean(window.bolobillNative));

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handlePrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handlePrompt);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handlePrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  return isOnline;
}

const SW_RELOAD_GUARD_KEY = "bolobill_sw_last_reload";
const SW_RELOAD_COOLDOWN_MS = 15_000;

function triggerOneTimeReload() {
  try {
    const last = Number(window.sessionStorage.getItem(SW_RELOAD_GUARD_KEY) || "0");
    const now = Date.now();
    if (last > 0 && now - last < SW_RELOAD_COOLDOWN_MS) {
      return;
    }
    window.sessionStorage.setItem(SW_RELOAD_GUARD_KEY, String(now));
  } catch {
    // Ignore storage errors (e.g. private browsing restrictions)
  }
  window.location.reload();
}

/**
 * Checks for service worker updates on load and when the tab becomes visible.
 * Reloads the app ONCE automatically after a new service worker takes control,
 * deferring the reload until `isSafeToReload` is true (never during recording
 * or while a bill draft is open).
 */
export function useAutoUpdateServiceWorker(isSafeToReload: boolean): void {
  const safeRef = useRef(isSafeToReload);
  const pendingReloadRef = useRef(false);

  safeRef.current = isSafeToReload;

  useEffect(() => {
    if (isSafeToReload && pendingReloadRef.current) {
      pendingReloadRef.current = false;
      triggerOneTimeReload();
    }
  }, [isSafeToReload]);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const hadController = Boolean(navigator.serviceWorker.controller);
    let disposed = false;

    const checkForUpdate = () => {
      if (disposed) return;
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg && !disposed) {
            return reg.update();
          }
        })
        .catch(() => {
          // Offline or registration unavailable — ignore silently
        });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkForUpdate();
      }
    };

    const onControllerChange = () => {
      if (!hadController || disposed) return;
      if (safeRef.current) {
        triggerOneTimeReload();
      } else {
        pendingReloadRef.current = true;
      }
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    checkForUpdate();

    return () => {
      disposed = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);
}
