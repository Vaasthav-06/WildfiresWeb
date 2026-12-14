"use client";

import { useEffect, useState } from "react";
import { Trophy, Info, MapPinned, FlaskConical, Brain, BookOpen, CheckCircle2, AlertTriangle } from "lucide-react";
import { api } from "@/lib/constants";
import { ApiError, fetchJson } from "@/lib/fetchJson";

/* ---------- data shapes (from /api/v1/model-info, built by scripts/data/build_model_metrics.py) ---------- */
type Bench = {
  model: string; roc: number; roc_lo: number; roc_hi: number; ap: number; ap_lo: number; ap_hi: number;
  f1: number; precision: number; recall: number; fpr: number; brier: number; accuracy: number; threshold: number;
  tp: number; fp: number; fn: number; tn: number; selected: boolean; note?: string;
};
type Info = {
  benchmarks: Bench[]; sensitivity: Bench[]; test_set: string;
  paper: { paper_title: string; ci_note: string; principal_model: string; source: string; built: string;
    dataset: Record<string, string>; thresholds: { balanced: number; high_precision: number; high_precision_precision: number; high_precision_recall: number };
    calibration: { ece_raw: number; ece_cal: number }; ablation_reference_auc: number };
  served_model: { name: string; box_test_auc: number; corrected_test_auc: number; retrained_auc: number; controls_outside_pct: number } | null;
  lozo: { zone: string; n_rows: number; lozo_auc: number; lozo_auc_lo: number; lozo_auc_hi: number; temporal_auc: number; recall: number; fpr: number }[];
  sampling: { strategy: string; roc: number; recall: number; fpr: number; precision: number }[];
  ablation: { group: string; kind: string; delta: number; delta_lo: number; delta_hi: number }[];
  shap: { feature: string; mean_abs_shap: number }[];
  monthly: { month: string; roc: number; positives: number }[];
  feature_importance: { name: string; label: string; category: string; importance: number }[];
  pipeline: { stage: string; desc: string }[];
  risk_tiers: { name: string; range: string; color: string }[];
  rag_stats: { total_documents?: number; categories?: Record<string, number>; faiss_dimension?: number; faiss_total_vectors?: number };
  research: { title: string; entries: number; categories: string[] }[];
};

const TABS = ["Paper results", "Live map model", "Extra checks", "What drives the model", "Chatbot knowledge"] as const;
type Tab = (typeof TABS)[number];
const TAB_ICON = { "Paper results": Trophy, "Live map model": MapPinned, "Extra checks": FlaskConical, "What drives the model": Brain, "Chatbot knowledge": BookOpen };

const f3 = (v: number) => v.toFixed(3);
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const FEATURE_NAMES: Record<string, string> = {
  temp: "Temperature", evi: "Vegetation greenness (EVI)", elevation_m: "Elevation", humidity: "Humidity", month_cos: "Month (cos)",
  month_sin: "Month (sin)", vpd: "Air dryness (VPD)", vpd_wind: "Air dryness x wind", wind: "Wind speed",
};

