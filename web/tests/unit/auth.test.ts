import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";

function request(path: string, role: string, method = "GET"): NextRequest {
  return new NextRequest(new URL(path, "http://localhost"), {
    method,
    headers: { cookie: `x-rubricmark-role=${role}` },
  });
}

describe("role middleware", () => {
  it("allows a teacher on teacher pages", () => {
    expect(middleware(request("/teacher", "teacher")).status).toBe(200);
  });

  it("returns 403 to a student on a teacher page", () => {
    expect(middleware(request("/teacher", "student")).status).toBe(403);
  });

  it("returns 403 to a student posting a teacher server action", () => {
    expect(
      middleware(request("/teacher/submissions/abc", "student", "POST")).status,
    ).toBe(403);
  });

  it("allows a student on student pages", () => {
    expect(middleware(request("/student", "student")).status).toBe(200);
  });

  it("returns 403 to a teacher on a student page", () => {
    expect(middleware(request("/student", "teacher")).status).toBe(403);
  });
});
