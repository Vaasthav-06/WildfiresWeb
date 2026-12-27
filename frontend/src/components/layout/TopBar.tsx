"use client";

import { Crosshair } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { useLang } from "@/components/auth/LanguageProvider";

/** Turns on point mode: the next map click asks the model for that exact point. */
export default function TopBar() {
  const { t } = useLang();
  const on = useAppStore((s) => s.predictionMode);
  const setOn = useAppStore((s) => s.setPredictionMode);

  return (
    <div className="absolute right-4 top-[68px] z-30 md:top-4">
      <button
        onClick={() => setOn(!on)}
        aria-pressed={on}
        className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold shadow-lg transition-colors ${
          on ? "bg-blue-600 text-white ring-1 ring-blue-500" : "bg-white text-slate-700 ring-1 ring-slate-200/80 hover:bg-slate-50"
        }`}
      >
        <Crosshair className="h-4 w-4" />
        {on ? t("dashboard", "predictOn") : t("dashboard", "predict")}
      </button>
    </div>
  );
}
