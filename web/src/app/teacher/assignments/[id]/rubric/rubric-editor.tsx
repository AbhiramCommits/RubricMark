"use client";

import { useState, useTransition } from "react";
import { saveRubricAction } from "./actions";

export type RubricEditorCriterion = {
  id: string;
  name: string;
  description: string;
  maxPoints: number;
  levelDescriptors: { level: number; points: number; label: string; descriptor: string }[];
};

type DraftCriterion = {
  localId: string;
  name: string;
  description: string;
  maxPoints: number;
  descriptors: Record<number, string>;
};

const LEVEL_LABELS = [
  "No evidence",
  "Emerging",
  "Developing",
  "Proficient",
  "Exemplary",
];

function levelLabel(level: number): string {
  if (level < LEVEL_LABELS.length) return LEVEL_LABELS[level];
  return `Level ${level}`;
}

function toDraft(criterion: RubricEditorCriterion): DraftCriterion {
  const descriptors: Record<number, string> = {};
  for (const descriptor of criterion.levelDescriptors) {
    descriptors[descriptor.level] = descriptor.descriptor;
  }
  for (let level = 0; level <= criterion.maxPoints; level += 1) {
    descriptors[level] ??= "";
  }
  return {
    localId: criterion.id,
    name: criterion.name,
    description: criterion.description,
    maxPoints: criterion.maxPoints,
    descriptors,
  };
}

function blankCriterion(index: number): DraftCriterion {
  const descriptors: Record<number, string> = {};
  for (let level = 0; level <= 4; level += 1) descriptors[level] = "";
  return {
    localId: `new-${index}-${Date.now()}`,
    name: `Criterion ${index + 1}`,
    description: "",
    maxPoints: 4,
    descriptors,
  };
}

function describe(level: number, text: string) {
  return {
    level,
    points: level,
    label: levelLabel(level),
    descriptor: text,
  };
}

