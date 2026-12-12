export default function Loading() {
  return (
    <div className="flex h-[calc(100dvh-65px)] bg-slate-100">
      <div className="w-[290px] shrink-0 animate-pulse border-r border-slate-200 bg-white max-lg:hidden" />
      <div className="flex-1 animate-pulse bg-slate-800" />
      <div className="w-[340px] shrink-0 animate-pulse border-l border-slate-200 bg-white max-xl:hidden" />
    </div>
  );
}
