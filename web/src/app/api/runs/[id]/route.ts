import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getRunProgress } from "@/lib/db/repos/runs";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    await requireRole("teacher");
    const { id } = await context.params;
    const run = await getRunProgress(id);
    if (!run) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }
    return NextResponse.json({ run });
  } catch (error) {
    return errorResponse(error);
  }
}
