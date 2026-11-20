import { describe, expect, it } from "vitest";
import { query } from "@/lib/db/client";
import type { FeedbackCriterion } from "@/lib/db/repos/grades";
import {
  canRelease,
  effectiveTotal,
  releaseGrade,
  saveOverrides,
} from "@/lib/db/repos/review";
import { createFixture, createGrade } from "../helpers";

function feedbackCriterion(points: number): FeedbackCriterion {
  return {
    criterionScoreId: "id",
    criterionId: "cid",
    criterionName: "Criterion",
    position: 0,
    maxPoints: 4,
    aiPoints: 2,
    effectivePoints: points,
    rationale: "",
    citedSpans: [],
    confidence: 0.8,
    override: null,
  };
}

describe("override math and release gating helpers", () => {
  it("sums effective points, including overrides", () => {
    expect(effectiveTotal([feedbackCriterion(4), feedbackCriterion(3)])).toBe(7);
  });

  it("gates release on a completed grade with criteria", () => {
    expect(
      canRelease({ status: "graded", criterionCount: 2, releasedAt: null }).ok,
    ).toBe(true);
    expect(
      canRelease({ status: "failed", criterionCount: 2, releasedAt: null }).ok,
    ).toBe(false);
    expect(
      canRelease({ status: "graded", criterionCount: 0, releasedAt: null }).ok,
    ).toBe(false);
    expect(
      canRelease({
        status: "graded",
        criterionCount: 2,
        releasedAt: new Date(),
      }).ok,
    ).toBe(false);
  });
});

describe("override persistence, labeled data, audit, and release", () => {
  it("writes overrides, labels, audit events, and releases once", async () => {
    const fixture = await createFixture();
    const grade = await createGrade(fixture);

    const saved = await saveOverrides({
      gradeId: grade.gradeId,
      overrides: [
        {
          criterionScoreId: grade.criterionScoreIds[0],
          correctedPoints: 4,
          note: "Stronger than the AI allowed.",
        },
        {
          criterionScoreId: grade.criterionScoreIds[1],
          correctedPoints: 3,
        },
      ],
      actor: "teacher",
    });
    expect(saved.saved).toBe(2);
    expect(saved.totalPoints).toBe(7);

    const gradeRow = await query<{ total_points: string }>(
      "select total_points from grades where id = $1",
      [grade.gradeId],
    );
    expect(Number(gradeRow.rows[0].total_points)).toBe(7);

    const overrides = await query<{ count: number }>(
      "select count(*)::int as count from overrides where grade_id = $1",
      [grade.gradeId],
    );
    expect(overrides.rows[0].count).toBe(2);

    const labels = await query<{ count: number }>(
      "select count(*)::int as count from grade_labels where grade_id = $1",
      [grade.gradeId],
    );
    expect(labels.rows[0].count).toBe(2);

    const latest = await query<{ points: string }>(
      `select points from grade_labels_latest
        where grade_id = $1 and criterion_id = $2`,
      [grade.gradeId, fixture.criteria?.criteria[0].id],
    );
    expect(Number(latest.rows[0].points)).toBe(4);

    // A second override on the same criterion appends a new label and uses the
    // previous override as the new original.
    const second = await saveOverrides({
      gradeId: grade.gradeId,
      overrides: [
        {
          criterionScoreId: grade.criterionScoreIds[0],
          correctedPoints: 3,
          note: "On reflection, a 3.",
        },
      ],
      actor: "teacher",
    });
    expect(second.saved).toBe(1);
    expect(second.totalPoints).toBe(6);

    const overrideRows = await query<{
      original_points: string;
      corrected_points: string;
    }>(
      `select original_points, corrected_points
         from overrides
        where grade_id = $1
        order by created_at asc, id asc`,
      [grade.gradeId],
    );
    expect(overrideRows.rows).toHaveLength(3);
    expect(Number(overrideRows.rows[2].original_points)).toBe(4);
    expect(Number(overrideRows.rows[2].corrected_points)).toBe(3);

    const latestAfter = await query<{ points: string }>(
      `select points from grade_labels_latest
        where grade_id = $1 and criterion_id = $2`,
      [grade.gradeId, fixture.criteria?.criteria[0].id],
    );
    expect(Number(latestAfter.rows[0].points)).toBe(3);

    const audit = await query<{ count: number }>(
      `select count(*)::int as count from audit_events
        where entity_type = 'grade' and entity_id = $1
          and event_type = 'override_recorded'`,
      [grade.gradeId],
    );
    expect(audit.rows[0].count).toBe(3);

    // Append-only enforcement is in the database, not the UI.
    await expect(
      query("update audit_events set actor = 'tamper' where entity_id = $1", [
        grade.gradeId,
      ]),
    ).rejects.toThrow(/append-only/);
    await expect(
      query("delete from audit_events where entity_id = $1", [grade.gradeId]),
    ).rejects.toThrow(/append-only/);

    const released = await releaseGrade({
      gradeId: grade.gradeId,
      actor: "teacher",
    });
    expect(released.alreadyReleased).toBe(false);

    const releasedRow = await query<{ released_at: Date | null }>(
      "select released_at from grades where id = $1",
      [grade.gradeId],
    );
    expect(releasedRow.rows[0].released_at).not.toBeNull();

    const releasedAgain = await releaseGrade({
      gradeId: grade.gradeId,
      actor: "teacher",
    });
    expect(releasedAgain.alreadyReleased).toBe(true);

    const releaseAudit = await query<{ count: number }>(
      `select count(*)::int as count from audit_events
        where entity_type = 'grade' and entity_id = $1
          and event_type = 'feedback_released'`,
      [grade.gradeId],
    );
    expect(releaseAudit.rows[0].count).toBe(1);
  });
});
