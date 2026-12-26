import type { Language } from "../types";
import { formatMoney } from "./billMath";
import { isDevanagariName, numberToHindiWords } from "./hindiSpeech";
import { numberToUrduWords } from "./urduWords";

function urNum(n: number): string {
  return numberToUrduWords(Math.max(0, Math.round(n * 100) / 100));
}

function hiNum(n: number): string {
  return numberToHindiWords(Math.max(0, Math.round(n * 100) / 100));
}

export interface ReplyPair {
  display: string;
  speech: string;
  speechHindi?: string;
}

export function replyAddedToBill(params: {
  lang: Language;
  addedNames: string[];
  grandTotal: number;
  missingRateNames: string[];
  unclearNames: string[];
}): ReplyPair {
  const { lang, addedNames, grandTotal, missingRateNames, unclearNames } = params;
  const list = addedNames.slice(0, 3).join(lang === "ur" ? "، " : ", ");

  if (lang === "en") {
    const parts: string[] = [];
    if (addedNames.length > 0) parts.push(`Added ${list}.`);
    if (grandTotal > 0) parts.push(`Total is Rs ${formatMoney(grandTotal)}.`);
    if (missingRateNames.length > 0) {
      parts.push(`Please tell the rate for ${missingRateNames.join(", ")}.`);
    }
    if (unclearNames.length > 0) {
      parts.push(`Please check ${unclearNames.join(", ")}.`);
    }
    const text = parts.join(" ") || "Added.";
    const shortSpeech =
      grandTotal > 0
        ? missingRateNames.length > 0
          ? `Total ${formatMoney(grandTotal)} rupees. Rate needed.`
          : `Total ${formatMoney(grandTotal)} rupees.`
        : missingRateNames.length > 0
          ? "Please tell the rate."
          : "Added.";
    return { display: text, speech: shortSpeech };
  }

  const displayParts: string[] = [];
  if (addedNames.length > 0) {
    displayParts.push(`${list} شامل ہو گیا۔`);
  }
  if (grandTotal > 0) {
    displayParts.push(`کل ${formatMoney(grandTotal)} روپے۔`);
  }
  if (missingRateNames.length > 0) {
    const miss = missingRateNames.slice(0, 2).join("، ");
    displayParts.push(`${miss} کا ریٹ بتائیں؟`);
  }
  if (unclearNames.length > 0) {
    const unc = unclearNames.slice(0, 2).join("، ");
    displayParts.push(`${unc} ذرا واضح چیک کریں۔`);
  }

  // Keep spoken output short: total, rate question, or unclear check (no product names in hi)
  const speechUrParts: string[] = [];
  const speechHiParts: string[] = [];
  if (grandTotal > 0) {
    speechUrParts.push(`کل ${urNum(grandTotal)} روپے۔`);
    speechHiParts.push(`कुल ${hiNum(grandTotal)} रुपये।`);
  }
  if (missingRateNames.length > 0) {
    speechUrParts.push("ریٹ بتائیں؟");
    speechHiParts.push("रेट बताएं?");
  } else if (unclearNames.length > 0) {
    speechUrParts.push("دوبارہ چیک کریں۔");
    speechHiParts.push("दोबारा चेक करें।");
  }

  return {
    display: displayParts.join(" ") || "شامل ہو گیا۔",
    speech: speechUrParts.join(" ") || "شامل ہو گیا۔",
    speechHindi: speechHiParts.join(" ") || "शामिल हो गया।",
  };
}

