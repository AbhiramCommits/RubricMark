import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
        404
      </p>
      <h1 className="mt-2 font-serif text-3xl font-semibold">
        That record does not exist.
      </h1>
      <p className="mt-2 text-sm text-muted">
        The assignment or submission may have been removed, or the database may
        not be seeded yet.
      </p>
      <Link
        href="/"
        className="mt-4 inline-block rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white"
      >
        Back to RubricMark
      </Link>
    </main>
  );
}
