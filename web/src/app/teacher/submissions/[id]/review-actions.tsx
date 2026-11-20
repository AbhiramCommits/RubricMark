"use client";

import { useState, useTransition } from "react";
import { releaseGradeAction, saveOverridesAction } from "./actions";

export type ReviewCriterion = {
  criterionScoreId: string;
  criterionName: string;
  aiPoints: number;
  effectivePoints: number;
  maxPoints: number;
  overrideNote: string | null;
};

type Draft = {
  points: string;
  note: string;
};

export function ReviewActions({
  gradeId,
  criteria,
  released,
}: {
  gradeId: string;
  criteria: ReviewCriterion[];
  released: boolean;
}) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(
      criteria.map((criterion) => [
        criterion.criterionScoreId,
        {
          points: String(criterion.effectivePoints),
          note: criterion.overrideNote ?? "",
        },
      ]),
    ),
  );
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(
    null,
  );
  const [pending, startTransition] = useTransition();
  const [releasing, startRelease] = useTransition();

  function update(id: string, patch: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [id]: { ...current[id], ...patch } }));
  }

  function save() {
    setMessage(null);
    const overrides = criteria
      .map((criterion) => {
        const draft = drafts[criterion.criterionScoreId];
        const points = Number(draft.points);
        const note = draft.note.trim();
        const unchangedPoints =
          Number.isFinite(points) && points === criterion.effectivePoints;
        const unchangedNote = note === (criterion.overrideNote ?? "");
        if (unchangedPoints && unchangedNote) return null;
        return {
          criterionScoreId: criterion.criterionScoreId,
          correctedPoints: Number.isFinite(points)
            ? points
            : criterion.effectivePoints,
          note: note || undefined,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (overrides.length === 0) {
      setMessage({ tone: "ok", text: "No changes to save." });
      return;
    }

    startTransition(async () => {
      const result = await saveOverridesAction({ gradeId, overrides });
      if (result.ok && result.saved > 0) {
        // Full navigation guarantees the audit trail is rendered from the
        // committed database state rather than a cached client tree.
        window.location.assign(
          `/teacher/submissions/${result.submissionId}?saved=overrides`,
        );
        return;
      }
      if (result.ok) {
        setMessage({ tone: "ok", text: result.message });
      } else {
        setMessage({ tone: "error", text: result.error });
      }
    });
  }

  function release() {
    setMessage(null);
    startRelease(async () => {
      const result = await releaseGradeAction({ gradeId });
      if (result.ok) {
        window.location.assign(
          `/teacher/submissions/${result.submissionId}?released=1`,
        );
        return;
      }
      setMessage({ tone: "error", text: result.error });
    });
  }

  return (
    <div className="space-y-4">
      {criteria.map((criterion, index) => {
        const draft = drafts[criterion.criterionScoreId];
        return (
          <div
            key={criterion.criterionScoreId}
            className="rounded-lg border border-line bg-surface p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Criterion {index + 1}
                </p>
                <h3 className="font-serif text-lg font-semibold">
                  {criterion.criterionName}
                </h3>
              </div>
              <p className="text-sm text-muted">
                AI {criterion.aiPoints} / {criterion.maxPoints}
              </p>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-[140px_1fr]">
              <label className="text-xs font-medium text-muted">
                Teacher points
                <input
                  type="number"
                  min={0}
                  max={criterion.maxPoints}
                  step={0.5}
                  value={draft.points}
                  onChange={(event) =>
                    update(criterion.criterionScoreId, {
                      points: event.target.value,
                    })
                  }
                  className="mt-1 w-full rounded border border-line bg-background px-2 py-1.5 text-sm text-ink"
                />
              </label>
              <label className="text-xs font-medium text-muted">
                Note (optional)
                <input
                  value={draft.note}
                  maxLength={2000}
                  onChange={(event) =>
                    update(criterion.criterionScoreId, {
                      note: event.target.value,
                    })
                  }
                  placeholder="Why the AI score changed"
                  className="mt-1 w-full rounded border border-line bg-background px-2 py-1.5 text-sm text-ink"
                />
              </label>
            </div>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save overrides"}
        </button>
        <button
          type="button"
          onClick={release}
          disabled={releasing || released}
          className="rounded-md border border-accent bg-surface px-4 py-2 text-sm font-semibold text-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          {released
            ? "Feedback released"
            : releasing
              ? "Releasing…"
              : "Release feedback to student"}
        </button>
        {message ? (
          <p
            role="status"
            className={`text-sm ${
              message.tone === "ok" ? "text-accent" : "text-danger"
            }`}
          >
            {message.text}
          </p>
        ) : null}
      </div>
    </div>
  );
}