export function replyUpdatedOrRemoved(params: {
  lang: Language;
  verb: "updated" | "removed" | "cleared";
  name?: string;
  grandTotal: number;
}): ReplyPair {
  const { lang, verb, name, grandTotal } = params;
  if (verb === "cleared") {
    return lang === "en"
      ? { display: "Bill cleared.", speech: "Bill cleared." }
      : {
          display: "پرچی صاف ہو گئی۔",
          speech: "پرچی صاف ہو گئی۔",
          speechHindi: "पर्ची साफ़ हो गई।",
        };
  }
  if (lang === "en") {
    const action = verb === "updated" ? `Updated ${name || "item"}.` : `Removed ${name || "item"}.`;
    const tot = grandTotal > 0 ? ` Total is Rs ${formatMoney(grandTotal)}.` : "";
    const shortSpeech =
      grandTotal > 0
        ? `Total ${formatMoney(grandTotal)} rupees.`
        : verb === "updated"
          ? "Updated."
          : "Removed.";
    return { display: action + tot, speech: shortSpeech };
  }
  const action =
    verb === "updated"
      ? `${name || "سامان"} تبدیل ہو گیا۔`
      : `${name || "سامان"} ہٹا دیا گیا۔`;
  return {
    display: grandTotal > 0 ? `${action} کل ${formatMoney(grandTotal)} روپے۔` : action,
    speech:
      grandTotal > 0
        ? `کل ${urNum(grandTotal)} روپے۔`
        : verb === "updated"
          ? "تبدیل ہو گیا۔"
          : "ہٹا دیا گیا۔",
    speechHindi:
      grandTotal > 0
        ? `कुल ${hiNum(grandTotal)} रुपये।`
        : verb === "updated"
          ? "तब्दील हो गया।"
          : "हटा दिया गया।",
  };
}

export function replyChangeDue(params: {
  lang: Language;
  total: number;
  tendered: number;
  changeDue: number;
}): ReplyPair {
  const { lang, total, tendered, changeDue } = params;
  if (changeDue > 0) {
    if (lang === "en") {
      return {
        display: `Bill is Rs ${formatMoney(total)}. From Rs ${formatMoney(tendered)}, return Rs ${formatMoney(changeDue)}.`,
        speech: `Return ${formatMoney(changeDue)} rupees.`,
      };
    }
    return {
      display: `بل ${formatMoney(total)} روپے، ${formatMoney(tendered)} میں سے ${formatMoney(changeDue)} روپے واپس۔`,
      speech: `${urNum(changeDue)} روپے واپس کریں۔`,
      speechHindi: `${hiNum(changeDue)} रुपये वापस करें।`,
    };
  }
  const short = Math.max(0, total - tendered);
  if (short > 0) {
    if (lang === "en") {
      return {
        display: `Rs ${formatMoney(tendered)} received. Rs ${formatMoney(short)} more needed.`,
        speech: `${formatMoney(short)} rupees more needed.`,
      };
    }
    return {
      display: `${formatMoney(tendered)} ملے، ${formatMoney(short)} روپے اور باقی ہیں۔`,
      speech: `${urNum(short)} روپے اور باقی ہیں۔`,
      speechHindi: `${hiNum(short)} रुपये और बाक़ी हैं।`,
    };
  }
  if (lang === "en") {
    return {
      display: `Exact amount Rs ${formatMoney(total)}.`,
      speech: `Exact ${formatMoney(total)} rupees.`,
    };
  }
  return {
    display: `پوری رقم ${formatMoney(total)} روپے ہے۔`,
    speech: `پوری رقم ${urNum(total)} روپے۔`,
    speechHindi: `पूरी रक़म ${hiNum(total)} रुपये।`,
  };
}

