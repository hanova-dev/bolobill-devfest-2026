import "@fontsource/noto-naskh-arabic/400.css";
import "@fontsource/noto-naskh-arabic/600.css";
import "@fontsource/noto-naskh-arabic/700.css";
import "@fontsource/noto-nastaliq-urdu/400.css";
import "@fontsource/noto-nastaliq-urdu/700.css";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/800.css";
import { Capacitor } from "@capacitor/core";
import { installLocalApi } from "./localApi";

export async function installStandalone(): Promise<void> {
  installLocalApi();
  if (Capacitor.isNativePlatform()) {
    const { installAndroidBridge } = await import("./androidBridge");
    await installAndroidBridge();
  }
}
