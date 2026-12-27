/** Card for the dark side panel of Reserve Risk Analysis. */
export function DarkCard({ title, icon: Icon, children }: { title?: string; icon?: React.ElementType; children: React.ReactNode }) {
  return (
    <section className="rounded-xl bg-slate-800/60 p-4 ring-1 ring-slate-700/70">
      {title && (
        <h3 className="mb-3 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          {Icon && <Icon className="h-3.5 w-3.5" />}{title}
        </h3>
      )}
      {children}
    </section>
  );
}
