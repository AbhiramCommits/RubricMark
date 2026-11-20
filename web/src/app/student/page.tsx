import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { StatusBadge } from "@/components/status-badge";
import { requireRole } from "@/lib/auth";
import { getCourseById } from "@/lib/db/repos/assignments";
import { getStudent } from "@/lib/db/repos/students";
import { listStudentAssignments } from "@/lib/db/repos/submissions";
import { formatDate, formatPoints } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function StudentAssignmentsPage() {
  const session = await requireRole("student");
  if (!session.studentId) {
    return (
      <EmptyState
        title="No student selected"
        description="The database has no student profile for this session. Seed the demo roster and pick a student from the switcher above."
      />
    );
  }

  const student = await getStudent(session.studentId);
  if (!student) {
    return (
      <EmptyState
        title="Student profile not found"
        description="The selected demo student no longer exists. Pick another student from the switcher above."
      />
    );
  }

  const [course, assignments] = await Promise.all([
    getCourseById(student.course_id),
    listStudentAssignments(student.id),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
          {course?.code ?? "Course"}
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold">
          {course?.name ?? "Your assignments"}
        </h1>
        <p className="mt-2 text-sm text-muted">
          Submit free-text work, then read criterion-level feedback tied to the
          exact sentences it came from.
        </p>
      </header>

      {assignments.length === 0 ? (
        <EmptyState
          title="No assignments yet"
          description="Your course has no assignments. Once a teacher publishes one, it will appear here."
        />
      ) : (
        <div className="grid gap-4">
          {assignments.map((assignment) => (
            <article
              key={assignment.id}
              className="rounded-lg border border-line bg-surface p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-serif text-xl font-semibold">
                    {assignment.title}
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    Due {formatDate(assignment.due_at)} · minimum{" "}
                    {assignment.min_words} words
                  </p>
                </div>
                {assignment.feedback_ready ? (
                  <StatusBadge tone="accent">Feedback ready</StatusBadge>
                ) : assignment.submission_id ? (
                  <StatusBadge tone="warn">Submitted · awaiting feedback</StatusBadge>
                ) : (
                  <StatusBadge tone="muted">Not submitted</StatusBadge>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
                {assignment.submission_id ? (
                  <>
                    <Link
                      href={`/student/assignments/${assignment.id}/feedback`}
                      className="rounded-md bg-accent px-3 py-2 font-semibold text-white"
                    >
                      {assignment.feedback_ready ? "Read feedback" : "View submission"}
                    </Link>
                    {assignment.feedback_ready ? (
                      <span className="text-muted">
                        Score{" "}
                        <strong className="text-ink">
                          {formatPoints(Number(assignment.total_points ?? 0))} /{" "}
                          {formatPoints(Number(assignment.max_points ?? 0))}
                        </strong>
                      </span>
                    ) : null}
                  </>
                ) : (
                  <Link
                    href={`/student/assignments/${assignment.id}/submit`}
                    className="rounded-md bg-accent px-3 py-2 font-semibold text-white"
                  >
                    Write submission
                  </Link>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
