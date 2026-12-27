"use client";

import { ArrowRight, Loader2, ScanSearch } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import type { Region } from "@/lib/encroachment";

interface Props {
  regions: Region[];
  region: Region | null;
  before: number | null;
  after: number | null;
  status: string;
  busy: boolean;
  onRegion: (id: string) => void;
  onBefore: (y: number) => void;
  onAfter: (y: number) => void;
}

const SELECT =
  "rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] font-semibold text-slate-800 shadow-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:opacity-50";

/** Reserve and comparison years. */
export default function Toolbar({ regions, region, before, after, status, busy, onRegion, onBefore, onAfter }: Props) {
  const { tx } = useLang();
  const years = region?.years ?? [];
  const label = (y: (typeof years)[number]) => `${y.year}${y.complete_year ? "" : " (part year)"}`;
  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-white/95 px-4 py-2.5 shadow-xl shadow-slate-900/15 ring-1 ring-slate-200/80 backdrop-blur">
      <div className="flex items-center gap-2">
        <ScanSearch className="h-5 w-5 text-orange-600" />
        <h1 className="text-[14.5px] font-bold text-slate-900">{tx("Land Cover Change")}</h1>
      </div>
      <span className="hidden h-6 w-px bg-slate-200 sm:block" />
      <label className="sr-only" htmlFor="enc-region">Reserve</label>
      <select id="enc-region" className={`${SELECT} max-w-[19rem]`} value={region?.id ?? ""} onChange={(e) => onRegion(e.target.value)} disabled={!regions.length}>
        {regions.map((r) => (
          <option key={r.id} value={r.id}>{r.name}{r.state ? ` · ${r.state}` : ""}</option>
        ))}
      </select>
      <div className="flex items-center gap-1.5">
        <label className="sr-only" htmlFor="enc-before">Before year</label>
        <select id="enc-before" className={SELECT} value={before ?? ""} onChange={(e) => onBefore(Number(e.target.value))} disabled={!years.length}>
          {years.map((y) => (
            <option key={y.year} value={y.year} disabled={after !== null && y.year >= after}>{label(y)}</option>
          ))}
        </select>
        <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden />
        <label className="sr-only" htmlFor="enc-after">After year</label>
        <select id="enc-after" className={SELECT} value={after ?? ""} onChange={(e) => onAfter(Number(e.target.value))} disabled={!years.length}>
          {years.map((y) => (
            <option key={y.year} value={y.year} disabled={before !== null && y.year <= before}>{label(y)}</option>
          ))}
        </select>
      </div>
      <span className="flex items-center gap-1.5 text-[12px] text-slate-500" role="status">
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />}
        {tx(status)}
      </span>
    </div>
  );
}
