import { z } from "zod";
import { query } from "@/lib/db/client";
import { citedSpansSchema } from "@/lib/validation";

export type CitedSpan = z.infer<typeof citedSpansSchema>[number];

export type GradeRow = {
  id: string;
  run_id: string;
  submission_id: string;
  status: string;
  tier_used: string;
  prompt_version: string;
  model_version: string;
  total_points: string;
  max_points: string;
  confidence: string | null;
  latency_ms: number;
  released_at: Date | null;
  created_at: Date;
};

export type OverrideRow = {
  id: string;
  grade_id: string;
  criterion_score_id: string;
  criterion_id: string;
  original_points: string;
  corrected_points: string;
  note: string | null;
  actor: string;
  created_at: Date;
};

export type CriterionScoreRow = {
  id: string;
  grade_id: string;
  criterion_id: string;
  criterion_name: string;
  position: number;
  max_points: string;
  points: string;
  rationale: string;
  cited_spans: unknown;
  confidence: string | null;
  override_points: string | null;
  override_note: string | null;
  override_actor: string | null;
  override_at: Date | null;
};

export type FeedbackCriterion = {
  criterionScoreId: string;
  criterionId: string;
  criterionName: string;
  position: number;
  maxPoints: number;
  aiPoints: number;
  effectivePoints: number;
  rationale: string;
  citedSpans: CitedSpan[];
  confidence: number | null;
  override: {
    points: number;
    note: string | null;
    actor: string;
    createdAt: Date;
  } | null;
};

export type StudentFeedback = {
  gradeId: string;
  submissionId: string;
  assignmentId: string;
  assignmentTitle: string;
  body: string;
  submittedAt: Date;
  releasedAt: Date;
  tierUsed: string;
  promptVersion: string;
  modelVersion: string;
  totalPoints: number;
  maxPoints: number;
  criteria: FeedbackCriterion[];
};

export function parseCitedSpans(value: unknown): CitedSpan[] {
  const parsed = citedSpansSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

export async function getLatestGradeForSubmission(
  submissionId: string,
): Promise<GradeRow | null> {
  const result = await query<GradeRow>(
    `select id, run_id, submission_id, status, tier_used, prompt_version,
            model_version, total_points, max_points, confidence, latency_ms,
            released_at, created_at
       from grades
      where submission_id = $1
      order by created_at desc
      limit 1`,
    [submissionId],
  );
  return result.rows[0] ?? null;
}

export async function getCriterionScores(
  gradeId: string,
): Promise<CriterionScoreRow[]> {
  const result = await query<CriterionScoreRow>(
    `select
       cs.id,
       cs.grade_id,
       cs.criterion_id,
       rc.name as criterion_name,
       rc.position,
       rc.max_points,
       cs.points,
       cs.rationale,
       cs.cited_spans,
       cs.confidence,
       o.corrected_points as override_points,
       o.note as override_note,
       o.actor as override_actor,
       o.created_at as override_at
     from criterion_scores cs
     join rubric_criteria rc on rc.id = cs.criterion_id
     left join lateral (
       select ov.*
         from overrides ov
        where ov.criterion_score_id = cs.id
        order by ov.created_at desc, ov.id desc
        limit 1
     ) o on true
     where cs.grade_id = $1
     order by rc.position asc`,
    [gradeId],
  );
  return result.rows;
}

export function toFeedbackCriterion(row: CriterionScoreRow): FeedbackCriterion {
  const aiPoints = Number(row.points);
  const overridePoints =
    row.override_points === null ? null : Number(row.override_points);

  return {
    criterionScoreId: row.id,
    criterionId: row.criterion_id,
    criterionName: row.criterion_name,
    position: row.position,
    maxPoints: Number(row.max_points),
    aiPoints,
    effectivePoints: overridePoints ?? aiPoints,
    rationale: row.rationale,
    citedSpans: parseCitedSpans(row.cited_spans),
    confidence: row.confidence === null ? null : Number(row.confidence),
    override:
      overridePoints === null || !row.override_at
        ? null
        : {
            points: overridePoints,
            note: row.override_note,
            actor: row.override_actor ?? "teacher",
            createdAt: row.override_at,
          },
  };
}

export async function getReleasedFeedback(
  submissionId: string,
): Promise<StudentFeedback | null> {
  const result = await query<{
    grade_id: string;
    submission_id: string;
    assignment_id: string;
    assignment_title: string;
    body: string;
    submitted_at: Date;
    released_at: Date;
    tier_used: string;
    prompt_version: string;
    model_version: string;
    total_points: string;
    max_points: string;
  }>(
    `select
       g.id as grade_id,
       s.id as submission_id,
       a.id as assignment_id,
       a.title as assignment_title,
       s.body,
       s.submitted_at,
       g.released_at,
       g.tier_used,
       g.prompt_version,
       g.model_version,
       g.total_points,
       g.max_points
     from submissions s
     join assignments a on a.id = s.assignment_id
     join grades g on g.submission_id = s.id
     where s.id = $1
       and g.status = 'graded'
       and g.released_at is not null
     order by g.created_at desc
     limit 1`,
    [submissionId],
  );
  const grade = result.rows[0];
  if (!grade) return null;

  const scoreRows = await getCriterionScores(grade.grade_id);
  const criteria = scoreRows.map(toFeedbackCriterion);

  return {
    gradeId: grade.grade_id,
    submissionId: grade.submission_id,
    assignmentId: grade.assignment_id,
    assignmentTitle: grade.assignment_title,
    body: grade.body,
    submittedAt: grade.submitted_at,
    releasedAt: grade.released_at,
    tierUsed: grade.tier_used,
    promptVersion: grade.prompt_version,
    modelVersion: grade.model_version,
    totalPoints: criteria.reduce((sum, item) => sum + item.effectivePoints, 0),
    maxPoints: criteria.reduce((sum, item) => sum + item.maxPoints, 0),
    criteria,
  };
}
