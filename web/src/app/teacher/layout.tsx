import { ForbiddenPanel } from "@/components/empty-state";
import { getSession } from "@/lib/auth";

export default async function TeacherLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (session.role !== "teacher") {
    return <ForbiddenPanel requiredRole="teacher" currentRole={session.role} />;
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</div>
  );
}
