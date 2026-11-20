import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { requireRole } from "@/lib/auth";
import { getAssignment } from "@/lib/db/repos/assignments";
import { getStudent } from "@/lib/db/repos/students";
import { getSubmission } from "@/lib/db/repos/submissions";
import { formatDateTime, countWords } from "@/lib/format";
import { StudentSubmitForm } from "./student-submit-form";

export const dynamic = "force-dynamic";

export default async function SubmitPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireRole("student");
  if (!session.studentId) {
    return (
      <EmptyState
        title="No student selected"
        description="Seed the demo roster and choose a student before submitting work."
      />
    );
  }

  const assignment = await getAssignment(id);
  const student = await getStudent(session.studentId);
  if (!assignment || !student || assignment.course_id !== student.course_id) {
    notFound();
  }

  const existing = await getSubmission(assignment.id, student.id);

  return (
    <div className="space-y-6">
      <nav className="text-sm text-muted">
        <Link href="/student" className="hover:text-ink">
          Assignments
        </Link>
        <span className="px-2">/</span>
        <span className="text-ink">{assignment.title}</span>
      </nav>

      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
          Submit work
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold">
          {assignment.title}
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          {assignment.instructions}
        </p>
      </header>

      {existing ? (
        <section className="rounded-lg border border-line bg-surface p-5">
          <h2 className="font-serif text-xl font-semibold">Already submitted</h2>
          <p className="mt-1 text-sm text-muted">
            Received {formatDateTime(existing.submitted_at)} ·{" "}
            {countWords(existing.body)} words. Submissions cannot be edited.
          </p>
          <div className="mt-4 max-h-72 overflow-auto rounded border border-line bg-background/60 p-4">
            <p className="prose-submission text-sm">{existing.body}</p>
          </div>
          <div className="mt-4 flex gap-3">
            <Link
              href={`/student/assignments/${assignment.id}/feedback`}
              className="rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white"
            >
              Open feedback
            </Link>
            <Link
              href="/student"
              className="rounded-md border border-line bg-surface px-3 py-2 text-sm font-semibold"
            >
              Back to assignments
            </Link>
          </div>
        </section>
      ) : (
        <>
          <section className="rounded-lg border border-line bg-surface p-5">
            <div className="flex flex-wrap gap-x-8 gap-y-1 text-xs text-muted">
              <span>Suggested minimum: {assignment.min_words} words</span>
              <span>Maximum: 20,000 characters</span>
              <span>Feedback is released after your teacher reviews the AI draft.</span>
            </div>
          </section>
          <StudentSubmitForm
            assignmentId={assignment.id}
            minWords={assignment.min_words}
          />
        </>
      )}
    </div>
  );
}
