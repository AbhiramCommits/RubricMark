import { NextResponse, type NextRequest } from "next/server";

const ROLE_COOKIE = "x-rubricmark-role";

/**
 * Role split is enforced before the page or server action runs, so a student
 * receives a real HTTP 403 on every /teacher URL.
 */
export function middleware(request: NextRequest): NextResponse {
  const role = request.cookies.get(ROLE_COOKIE)?.value ?? "teacher";
  const path = request.nextUrl.pathname;

  if (path.startsWith("/teacher") && role !== "teacher") {
    return new NextResponse("403 Forbidden: teacher role required", {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  if (path.startsWith("/student") && role !== "student") {
    return new NextResponse("403 Forbidden: student role required", {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/teacher/:path*", "/student/:path*"],
};
