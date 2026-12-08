export function PageSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="portal-card p-5 space-y-3">
            <div className="h-3 w-24 rounded bg-[#D4AF37]/25" />
            <div className="h-7 w-36 rounded bg-slate-400/20" />
            <div className="h-3 w-28 rounded bg-slate-400/15" />
          </div>
        ))}
      </div>
      <div className="portal-card p-5 h-72 bg-slate-400/10" />
    </div>
  );
}
