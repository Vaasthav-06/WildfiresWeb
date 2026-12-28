"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { api } from "@/lib/constants";
import { fetchJson } from "@/lib/fetchJson";
import { useLang } from "@/components/auth/LanguageProvider";
import EnglishNote from "@/components/ui/english-note";

/** From /api/v1/model-info. The research paper's title and test results are left out until it is published. */
type Info = {
  feature_importance: { name: string; label: string; category: string; importance: number }[];
  pipeline: { stage: string; desc: string }[];
  risk_tiers: { name: string; range: string; color: string }[];
};

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const FEATURE_NAMES: Record<string, string> = {
  temp: "Temperature", evi: "Vegetation greenness (EVI)", elevation_m: "Elevation", humidity: "Humidity", month_cos: "Month (cos)",
  month_sin: "Month (sin)", vpd: "Air dryness (VPD)", vpd_wind: "Air dryness x wind", wind: "Wind speed",
};

export default function ModelMetrics() {
  const { tx } = useLang();
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["model-info"],
    queryFn: ({ signal }) => fetchJson<Info>(api("/api/v1/model-info"), { signal, timeoutMs: 60_000 }),
    staleTime: 30 * 60_000, // changes only with a new release
    refetchOnWindowFocus: false,
  });

  if (!data && error) return (
    <div className="flex h-[70vh] flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-[15px] font-semibold text-slate-800">{tx("Could not load model information")}</p>
      <p className="text-[13px] text-slate-500">{tx(error.message)}.</p>
      <button onClick={() => refetch()} disabled={isFetching} className="rounded-lg bg-blue-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-700 disabled:opacity-50">{tx("Try again")}</button>
    </div>
  );
  if (!data) return <div className="flex h-[70vh] items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" /></div>;

  return (
    <div className="min-h-screen bg-slate-50/50">
      <div className="mx-auto max-w-6xl px-6 py-10">
        <header className="mb-6">
          <h1 className="text-[28px] font-bold tracking-tight text-slate-900">{tx("Model Metrics")}</h1>
          <p className="mt-1 max-w-3xl text-[14px] leading-relaxed text-slate-500">
            The model behind the live fire risk map: how a score is made, what the colours mean and which inputs it uses most.
          </p>
          <EnglishNote className="mt-1" />
        </header>

        <LiveModel d={data} />
      </div>
    </div>
  );
}

/* ---------- shared bits ---------- */
function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="mb-3 text-[15px] font-bold text-slate-800">{title}</h2>
      {children}
    </section>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <div className="flex gap-2.5 rounded-xl bg-amber-50 p-3.5 text-[13px] leading-relaxed text-amber-900 ring-1 ring-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><div>{children}</div></div>;
}

function LiveModel({ d }: { d: Info }) {
  const maxImp = Math.max(...d.feature_importance.map((f) => f.importance), 0.0001);
  return (
    <div className="space-y-6">
      <Note>
        <b>Use the scores to compare places, not as exact chances.</b> The model is an early version. Many of its non-fire examples were outside
        India, which makes its scores less reliable inside India.
      </Note>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="How the map is made">
          <ol className="space-y-3">
            {d.pipeline.map((p, i) => (
              <li key={p.stage} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[12px] font-bold text-blue-700">{i + 1}</span>
                <span><span className="block text-[13px] font-semibold text-slate-800">{p.stage}</span><span className="text-[12px] text-slate-500">{p.desc}</span></span>
              </li>
            ))}
          </ol>
        </Card>
        <Card title="Risk bands on the map">
          <div className="grid grid-cols-2 gap-1.5">
            {d.risk_tiers.map((t) => (
              <div key={t.name} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[13px]">
                <span className="h-3 w-3 rounded-sm" style={{ background: t.color }} />
                <span className="flex-1 font-medium capitalize text-slate-700">{t.name}</span>
                <span className="tabular-nums text-[12px] text-slate-400">{t.range}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-slate-500">
            The score ranks places by risk. The model was trained on equal numbers of fire and non-fire cells, so a score of 70% does not mean a 70% chance of fire today.
          </p>
        </Card>
      </div>
      <Card title="Which inputs the live model uses most (its own split gain)">
        {d.feature_importance.length ? (
          <div className="space-y-2">
            {d.feature_importance.map((f) => (
              <Bar key={f.name} label={FEATURE_NAMES[f.name] ?? f.label} value={f.importance} max={maxImp} text={pct(f.importance)} />
            ))}
          </div>
        ) : <p className="text-[13px] text-slate-500">Not available: the model is not loaded on the server.</p>}
      </Card>
    </div>
  );
}

function Bar({ label, value, max, text }: { label: string; value: number; max: number; text: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] sm:flex-nowrap">
      <span className="w-full shrink-0 truncate text-slate-600 sm:w-44">{label}</span>
      <span className="relative h-5 min-w-0 flex-1 overflow-hidden rounded bg-slate-100">
        <span className="absolute inset-y-0 left-0 rounded bg-blue-600" style={{ width: `${(value / max) * 100}%` }} />
      </span>
      <span className="w-14 shrink-0 text-right font-mono sm:w-24 text-[12px] tabular-nums text-slate-600">{text}</span>
    </div>
  );
}
