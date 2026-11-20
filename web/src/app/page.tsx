import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6 py-16">
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-accent">
        RubricMark
      </p>
      <h1 className="font-serif text-4xl font-semibold leading-tight">
        Rubric-driven grading that shows its evidence.
      </h1>
      <p className="max-w-2xl text-lg text-muted">
        Teachers author rubrics, run grading over a roster, and review every
        cited span before releasing feedback. Students see criterion-level
        scores tied directly to their own words.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/api/dev/session?role=teacher&next=/teacher"
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white"
        >
          Teacher workspace
        </Link>
        <Link
          href="/api/dev/session?role=student&next=/student"
          className="rounded-md border border-line bg-surface px-4 py-2 text-sm font-semibold"
        >
          Student view
        </Link>
      </div>
      <p className="text-sm text-muted">
        Quick check:{" "}
        <Link className="underline" href="/api/health">
          /api/health
        </Link>
      </p>
    </main>
  );
}
