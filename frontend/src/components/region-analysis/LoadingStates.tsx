"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";

/** Placeholder with the same shape as the analysis cards. */
export function Skeleton() {
  const { tx } = useLang();
  return (
    <div className="animate-pulse space-y-4" role="status" aria-label={tx("Loading...")}>
      <div className="h-[150px] rounded-xl bg-slate-800/80" />
      <div className="h-[170px] rounded-xl bg-slate-800/80" />
      <div className="h-[190px] rounded-xl bg-slate-800/80" />
    </div>
  );
}

export function ErrorState({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  const { tx } = useLang();
  return (
    <div role="alert" className="flex flex-col items-center gap-2 rounded-xl bg-slate-800/60 px-4 py-6 text-center ring-1 ring-slate-700/70">
      <AlertTriangle className="h-6 w-6 text-amber-400" />
      <p className="text-[13px] font-semibold text-slate-100">{title}</p>
      <p className="max-w-[260px] break-words text-[12px] text-slate-400">{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-[12px] font-semibold text-white transition-colors hover:bg-emerald-500">
          <RotateCcw className="h-3.5 w-3.5" /> {tx("Try again")}
        </button>
      )}
    </div>
  );
}
