import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/client";
import { getActiveRubric, saveRubric } from "@/lib/db/repos/rubrics";
import type { RubricCriterionInput } from "@/lib/validation";

export type Fixture = {
  courseId: string;
  assignmentId: string;
  studentId: string;
  rubricId: string | null;
  criteria: Awaited<ReturnType<typeof getActiveRubric>>;
};

export function draftCriteria(
  names: [string, string] = ["Thesis & Position", "Evidence & Support"],
): RubricCriterionInput[] {
  return names.map((name) => ({
    name,
    description: `Descriptor for ${name}`,
    maxPoints: 4,
    levelDescriptors: [
      { level: 0, points: 0, label: "No evidence", descriptor: "Nothing demonstrated." },
      { level: 1, points: 1, label: "Emerging", descriptor: "A partial attempt." },
      { level: 2, points: 2, label: "Developing", descriptor: "An uneven attempt." },
      { level: 3, points: 3, label: "Proficient", descriptor: "A clear, supported attempt." },
      { level: 4, points: 4, label: "Exemplary", descriptor: "A precise, compelling attempt." },
    ],
  }));
}

export async function createFixture(options?: {
  withRubric?: boolean;
  withSubmission?: boolean;
  assignmentTitle?: string;
}): Promise<Fixture> {
  const suffix = randomUUID().slice(0, 8);
  const course = await query<{ id: string }>(
    `insert into courses (name, code) values ($1, $2) returning id`,
    [`Test Course ${suffix}`, `TEST-${suffix}`],
  );
  const courseId = course.rows[0].id;

  const assignment = await query<{ id: string }>(
    `insert into assignments (course_id, title, instructions, min_words)
     values ($1, $2, 'Test instructions', 150) returning id`,
    [courseId, options?.assignmentTitle ?? `Test Assignment ${suffix}`],
  );
  const assignmentId = assignment.rows[0].id;

  const student = await query<{ id: string }>(
    `insert into students (course_id, name, email) values ($1, $2, $3) returning id`,
    [courseId, "Test Student", `student-${suffix}@example.test`],
  );
  const studentId = student.rows[0].id;

  let rubricId: string | null = null;
  let criteria: Awaited<ReturnType<typeof getActiveRubric>> = null;

  if (options?.withRubric !== false) {
    const saved = await saveRubric(assignmentId, draftCriteria(), "test");
    rubricId = saved.rubricId;
    criteria = await getActiveRubric(assignmentId);
  }

  if (options?.withSubmission) {
    await query(
      `insert into submissions (assignment_id, student_id, body)
       values ($1, $2, $3)`,
      [
        assignmentId,
        studentId,
        "A four-day school week should be adopted because it improves attendance. For example, research found a 3 percent gain.",
      ],
    );
  }

  return { courseId, assignmentId, studentId, rubricId, criteria };
}

export async function createGrade(fixture: Fixture): Promise<{
  submissionId: string;
  runId: string;
  gradeId: string;
  criterionScoreIds: string[];
}> {
  if (!fixture.criteria) throw new Error("Fixture has no rubric");

  const submission = await query<{ id: string }>(
    `insert into submissions (assignment_id, student_id, body)
     values ($1, $2, $3) returning id`,
    [fixture.assignmentId, fixture.studentId, "Test submission for grading."],
  );
  const submissionId = submission.rows[0].id;

  const run = await query<{ id: string }>(
    `insert into grade_runs
       (assignment_id, tier, prompt_version, model_version, status)
     values ($1, 'fallback', 'v1', 'fallback-rubric-v1', 'completed')
     returning id`,
    [fixture.assignmentId],
  );
  const runId = run.rows[0].id;

  const grade = await query<{ id: string }>(
    `insert into grades
       (run_id, submission_id, tier_used, prompt_version, model_version,
        total_points, max_points, latency_ms)
     values ($1, $2, 'fallback', 'v1', 'fallback-rubric-v1', 5, 8, 1)
     returning id`,
    [runId, submissionId],
  );
  const gradeId = grade.rows[0].id;

  const criterionScoreIds: string[] = [];
  for (const criterion of fixture.criteria.criteria) {
    const score = await query<{ id: string }>(
      `insert into criterion_scores
         (grade_id, criterion_id, points, rationale, cited_spans, confidence)
       values ($1, $2, 2.5, 'Test rationale', '[]'::jsonb, 0.8)
       returning id`,
      [gradeId, criterion.id],
    );
    criterionScoreIds.push(score.rows[0].id);
  }

  return { submissionId, runId, gradeId, criterionScoreIds };
}
