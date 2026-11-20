import { NextResponse, type NextRequest } from "next/server";
import { ROLE_COOKIE, STUDENT_COOKIE } from "@/lib/auth";
import { getFirstStudent, getStudent } from "@/lib/db/repos/students";
import { sessionSwitchSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Development-only role switcher. The header links here; the demo script prints
 * these URLs too. It sets the two dev cookies read by middleware and auth.ts.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = sessionSwitchSchema.safeParse(params);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid session switch", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { role, next } = parsed.data;
  const destination = next ?? `/${role}`;
  const response = NextResponse.redirect(new URL(destination, request.url));

  response.cookies.set(ROLE_COOKIE, role, {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 7,
  });

  if (role === "student") {
    let studentId = parsed.data.student;
    if (studentId) {
      const chosen = await getStudent(studentId);
      if (!chosen) studentId = undefined;
    }
    if (!studentId) {
      const first = await getFirstStudent();
      studentId = first?.id;
    }
    if (studentId) {
      response.cookies.set(STUDENT_COOKIE, studentId, {
        path: "/",
        sameSite: "lax",
        httpOnly: true,
        maxAge: 60 * 60 * 24 * 7,
      });
    }
  }

  return response;
}
