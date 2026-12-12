export default function Loading() {
  return (
    <div className="flex h-[calc(100dvh-65px)] items-center justify-center bg-slate-800">
      <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-emerald-400 border-t-transparent" />
    </div>
  );
}
