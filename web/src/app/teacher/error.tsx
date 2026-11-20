"use client";

export default function TeacherError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="rounded-lg border border-danger/30 bg-red-50 p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-danger">
        Teacher workspace error
      </p>
      <h2 className="mt-2 font-serif text-xl font-semibold">
        Could not load the roster or rubric.
      </h2>
      <p className="mt-2 text-sm text-muted">
        {error.message || "An unexpected error occurred."}
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-3 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white"
      >
        Retry
      </button>
    </div>
  );
}
