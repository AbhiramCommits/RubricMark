import { query } from "@/lib/db/client";

export type SubmissionRow = {
  id: string;
  assignment_id: string;
  student_id: string;
  body: string;
  submitted_at: Date;
  updated_at: Date;
};

export type SubmissionDetailRow = SubmissionRow & {
  assignment_title: string;
  course_id: string;
  student_name: string;
  student_email: string;
};

export type RosterRow = {
  student_id: string;
  student_name: string;
  student_email: string;
  submission_id: string | null;
  submitted_at: Date | null;
  grade_id: string | null;
  grade_status: string | null;
  total_points: string | null;
  max_points: string | null;
  released_at: Date | null;
  tier_used: string | null;
  override_count: number;
};

export type StudentAssignmentRow = {
  id: string;
  title: string;
  due_at: Date | null;
  min_words: number;
  course_name: string;
  submission_id: string | null;
  submitted_at: Date | null;
  feedback_ready: boolean;
  released_at: Date | null;
  total_points: string | null;
  max_points: string | null;
};

export class DuplicateSubmissionError extends Error {
  constructor() {
    super("You have already submitted work for this assignment.");
    this.name = "DuplicateSubmissionError";
  }
}

export async function getSubmission(
  assignmentId: string,
  studentId: string,
): Promise<SubmissionRow | null> {
  const result = await query<SubmissionRow>(
    `select id, assignment_id, student_id, body, submitted_at, updated_at
       from submissions
      where assignment_id = $1 and student_id = $2`,
    [assignmentId, studentId],
  );
  return result.rows[0] ?? null;
}

export async function getSubmissionById(
  submissionId: string,
): Promise<SubmissionDetailRow | null> {
  const result = await query<SubmissionDetailRow>(
    `select s.id, s.assignment_id, s.student_id, s.body, s.submitted_at, s.updated_at,
            a.title as assignment_title, a.course_id,
            st.name as student_name, st.email as student_email
       from submissions s
       join assignments a on a.id = s.assignment_id
       join students st on st.id = s.student_id
      where s.id = $1`,
    [submissionId],
  );
  return result.rows[0] ?? null;
}

export async function createSubmission(input: {
  assignmentId: string;
  studentId: string;
  body: string;
}): Promise<SubmissionRow> {
  try {
    const result = await query<SubmissionRow>(
      `insert into submissions (assignment_id, student_id, body)
       values ($1, $2, $3)
       returning id, assignment_id, student_id, body, submitted_at, updated_at`,
      [input.assignmentId, input.studentId, input.body],
    );
    return result.rows[0];
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    ) {
      throw new DuplicateSubmissionError();
    }
    throw error;
  }
}

export async function listRoster(assignmentId: string): Promise<RosterRow[]> {
  const result = await query<RosterRow>(
    `select
       st.id as student_id,
       st.name as student_name,
       st.email as student_email,
       s.id as submission_id,
       s.submitted_at,
       g.id as grade_id,
       g.status as grade_status,
       g.total_points,
       g.max_points,
       g.released_at,
       g.tier_used,
       coalesce((
         select count(*)::int from overrides o where o.grade_id = g.id
       ), 0) as override_count
     from assignments a
     join students st on st.course_id = a.course_id
     left join submissions s
       on s.assignment_id = a.id and s.student_id = st.id
     left join lateral (
       select gr.*
         from grades gr
        where gr.submission_id = s.id
        order by gr.created_at desc
        limit 1
     ) g on true
     where a.id = $1
     order by st.name asc`,
    [assignmentId],
  );
  return result.rows;
}

export async function listStudentAssignments(
  studentId: string,
): Promise<StudentAssignmentRow[]> {
  const result = await query<StudentAssignmentRow>(
    `select
       a.id,
       a.title,
       a.due_at,
       a.min_words,
       c.name as course_name,
       s.id as submission_id,
       s.submitted_at,
       (g.released_at is not null) as feedback_ready,
       g.released_at,
       g.total_points,
       g.max_points
     from assignments a
     join courses c on c.id = a.course_id
     join students st on st.course_id = a.course_id and st.id = $1
     left join submissions s
       on s.assignment_id = a.id and s.student_id = st.id
     left join lateral (
       select gr.*
         from grades gr
        where gr.submission_id = s.id and gr.released_at is not null
        order by gr.created_at desc
        limit 1
     ) g on true
     order by a.due_at asc nulls last, a.title asc`,
    [studentId],
  );
  return result.rows;
}
