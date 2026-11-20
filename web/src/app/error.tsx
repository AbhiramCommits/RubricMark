"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <div className="rounded-lg border border-danger/30 bg-red-50 p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-danger">
          Something went wrong
        </p>
        <h1 className="mt-2 font-serif text-2xl font-semibold">
          RubricMark could not render this page.
        </h1>
        <p className="mt-2 text-sm text-muted">
          The database or the grading service may be unavailable. Check the
          terminal, then try again.
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-4 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white"
        >
          Try again
        </button>
      </div>
    </main>
  );
}
