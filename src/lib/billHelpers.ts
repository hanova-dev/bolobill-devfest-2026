import type { BillItem, Unit } from "../types";
import { generateId } from "./billMath";

export function createBlankItem(): BillItem {
  return {
    id: generateId("item"),
    productId: null,
    nameUrdu: "",
    nameEnglish: "",
    emoji: "🛒",
    saleType: "qty",
    quantity: 1,
    unit: "kg" as Unit,
    localLabelUrdu: null,
    localLabelEnglish: null,
    ratePerUnit: null,
    rateUnit: "kg" as Unit,
    fixedAmount: null,
  };
}

export const QUICK_WEIGHT_PRESETS: Array<{
  labelUr: string;
  labelEn: string;
  qty: number;
  unit: Unit;
  localUr: string | null;
  localEn: string | null;
}> = [
  { labelUr: "آدھ پاؤ", labelEn: "Adh pao", qty: 125, unit: "g", localUr: "آدھ پاؤ", localEn: "Adh pao" },
  { labelUr: "پاؤ", labelEn: "Pao", qty: 250, unit: "g", localUr: "پاؤ", localEn: "Pao" },
  { labelUr: "آدھا کلو", labelEn: "Half kg", qty: 500, unit: "g", localUr: "آدھا کلو", localEn: "Half kg" },
  { labelUr: "1 کلو", labelEn: "1 kg", qty: 1, unit: "kg", localUr: null, localEn: null },
];

export const QUICK_VOLUME_PRESETS: Array<{
  labelUr: string;
  labelEn: string;
  qty: number;
  unit: Unit;
  localUr: string | null;
  localEn: string | null;
}> = [
  { labelUr: "پاؤ", labelEn: "Pao", qty: 250, unit: "ml", localUr: "پاؤ", localEn: "Pao" },
  { labelUr: "آدھا لیٹر", labelEn: "Half L", qty: 500, unit: "ml", localUr: "آدھا لیٹر", localEn: "Half litre" },
  { labelUr: "1 لیٹر", labelEn: "1 L", qty: 1, unit: "litre", localUr: null, localEn: null },
];

export const QUICK_AMOUNT_PRESETS = [20, 50, 100, 200, 500];

export const QUICK_COUNT_PRESETS = [1, 2, 3, 5, 6, 12];

export const QUICK_UNIT_PRESETS: Array<{
  labelUr: string;
  labelEn: string;
  qty: number;
  unit: Unit;
  rateUnit: Unit;
  localUr: string | null;
  localEn: string | null;
}> = [
  { labelUr: "آدھ پاؤ", labelEn: "Adh pao", qty: 125, unit: "g", rateUnit: "kg", localUr: "آدھ پاؤ", localEn: "Adh pao" },
  { labelUr: "پاؤ", labelEn: "Pao", qty: 250, unit: "g", rateUnit: "kg", localUr: "پاؤ", localEn: "Pao" },
  { labelUr: "آدھا کلو", labelEn: "Half kg", qty: 500, unit: "g", rateUnit: "kg", localUr: "آدھا کلو", localEn: "Half kg" },
  { labelUr: "تین پاؤ", labelEn: "Teen pao", qty: 750, unit: "g", rateUnit: "kg", localUr: "تین پاؤ", localEn: "Teen pao" },
  { labelUr: "1 کلو", labelEn: "1 kg", qty: 1, unit: "kg", rateUnit: "kg", localUr: null, localEn: null },
  { labelUr: "سوا کلو", labelEn: "Sawa kg", qty: 1.25, unit: "kg", rateUnit: "kg", localUr: "سوا کلو", localEn: "Sawa kg" },
  { labelUr: "ڈیڑھ کلو", labelEn: "Derh kg", qty: 1.5, unit: "kg", rateUnit: "kg", localUr: "ڈیڑھ کلو", localEn: "Derh kg" },
  { labelUr: "ڈھائی کلو", labelEn: "Dhai kg", qty: 2.5, unit: "kg", rateUnit: "kg", localUr: "ڈھائی کلو", localEn: "Dhai kg" },
  { labelUr: "1 درجن", labelEn: "Dozen", qty: 12, unit: "piece", rateUnit: "dozen", localUr: "درجن", localEn: "Dozen" },
];
