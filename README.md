# BoloBill (بولو بل)

**Boliye, bill tayyar.** A voice billing and khata app for small Pakistani shops.

Built in Google AI Studio with Gemini for the GDG Cloud Islamabad DevFest 2026 Buildathon.

- Live app: https://bolobill.ai.studio
- AI Studio: https://aistudio.google.com/apps/8da41532-2b6e-4952-b4d2-9ddeab4d43ea

The live app runs on the event's temporary cloud credit, so it may go offline after the credit ends. The steps below run the same app on your own computer.

## What it does

The shopkeeper adds the shop's items and prices once, then says what was sold:

> آدھ پاؤ پتی، پچاس کی چینی، سو کا گھی، دو سرف ایکسل

BoloBill makes the bill. Rs 50 of sugar at Rs 150 per kilo becomes 333 g.

- **Voice billing** in Urdu, with local measures such as pao, adh pao, sawa, dhai and darjan
- **Items** added by voice, barcode, a photo of a rate list, or by hand
- **Cash first**, with change: say "hazaar ka note diya hai"
- **Khata** for regular customers, with part payment
- **Old register scan**: photograph a handwritten khata page. An amount that is not clear is left blank for the shopkeeper to fill, never guessed.
- **QR receipt** on every bill. The customer scans it, with no app and no login.

## How it works

Gemini listens and reads. It returns the items as structured JSON. Every total, weight and change amount is worked out in TypeScript (`src/lib/billMath.ts`), so the model never does the arithmetic.

| Part | Where |
|---|---|
| Voice, register scan and rate list endpoints | `server.ts` |
| Bill maths | `src/lib/billMath.ts` |
| Turning speech into bill actions | `src/lib/voiceActions.ts` |
| Data on the phone (IndexedDB) | `src/lib/db.ts` |
| Bill inside the QR link | `src/lib/qrPayload.ts` |
| Screens | `src/components/` |

Shop data stays in the browser on the shopkeeper's device. Recordings and photos are sent to Gemini to be read.

## Run it

You need Node.js 22.18 or newer and a Gemini API key from https://aistudio.google.com/apikey

```bash
git clone https://github.com/hanova-dev/bolobill-devfest-2026.git
cd bolobill-devfest-2026
npm install --legacy-peer-deps
cp .env.example .env      # put your key in GEMINI_API_KEY
npm run dev               # http://localhost:3000
```

Tests: `npx tsx tests/core.test.ts`

## Limits

- Voice and photo features need internet and a Gemini key, and follow that key's daily quota.
- Tested so far with computer-made voices and sample pages. Testing in a real shop is the next step.

Made by Muhammad Abdul Hanan, COMSATS University Islamabad, Attock Campus.
