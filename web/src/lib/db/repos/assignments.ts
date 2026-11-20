import { query } from "@/lib/db/client";

export type CourseRow = {
  id: string;
  name: string;
  code: string;
};

export type AssignmentRow = {
  id: string;
  course_id: string;
  title: string;
  instructions: string;
  min_words: number;
  due_at: Date | null;
  created_at: Date;
};

export type AssignmentOverviewRow = {
  id: string;
  course_id: string;
  course_name: string;
  title: string;
  due_at: Date | null;
  student_count: number;
  submission_count: number;
  graded_count: number;
  released_count: number;
  criteria_count: number;
  rubric_version: number | null;
};

export async function getDefaultCourse(): Promise<CourseRow | null> {
  const result = await query<CourseRow>(
    "select id, name, code from courses order by created_at asc limit 1",
  );
  return result.rows[0] ?? null;
}

export async function getCourseById(id: string): Promise<CourseRow | null> {
  const result = await query<CourseRow>(
    "select id, name, code from courses where id = $1",
    [id],
  );
  return result.rows[0] ?? null;
}

export async function getAssignment(id: string): Promise<AssignmentRow | null> {
  const result = await query<AssignmentRow>(
    `select id, course_id, title, instructions, min_words, due_at, created_at
       from assignments
      where id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function listAssignmentOverviews(
  courseId?: string,
): Promise<AssignmentOverviewRow[]> {
  const result = await query<AssignmentOverviewRow>(
    `select
       a.id,
       a.course_id,
       c.name as course_name,
       a.title,
       a.due_at,
       (select count(*)::int from students st where st.course_id = a.course_id) as student_count,
       (select count(*)::int from submissions s where s.assignment_id = a.id) as submission_count,
       (
         select count(distinct g.submission_id)::int
           from grades g
           join grade_runs gr on gr.id = g.run_id
          where gr.assignment_id = a.id and g.status = 'graded'
       ) as graded_count,
       (
         select count(distinct g.submission_id)::int
           from grades g
           join grade_runs gr on gr.id = g.run_id
          where gr.assignment_id = a.id and g.released_at is not null
       ) as released_count,
       (
         select count(*)::int
           from rubric_criteria rc
           join rubrics r on r.id = rc.rubric_id
          where r.assignment_id = a.id and r.is_active
       ) as criteria_count,
       (
         select r.version
           from rubrics r
          where r.assignment_id = a.id and r.is_active
          limit 1
       )::int as rubric_version
     from assignments a
     join courses c on c.id = a.course_id
     where ($1::uuid is null or a.course_id = $1::uuid)
     order by a.created_at asc, a.title asc`,
    [courseId ?? null],
  );
  return result.rows;
}
