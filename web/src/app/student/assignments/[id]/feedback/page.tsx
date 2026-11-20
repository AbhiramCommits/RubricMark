import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { HighlightedSubmission } from "@/components/highlighted-submission";
import { StatusBadge } from "@/components/status-badge";
import { requireRole } from "@/lib/auth";
import { getAssignment } from "@/lib/db/repos/assignments";
import { getReleasedFeedback } from "@/lib/db/repos/grades";
import { getStudent } from "@/lib/db/repos/students";
import { getSubmission } from "@/lib/db/repos/submissions";
import { formatDate, formatDateTime, formatPoints } from "@/lib/format";
import { highlightTone } from "@/lib/tones";

export const dynamic = "force-dynamic";

export default async function FeedbackPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireRole("student");
  if (!session.studentId) {
    return (
      <div className="space-y-6">
        <EmptyState
          title="No student selected"
          description="Seed the demo roster and choose a student to see feedback."
        />
      </div>
    );
  }

  const assignment = await getAssignment(id);
  const student = await getStudent(session.studentId);
  if (!assignment || !student || assignment.course_id !== student.course_id) {
    notFound();
  }

  const submission = await getSubmission(assignment.id, student.id);
  if (!submission) {
    return (
      <div className="space-y-6">
        <Header assignmentId={assignment.id} title={assignment.title} />
        <EmptyState
          title="Nothing submitted yet"
          description="Submit your work first. Feedback appears here once your teacher releases it."
          action={{
            href: `/student/assignments/${assignment.id}/submit`,
            label: "Write submission",
          }}
        />
      </div>
    );
  }

  const feedback = await getReleasedFeedback(submission.id);

  if (!feedback) {
    return (
      <div className="space-y-6">
        <Header assignmentId={assignment.id} title={assignment.title} />
        <section className="rounded-lg border border-line bg-surface p-6">
          <StatusBadge tone="warn">Awaiting release</StatusBadge>
          <h2 className="mt-3 font-serif text-xl font-semibold">
            Your work is in review
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Submitted {formatDateTime(submission.submitted_at)}. Your teacher is
            reviewing the AI draft, including the exact spans it cited. Scores and
            criterion feedback appear here only after release.
          </p>
        </section>
      </div>
    );
  }

  const groups = feedback.criteria.map((criterion, index) => ({
    criterionId: criterion.criterionId,
    criterionName: `${index + 1}. ${criterion.criterionName}`,
    tone: index,
    spans: criterion.citedSpans,
  }));

  return (
    <div className="space-y-6">
      <Header assignmentId={assignment.id} title={assignment.title} />

      <section className="rounded-lg border border-line bg-surface p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
              Released {formatDate(feedback.releasedAt)}
            </p>
            <h2 className="mt-1 font-serif text-2xl font-semibold">
              {formatPoints(feedback.totalPoints)} /{" "}
              {formatPoints(feedback.maxPoints)} points
            </h2>
            <p className="mt-1 text-sm text-muted">
              Every score below is tied to highlighted sentences in your own
              submission.
            </p>
          </div>
          <div className="text-right text-xs text-muted">
            <p>Submitted {formatDate(feedback.submittedAt)}</p>
            <p className="mt-1">
              Graded by {feedback.tierUsed} · prompt {feedback.promptVersion}
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-xl font-semibold">Your submission</h2>
        <div className="flex flex-wrap gap-3 text-xs">
          {feedback.criteria.map((criterion, index) => {
            const tone = highlightTone(index);
            return (
              <span key={criterion.criterionId} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-3 w-3 rounded-sm"
                  style={{ backgroundColor: tone.background, border: `1px solid ${tone.border}` }}
                />
                {index + 1}. {criterion.criterionName}
              </span>
            );
          })}
        </div>
        <HighlightedSubmission text={feedback.body} groups={groups} />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold">Criterion feedback</h2>
        {feedback.criteria.map((criterion, index) => {
          const tone = highlightTone(index);
          return (
            <article
              key={criterion.criterionId}
              className="rounded-lg border border-line bg-surface p-5"
              style={{ borderLeft: `4px solid ${tone.border}` }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span
                    className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold"
                    style={{ backgroundColor: tone.background, color: tone.text }}
                  >
                    {index + 1}
                  </span>
                  <h3 className="font-serif text-lg font-semibold">
                    {criterion.criterionName}
                  </h3>
                </div>
                <div className="text-right">
                  <p className="text-lg font-semibold">
                    {formatPoints(criterion.effectivePoints)} /{" "}
                    {formatPoints(criterion.maxPoints)}
                  </p>
                  {criterion.override ? (
                    <p className="text-xs text-muted">
                      Teacher set · AI scored {formatPoints(criterion.aiPoints)}
                    </p>
                  ) : null}
                </div>
              </div>

              <p className="mt-3 text-sm leading-6">{criterion.rationale}</p>

              {criterion.override?.note ? (
                <div className="mt-3 rounded border border-accent/20 bg-accent-soft/50 px-3 py-2 text-sm">
                  <span className="font-semibold text-accent">Teacher note: </span>
                  {criterion.override.note}
                </div>
              ) : null}

              <div className="mt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Cited from your submission
                </p>
                {criterion.citedSpans.length === 0 ? (
                  <p className="mt-1 text-sm text-muted">
                    No spans were cited for this criterion.
                  </p>
                ) : (
                  <ul className="mt-1 space-y-1.5">
                    {criterion.citedSpans.map((span, spanIndex) => (
                      <li key={spanIndex} className="text-sm">
                        <mark
                          style={{
                            backgroundColor: tone.background,
                            borderBottom: `2px solid ${tone.border}`,
                            color: tone.text,
                          }}
                          className="rounded-sm px-1"
                        >
                          “{span.quote}”
                        </mark>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}

function Header({
  assignmentId,
  title,
}: {
  assignmentId: string;
  title: string;
}) {
  return (
    <>
      <nav className="text-sm text-muted">
        <Link href="/student" className="hover:text-ink">
          Assignments
        </Link>
        <span className="px-2">/</span>
        <Link
          href={`/student/assignments/${assignmentId}/submit`}
          className="hover:text-ink"
        >
          {title}
        </Link>
        <span className="px-2">/</span>
        <span className="text-ink">Feedback</span>
      </nav>
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
          Feedback
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold">{title}</h1>
      </header>
    </>
  );
}