export function replyConfirmSave(params: {
  lang: Language;
  kind: "cash" | "online" | "khata" | "split";
  total: number;
  customerName?: string;
  paidNow?: number;
  khataDue?: number;
}): ReplyPair {
  const { lang, kind, total, customerName, paidNow, khataDue } = params;
  const devName = isDevanagariName(customerName) ? customerName!.trim() : "";

  if (kind === "cash") {
    return lang === "en"
      ? {
          display: `Total is Rs ${formatMoney(total)}. Cash received?`,
          speech: `Total ${formatMoney(total)} rupees. Cash received?`,
        }
      : {
          display: `کل ${formatMoney(total)} روپے۔ پیسے مل گئے؟`,
          speech: `کل ${urNum(total)} روپے۔ کیا پیسے مل گئے؟`,
          speechHindi: `कुल ${hiNum(total)} रुपये। क्या पैसे मिल गए?`,
        };
  }
  if (kind === "online") {
    return lang === "en"
      ? {
          display: `Total Rs ${formatMoney(total)}. Did the online payment arrive in your account?`,
          speech: `Total ${formatMoney(total)} rupees. Online payment received?`,
        }
      : {
          display: `کل ${formatMoney(total)} روپے۔ آن لائن رقم اکاؤنٹ میں آ گئی؟`,
          speech: `کل ${urNum(total)} روپے۔ آن لائن رقم آ گئی؟`,
          speechHindi: `कुल ${hiNum(total)} रुपये। ऑनलाइन रक़म आ गई?`,
        };
  }
  if (kind === "split") {
    return lang === "en"
      ? {
          display: `Total Rs ${formatMoney(total)}. Paid Rs ${formatMoney(paidNow ?? 0)}, remaining Rs ${formatMoney(khataDue ?? 0)} to ${customerName}'s khata. Save?`,
          speech: `Remaining ${formatMoney(khataDue ?? 0)} rupees to khata. Save?`,
        }
      : {
          display: `کل ${formatMoney(total)}، وصول ${formatMoney(paidNow ?? 0)}، باقی ${formatMoney(khataDue ?? 0)} روپے ${customerName} کے کھاتے میں۔ لکھ دوں؟`,
          speech: `باقی ${urNum(khataDue ?? 0)} روپے کھاتے میں لکھ دوں؟`,
          speechHindi: `बाक़ी ${hiNum(khataDue ?? 0)} रुपये ${devName ? `${devName} के ` : ""}खाता में लिख दूँ?`,
        };
  }
  return lang === "en"
    ? {
        display: `Save Rs ${formatMoney(total)} to ${customerName}'s khata?`,
        speech: `Save ${formatMoney(total)} rupees to khata?`,
      }
    : {
        display: `${formatMoney(total)} روپے ${customerName} کے کھاتے میں لکھ دوں؟`,
        speech: `${urNum(total)} روپے کھاتے میں لکھ دوں؟`,
        speechHindi: `${hiNum(total)} रुपये ${devName ? `${devName} के ` : ""}खाता में लिख दूँ?`,
      };
}

export function replyBillSaved(params: {
  lang: Language;
  kind: "cash" | "online" | "khata" | "split";
  total: number;
  changeGiven?: number | null;
  customerName?: string | null;
  khataAmount?: number;
}): ReplyPair {
  const { lang, kind, total, changeGiven, customerName, khataAmount } = params;
  const devName = isDevanagariName(customerName) ? customerName!.trim() : "";

  if (lang === "en") {
    if (kind === "cash") {
      const ch = changeGiven && changeGiven > 0 ? ` Return Rs ${formatMoney(changeGiven)}.` : "";
      const display = `Cash bill Rs ${formatMoney(total)} saved.${ch} Ready for next customer.`;
      const speech =
        changeGiven && changeGiven > 0
          ? `Saved. Return ${formatMoney(changeGiven)} rupees.`
          : `Cash ${formatMoney(total)} rupees saved.`;
      return { display, speech };
    }
    if (kind === "online") {
      return {
        display: `Online bill Rs ${formatMoney(total)} saved. Ready for next customer.`,
        speech: `Online ${formatMoney(total)} rupees saved.`,
      };
    }
    if (kind === "split") {
      return {
        display: `Saved. Rs ${formatMoney(khataAmount ?? 0)} added to ${customerName}'s khata.`,
        speech: `Saved. ${formatMoney(khataAmount ?? 0)} rupees to khata.`,
      };
    }
    return {
      display: `Saved Rs ${formatMoney(total)} to ${customerName}'s khata.`,
      speech: `${formatMoney(total)} rupees saved to khata.`,
    };
  }

  if (kind === "cash") {
    const chDisp = changeGiven && changeGiven > 0 ? ` ${formatMoney(changeGiven)} روپے واپس کریں۔` : "";
    if (changeGiven && changeGiven > 0) {
      return {
        display: `نقد بل ${formatMoney(total)} روپے محفوظ ہو گیا۔${chDisp}`,
        speech: `نقد ${urNum(total)} روپے محفوظ۔ ${urNum(changeGiven)} روپے واپس کریں۔`,
        speechHindi: `नक़द ${hiNum(total)} रुपये महफ़ूज़। ${hiNum(changeGiven)} रुपये वापस करें।`,
      };
    }
    return {
      display: `نقد بل ${formatMoney(total)} روپے محفوظ ہو گیا۔`,
      speech: `نقد ${urNum(total)} روپے محفوظ ہو گیا۔`,
      speechHindi: `नक़द ${hiNum(total)} रुपये महफ़ूज़ हो गया।`,
    };
  }
  if (kind === "online") {
    return {
      display: `آن لائن بل ${formatMoney(total)} روپے محفوظ ہو گیا۔`,
      speech: `آن لائن ${urNum(total)} روپے محفوظ ہو گیا۔`,
      speechHindi: `ऑनलाइन ${hiNum(total)} रुपये महफ़ूज़ हो गया।`,
    };
  }
  if (kind === "split") {
    return {
      display: `بل محفوظ، ${formatMoney(khataAmount ?? 0)} روپے ${customerName || ""} کے کھاتے میں لکھ دیے۔`,
      speech: `${urNum(khataAmount ?? 0)} روپے کھاتے میں لکھ دیے۔`,
      speechHindi: `${hiNum(khataAmount ?? 0)} रुपये ${devName ? `${devName} के ` : ""}खाता में लिख दिए।`,
    };
  }
  return {
    display: `${formatMoney(total)} روپے ${customerName || ""} کے کھاتے میں لکھ دیے۔`,
    speech: `${urNum(total)} روپے کھاتے میں لکھ دیے۔`,
    speechHindi: `${hiNum(total)} रुपये ${devName ? `${devName} के ` : ""}खाता में लिख दिए।`,
  };
}

