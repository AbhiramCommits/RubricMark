import type { PoolClient } from "pg";
import { withTransaction } from "@/lib/db/client";
import { ValidationError } from "@/lib/errors";
import {
  listAuditForGrade,
  recordAuditEvent,
  type AuditEventRow,
} from "./audit";
import {
  getCriterionScores,
  getLatestGradeForSubmission,
  toFeedbackCriterion,
  type FeedbackCriterion,
  type GradeRow,
} from "./grades";
import { getSubmissionById, type SubmissionDetailRow } from "./submissions";
import type { GradeRunRow } from "./runs";
import { getRun } from "./runs";

export type ReleaseCheck = {
  ok: boolean;
  reason: string | null;
};

export function canRelease(input: {
  status: string;
  criterionCount: number;
  releasedAt: Date | null;
}): ReleaseCheck {
  if (input.status !== "graded") {
    return { ok: false, reason: "Only a completed grade can be released." };
  }
  if (input.criterionCount === 0) {
    return { ok: false, reason: "This grade has no criterion scores." };
  }
  if (input.releasedAt) {
    return { ok: false, reason: "Feedback has already been released." };
  }
  return { ok: true, reason: null };
}

export function effectiveTotal(criteria: FeedbackCriterion[]): number {
  return criteria.reduce((sum, criterion) => sum + criterion.effectivePoints, 0);
}

export type ReviewData = {
  submission: SubmissionDetailRow;
  grade: GradeRow | null;
  run: GradeRunRow | null;
  criteria: FeedbackCriterion[];
  audit: AuditEventRow[];
  releaseCheck: ReleaseCheck;
};

export async function getReviewData(
  submissionId: string,
): Promise<ReviewData | null> {
  const submission = await getSubmissionById(submissionId);
  if (!submission) return null;

  const grade = await getLatestGradeForSubmission(submission.id);
  if (!grade) {
    return {
      submission,
      grade: null,
      run: null,
      criteria: [],
      audit: [],
      releaseCheck: { ok: false, reason: "This submission has not been graded." },
    };
  }

  const [run, scoreRows] = await Promise.all([
    getRun(grade.run_id),
    getCriterionScores(grade.id),
  ]);
  const criteria = scoreRows.map(toFeedbackCriterion);
  const audit = await listAuditForGrade(grade.id, grade.run_id);

  return {
    submission,
    grade,
    run,
    criteria,
    audit,
    releaseCheck: canRelease({
      status: grade.status,
      criterionCount: criteria.length,
      releasedAt: grade.released_at,
    }),
  };
}

type ScoreOwnershipRow = {
  id: string;
  grade_id: string;
  criterion_id: string;
  criterion_name: string;
  max_points: string;
  points: string;
  submission_id: string;
  run_id: string;
  assignment_id: string;
  previous_points: string | null;
};

export type SaveOverridesResult = {
  saved: number;
  totalPoints: number;
  submissionId: string;
};

