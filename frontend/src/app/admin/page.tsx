"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, AlertTriangle, CheckCircle2, Database, LogOut, Map, Shield, Trash2, Users, XCircle } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useLang } from "@/components/auth/LanguageProvider";
import { api } from "@/lib/constants";
import { fetchJson } from "@/lib/fetchJson";

interface Zone { id: number; name: string; type: string; state?: string; area_ha?: number }
interface User { id: number; email: string; role: string; full_name?: string; is_active: boolean }
interface Stats { zones: number; users: number; alerts: number | null; db_version: string; postgis_version: string }
type Tab = "zones" | "users" | "system";

const TABS = [
  { key: "zones", label: "Zones", icon: Map },
  { key: "users", label: "Users", icon: Users },
  { key: "system", label: "System", icon: Shield },
] as const;
const TH = "px-4 py-2.5 font-semibold text-slate-600";
const TD = "px-4 py-2.5";

function LoadError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const { tx } = useLang();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 bg-red-50 px-4 py-3 text-[13px] text-red-800">
      <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" />Could not load this list: {tx(error.message)}.</span>
      <button onClick={onRetry} className="rounded-lg bg-white px-3 py-1.5 text-[12px] font-semibold ring-1 ring-red-200 hover:bg-red-100">{tx("Try again")}</button>
    </div>
  );
}

