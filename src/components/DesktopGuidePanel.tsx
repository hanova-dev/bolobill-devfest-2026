import { BookOpen, CheckCircle2, Mic, MessageCircle } from "lucide-react";
import type { Language } from "../types";
import { COPY } from "../lib/i18n";

interface DesktopGuidePanelProps {
  lang: Language;
  shopNameUrdu: string;
  onChangeShopName: (name: string) => void;
}

export function DesktopGuidePanel({
  lang,
  shopNameUrdu,
  onChangeShopName,
}: DesktopGuidePanelProps) {
  const t = COPY[lang];

  const steps = [
    { icon: Mic, title: t.step1Title, desc: t.step1Desc },
    { icon: CheckCircle2, title: t.step2Title, desc: t.step2Desc },
    { icon: MessageCircle, title: t.step3Title, desc: t.step3Desc },
  ];

  return (
    <aside className="hidden lg:flex flex-col justify-between gap-8 w-[340px] shrink-0 py-6">
      <div className="space-y-6">
        <div className="space-y-1.5 border-b border-rule pb-5">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-xl bg-bottle text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-urdu-display text-3xl font-bold text-bottle leading-tight">
                {t.brand}
              </h2>
            </div>
          </div>
          <p className="text-base font-semibold text-marigold-ink pt-1">
            {t.tagline}
          </p>
        </div>

        <div className="space-y-5">
          <h3 className="text-sm font-bold text-ink-muted">
            {t.howItWorksTitle}
          </h3>
          <ol className="space-y-5">
            {steps.map(({ icon: Icon, title, desc }) => (
              <li key={title} className="flex items-start gap-3.5">
                <span className="w-10 h-10 rounded-xl bg-parchi border border-rule text-bottle flex items-center justify-center shrink-0 mt-0.5">
                  <Icon className="w-5 h-5" />
                </span>
                <div className="space-y-1">
                  <div className="text-base font-bold text-ink leading-snug">
                    {title}
                  </div>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    {desc}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* Editable shop name for WhatsApp bills + local storage notice */}
      <div className="space-y-3 border-t border-rule pt-5">
        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-ink-muted">
            {t.shopNameLabel}
          </span>
          <input
            type="text"
            value={shopNameUrdu}
            onChange={(e) => onChangeShopName(e.target.value)}
            className="w-full min-h-[46px] px-3.5 rounded-xl bg-parchi border border-rule text-sm font-bold text-ink"
          />
        </label>
        <p className="text-xs text-ink-muted leading-relaxed">
          {t.desktopHint}
        </p>
      </div>
    </aside>
  );
}
