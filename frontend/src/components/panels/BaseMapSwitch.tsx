"use client";

import { Flame, Satellite } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { useLang } from "@/components/auth/LanguageProvider";

const OPTIONS = [
  { id: "risk", label: "Fire risk", hint: "Model fire risk colours on a dark map", Icon: Flame },
  { id: "satellite", label: "Satellite", hint: "Real satellite photos (Esri World Imagery)", Icon: Satellite },
] as const;

/** Switch between the fire risk view and real satellite photos. */
export default function BaseMapSwitch() {
  const baseMap = useAppStore((s) => s.baseMap);
  const setBaseMap = useAppStore((s) => s.setBaseMap);
  const { tx } = useLang();

  return (
    <div
      role="radiogroup"
      aria-label="Map view"
      className="absolute left-[3.75rem] top-4 z-30 flex rounded-xl bg-white/90 p-1 shadow-lg ring-1 ring-slate-200/80 backdrop-blur-xl"
    >
      {OPTIONS.map(({ id, label, hint, Icon }) => {
        const on = baseMap === id;
        return (
          <button
            key={id}
            role="radio"
            aria-checked={on}
            title={hint}
            onClick={() => setBaseMap(id)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors ${
              on ? (id === "risk" ? "bg-orange-500 text-white shadow-sm" : "bg-slate-900 text-white shadow-sm") : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {tx(label)}
          </button>
        );
      })}
    </div>
  );
}
