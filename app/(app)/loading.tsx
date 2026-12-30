/** The shape of the next page, shown at once while its data is fetched. */
export default function Loading() {
  return (
    <div role="status" className="skeleton">
      <span className="sr-only">Loading…</span>
      <div className="mb-7 h-7 w-44 rounded-lg bg-neutral-900/8" />
      <div className="card space-y-5 p-5 sm:p-6">
        <div className="h-4 w-32 rounded bg-neutral-900/8" />
        {["w-3/5", "w-2/5", "w-1/2", "w-2/3", "w-2/5", "w-3/5"].map((w, i) => (
          <div key={i} className="space-y-2">
            <div className={`h-3.5 rounded bg-neutral-900/8 ${w}`} />
            <div className="h-3 w-1/4 rounded bg-neutral-900/5" />
          </div>
        ))}
      </div>
    </div>
  );
}
