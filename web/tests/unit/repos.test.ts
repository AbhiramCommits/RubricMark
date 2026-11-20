import { describe, expect, it } from "vitest";
import { query } from "@/lib/db/client";
import { getActiveRubric, saveRubric } from "@/lib/db/repos/rubrics";
import { createRunForAssignment } from "@/lib/db/repos/runs";
import {
  createSubmission,
  DuplicateSubmissionError,
} from "@/lib/db/repos/submissions";
import { ValidationError } from "@/lib/errors";
import { createFixture, createGrade, draftCriteria } from "../helpers";

describe("rubric versioning", () => {
  it("mutates in place before grades, then creates a new version", async () => {
    const fixture = await createFixture();
    const originalRubricId = fixture.rubricId;
    expect(originalRubricId).not.toBeNull();

    const inPlace = await saveRubric(
      fixture.assignmentId,
      draftCriteria(["Thesis revised", "Evidence"]),
      "test",
    );
    expect(inPlace.version).toBe(1);
    expect(inPlace.createdNewVersion).toBe(false);
    expect(inPlace.rubricId).toBe(originalRubricId);

    fixture.criteria = await getActiveRubric(fixture.assignmentId);
    const grade = await createGrade(fixture);

    const versioned = await saveRubric(
      fixture.assignmentId,
      draftCriteria(["Thesis v2", "Evidence v2"]),
      "test",
    );
    expect(versioned.version).toBe(2);
    expect(versioned.createdNewVersion).toBe(true);
    expect(versioned.rubricId).not.toBe(originalRubricId);

    const oldScores = await query<{ count: number }>(
      `select count(*)::int as count
         from criterion_scores cs
         join rubric_criteria rc on rc.id = cs.criterion_id
        where rc.rubric_id = $1`,
      [originalRubricId],
    );
    expect(oldScores.rows[0].count).toBe(grade.criterionScoreIds.length);

    const active = await getActiveRubric(fixture.assignmentId);
    expect(active?.version).toBe(2);
    expect(active?.criteria.map((criterion) => criterion.name)).toEqual([
      "Thesis v2",
      "Evidence v2",
    ]);

    const oldVersion = await query<{ is_active: boolean }>(
      "select is_active from rubrics where id = $1",
      [originalRubricId],
    );
    expect(oldVersion.rows[0].is_active).toBe(false);
  });
});

describe("run enqueue idempotency", () => {
  it("reuses an active run and does not duplicate jobs", async () => {
    const fixture = await createFixture({ withSubmission: true });

    const first = await createRunForAssignment({
      assignmentId: fixture.assignmentId,
      tier: "fallback",
      promptVersion: "v1",
      actor: "test",
    });
    expect(first.reused).toBe(false);
    expect(first.enqueued).toBe(1);

    const second = await createRunForAssignment({
      assignmentId: fixture.assignmentId,
      tier: "fallback",
      promptVersion: "v1",
      actor: "test",
    });
    expect(second.reused).toBe(true);
    expect(second.enqueued).toBe(0);
    expect(second.run.id).toBe(first.run.id);

    const jobs = await query<{ count: number }>(
      "select count(*)::int as count from jobs where run_id = $1",
      [first.run.id],
    );
    expect(jobs.rows[0].count).toBe(1);
  });

  it("refuses to grade without an active rubric", async () => {
    const fixture = await createFixture({
      withRubric: false,
      withSubmission: true,
    });
    await expect(
      createRunForAssignment({
        assignmentId: fixture.assignmentId,
        tier: "fallback",
        promptVersion: "v1",
        actor: "test",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("submission uniqueness", () => {
  it("rejects a second submission for the same student and assignment", async () => {
    const fixture = await createFixture({ withRubric: false });
    await createSubmission({
      assignmentId: fixture.assignmentId,
      studentId: fixture.studentId,
      body: "First submission.",
    });

    await expect(
      createSubmission({
        assignmentId: fixture.assignmentId,
        studentId: fixture.studentId,
        body: "Second submission.",
      }),
    ).rejects.toBeInstanceOf(DuplicateSubmissionError);
  });
});