export default function ModelMetrics() {
  const [data, setData] = useState<Info | null>(null);
  const [tab, setTab] = useState<Tab>("Paper results");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    fetchJson<Info>(api("/api/v1/model-info"))
      .then((d) => { if (alive) setData(d); })
      .catch((e: unknown) => { if (alive) setError(e instanceof ApiError ? e.message : "Could not load model information"); });
    return () => { alive = false; };
  }, [attempt]);

  if (!data && error) return (
    <div className="flex h-[70vh] flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-[15px] font-semibold text-slate-800">Could not load model information</p>
      <p className="text-[13px] text-slate-500">{error}. Please check that the server is running and try again.</p>
      <button onClick={() => { setError(null); setAttempt((a) => a + 1); }} className="rounded-lg bg-blue-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-700">Try again</button>
    </div>
  );
  if (!data) return <div className="flex h-[70vh] items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" /></div>;

  return (
    <div className="min-h-screen bg-slate-50/50">
      <div className="mx-auto max-w-6xl px-6 py-10">
        <header className="mb-6">
          <h1 className="text-[28px] font-bold tracking-tight text-slate-900">Model Metrics</h1>
          <p className="mt-1 max-w-3xl text-[14px] leading-relaxed text-slate-500">
            Results from the research paper <span className="italic">“{data.paper.paper_title}”</span>. Every number here is read from the paper&apos;s saved result files.
          </p>
        </header>

        <nav className="mb-6 flex flex-wrap gap-1 border-b border-slate-200">
          {TABS.map((t) => {
            const Icon = TAB_ICON[t];
            return (
              <button key={t} onClick={() => setTab(t)}
                className={`-mb-px flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-[13px] font-medium transition-colors ${tab === t ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
                <Icon className="h-3.5 w-3.5" />{t}
              </button>
            );
          })}
        </nav>

        {tab === "Paper results" && <PaperResults d={data} />}
        {tab === "Live map model" && <LiveModel d={data} />}
        {tab === "Extra checks" && <Checks d={data} />}
        {tab === "What drives the model" && <Drivers d={data} />}
        {tab === "Chatbot knowledge" && <Knowledge d={data} />}

        <p className="mt-10 text-[11px] text-slate-400">Source: {data.paper.source}. Copied on {data.paper.built}.</p>
      </div>
    </div>
  );
}

/* ---------- shared bits ---------- */
function Card({ title, children, icon }: { title?: string; children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      {title && <h2 className="mb-3 flex items-center gap-2 text-[15px] font-bold text-slate-800">{icon}{title}</h2>}
      {children}
    </section>
  );
}

function Note({ children, tone = "blue" }: { children: React.ReactNode; tone?: "blue" | "amber" }) {
  const c = tone === "amber" ? "bg-amber-50 text-amber-900 ring-amber-200" : "bg-blue-50 text-blue-900 ring-blue-100";
  const Icon = tone === "amber" ? AlertTriangle : Info;
  return <div className={`flex gap-2.5 rounded-xl p-3.5 text-[13px] leading-relaxed ring-1 ${c}`}><Icon className="mt-0.5 h-4 w-4 shrink-0" /><div>{children}</div></div>;
}

function Kpi({ label, value, sub, help }: { label: string; value: string; sub?: string; help: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="mt-1.5 text-[26px] font-bold tabular-nums text-blue-700">{value}</p>
      {sub && <p className="text-[11px] tabular-nums text-slate-500">{sub}</p>}
      <p className="mt-2 text-[11.5px] leading-snug text-slate-500">{help}</p>
    </div>
  );
}

/* ---------- tabs ---------- */
function PaperResults({ d }: { d: Info }) {
  const fs = d.benchmarks.find((b) => b.selected);
  const best = (k: keyof Bench, low = false) => {
    const v = d.benchmarks.map((b) => b[k] as number);
    return low ? Math.min(...v) : Math.max(...v);
  };
  if (!fs) return <Note tone="amber">The paper&apos;s results file was not found on the server.</Note>;
  const cols: { k: keyof Bench; label: string; low?: boolean; fmt: (b: Bench) => string }[] = [
    { k: "roc", label: "ROC-AUC [95% range]", fmt: (b) => `${f3(b.roc)} [${f3(b.roc_lo)}–${f3(b.roc_hi)}]` },
    { k: "ap", label: "Avg. precision", fmt: (b) => f3(b.ap) },
    { k: "f1", label: "F1", fmt: (b) => f3(b.f1) },
    { k: "precision", label: "Precision", fmt: (b) => f3(b.precision) },
    { k: "recall", label: "Recall", fmt: (b) => f3(b.recall) },
    { k: "fpr", label: "False alarms", low: true, fmt: (b) => f3(b.fpr) },
  ];

  return (
    <div className="space-y-6">
      <Note>
        Test data: {d.test_set}. The models never saw these years while training. Main model: <b>{fs.model}</b>
        {" "}(chosen on 2023 validation data before testing). {d.paper.ci_note}
      </Note>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="ROC-AUC" value={f3(fs.roc)} sub={`${f3(fs.roc_lo)} – ${f3(fs.roc_hi)}`} help="How well it ranks fire cells above non-fire cells. 0.5 = guessing, 1.0 = perfect." />
        <Kpi label="Avg. precision" value={f3(fs.ap)} sub={`${f3(fs.ap_lo)} – ${f3(fs.ap_hi)}`} help="Quality of its fire alarms across all cut-offs." />
        <Kpi label="Recall" value={pct(fs.recall)} help="Share of real fires it caught." />
        <Kpi label="Precision" value={pct(fs.precision)} help="Share of its alarms that were real fires." />
        <Kpi label="False alarms" value={pct(fs.fpr)} help="Share of non-fire cells it wrongly flagged." />
        <Kpi label="F1" value={f3(fs.f1)} help="One number that balances recall and precision." />
      </div>

      <Card title="All six models (same nine inputs, same test data)" icon={<Trophy className="h-4 w-4 text-blue-600" />}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-slate-200 text-[12px] text-slate-500">
                <th className="py-2 pr-4 font-semibold">Model</th>
                {cols.map((c) => <th key={c.label} className="px-3 py-2 text-right font-semibold">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {d.benchmarks.map((b) => (
                <tr key={b.model} className={`border-b border-slate-100 ${b.selected ? "bg-blue-50/60" : ""}`}>
                  <td className="py-2.5 pr-4">
                    <span className={`flex items-center gap-1.5 font-semibold ${b.selected ? "text-blue-700" : "text-slate-700"}`}>
                      {b.model}{b.selected && <CheckCircle2 className="h-3.5 w-3.5" />}
                    </span>
                  </td>
                  {cols.map((c) => (
                    <td key={c.label} className={`px-3 py-2.5 text-right font-mono tabular-nums ${b[c.k] === best(c.k, c.low) ? "font-bold text-slate-900" : "text-slate-600"}`}>{c.fmt(b)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-slate-500">
          Bold = best in that column. Each model uses its own cut-off, picked on 2023 data. Logistic Regression catches the most fires only because it
          raises an alarm almost everywhere (false alarms {pct(d.benchmarks.find((b) => b.model === "Logistic Regression")?.fpr ?? 0)}).
          The Forward Stack is only slightly better than LightGBM.
        </p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`${fs.model}: results at its cut-off (${fs.threshold.toFixed(3)})`}>
          <div className="grid grid-cols-2 gap-2 text-center text-[13px]">
            <Cell label="Fires caught" v={fs.tp} good />
            <Cell label="False alarms" v={fs.fp} />
            <Cell label="Fires missed" v={fs.fn} />
            <Cell label="Quiet cells, correctly quiet" v={fs.tn} good />
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-slate-500">
            With a stricter cut-off ({d.paper.thresholds.high_precision.toFixed(3)}), {pct(d.paper.thresholds.high_precision_precision)} of alarms are real fires,
            but it catches only {pct(d.paper.thresholds.high_precision_recall)} of them.
          </p>
        </Card>
        <Card title="Extra models (checks only)">
          <div className="space-y-3">
            {d.sensitivity.map((b) => (
              <div key={b.model} className="rounded-lg bg-slate-50 p-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[13px] font-semibold text-slate-700">{b.model}</span>
                  <span className="font-mono text-[13px] tabular-nums text-slate-700">ROC-AUC {f3(b.roc)}</span>
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-slate-500">{b.note}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

function Cell({ label, v, good }: { label: string; v: number; good?: boolean }) {
  return (
    <div className={`rounded-lg p-3 ${good ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>
      <div className="text-[18px] font-bold tabular-nums">{v.toLocaleString("en-IN")}</div>
      <div className="text-[11px]">{label}</div>
    </div>
  );
}

function LiveModel({ d }: { d: Info }) {
  const s = d.served_model;
  const maxImp = Math.max(...d.feature_importance.map((f) => f.importance), 0.0001);
  return (
    <div className="space-y-6">
      {s && (
        <Note tone="amber">
          <b>The live fire risk map uses an older model:</b> {s.name}. It scored ROC-AUC {f3(s.box_test_auc)} on its own test, but {s.controls_outside_pct}% of
          its non-fire cells were outside India (many of them cold, high mountains), which made the task look easier. On the paper&apos;s corrected India test
          it scores <b>{f3(s.corrected_test_auc)}</b>. The same model retrained on the corrected data scores {f3(s.retrained_auc)}.
        </Note>
      )}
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

function Bar({ label, value, max, text, color = "#2563EB" }: { label: string; value: number; max: number; text: string; color?: string }) {
  return (
    <div className="flex items-center gap-3 text-[13px]">
      <span className="w-44 shrink-0 truncate text-slate-600">{label}</span>
      <span className="relative h-5 flex-1 overflow-hidden rounded bg-slate-100">
        <span className="absolute inset-y-0 left-0 rounded" style={{ width: `${(Math.abs(value) / max) * 100}%`, background: color }} />
      </span>
      <span className="w-24 shrink-0 text-right font-mono text-[12px] tabular-nums text-slate-600">{text}</span>
    </div>
  );
}

function Checks({ d }: { d: Info }) {
  const months = d.monthly;
  const lo = Math.min(...months.map((m) => m.roc)), hi = Math.max(...months.map((m) => m.roc));
  const perturb = d.ablation.filter((a) => a.kind === "replaced");
  const retrain = d.ablation.filter((a) => a.kind !== "replaced");
  const maxDrop = Math.max(...d.ablation.map((a) => Math.abs(a.delta)), 0.0001);
  return (
    <div className="space-y-6">
      <Card title="Does it work in a region it has never seen? (leave-one-zone-out)">
        <p className="mb-3 text-[12.5px] leading-relaxed text-slate-500">
          Each zone is hidden during training, then tested. &ldquo;Seen&rdquo; is an equal-size model that trained on all of India. The score drops in every zone,
          so the model should be checked locally before use in a new region.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead><tr className="border-b border-slate-200 text-[12px] text-slate-500">
              <th className="py-2 text-left font-semibold">Zone</th><th className="px-3 py-2 text-right font-semibold">Test rows</th>
              <th className="px-3 py-2 text-right font-semibold">ROC-AUC, zone seen</th><th className="px-3 py-2 text-right font-semibold">ROC-AUC, zone hidden [95% range]</th>
              <th className="px-3 py-2 text-right font-semibold">Drop</th>
            </tr></thead>
            <tbody>
              {d.lozo.map((z) => (
                <tr key={z.zone} className="border-b border-slate-100">
                  <td className="py-2 text-slate-700">{z.zone}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-500">{z.n_rows.toLocaleString("en-IN")}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{f3(z.temporal_auc)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{f3(z.lozo_auc)} [{f3(z.lozo_auc_lo)}–{f3(z.lozo_auc_hi)}]</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-600">{f3(z.lozo_auc - z.temporal_auc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="How non-fire cells are picked">
          <p className="mb-3 text-[12.5px] leading-relaxed text-slate-500">
            Same XGBoost, same fires, two ways of choosing non-fire cells. DCNS picks them on the same date and not next to a fire; random picks them anywhere, any day.
          </p>
          <table className="w-full text-[13px]">
            <thead><tr className="border-b border-slate-200 text-[12px] text-slate-500">
              <th className="py-2 text-left font-semibold">Method</th><th className="px-2 py-2 text-right font-semibold">ROC-AUC</th>
              <th className="px-2 py-2 text-right font-semibold">Recall</th><th className="px-2 py-2 text-right font-semibold">False alarms</th>
            </tr></thead>
            <tbody>
              {d.sampling.map((s) => (
                <tr key={s.strategy} className="border-b border-slate-100">
                  <td className="py-2 text-slate-700">{s.strategy}</td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums">{f3(s.roc)}</td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums">{pct(s.recall)}</td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums">{pct(s.fpr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[12px] leading-relaxed text-slate-500">
            DCNS keeps one cut-off working in every season. It does not rank fires better inside the monsoon months.
          </p>
        </Card>

        <Card title="What happens if a group of inputs is taken away">
          <p className="mb-3 text-[12.5px] leading-relaxed text-slate-500">Drop in ROC-AUC of XGBoost (reference {f3(d.paper.ablation_reference_auc)}). Bigger bar = the model leans on it more.</p>
          <div className="space-y-2">
            {perturb.map((a) => {
              const r = retrain.find((x) => x.group === a.group);
              return (
                <div key={a.group}>
                  <p className="mb-1 text-[12.5px] font-medium text-slate-700">{a.group}</p>
                  <Bar label="Values scrambled" value={a.delta} max={maxDrop} text={f3(a.delta)} color="#F97316" />
                  {r && <div className="mt-1"><Bar label="Removed, model retrained" value={r.delta} max={maxDrop} text={f3(r.delta)} color="#FDBA74" /></div>}
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <Card title={`Score month by month (ROC-AUC from ${f3(lo)} to ${f3(hi)})`}>
        <div className="flex h-40 items-end gap-1">
          {months.map((m) => (
            <div key={m.month} className="group relative flex-1" title={`${m.month}: ROC-AUC ${f3(m.roc)}, ${m.positives.toLocaleString("en-IN")} fires`}>
              <div className="rounded-t bg-blue-500 transition-colors group-hover:bg-blue-700" style={{ height: `${((m.roc - 0.7) / 0.3) * 160}px` }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-slate-400"><span>{months[0]?.month}</span><span>bars start at 0.70</span><span>{months.at(-1)?.month}</span></div>
      </Card>
    </div>
  );
}

function Drivers({ d }: { d: Info }) {
  const max = Math.max(...d.shap.map((s) => s.mean_abs_shap), 0.0001);
  return (
    <div className="space-y-6">
      <Card title="Average effect of each input on the paper's XGBoost (SHAP)">
        <div className="space-y-2">
          {d.shap.map((s) => <Bar key={s.feature} label={FEATURE_NAMES[s.feature] ?? s.feature} value={s.mean_abs_shap} max={max} text={s.mean_abs_shap.toFixed(3)} />)}
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-slate-500">
          Measured on 2,000 test rows. It shows what the model pays attention to, not what causes fires. Temperature, greenness and elevation matter most.
        </p>
      </Card>
      <Note>
        Calibration: after adjusting scores on late-2023 data, the average gap between predicted and actual fire share fell from {d.paper.calibration.ece_raw.toFixed(4)} to {d.paper.calibration.ece_cal.toFixed(4)}.
        This holds only for the 50/50 test sample, not for how often fires happen in real life.
      </Note>
    </div>
  );
}

function Knowledge({ d }: { d: Info }) {
  const r = d.rag_stats;
  const cats = Object.entries(r.categories ?? {});
  const total = r.total_documents ?? 0;
  return (
    <div className="space-y-6">
      <Note>These numbers describe the website chatbot&apos;s knowledge base, not the fire model.</Note>
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Documents" value={String(total)} help="Entries the chatbot can search." />
        <Kpi label="Search vectors" value={String(r.faiss_total_vectors ?? "–")} help="Entries in the search index." />
        <Kpi label="Vector size" value={String(r.faiss_dimension ?? "–")} help="Numbers stored per entry." />
      </div>
      {cats.length > 0 && (
        <Card title="Topics">
          <div className="space-y-2">{cats.map(([c, n]) => <Bar key={c} label={c} value={n} max={Math.max(...cats.map(([, v]) => v))} text={String(n)} />)}</div>
        </Card>
      )}
      {d.research.length > 0 && (
        <Card title="Knowledge files">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {d.research.map((f) => (
              <div key={f.title} className="rounded-lg bg-slate-50 p-3">
                <p className="text-[13px] font-semibold text-slate-700">{f.title}</p>
                <p className="text-[11px] text-slate-400">{f.entries} entries · {f.categories.join(", ")}</p>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
