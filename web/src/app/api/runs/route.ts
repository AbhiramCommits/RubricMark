import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/auth";
import { createRunForAssignment } from "@/lib/db/repos/runs";
import { errorResponse } from "@/lib/errors";
import { runRequestSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveTier(requested: string | undefined): "auto" | "llm" | "fallback" {
  if (requested === "llm" || requested === "fallback" || requested === "auto") {
    return requested;
  }
  const env = process.env.GRADER_TIER;
  if (env === "llm" || env === "fallback" || env === "auto") return env;
  return "auto";
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    await requireRole("teacher");
    const body: unknown = await request.json().catch(() => ({}));
    const parsed = runRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid run request" },
        { status: 400 },
      );
    }

    const result = await createRunForAssignment({
      assignmentId: parsed.data.assignmentId,
      tier: resolveTier(parsed.data.tier),
      promptVersion: process.env.PROMPT_VERSION ?? "v1",
      actor: "teacher",
    });

    return NextResponse.json(
      {
        run: result.run,
        enqueued: result.enqueued,
        reused: result.reused,
      },
      { status: result.reused ? 200 : 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
