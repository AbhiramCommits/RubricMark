import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { StatusBadge } from "@/components/status-badge";
import { getAssignment } from "@/lib/db/repos/assignments";
import { listRoster } from "@/lib/db/repos/submissions";
import { formatDate, formatPoints } from "@/lib/format";
import { StartRunButton } from "./start-run-button";

export const dynamic = "force-dynamic";

export default async function RosterPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const assignment = await getAssignment(id);
  if (!assignment) notFound();

  const roster = await listRoster(assignment.id);
  const submitted = roster.filter((row) => row.submission_id).length;
  const graded = roster.filter((row) => row.grade_id).length;

  return (
    <div className="space-y-6">
      <nav className="text-sm text-muted">
        <Link href="/teacher" className="hover:text-ink">
          Assignments
        </Link>
        <span className="px-2">/</span>
        <span className="text-ink">{assignment.title}</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
            Roster
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold">
            {assignment.title}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Due {formatDate(assignment.due_at)} · {submitted} submitted ·{" "}
            {graded} graded
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StartRunButton assignmentId={assignment.id} disabled={roster.length === 0} />
          <Link
            href={`/teacher/assignments/${assignment.id}/rubric`}
            className="rounded-md border border-line bg-surface px-3 py-2 text-sm font-semibold"
          >
            Edit rubric
          </Link>
        </div>
      </header>

      {roster.length === 0 ? (
        <EmptyState
          title="No students on this roster"
          description="Seed the demo roster with `npm run db:seed`, or add students to the course."
        />
      ) : (
        <section className="overflow-hidden rounded-lg border border-line bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-background/60 text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Student</th>
                <th className="px-4 py-3 font-semibold">Submission</th>
                <th className="px-4 py-3 font-semibold">AI score</th>
                <th className="px-4 py-3 font-semibold">Overrides</th>
                <th className="px-4 py-3 font-semibold">Feedback</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {roster.map((row) => (
                <tr key={row.student_id}>
                  <td className="px-4 py-3">
                    <p className="font-medium">{row.student_name}</p>
                    <p className="text-xs text-muted">{row.student_email}</p>
                  </td>
                  <td className="px-4 py-3">
                    {row.submission_id ? (
                      <div className="space-y-1">
                        <StatusBadge tone="accent">Submitted</StatusBadge>
                        <p className="text-xs text-muted">
                          {formatDate(row.submitted_at)}
                        </p>
                      </div>
                    ) : (
                      <StatusBadge tone="muted">Not submitted</StatusBadge>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {row.grade_id && row.submission_id ? (
                      <Link
                        href={`/teacher/submissions/${row.submission_id}`}
                        className="font-medium text-accent underline-offset-2 hover:underline"
                      >
                        {formatPoints(Number(row.total_points ?? 0))} /{" "}
                        {formatPoints(Number(row.max_points ?? 0))}
                        <span className="ml-2 text-xs font-normal">Review</span>
                      </Link>
                    ) : row.submission_id ? (
                      <span className="text-muted">Not graded</span>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {row.override_count > 0 ? (
                      <StatusBadge tone="warn">
                        {row.override_count} edited
                      </StatusBadge>
                    ) : (
                      <span className="text-muted">None</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {row.released_at ? (
                      <StatusBadge tone="accent">Released</StatusBadge>
                    ) : row.grade_id ? (
                      <StatusBadge tone="warn">Needs review</StatusBadge>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