export async function saveOverrides(input: {
  gradeId: string;
  overrides: {
    criterionScoreId: string;
    correctedPoints: number;
    note?: string;
  }[];
  actor: string;
}): Promise<SaveOverridesResult> {
  return withTransaction(async (client) => {
    const gradeRow = await client.query<{ submission_id: string }>(
      "select submission_id from grades where id = $1",
      [input.gradeId],
    );
    const submissionId = gradeRow.rows[0]?.submission_id;
    if (!submissionId) throw new ValidationError("Grade not found.");

    const scoreIds = input.overrides.map((item) => item.criterionScoreId);
    if (scoreIds.length === 0) {
      const total = await recomputeTotal(client, input.gradeId);
      return { saved: 0, totalPoints: total, submissionId };
    }

    const rows = await client.query<ScoreOwnershipRow>(
      `select
         cs.id,
         cs.grade_id,
         cs.criterion_id,
         rc.name as criterion_name,
         rc.max_points,
         cs.points,
         s.id as submission_id,
         g.run_id,
         s.assignment_id,
         (
           select ov.corrected_points
             from overrides ov
            where ov.criterion_score_id = cs.id
            order by ov.created_at desc, ov.id desc
            limit 1
         ) as previous_points
       from criterion_scores cs
       join rubric_criteria rc on rc.id = cs.criterion_id
       join grades g on g.id = cs.grade_id
       join submissions s on s.id = g.submission_id
       where cs.grade_id = $1 and cs.id = any($2::uuid[])
       for update of cs`,
      [input.gradeId, scoreIds],
    );

    if (rows.rowCount !== scoreIds.length) {
      throw new ValidationError(
        "One or more criterion scores do not belong to this grade.",
      );
    }

    const byId = new Map(rows.rows.map((row) => [row.id, row]));
    let saved = 0;

    for (const override of input.overrides) {
      const row = byId.get(override.criterionScoreId);
      if (!row) continue;

      const maxPoints = Number(row.max_points);
      const corrected = Math.round(
        Math.max(0, Math.min(maxPoints, override.correctedPoints)) * 100,
      ) / 100;
      const original = Number(row.previous_points ?? row.points);
      const note = override.note?.trim() || null;

      if (corrected === original && !note) continue;

      await client.query(
        `insert into overrides
           (grade_id, criterion_score_id, criterion_id, original_points,
            corrected_points, note, actor)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [
          input.gradeId,
          row.id,
          row.criterion_id,
          original,
          corrected,
          note,
          input.actor,
        ],
      );

      await client.query(
        `insert into grade_labels
           (grade_id, submission_id, assignment_id, criterion_id, points,
            source, actor, note)
         values ($1, $2, $3, $4, $5, 'teacher_override', $6, $7)`,
        [
          input.gradeId,
          row.submission_id,
          row.assignment_id,
          row.criterion_id,
          corrected,
          input.actor,
          note,
        ],
      );

      await recordAuditEvent(client, {
        entityType: "grade",
        entityId: input.gradeId,
        eventType: "override_recorded",
        actor: input.actor,
        payload: {
          criterion_id: row.criterion_id,
          criterion_name: row.criterion_name,
          original_points: original,
          corrected_points: corrected,
          note,
          run_id: row.run_id,
        },
      });
      saved += 1;
    }

    const totalPoints = await recomputeTotal(client, input.gradeId);
    return { saved, totalPoints, submissionId };
  });
}

async function recomputeTotal(
  client: PoolClient,
  gradeId: string,
): Promise<number> {
  const result = await client.query<{ total: string }>(
    `update grades g
        set total_points = coalesce((
          select sum(coalesce(ov.corrected_points, cs.points))
            from criterion_scores cs
            left join lateral (
              select o.corrected_points
                from overrides o
               where o.criterion_score_id = cs.id
               order by o.created_at desc, o.id desc
               limit 1
            ) ov on true
           where cs.grade_id = g.id
        ), 0)
      where g.id = $1
      returning total_points as total`,
    [gradeId],
  );
  return Number(result.rows[0]?.total ?? 0);
}

export type ReleaseResult = {
  releasedAt: Date;
  alreadyReleased: boolean;
  submissionId: string;
};

export async function releaseGrade(input: {
  gradeId: string;
  actor: string;
}): Promise<ReleaseResult> {
  return withTransaction(async (client) => {
    const result = await client.query<{
      id: string;
      status: string;
      released_at: Date | null;
      submission_id: string;
      run_id: string;
      prompt_version: string;
      model_version: string;
      criterion_count: number;
    }>(
      `select g.id, g.status, g.released_at, g.submission_id, g.run_id,
              g.prompt_version, g.model_version,
              (select count(*)::int from criterion_scores cs where cs.grade_id = g.id) as criterion_count
         from grades g
        where g.id = $1
        for update`,
      [input.gradeId],
    );
    const grade = result.rows[0];
    if (!grade) throw new ValidationError("Grade not found.");
    if (grade.status !== "graded") {
      throw new ValidationError("Only a completed grade can be released.");
    }
    if (Number(grade.criterion_count) === 0) {
      throw new ValidationError("This grade has no criterion scores.");
    }
    if (grade.released_at) {
      return {
        releasedAt: grade.released_at,
        alreadyReleased: true,
        submissionId: grade.submission_id,
      };
    }

    const updated = await client.query<{ released_at: Date }>(
      "update grades set released_at = now() where id = $1 returning released_at",
      [input.gradeId],
    );
    const releasedAt = updated.rows[0].released_at;

    await recordAuditEvent(client, {
      entityType: "grade",
      entityId: input.gradeId,
      eventType: "feedback_released",
      actor: input.actor,
      payload: {
        submission_id: grade.submission_id,
        run_id: grade.run_id,
        prompt_version: grade.prompt_version,
        model_version: grade.model_version,
        released_at: releasedAt.toISOString(),
      },
    });

    return {
      releasedAt,
      alreadyReleased: false,
      submissionId: grade.submission_id,
    };
  });
}
