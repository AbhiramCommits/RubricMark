import { cookies } from "next/headers";

export type Role = "teacher" | "student";

export const ROLE_COOKIE = "x-rubricmark-role";
export const STUDENT_COOKIE = "x-rubricmark-student";

export type Session = {
  role: Role;
  studentId: string | null;
};

export class ForbiddenError extends Error {
  readonly status = 403;

  constructor(message = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}

function parseRole(value: string | undefined): Role {
  return value === "student" ? "student" : "teacher";
}

export async function getSession(): Promise<Session> {
  const store = await cookies();
  return {
    role: parseRole(store.get(ROLE_COOKIE)?.value),
    studentId: store.get(STUDENT_COOKIE)?.value ?? null,
  };
}

/**
 * Every server action and route handler goes through this guard. Pages also
 * call it, and middleware returns a hard 403 before a mismatched page renders.
 */
export async function requireRole(role: Role): Promise<Session> {
  const session = await getSession();
  if (session.role !== role) {
    throw new ForbiddenError(`${role} role required`);
  }
  return session;
}

export function requireStudentId(session: Session): string {
  if (session.role !== "student" || !session.studentId) {
    throw new ForbiddenError("A student profile must be selected");
  }
  return session.studentId;
}
