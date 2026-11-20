export default function StudentLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading student assignments">
      <div className="h-3 w-32 animate-pulse rounded bg-line" />
      <div className="h-9 w-2/3 animate-pulse rounded bg-line" />
      <div className="h-4 w-1/2 animate-pulse rounded bg-line" />
      <div className="grid gap-3">
        <div className="h-28 animate-pulse rounded-lg border border-line bg-surface" />
        <div className="h-28 animate-pulse rounded-lg border border-line bg-surface" />
      </div>
    </div>
  );
}
