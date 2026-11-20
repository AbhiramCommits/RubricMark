import Link from "next/link";
import { notFound } from "next/navigation";
import { AuditTrail } from "@/components/audit-trail";
import { HighlightedSubmission } from "@/components/highlighted-submission";
import { StatusBadge } from "@/components/status-badge";
import { getReviewData, effectiveTotal } from "@/lib/db/repos/review";
import { formatDateTime, formatPoints } from "@/lib/format";
import { highlightTone } from "@/lib/tones";
import { ReviewActions } from "./review-actions";

export const dynamic = "force-dynamic";

export default async function TeacherReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; released?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const data = await getReviewData(id);
  if (!data) notFound();

  const { submission, grade, run, criteria, audit, releaseCheck } = data;
  const groups = criteria.map((criterion, index) => ({
    criterionId: criterion.criterionId,
    criterionName: `${index + 1}. ${criterion.criterionName}`,
    tone: index,
    spans: criterion.citedSpans,
  }));
  const total = effectiveTotal(criteria);
  const maxTotal = criteria.reduce(
    (sum, criterion) => sum + criterion.maxPoints,
    0,
  );

  return (
    <div className="space-y-6">
      <nav className="text-sm text-muted">
        <Link href="/teacher" className="hover:text-ink">
          Assignments
        </Link>
        <span className="px-2">/</span>
        <Link
          href={`/teacher/assignments/${submission.assignment_id}/submissions`}
          className="hover:text-ink"
        >
          {submission.assignment_title}
        </Link>
        <span className="px-2">/</span>
        <span className="text-ink">{submission.student_name}</span>
      </nav>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
            Teacher review
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold">
            {submission.student_name}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {submission.assignment_title} · submitted{" "}
            {formatDateTime(submission.submitted_at)} · {submission.student_email}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {grade ? (
            <>
              <StatusBadge tone="accent">
                Score {formatPoints(total)} /{" "}
                {formatPoints(grade.max_points ? Number(grade.max_points) : 0)}
              </StatusBadge>
              {grade.released_at ? (
                <StatusBadge tone="accent">Released</StatusBadge>
              ) : (
                <StatusBadge tone="warn">Needs review</StatusBadge>
              )}
            </>
          ) : (
            <StatusBadge tone="muted">Not graded</StatusBadge>
          )}
        </div>
      </header>

      {query.saved ? (
        <p
          role="status"
          className="rounded-md border border-accent/30 bg-accent-soft px-4 py-2 text-sm font-medium text-accent"
        >
          Overrides saved. Effective total is now {formatPoints(total)} /{" "}
          {formatPoints(maxTotal)}.
        </p>
      ) : null}
      {query.released ? (
        <p
          role="status"
          className="rounded-md border border-accent/30 bg-accent-soft px-4 py-2 text-sm font-medium text-accent"
        >
          Feedback released to the student.
        </p>
      ) : null}

      {!grade ? (
        <section className="space-y-4">
          <div className="rounded-lg border border-line bg-surface p-5">
            <h2 className="font-serif text-xl font-semibold">Submission</h2>
            <p className="mt-1 text-sm text-muted">
              This work has no grade yet. Start a grading run from the roster, then
              return here to review cited spans and set overrides.
            </p>
            <div className="prose-submission mt-4 rounded border border-line bg-background/60 p-4 text-[15px]">
              {submission.body}
            </div>
          </div>
          <Link
            href={`/teacher/assignments/${submission.assignment_id}/submissions`}
            className="inline-block rounded-md border border-line bg-surface px-3 py-2 text-sm font-semibold"
          >
            Back to roster
          </Link>
        </section>
      ) : (
        <>
          <section className="rounded-lg border border-line bg-surface px-4 py-3 text-xs text-muted">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span>
                Tier used: <strong className="text-ink">{grade.tier_used}</strong>
              </span>
              <span>
                Prompt: <strong className="text-ink">{grade.prompt_version}</strong>
              </span>
              <span>
                Model: <strong className="text-ink">{grade.model_version}</strong>
              </span>
              <span>Latency: {grade.latency_ms} ms</span>
              {run ? <span>Run: {run.batch_id.slice(0, 8)}</span> : null}
              {grade.released_at ? (
                <span>Released {formatDateTime(grade.released_at)}</span>
              ) : null}
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="font-serif text-xl font-semibold">
                Submission with AI citations
              </h2>
              <div className="flex flex-wrap gap-3 text-xs">
                {criteria.map((criterion, index) => {
                  const tone = highlightTone(index);
                  return (
                    <span
                      key={criterion.criterionId}
                      className="inline-flex items-center gap-1.5"
                    >
                      <span
                        className="inline-block h-3 w-3 rounded-sm"
                        style={{
                          backgroundColor: tone.background,
                          border: `1px solid ${tone.border}`,
                        }}
                      />
                      {index + 1}. {criterion.criterionName}
                    </span>
                  );
                })}
              </div>
            </div>
            <HighlightedSubmission text={submission.body} groups={groups} />
          </section>

          <section className="space-y-4">
            <h2 className="font-serif text-xl font-semibold">
              AI scores and rationale
            </h2>
            {criteria.map((criterion, index) => {
              const tone = highlightTone(index);
              return (
                <article
                  key={criterion.criterionId}
                  className="rounded-lg border border-line bg-surface p-4"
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
                    <p className="text-sm">
                      <span className="font-semibold">
                        {formatPoints(criterion.effectivePoints)} /{" "}
                        {formatPoints(criterion.maxPoints)}
                      </span>
                      {criterion.override ? (
                        <span className="ml-2 text-xs text-muted">
                          (AI {formatPoints(criterion.aiPoints)})
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <p className="mt-2 text-sm leading-6">{criterion.rationale}</p>
                  <div className="mt-2 space-y-1">
                    {criterion.citedSpans.length === 0 ? (
                      <p className="text-xs text-muted">No cited spans.</p>
                    ) : (
                      criterion.citedSpans.map((span, spanIndex) => (
                        <p key={spanIndex} className="text-xs text-muted">
                          <mark
                            className="rounded-sm px-1"
                            style={{
                              backgroundColor: tone.background,
                              borderBottom: `2px solid ${tone.border}`,
                              color: tone.text,
                            }}
                          >
                            “{span.quote}”
                          </mark>{" "}
                          <span className="font-mono">
                            [{span.start}, {span.end}]
                          </span>
                        </p>
                      ))
                    )}
                  </div>
                  {criterion.override?.note ? (
                    <p className="mt-2 rounded border border-accent/20 bg-accent-soft/50 px-2 py-1 text-xs">
                      <span className="font-semibold text-accent">
                        Teacher note:
                      </span>{" "}
                      {criterion.override.note}
                    </p>
                  ) : null}
                </article>
              );
            })}
          </section>

          <section className="space-y-4">
            <div>
              <h2 className="font-serif text-xl font-semibold">
                Teacher overrides
              </h2>
              <p className="mt-1 text-sm text-muted">
                Every change writes an override row, a labeled-data row for the
                eval harness, and an append-only audit event.
              </p>
            </div>
            <ReviewActions
              gradeId={grade.id}
              released={grade.released_at !== null}
              criteria={criteria.map((criterion) => ({
                criterionScoreId: criterion.criterionScoreId,
                criterionName: criterion.criterionName,
                aiPoints: criterion.aiPoints,
                effectivePoints: criterion.effectivePoints,
                maxPoints: criterion.maxPoints,
                overrideNote: criterion.override?.note ?? null,
              }))}
            />
            <div className="rounded border border-line bg-surface px-3 py-2 text-xs text-muted">
              {grade.released_at
                ? "Feedback is visible to the student. Overrides still update the grade and labels."
                : releaseCheck.ok
                  ? "All criterion scores are present. This grade is ready to release."
                  : releaseCheck.reason}
            </div>
          </section>

          <section className="space-y-3">
            <div>
              <h2 className="font-serif text-xl font-semibold">Audit trail</h2>
              <p className="mt-1 text-sm text-muted">
                Append-only history of the run, tier, prompt, model, AI scores,
                overrides, and release.
              </p>
            </div>
            <AuditTrail events={audit} />
          </section>
        </>
      )}
    </div>
  );
}
