import Link from "next/link";
import { getSession } from "@/lib/auth";

export async function AppHeader() {
  const session = await getSession();
  const isTeacher = session.role === "teacher";

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-background/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-baseline gap-2">
            <span className="font-serif text-lg font-semibold tracking-tight">
              RubricMark
            </span>
            <span className="hidden text-xs uppercase tracking-[0.18em] text-muted sm:inline">
              evidence-first grading
            </span>
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            {/* Full-page navigation: Next prefetches would hit the role guard
                for the other role and receive a 403. */}
            <a
              href="/teacher"
              className={`rounded px-2 py-1 ${
                isTeacher ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
              }`}
            >
              Teacher
            </a>
            <a
              href="/student"
              className={`rounded px-2 py-1 ${
                !isTeacher ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
              }`}
            >
              Student
            </a>
          </nav>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="hidden text-muted sm:inline">Dev role</span>
          <span
            className={`rounded-full border px-2 py-1 font-semibold uppercase tracking-wide ${
              isTeacher
                ? "border-accent/30 bg-accent-soft text-accent"
                : "border-warn/30 bg-amber-50 text-warn"
            }`}
          >
            {session.role}
          </span>
          <a
            href={`/api/dev/session?role=${isTeacher ? "student" : "teacher"}&next=/${
              isTeacher ? "student" : "teacher"
            }`}
            className="rounded border border-line bg-surface px-2 py-1 font-medium text-ink hover:border-accent/40"
          >
            Switch to {isTeacher ? "student" : "teacher"}
          </a>
        </div>
      </div>
    </header>
  );
}