export function replyBalance(params: {
  lang: Language;
  name: string;
  balance: number;
}): ReplyPair {
  const { lang, name, balance } = params;
  const devName = isDevanagariName(name) ? name.trim() : "";

  if (balance <= 0) {
    return lang === "en"
      ? { display: `${name}'s account is settled.`, speech: "Account is settled." }
      : {
          display: `${name} کا حساب صاف ہے۔`,
          speech: "حساب صاف ہے۔",
          speechHindi: `${devName ? `${devName} का ` : ""}हिसाब साफ़ है।`,
        };
  }
  return lang === "en"
    ? {
        display: `${name} owes Rs ${formatMoney(balance)}.`,
        speech: `Balance ${formatMoney(balance)} rupees.`,
      }
    : {
        display: `${name} کے ذمے ${formatMoney(balance)} روپے باقی ہیں۔`,
        speech: `${urNum(balance)} روپے باقی ہیں۔`,
        speechHindi: `${devName ? `${devName} के ` : ""}${hiNum(balance)} रुपये बाक़ी हैं।`,
      };
}

export function replyTopDebtors(params: {
  lang: Language;
  totalReceivable: number;
  topName?: string;
  topBalance?: number;
  count: number;
}): ReplyPair {
  const { lang, totalReceivable, topName, topBalance, count } = params;
  if (count === 0 || !topName) {
    return lang === "en"
      ? { display: "No pending khata balances.", speech: "No pending balances." }
      : {
          display: "ابھی کسی کا ادھار باقی نہیں ہے۔",
          speech: "ابھی کوئی ادھار باقی نہیں۔",
          speechHindi: "अभी कोई उधार बाक़ी नहीं।",
        };
  }
  return lang === "en"
    ? {
        display: `Total pending Rs ${formatMoney(totalReceivable)}. Highest: ${topName} (Rs ${formatMoney(topBalance ?? 0)}).`,
        speech: `Total pending ${formatMoney(totalReceivable)} rupees.`,
      }
    : {
        display: `کل باقی ادھار ${formatMoney(totalReceivable)} روپے۔ سب سے زیادہ ${topName}: ${formatMoney(topBalance ?? 0)} روپے۔`,
        speech: `کل باقی ادھار ${urNum(totalReceivable)} روپے ہے۔`,
        speechHindi: `कुल बाक़ी उधार ${hiNum(totalReceivable)} रुपये है।`,
      };
}

