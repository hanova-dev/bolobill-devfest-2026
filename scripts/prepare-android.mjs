// Turns the plain Capacitor project (made by `npx cap add android`) into BoloBill:
// permissions, icon, splash screen, print support and release signing.
import fs from "node:fs";
import path from "node:path";

const main = "android/app/src/main";
const res = `${main}/res`;

function edit(file, change) {
  const before = fs.readFileSync(file, "utf8");
  const after = change(before);
  if (after === before) throw new Error(`Nothing changed in ${file}`);
  fs.writeFileSync(file, after);
}

edit(`${main}/AndroidManifest.xml`, (xml) =>
  xml
    .replace('android:allowBackup="true"', 'android:allowBackup="false"')
    .replace(
      "</manifest>",
      `    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <uses-feature android:name="android.hardware.microphone" android:required="false" />

    <queries>
        <intent>
            <action android:name="android.intent.action.TTS_SERVICE" />
        </intent>
    </queries>
</manifest>`
    )
);

fs.copyFileSync(
  "native/MainActivity.java",
  `${main}/java/pk/bolobill/app/MainActivity.java`
);

// Icon and splash screen
for (const dir of fs.readdirSync(res)) {
  if (!/^(mipmap|drawable)/.test(dir)) continue;
  for (const file of fs.readdirSync(path.join(res, dir))) {
    if (/^(ic_launcher|splash)/.test(file)) fs.rmSync(path.join(res, dir, file));
  }
}
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
fs.mkdirSync(`${res}/drawable-nodpi`, { recursive: true });
fs.copyFileSync("public/pwa-maskable-512x512.png", `${res}/drawable-nodpi/launcher_art.png`);
for (const name of ["ic_launcher.png", "ic_launcher_round.png"]) {
  fs.copyFileSync("public/pwa-192x192.png", `${res}/mipmap-xxxhdpi/${name}`);
}
fs.rmSync(`${res}/values/ic_launcher_background.xml`, { force: true });
write(
  `${res}/values/bolobill.xml`,
  '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="bottle">#14452F</color>\n</resources>\n'
);
const adaptiveIcon = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/bottle" />
    <foreground android:drawable="@drawable/launcher_art" />
</adaptive-icon>
`;
write(`${res}/mipmap-anydpi-v26/ic_launcher.xml`, adaptiveIcon);
write(`${res}/mipmap-anydpi-v26/ic_launcher_round.xml`, adaptiveIcon);
write(
  `${res}/drawable/splash.xml`,
  `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/bottle" />
    <item
        android:width="240dp"
        android:height="240dp"
        android:drawable="@drawable/launcher_art"
        android:gravity="center" />
</layer-list>
`
);

const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
edit("android/app/build.gradle", (gradle) =>
  gradle
    .replace('versionName "1.0"', `versionName "${version}"`)
    .replace(
      "    buildTypes {",
      `    signingConfigs {
        release {
            storeFile file(System.getenv("BOLOBILL_KEYSTORE"))
            storePassword System.getenv("BOLOBILL_KEYSTORE_PASSWORD")
            keyAlias "bolobill"
            keyPassword System.getenv("BOLOBILL_KEYSTORE_PASSWORD")
        }
    }
    buildTypes {`
    )
    .replace(
      "            minifyEnabled false",
      "            signingConfig signingConfigs.release\n            minifyEnabled false"
    )
);
console.log(`Android project ready, version ${version}`);
