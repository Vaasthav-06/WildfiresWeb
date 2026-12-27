"use client";

import { useState } from "react";
import { Layers, Palette, Trees, X } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import { LayerControlsBody } from "@/components/panels/LayerControls";
import { LegendBody } from "@/components/panels/Legend";
import { ForestFilterBody } from "@/components/panels/ForestFilter";

const TABS = [
  { id: "layers", label: "Layers", Icon: Layers },
  { id: "legend", label: "Legend", Icon: Palette },
  { id: "reserves", label: "Reserves", Icon: Trees },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** Phones: the panels that sit beside the map on larger screens open from a bar at the bottom. */
export default function MobilePanels() {
  const { tx } = useLang();
  const [open, setOpen] = useState<Tab | null>(null);
  return (
    <div className="absolute inset-x-3 bottom-8 z-30 md:hidden">
      {open && (
        <div className="mb-2 max-h-[52dvh] overflow-y-auto rounded-xl bg-white p-3 shadow-xl ring-1 ring-slate-200">
          <div className="mb-1 flex justify-end">
            <button onClick={() => setOpen(null)} aria-label={tx("Close")} className="rounded-md p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
          </div>
          {open === "layers" ? <LayerControlsBody /> : open === "legend" ? <LegendBody /> : <ForestFilterBody onPick={() => setOpen(null)} />}
        </div>
      )}
      <div className="flex rounded-xl bg-white p-1 shadow-lg ring-1 ring-slate-200">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id}
            className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-semibold transition-colors ${open === id ? "bg-blue-600 text-white" : "text-slate-700"}`}>
            <Icon className="h-4 w-4" />{tx(label)}
          </button>
        ))}
      </div>
    </div>
  );
}
