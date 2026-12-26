// Android's WebView has no speech, share, download or print of its own.
// This gives the app the same browser functions, backed by the phone.
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { TextToSpeech } from "@capacitor-community/text-to-speech";

interface PhoneVoice {
  lang: string;
  name: string;
  voiceURI: string;
  localService: boolean;
  default: boolean;
}

class PhoneUtterance {
  text: string;
  lang = "ur-PK";
  voice: PhoneVoice | null = null;
  rate = 1;
  pitch = 1;
  volume = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text = "") {
    this.text = text;
  }
}

async function installSpeech(): Promise<void> {
  let voices: PhoneVoice[] = [];
  const loadVoices = async () => {
    const result = await TextToSpeech.getSupportedVoices();
    voices = result.voices.map((v) => ({
      lang: v.lang.replace("_", "-"),
      name: v.name,
      voiceURI: v.voiceURI,
      localService: v.localService,
      default: v.default,
    }));
  };
  try {
    await loadVoices();
  } catch {
    return; // No speech engine on this phone; replies stay on screen
  }

  const events = new EventTarget();
  const synth = Object.assign(events, {
    paused: false,
    getVoices: () => voices,
    resume: () => undefined,
    cancel: () => {
      void TextToSpeech.stop().catch(() => undefined);
    },
    speak: (utter: PhoneUtterance) => {
      if (!utter.text.trim()) {
        utter.onend?.();
        return;
      }
      const index = utter.voice
        ? voices.findIndex((v) => v.voiceURI === utter.voice?.voiceURI)
        : -1;
      TextToSpeech.speak({
        text: utter.text,
        lang: utter.lang,
        rate: utter.rate,
        pitch: utter.pitch,
        volume: utter.volume,
        ...(index >= 0 ? { voice: index } : {}),
      }).then(
        () => utter.onend?.(),
        () => utter.onerror?.()
      );
    },
  });
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  Object.defineProperty(window, "SpeechSynthesisUtterance", {
    value: PhoneUtterance,
    configurable: true,
  });
}

function installShare(): void {
  const share = async (data?: ShareData) => {
    await Share.share({ title: data?.title, text: data?.text, url: data?.url });
  };
  Object.defineProperty(navigator, "share", { value: share, configurable: true });
}

function installFiles(): void {
  window.bolobillNative = {
    // Android asks where to keep the file: Drive, Files, WhatsApp and so on
    async saveText(filename, content) {
      const file = await Filesystem.writeFile({
        path: filename,
        data: content,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      await Share.share({ title: filename, files: [file.uri] }).catch(() => undefined);
    },
  };
}

function installPrint(): void {
  const printer = (window as unknown as { BoloBillPrint?: { print(): void } }).BoloBillPrint;
  if (printer) window.print = () => printer.print();
}

export async function installAndroidBridge(): Promise<void> {
  installShare();
  installFiles();
  installPrint();
  await installSpeech();
}
