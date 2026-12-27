"use client";

import { AlertTriangle, ExternalLink, Info, Loader2, RotateCcw, X } from "lucide-react";
import PdfButton from "@/components/ui/pdf-button";
import NdviChart from "./NdviChart";
import { useLang } from "@/components/auth/LanguageProvider";
import {
  TREND_STYLE, fmtNdvi, fmtPctChange, fmtSigned,
  type Method, type TrendSummary, type YearPoint,
} from "@/lib/deforestation";

export interface PanelData {
  title: string;
  subtitle: string;
  tags: string[];
  yearly: YearPoint[];
  summary: TrendSummary;
  method: Method;
  browserUrl: string;
  reportUrl?: string;
  notes: string[];
}

type Props =
  | { state: "loading"; title: string; onClose: () => void }
  | { state: "error"; title: string; message: string; onRetry?: () => void; onClose: () => void }
  | { state: "ready"; data: PanelData; onClose: () => void };

function Shell({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <aside
      className="absolute inset-y-0 right-0 z-20 flex w-full flex-col border-l border-slate-200 bg-white shadow-2xl animate-in slide-in-from-right duration-300 sm:w-[440px]"
      aria-label="Vegetation trend details"
    >
      <header className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[17px] font-bold tracking-tight text-slate-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[12.5px] text-slate-500">{subtitle}</p>}
        </div>
        <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700" aria-label="Close details">
          <X className="h-5 w-5" />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto overscroll-contain">{children}</div>
    </aside>
  );
}

function Plain({ s, threshold }: { s: TrendSummary; threshold: number }) {
  const years = `${s.first_year}–${s.last_year}`;
  if (s.trend === "insufficient") return <>Only one season could be measured, so no trend can be given yet.</>;
  const amount = Math.abs(s.fitted_change).toFixed(3);
  if (s.trend === "declining")
    return (
      <>
        <b className="text-red-700">Greenness went down</b> by about {amount} NDVI over {years}. This can mean tree loss, but also crop
        changes, drought, fire or a dry season. Check the satellite images or the ground before drawing conclusions.
      </>
    );
  if (s.trend === "improving")
    return (
      <>
        <b className="text-emerald-700">Greenness went up</b> by about {amount} NDVI over {years}. This can come from regrowth, planting or
        a wetter season.
      </>
    );
  return (
    <>
      <b className="text-amber-700">No clear change.</b> Greenness moved by less than {threshold} NDVI over {years} (trend line: {fmtSigned(s.fitted_change)}).
    </>
  );
}

