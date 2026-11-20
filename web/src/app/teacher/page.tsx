import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { StatusBadge } from "@/components/status-badge";
import {
  getDefaultCourse,
  listAssignmentOverviews,
} from "@/lib/db/repos/assignments";
import { formatDate, percent } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function TeacherAssignmentsPage() {
  const course = await getDefaultCourse();

  if (!course) {
    return (
      <div className="space-y-6">
        <header>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
            Teacher workspace
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold">Assignments</h1>
        </header>
        <EmptyState
          title="No course yet"
          description="The database is empty. Run `npm run db:reset` to load the demo course, two assignments, and 30 students."
        />
      </div>
    );
  }

  const assignments = await listAssignmentOverviews(course.id);
  const totalStudents = assignments[0]?.student_count ?? 0;
  const totalSubmissions = assignments.reduce(
    (sum, row) => sum + row.submission_count,
    0,
  );
  const totalGraded = assignments.reduce((sum, row) => sum + row.graded_count, 0);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
            Teacher workspace · {course.code}
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold">
            {course.name}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Author rubric criteria, grade the roster, and review every cited span
            before feedback reaches a student.
          </p>
        </div>
        <dl className="flex gap-3 text-center">
          <div className="rounded-md border border-line bg-surface px-4 py-2">
            <dt className="text-[11px] uppercase tracking-wide text-muted">
              Students
            </dt>
            <dd className="text-xl font-semibold">{totalStudents}</dd>
          </div>
          <div className="rounded-md border border-line bg-surface px-4 py-2">
            <dt className="text-[11px] uppercase tracking-wide text-muted">
              Submissions
            </dt>
            <dd className="text-xl font-semibold">{totalSubmissions}</dd>
          </div>
          <div className="rounded-md border border-line bg-surface px-4 py-2">
            <dt className="text-[11px] uppercase tracking-wide text-muted">
              Graded
            </dt>
            <dd className="text-xl font-semibold">{totalGraded}</dd>
          </div>
        </dl>
      </header>

      {assignments.length === 0 ? (
        <EmptyState
          title="No assignments"
          description="Seed data creates two assignments. Add assignments through SQL for now; authoring is rubric-first in this build."
          action={{ href: "/", label: "Back to overview" }}
        />
      ) : (
        <section className="overflow-hidden rounded-lg border border-line bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-background/60 text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Assignment</th>
                <th className="px-4 py-3 font-semibold">Rubric</th>
                <th className="px-4 py-3 font-semibold">Submitted</th>
                <th className="px-4 py-3 font-semibold">Graded</th>
                <th className="px-4 py-3 font-semibold">Released</th>
                <th className="px-4 py-3 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {assignments.map((assignment) => (
                <tr key={assignment.id} className="align-top">
                  <td className="px-4 py-4">
                    <p className="font-semibold">{assignment.title}</p>
                    <p className="mt-1 text-xs text-muted">
                      Due {formatDate(assignment.due_at)}
                    </p>
                  </td>
                  <td className="px-4 py-4">
                    {assignment.rubric_version ? (
                      <div className="space-y-1">
                        <StatusBadge tone="accent">
                          v{assignment.rubric_version}
                        </StatusBadge>
                        <p className="text-xs text-muted">
                          {assignment.criteria_count} criteria
                        </p>
                      </div>
                    ) : (
                      <StatusBadge tone="warn">No rubric</StatusBadge>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-medium">
                      {assignment.submission_count} / {assignment.student_count}
                    </p>
                    <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-line">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{
                          width: percent(
                            assignment.submission_count,
                            assignment.student_count,
                          ),
                        }}
                      />
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-medium">{assignment.graded_count}</p>
                    <p className="text-xs text-muted">latest run</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-medium">{assignment.released_count}</p>
                    <p className="text-xs text-muted">visible to students</p>
                  </td>
                  <td className="px-4 py-4">
                    <div className="flex flex-col gap-1.5 text-sm">
                      <Link
                        href={`/teacher/assignments/${assignment.id}/rubric`}
                        className="font-semibold text-accent underline-offset-2 hover:underline"
                      >
                        Edit rubric
                      </Link>
                      <Link
                        href={`/teacher/assignments/${assignment.id}/submissions`}
                        className="font-semibold text-accent underline-offset-2 hover:underline"
                      >
                        Review roster
                      </Link>
                    </div>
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
