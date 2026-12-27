"use client";

import { useEffect, useRef, useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";

/** Downloads a PDF report. A plain link would replace the whole site with the server's error text when the
 *  report cannot be made, so the file is fetched here and a problem is shown next to the button. */
export default function PdfButton({ url, filename, className, children }: {
  url: string; filename: string; className: string; children: React.ReactNode;
}) {
  const { tx } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const download = async () => {
    if (running.current) return;
    const ctrl = (running.current = new AbortController());
    const timer = setTimeout(() => ctrl.abort("timeout"), 90_000); // free hosting can take a minute to wake up
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.detail === "string" ? body.detail : "The report could not be made. Please try again.");
      }
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = href;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
    } catch (e) {
      if (ctrl.signal.aborted && ctrl.signal.reason !== "timeout") return; // the visitor left the page
      setError(ctrl.signal.aborted ? "The report took too long. Please try again."
        : e instanceof TypeError ? "Cannot reach the server" : (e as Error).message);
    } finally {
      clearTimeout(timer);
      running.current = null;
      setBusy(false);
    }
  };

  return (
    <span className="relative inline-flex">
      <button type="button" onClick={download} disabled={busy} aria-busy={busy} className={className}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} {children}
      </button>
      {error && (
        <span role="alert" className="fixed bottom-24 left-1/2 z-[1100] w-72 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg bg-red-50 px-3 py-2 text-left text-[12px] font-medium leading-snug text-red-700 shadow-lg ring-1 ring-red-200">
          {tx(error)}
          <button type="button" onClick={() => setError(null)} className="ml-2 font-semibold underline">{tx("Close")}</button>
        </span>
      )}
    </span>
  );
}