export default function DetailPanel(props: Props) {
  const { tx } = useLang();
  if (props.state === "loading")
    return (
      <Shell title={props.title} onClose={props.onClose}>
        <div className="flex flex-col items-center gap-3 px-8 py-20 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
          <p className="text-[14px] font-semibold text-slate-700">{tx("Measuring Sentinel-2 images…")}</p>
          <p className="text-[12.5px] leading-relaxed text-slate-500">
            One measurement per year from the satellite archive. This usually takes 5–30 seconds; areas measured before load instantly.
          </p>
        </div>
      </Shell>
    );

  if (props.state === "error")
    return (
      <Shell title={props.title} onClose={props.onClose}>
        <div className="flex flex-col items-center gap-3 px-8 py-16 text-center">
          <AlertTriangle className="h-8 w-8 text-amber-500" />
          <p className="text-[14px] leading-relaxed text-slate-700">{props.message}</p>
          {props.onRetry && (
            <button onClick={props.onRetry} className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-slate-700">
              <RotateCcw className="h-3.5 w-3.5" /> {tx("Try again")}
            </button>
          )}
        </div>
      </Shell>
    );

  const { data: d } = props;
  const s = d.summary;
  const st = TREND_STYLE[s.trend];
  const hasClear = d.yearly.some((p) => p.clear_pct !== undefined);
  const kpis = [
    { label: `NDVI ${s.first_year}`, value: fmtNdvi(s.first_ndvi) },
    { label: `NDVI ${s.last_year}`, value: fmtNdvi(s.last_ndvi) },
    { label: "Change", value: fmtSigned(s.ndvi_change), sub: fmtPctChange(s.ndvi_change, s.first_ndvi) },
    {
      label: "Green cover",
      value: d.yearly[d.yearly.length - 1].vegetated_pct != null ? `${d.yearly[d.yearly.length - 1].vegetated_pct!.toFixed(0)}%` : "—",
      sub: s.vegetated_change != null ? `${fmtSigned(s.vegetated_change, 1)} pts since ${s.first_year}` : undefined,
    },
  ];

  return (
    <Shell title={d.title} subtitle={d.subtitle} onClose={props.onClose}>
      <div className="space-y-5 px-5 py-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-semibold ring-1 ${st.badge}`}>
            <span className="h-2 w-2 rounded-full" style={{ background: st.color }} />
            {tx(st.label)}
          </span>
          {d.tags.map((t) => (
            <span key={t} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11.5px] font-medium text-slate-600">{t}</span>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {kpis.map((k) => (
            <div key={k.label} className="rounded-xl bg-slate-50 px-3.5 py-3 ring-1 ring-slate-200/70">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{tx(k.label)}</p>
              <p className="mt-0.5 text-[20px] font-bold tabular-nums tracking-tight text-slate-900">{k.value}</p>
              {k.sub && <p className="text-[11.5px] tabular-nums text-slate-500">{k.sub}</p>}
            </div>
          ))}
        </div>

        <p className="rounded-xl bg-slate-50 px-4 py-3 text-[13px] leading-relaxed text-slate-600 ring-1 ring-slate-200/70">
          <Plain s={s} threshold={d.method.trend_threshold} />
        </p>

        <section>
          <h3 className="mb-2 text-[13px] font-semibold text-slate-800">NDVI each year ({d.method.season})</h3>
          <NdviChart points={d.yearly} summary={s} color={st.color} />
        </section>

        <details className="group rounded-xl ring-1 ring-slate-200">
          <summary className="cursor-pointer select-none px-4 py-2.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">{tx("Yearly values")}</summary>
          <table className="w-full text-[12.5px] tabular-nums">
            <thead>
              <tr className="border-y border-slate-100 bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-4 py-1.5 font-semibold">{tx("Year")}</th>
                <th className="px-2 py-1.5 font-semibold">NDVI</th>
                <th className="px-2 py-1.5 font-semibold">{tx("Green cover")}</th>
                {hasClear && <th className="px-4 py-1.5 font-semibold">{tx("Clear pixels")}</th>}
              </tr>
            </thead>
            <tbody>
              {d.yearly.map((p) => (
                <tr key={p.year} className="border-b border-slate-50 last:border-0">
                  <td className="px-4 py-1.5 font-medium text-slate-700">{p.year}</td>
                  <td className="px-2 py-1.5 text-slate-700">{p.ndvi.toFixed(3)}</td>
                  <td className="px-2 py-1.5 text-slate-700">{p.vegetated_pct != null ? `${p.vegetated_pct.toFixed(1)}%` : "—"}</td>
                  {hasClear && <td className="px-4 py-1.5 text-slate-700">{p.clear_pct != null ? `${p.clear_pct.toFixed(0)}%` : "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </details>

        {d.notes.length > 0 && (
          <ul className="space-y-1.5 text-[12.5px] leading-relaxed text-amber-800">
            {d.notes.map((n) => (
              <li key={n} className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{n}</li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap gap-2">
          <a href={d.browserUrl} target="_blank" rel="noopener noreferrer"
             className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-200">
            <ExternalLink className="h-3.5 w-3.5" /> {tx("Check in Copernicus Browser")}
          </a>
          {d.reportUrl && (
            <PdfButton url={d.reportUrl} filename={`vegetation_trend_${d.title.replace(/\W+/g, "_")}.pdf`}
               className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-[12.5px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-70">
              {tx("PDF for this area")}
            </PdfButton>
          )}
        </div>

        <details className="rounded-xl bg-slate-50 ring-1 ring-slate-200/70">
          <summary className="cursor-pointer select-none px-4 py-2.5 text-[13px] font-semibold text-slate-700">{tx("How this is measured")}</summary>
          <dl className="space-y-2 px-4 pb-4 text-[12.5px] leading-relaxed text-slate-600">
            <div><dt className="font-semibold text-slate-700">Satellite</dt><dd>{d.method.satellite}</dd></div>
            <div><dt className="font-semibold text-slate-700">Greenness index</dt><dd>{d.method.index}. Higher means greener, denser plants (dense forest is about 0.7–0.9).</dd></div>
            <div><dt className="font-semibold text-slate-700">Each year</dt><dd>{d.method.season}: for every pixel, the {d.method.per_pixel}; the area value is the {d.method.per_area}.</dd></div>
            <div><dt className="font-semibold text-slate-700">{tx("Green cover")}</dt><dd>Share of pixels with NDVI above {d.method.vegetated_threshold}.</dd></div>
            <div><dt className="font-semibold text-slate-700">Trend</dt><dd>{d.method.trend_rule}</dd></div>
            <div><dt className="font-semibold text-slate-700">Limits</dt><dd>NDVI measures greenness, not tree count. It cannot tell forest from crops or grass on its own, so a decline is a signal to check, not proof of deforestation.</dd></div>
          </dl>
        </details>
      </div>
    </Shell>
  );
}
