import { query } from "@/lib/db/client";

export type StudentRow = {
  id: string;
  course_id: string;
  name: string;
  email: string;
};

export async function listStudents(courseId: string): Promise<StudentRow[]> {
  const result = await query<StudentRow>(
    `select id, course_id, name, email
       from students
      where course_id = $1
      order by name asc`,
    [courseId],
  );
  return result.rows;
}

export async function getStudent(id: string): Promise<StudentRow | null> {
  const result = await query<StudentRow>(
    "select id, course_id, name, email from students where id = $1",
    [id],
  );
  return result.rows[0] ?? null;
}

export async function getFirstStudent(): Promise<StudentRow | null> {
  const result = await query<StudentRow>(
    `select id, course_id, name, email
       from students
      order by created_at asc, name asc
      limit 1`,
  );
  return result.rows[0] ?? null;
}