export default function AdminPage() {
  const { user, isAuthenticated, isLoading, logout, getHeaders, hasRole } = useAuth();
  const { tx } = useLang();
  const router = useRouter();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("zones");
  const [confirm, setConfirm] = useState<Zone | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const isAdmin = hasRole("admin");

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.push("/login");
  }, [isLoading, isAuthenticated, router]);

  // The lists belong to the signed-in user: forget them at logout.
  useEffect(() => () => { qc.removeQueries({ queryKey: ["admin"] }); }, [qc, user?.id]);

  const list = <T,>(key: string, path: string) => ({
    queryKey: ["admin", key, user?.id],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchJson<T>(api(path), { headers: getHeaders(), signal }),
    enabled: isAdmin,
  });
  const zonesQ = useQuery(list<Zone[]>("zones", "/api/v1/admin/zones"));
  const usersQ = useQuery(list<User[]>("users", "/api/v1/auth/users"));
  const statsQ = useQuery(list<Stats>("stats", "/api/v1/admin/stats"));

  /** Send a change; the lists are read again only when it worked. */
  const change = async (path: string, init: RequestInit) => {
    setBusy(true);
    setActionError(null);
    try {
      const r = await fetch(api(path), { ...init, headers: { ...getHeaders(), "Content-Type": "application/json" } });
      if (!r.ok) {
        const body = await r.json().catch(() => null);
        throw new Error(typeof body?.detail === "string" ? body.detail : `Request failed (${r.status})`);
      }
      await qc.invalidateQueries({ queryKey: ["admin"] });
      return true;
    } catch (e) {
      setActionError(e instanceof TypeError ? "Cannot reach the server" : (e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const deleteZone = async (z: Zone) => { if (await change(`/api/v1/admin/zones/${z.id}`, { method: "DELETE" })) setConfirm(null); };
  const toggleUser = (u: User) => change(`/api/v1/auth/users/${u.id}`, { method: "PUT", body: JSON.stringify({ is_active: !u.is_active }) });

  if (isLoading) {
    return (
      <div className="flex min-h-[calc(100dvh-65px)] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
      </div>
    );
  }
  if (!isAuthenticated) return null;

  const stats = statsQ.data;
  return (
    <div className="min-h-[calc(100dvh-65px)] bg-[#F8FAFC]">
      <div className="mx-auto max-w-5xl px-4 py-8 md:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-bold text-slate-900">{tx("Admin Dashboard")}</h1>
            <p className="mt-1 text-[13px] text-slate-500">{user?.email} · {user?.role}</p>
          </div>
          <button onClick={logout} className="flex items-center gap-2 rounded-lg px-4 py-2 text-[13px] font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600">
            <LogOut className="h-4 w-4" />{tx("Logout")}
          </button>
        </div>

        {!isAdmin ? (
          <p className="rounded-xl bg-white p-6 text-[14px] text-slate-600 ring-1 ring-slate-200/60">This account has no admin rights, so there is nothing to manage here.</p>
        ) : (
          <>
            {stats && (
              <div className="mb-6 grid grid-cols-3 gap-3 md:gap-4">
                {[
                  { label: tx("Zones"), value: stats.zones, icon: Map, color: "text-blue-600", bg: "bg-blue-50" },
                  { label: tx("Users"), value: stats.users, icon: Users, color: "text-emerald-600", bg: "bg-emerald-50" },
                  { label: tx("Fires inside reserves (24 h)"), value: stats.alerts ?? tx("Not available"), icon: Activity, color: "text-orange-600", bg: "bg-orange-50" },
                ].map((s) => (
                  <div key={s.label} className={`${s.bg} rounded-xl p-4`}>
                    <s.icon className={`mb-2 h-5 w-5 ${s.color}`} />
                    <p className={`font-bold tabular-nums text-slate-800 ${typeof s.value === "number" ? "text-[26px]" : "text-[14px]"}`}>{s.value}</p>
                    <p className="text-[11.5px] font-medium text-slate-500">{s.label}</p>
                  </div>
                ))}
              </div>
            )}

            {actionError && !confirm && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-[13px] text-red-800 ring-1 ring-red-200">The change was not saved: {tx(actionError)}.</p>}

            <div className="mb-6 flex gap-1 border-b border-slate-200" role="tablist">
              {TABS.map((t) => (
                <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                  className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-[13px] font-medium transition-colors ${tab === t.key ? "border-blue-600 text-blue-600" : "border-transparent text-slate-500 hover:text-slate-700"}`}>
                  <t.icon className="h-3.5 w-3.5" />{tx(t.label)}
                </button>
              ))}
            </div>

            {tab === "zones" && (
              <div className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200/60">
                {zonesQ.isError && <LoadError error={zonesQ.error} onRetry={() => zonesQ.refetch()} />}
                {zonesQ.isPending && <p role="status" className="px-4 py-8 text-center text-[13px] text-slate-500">{tx("Loading...")}</p>}
                {zonesQ.data && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[12.5px]">
                      <thead>
                        <tr className="border-b border-slate-100 bg-slate-50/50">
                          <th className={TH}>{tx("Name")}</th><th className={TH}>{tx("Type")}</th><th className={TH}>{tx("State")}</th><th className={`${TH} text-right`}>{tx("Area")} (ha)</th><th className="w-12" />
                        </tr>
                      </thead>
                      <tbody>
                        {!zonesQ.data.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No zones stored.</td></tr>}
                        {zonesQ.data.map((z) => (
                          <tr key={z.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                            <td className={`${TD} font-medium text-slate-700`}>{z.name}</td>
                            <td className={TD}><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{z.type}</span></td>
                            <td className={`${TD} text-slate-500`}>{z.state || "—"}</td>
                            <td className={`${TD} text-right tabular-nums text-slate-500`}>{z.area_ha?.toLocaleString("en-IN", { maximumFractionDigits: 0 }) ?? "—"}</td>
                            <td className={TD}>
                              <button onClick={() => { setActionError(null); setConfirm(z); }} aria-label={`Delete ${z.name}`} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {tab === "users" && (
              <div className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200/60">
                {usersQ.isError && <LoadError error={usersQ.error} onRetry={() => usersQ.refetch()} />}
                {usersQ.isPending && <p role="status" className="px-4 py-8 text-center text-[13px] text-slate-500">{tx("Loading...")}</p>}
                {usersQ.data && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[12.5px]">
                      <thead><tr className="border-b border-slate-100 bg-slate-50/50"><th className={TH}>{tx("Email")}</th><th className={TH}>{tx("Role")}</th><th className={TH}>{tx("Status")}</th><th className="w-20" /></tr></thead>
                      <tbody>
                        {usersQ.data.map((u) => (
                          <tr key={u.id} className="border-b border-slate-50">
                            <td className={`${TD} font-medium text-slate-700`}>{u.email}</td>
                            <td className={TD}><span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">{u.role}</span></td>
                            <td className={TD}>
                              {u.is_active
                                ? <span className="flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3 w-3" /> Active</span>
                                : <span className="flex items-center gap-1 text-red-600"><XCircle className="h-3 w-3" /> Disabled</span>}
                            </td>
                            <td className={TD}>
                              {u.id === user?.id
                                ? <span className="text-[11.5px] text-slate-400">you</span>
                                : <button disabled={busy} onClick={() => toggleUser(u)} className="text-[12px] font-medium text-blue-600 hover:text-blue-800 disabled:opacity-50">{u.is_active ? "Disable" : "Enable"}</button>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {tab === "system" && (
              <div className="grid gap-4 md:grid-cols-2">
                {[
                  { title: "Database", icon: Database, rows: statsQ.isError
                    ? [["Status", "Not reachable"]]
                    : [["Status", stats ? "Connected" : tx("Loading...")], ["PostgreSQL", stats?.db_version ?? "—"], ["PostGIS", stats?.postgis_version ?? "—"]] },
                  { title: "Sign-in", icon: Shield, rows: [["Method", "Signed tokens (JWT, HS256)"], ["Access token", "15 minutes, renewed while signed in"], ["Stay signed in", "7 days"]] },
                ].map((c) => (
                  <section key={c.title} className="rounded-xl bg-white p-5 ring-1 ring-slate-200/60">
                    <h2 className="mb-3 flex items-center gap-2 text-[13px] font-bold text-slate-700"><c.icon className="h-4 w-4 text-blue-600" />{c.title}</h2>
                    <dl className="space-y-2 text-[13px]">
                      {c.rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-slate-500">{k}</dt><dd className={`text-right font-medium ${v === "Not reachable" ? "text-red-600" : "text-slate-700"}`}>{v}</dd></div>)}
                    </dl>
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {confirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4" onClick={() => !busy && setConfirm(null)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-text" className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Escape" && !busy) setConfirm(null); }}>
            <h2 id="delete-title" className="text-[16px] font-bold text-slate-900">Delete “{confirm.name}”?</h2>
            <p id="delete-text" className="mt-2 text-[13px] leading-relaxed text-slate-600">
              This also deletes its saved yearly NDVI values and its scan history. The NDVI pages will no longer show this area. It cannot be undone here.
            </p>
            {actionError && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[12.5px] text-red-800">Not deleted: {tx(actionError)}.</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button autoFocus disabled={busy} onClick={() => setConfirm(null)} className="rounded-lg px-4 py-2 text-[13px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">Cancel</button>
              <button disabled={busy} onClick={() => deleteZone(confirm)} className="rounded-lg bg-red-600 px-4 py-2 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-50">{busy ? "Deleting..." : "Delete"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