export function replySalesSummary(params: {
  lang: Language;
  period: "today" | "yesterday" | "last_7_days";
  totalSales: number;
  cashSales: number;
  khataSales: number;
}): ReplyPair {
  const { lang, period, totalSales, cashSales, khataSales } = params;
  const labelUr = period === "today" ? "آج" : period === "yesterday" ? "کل" : "پچھلے سات دن";
  const labelHi = period === "today" ? "आज" : period === "yesterday" ? "कल" : "पिछले सात दिन";
  const labelEn = period === "today" ? "Today" : period === "yesterday" ? "Yesterday" : "Last 7 days";
  if (lang === "en") {
    return {
      display: `${labelEn}: Rs ${formatMoney(totalSales)} total (cash ${formatMoney(cashSales)}, khata ${formatMoney(khataSales)}).`,
      speech: `${labelEn} total ${formatMoney(totalSales)} rupees.`,
    };
  }
  return {
    display: `${labelUr} کی فروخت ${formatMoney(totalSales)} روپے (نقد ${formatMoney(cashSales)}، ادھار ${formatMoney(khataSales)})۔`,
    speech: `${labelUr} کی کل فروخت ${urNum(totalSales)} روپے۔`,
    speechHindi: `${labelHi} की कुल सेल ${hiNum(totalSales)} रुपये।`,
  };
}

export function replyRateUpdated(params: {
  lang: Language;
  name: string;
  price: number;
  unit: string;
}): ReplyPair {
  const { lang, name, price, unit } = params;
  const devName = isDevanagariName(name) ? name.trim() : "";
  return lang === "en"
    ? {
        display: `${name} rate updated to Rs ${formatMoney(price)}/${unit}.`,
        speech: `Rate updated to ${formatMoney(price)} rupees.`,
      }
    : {
        display: `${name} کا نیا ریٹ ${formatMoney(price)} روپے فی ${unit} محفوظ ہو گیا۔`,
        speech: `نیا ریٹ ${urNum(price)} روپے محفوظ ہو گیا۔`,
        speechHindi: `${devName ? `${devName} का ` : ""}नया रेट ${hiNum(price)} रुपये महफ़ूज़ हो गया।`,
      };
}

export function replyProductsForReview(params: {
  lang: Language;
  count: number;
}): ReplyPair {
  const { lang, count } = params;
  return lang === "en"
    ? {
        display: `${count} item${count === 1 ? "" : "s"} ready to review.`,
        speech: `${count} items ready.`,
      }
    : {
        display: `${count} سامان فہرست میں آ گئے ہیں، چیک کر کے محفوظ کریں۔`,
        speech: `${urNum(count)} سامان چیک کریں۔`,
        speechHindi: `${hiNum(count)} सामान चेक करें।`,
      };
}

export function replyAmbiguousCustomer(params: {
  lang: Language;
  names: string[];
}): ReplyPair {
  const joined = params.names.slice(0, 3).join(params.lang === "ur" ? " یا " : " or ");
  return params.lang === "en"
    ? { display: `Which customer: ${joined}?`, speech: "Which customer?" }
    : {
        display: `کون سے گاہک: ${joined}؟`,
        speech: "کون سے گاہک؟",
        speechHindi: "कौन से ग्राहक?",
      };
}

export function replyPaymentMismatch(params: {
  lang: Language;
  billTotal: number;
  spokenAmount: number;
}): ReplyPair {
  const { lang, billTotal, spokenAmount } = params;
  if (lang === "en") {
    return {
      display: `Bill total is Rs ${formatMoney(billTotal)}, but heard Rs ${formatMoney(spokenAmount)}. Check the amount before saving?`,
      speech: `Bill is ${formatMoney(billTotal)} rupees, but you said ${formatMoney(spokenAmount)}. Which amount is right?`,
    };
  }
  return {
    display: `بل ${formatMoney(billTotal)} روپے ہے لیکن آواز میں ${formatMoney(spokenAmount)} روپے سنا گیا۔ صحیح رقم بتائیں یا پرچی چیک کریں؟`,
    speech: `بل ${urNum(billTotal)} روپے ہے، آپ نے ${urNum(spokenAmount)} کہا۔ صحیح رقم کون سی ہے؟`,
    speechHindi: `बिल ${hiNum(billTotal)} रुपये है, आपने ${hiNum(spokenAmount)} कहा। सही रक़म कौन सी है?`,
  };
}

export function replyUnclear(lang: Language): ReplyPair {
  return lang === "en"
    ? {
        display: "Sorry, I did not catch that clearly. Please say again.",
        speech: "Please say again.",
      }
    : {
        display: "معاف کیجیے، آواز واضح نہیں آئی۔ براہ کرم دوبارہ بولیں۔",
        speech: "معاف کیجیے، دوبارہ بولیں۔",
        speechHindi: "माफ़ कीजिए, दोबारा बोलें।",
      };
}