export function RubricEditor({
  assignmentId,
  assignmentTitle,
  initialCriteria,
  initialVersion,
  hasGrades,
}: {
  assignmentId: string;
  assignmentTitle: string;
  initialCriteria: RubricEditorCriterion[];
  initialVersion: number | null;
  hasGrades: boolean;
}) {
  const [criteria, setCriteria] = useState<DraftCriterion[]>(() =>
    initialCriteria.length > 0
      ? initialCriteria.map(toDraft)
      : [blankCriterion(0)],
  );
  const [version, setVersion] = useState<number | null>(initialVersion);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(
    null,
  );
  const [pending, startTransition] = useTransition();

  function updateCriterion(localId: string, patch: Partial<DraftCriterion>) {
    setCriteria((current) =>
      current.map((criterion) =>
        criterion.localId === localId ? { ...criterion, ...patch } : criterion,
      ),
    );
  }

  function setMaxPoints(criterion: DraftCriterion, nextMax: number) {
    const bounded = Math.min(20, Math.max(1, Math.round(nextMax) || 1));
    const descriptors: Record<number, string> = {};
    for (let level = 0; level <= bounded; level += 1) {
      descriptors[level] = criterion.descriptors[level] ?? "";
    }
    updateCriterion(criterion.localId, { maxPoints: bounded, descriptors });
  }

  function setDescriptor(criterion: DraftCriterion, level: number, value: string) {
    updateCriterion(criterion.localId, {
      descriptors: { ...criterion.descriptors, [level]: value },
    });
  }

  function move(index: number, direction: -1 | 1) {
    setCriteria((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function addCriterion() {
    setCriteria((current) => [...current, blankCriterion(current.length)]);
  }

  function removeCriterion(localId: string) {
    setCriteria((current) =>
      current.length <= 1
        ? current
        : current.filter((criterion) => criterion.localId !== localId),
    );
  }

  function save() {
    setMessage(null);
    const payload = {
      assignmentId,
      criteria: criteria.map((criterion) => ({
        name: criterion.name,
        description: criterion.description,
        maxPoints: criterion.maxPoints,
        levelDescriptors: Array.from(
          { length: criterion.maxPoints + 1 },
          (_, level) => describe(level, criterion.descriptors[level] ?? ""),
        ),
      })),
    };

    startTransition(async () => {
      const result = await saveRubricAction(payload);
      if (result.ok) {
        setVersion(result.version);
        setMessage({
          tone: "ok",
          text: result.createdNewVersion
            ? `Saved as rubric v${result.version}. The previous version stays intact because it already has grades.`
            : `Rubric v${result.version} saved.`,
        });
      } else {
        setMessage({ tone: "error", text: result.error });
      }
    });
  }

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
              {assignmentTitle}
            </p>
            <h2 className="font-serif text-xl font-semibold">
              Rubric {version ? `v${version}` : "draft"}
            </h2>
          </div>
          <p className="max-w-sm text-xs text-muted">
            {hasGrades
              ? "This rubric already has graded work. Saving creates a new immutable version."
              : "No grades use this rubric yet, so saving updates it in place."}
          </p>
        </div>
        <p className="mt-3 text-sm text-muted">
          Moves, renames, point changes, and descriptor edits are all saved as one
          rubric revision. Numbering runs 0 to the criterion maximum.
        </p>
      </div>

      {criteria.map((criterion, index) => (
        <section
          key={criterion.localId}
          className="rounded-lg border border-line bg-surface p-4"
          aria-label={`Criterion ${index + 1}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent">
                {index + 1}
              </span>
              <span className="text-xs uppercase tracking-wide text-muted">
                Criterion
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => move(index, -1)}
                disabled={index === 0}
                className="rounded border border-line px-2 py-1 text-xs disabled:opacity-40"
                aria-label={`Move criterion ${index + 1} up`}
              >
                ↑
              </button>
              <button
                type="button"
                onClick={() => move(index, 1)}
                disabled={index === criteria.length - 1}
                className="rounded border border-line px-2 py-1 text-xs disabled:opacity-40"
                aria-label={`Move criterion ${index + 1} down`}
              >
                ↓
              </button>
              <button
                type="button"
                onClick={() => removeCriterion(criterion.localId)}
                disabled={criteria.length === 1}
                className="rounded border border-danger/30 px-2 py-1 text-xs text-danger disabled:opacity-40"
              >
                Remove
              </button>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-[2fr_1fr]">
            <label className="text-xs font-medium text-muted">
              Name
              <input
                value={criterion.name}
                onChange={(event) =>
                  updateCriterion(criterion.localId, { name: event.target.value })
                }
                maxLength={120}
                className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm text-ink"
              />
            </label>
            <label className="text-xs font-medium text-muted">
              Max points
              <input
                type="number"
                min={1}
                max={20}
                value={criterion.maxPoints}
                onChange={(event) =>
                  setMaxPoints(criterion, Number(event.target.value))
                }
                className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm text-ink"
              />
            </label>
          </div>

          <label className="mt-3 block text-xs font-medium text-muted">
            What this criterion measures
            <textarea
              value={criterion.description}
              onChange={(event) =>
                updateCriterion(criterion.localId, {
                  description: event.target.value,
                })
              }
              rows={2}
              maxLength={2000}
              className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm text-ink"
            />
          </label>

          <details className="mt-3 rounded border border-line bg-background/60 p-3">
            <summary className="cursor-pointer text-sm font-semibold">
              Level descriptors ({criterion.maxPoints + 1} levels)
            </summary>
            <div className="mt-3 space-y-3">
              {Array.from({ length: criterion.maxPoints + 1 }, (_, level) => (
                <label
                  key={level}
                  className="block text-xs font-medium text-muted"
                >
                  <span className="inline-flex items-center gap-2">
                    <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink">
                      {level} pt
                    </span>
                    {levelLabel(level)}
                  </span>
                  <textarea
                    value={criterion.descriptors[level] ?? ""}
                    onChange={(event) =>
                      setDescriptor(criterion, level, event.target.value)
                    }
                    rows={2}
                    maxLength={2000}
                    className="mt-1 w-full rounded border border-line bg-surface px-3 py-2 text-sm text-ink"
                    placeholder={`What does a ${level}-point response look like?`}
                  />
                </label>
              ))}
            </div>
          </details>
        </section>
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={addCriterion}
          disabled={criteria.length >= 12}
          className="rounded-md border border-line bg-surface px-3 py-2 text-sm font-semibold disabled:opacity-50"
        >
          Add criterion
        </button>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save rubric"}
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
