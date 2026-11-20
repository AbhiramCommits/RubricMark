import Link from "next/link";
import { notFound } from "next/navigation";
import { getAssignment } from "@/lib/db/repos/assignments";
import { getActiveRubric, rubricHasGrades } from "@/lib/db/repos/rubrics";
import { formatDate } from "@/lib/format";
import { RubricEditor } from "./rubric-editor";

export const dynamic = "force-dynamic";

export default async function RubricPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const assignment = await getAssignment(id);
  if (!assignment) notFound();

  const [rubric, hasGrades] = await Promise.all([
    getActiveRubric(assignment.id),
    rubricHasGrades(assignment.id),
  ]);

  return (
    <div className="space-y-6">
      <nav className="text-sm text-muted">
        <Link href="/teacher" className="hover:text-ink">
          Assignments
        </Link>
        <span className="px-2">/</span>
        <Link
          href={`/teacher/assignments/${assignment.id}/submissions`}
          className="hover:text-ink"
        >
          {assignment.title}
        </Link>
        <span className="px-2">/</span>
        <span className="text-ink">Rubric</span>
      </nav>

      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
          Rubric authoring
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold">
          {assignment.title}
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          {assignment.instructions}
        </p>
        <p className="mt-2 text-xs text-muted">
          Due {formatDate(assignment.due_at)} · suggested minimum{" "}
          {assignment.min_words} words
        </p>
      </header>

      <RubricEditor
        assignmentId={assignment.id}
        assignmentTitle={assignment.title}
        initialVersion={rubric?.version ?? null}
        initialCriteria={(rubric?.criteria ?? []).map((criterion) => ({
          id: criterion.id,
          name: criterion.name,
          description: criterion.description,
          maxPoints: criterion.maxPoints,
          levelDescriptors: criterion.levelDescriptors,
        }))}
        hasGrades={hasGrades}
      />
    </div>
  );
}
