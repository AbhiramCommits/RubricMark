import { EmptyState, ForbiddenPanel } from "@/components/empty-state";
import { getSession } from "@/lib/auth";
import { getCourseById } from "@/lib/db/repos/assignments";
import { getStudent, listStudents } from "@/lib/db/repos/students";

export default async function StudentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (session.role !== "student") {
    return <ForbiddenPanel requiredRole="student" currentRole={session.role} />;
  }

  let studentName: string | null = null;
  let students: { id: string; name: string; email: string }[] = [];

  if (session.studentId) {
    const student = await getStudent(session.studentId);
    if (student) {
      studentName = student.name;
      const course = await getCourseById(student.course_id);
      if (course) {
        students = await listStudents(course.id);
      }
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
            Student portal
          </p>
          <p className="mt-0.5 text-sm font-medium">
            {studentName ?? "No student profile selected"}
          </p>
        </div>
        {students.length > 0 ? (
          <form action="/api/dev/session" method="get" className="flex items-center gap-2">
            <input type="hidden" name="role" value="student" />
            <input type="hidden" name="next" value="/student" />
            <label className="text-xs text-muted" htmlFor="student-switcher">
              Demo student
            </label>
            <select
              id="student-switcher"
              name="student"
              defaultValue={session.studentId ?? ""}
              className="rounded border border-line bg-background px-2 py-1 text-sm"
            >
              {students.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded border border-line bg-surface px-2 py-1 text-xs font-semibold"
            >
              Switch
            </button>
          </form>
        ) : null}
      </div>

      {!session.studentId ? (
        <EmptyState
          title="No student selected"
          description="Seed the demo roster and pick a student from the switcher above."
        />
      ) : (
        children
      )}
    </div>
  );
}
